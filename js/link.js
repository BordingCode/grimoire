/* Grimoire — character linking (cloud sync).
   Link 2+ devices with a shared CODE; choose per-parameter GROUPS to share.
   Newest-wins (players never play at the same time). Talks to the Cloudflare
   Worker (worker/index.js). Shares app.js's globals (Store, modal, render…). */
"use strict";

const LINK = {
  // Production Worker URL. Overridable for local testing via localStorage 'grimoire.worker'.
  WORKER: (window.localStorage && localStorage.getItem("grimoire.worker")) || "https://grimoire-sync.mathiasjob.workers.dev",

  // which character fields each group covers (paths into the character object)
  GROUPS: {
    physical: ["combat", "conditions"],
    resources: ["spells.slots", "spells.pact", "spells.concentratingOn", "resources"],
    mental: ["abilities", "saveProf", "skillProf", "proficiencies", "overrides", "features", "subSpells", "spells.known", "spells.prepared", "spells.favorites", "spells.abilityOverride", "customSpells", "summonKnown", "summonFav"],
    identity: ["name", "cls", "level", "multiclass", "subclass", "race", "portrait", "accent", "theme", "scene", "edition", "notes"],
    gear: ["inventory", "weapons", "bag"], // NOT currency — coins are personal; syncing them let a linked partner's (often zero) coins overwrite yours on every pull
  },
  LABELS: {
    physical: "Physical — HP, hit dice, death saves, conditions, AC/armor, speed",
    resources: "Resources — spell slots, pact, trackers, concentration",
    mental: "Mental — abilities, saves, skills, known/prepared/favorite spells",
    identity: "Identity — name, race, class, level, edition, notes",
    gear: "Gear — inventory",
  },
  PRESETS: {
    shared: { physical: true, resources: true, mental: true, identity: true, gear: true },
    shapeshift: { physical: true, resources: true, mental: false, identity: false, gear: true },
  },

  _pushTimer: null,
  _merging: false,
};
window.LINK = LINK; // app.js checks window.LINK before every push — without this, linked characters never synced in the background

function genCode() {
  const A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no ambiguous chars
  let s = "";
  for (let i = 0; i < 8; i++) s += A[Math.floor(Math.random() * A.length)];
  return s.slice(0, 4) + "-" + s.slice(4);
}

LINK.buildPayload = function (ch) {
  const groups = ch.link.groups, out = {};
  Object.keys(groups).forEach((g) => {
    if (!groups[g]) return;
    (LINK.GROUPS[g] || []).forEach((path) => { out[path] = JSON.parse(JSON.stringify(getPath(ch, path) ?? null)); });
  });
  out._view = LINK.viewOf(ch); // read-only summary for teammates & the DM (never merged into a linked sheet)
  return out;
};
// What teammates and the DM show: the AC exactly as this player's own sheet works it out (armor,
// shield, items, features, overrides, Shield spell…), the name, and any Wild Shape/Polymorph form.
// Sent with every upload regardless of which link groups are shared — re-computing AC on another
// device from partial data gave wrong numbers (or none) when "mental" sharing was off.
LINK.viewOf = function (ch) {
  let ac = null; try { ac = Calc.armorClass(ch); } catch (e) {}
  const f = ch.shape && ch.shape.active;
  // spell slots as this sheet counts them (class/level/overrides/homebrew) → [{l, max, used}] for levels that have slots
  let slots = [], pact = null;
  try { const s = Calc.spellSlots(ch); for (let i = 1; i <= 9; i++) if (s[i] && s[i].max > 0) slots.push({ l: i, max: s[i].max, used: s[i].used }); } catch (e) {}
  try { const p = Calc.pactMagic(ch); if (p && p.max > 0) pact = { l: p.level, max: p.max, used: p.used }; } catch (e) {}
  // the concentration spell's NAME (hand-added spells only live on this device, so the DM can't look them up)
  const cid = ch.spells && ch.spells.concentratingOn;
  let conc = null; if (cid) { try { const sp = typeof findSpell === "function" ? findSpell(ch, cid) : null; conc = (sp && sp.name) || "a spell"; } catch (e) { conc = "a spell"; } }
  return { name: ch.name, ac, form: f ? { name: f.name, hpCur: f.hps ? f.hps[0] : null, hpMax: f.hpMax, ac: f.ac } : null, conc, slots, pact, insp: !!(ch.combat && ch.combat.inspiration), level: (() => { try { return Calc.totalLevel(ch); } catch (e) { return null; } })(), ed: ch.edition };
};

LINK.mergePayload = function (ch, payload) {
  const groups = ch.link.groups;
  Object.keys(groups).forEach((g) => {
    if (!groups[g]) return;
    (LINK.GROUPS[g] || []).forEach((path) => {
      if (Object.prototype.hasOwnProperty.call(payload, path) && payload[path] !== null) {
        setPath(ch, path, JSON.parse(JSON.stringify(payload[path])));
      }
    });
  });
};

LINK.push = async function (ch) {
  if (!ch || !ch.link) return;
  LINK._lastPush = Date.now();
  LINK._dmSent[ch.id] = LINK.dmSig(ch);
  try {
    const body = JSON.stringify({ updatedBy: ch.name, payload: LINK.buildPayload(ch) });
    // keepalive lets the upload finish even if the app is closed right after a change
    // (browsers only allow it for bodies under 64 KB — a big portrait makes it a normal upload)
    const r = await fetch(`${LINK.WORKER}/link/${ch.link.code}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: body.length < 60000,
    });
    const data = await r.json();
    if (data.version) { ch.link.lastPulledVersion = data.version; ch.link.lastPushedAt = data.updatedAt; ch.link.viewSent = 1; Store.save(); }
    return data;
  } catch (e) { console.warn("link push failed", e); }
};

// read-only snapshot of whatever a link code currently holds (used by DM mode to pull a player's live HP/AC)
LINK.fetchSnapshot = async function (code) {
  const r = await fetch(`${LINK.WORKER}/link/${encodeURIComponent(code)}?since=0`);
  const data = await r.json();
  if (!data || !data.payload) return null;
  // who saved it last — the DM's last-resort name for a player whose app predates _view
  if (data.updatedBy) Object.defineProperty(data.payload, "_by", { value: String(data.updatedBy), enumerable: false });
  return data.payload;
};

// force: take the link's copy no matter what (joining, or "Pull now"). Without it (automatic pulls on
// open/return) newest-wins: if this device was edited after the link's copy was written, our edits are
// newer — push them instead of letting an older copy overwrite them.
LINK.pull = async function (ch, { announce = false, force = false } = {}) {
  if (!ch || !ch.link) return;
  try {
    const r = await fetch(`${LINK.WORKER}/link/${ch.link.code}?since=${ch.link.lastPulledVersion || 0}`);
    const data = await r.json();
    if (data.changed && data.payload && !force && ch.updatedAt && data.updatedAt && ch.updatedAt > data.updatedAt) {
      await LINK.push(ch);
      return data;
    }
    if (data.changed && data.payload) {
      LINK._merging = true;
      LINK.mergePayload(ch, data.payload);
      ch.link.lastPulledVersion = data.version;
      ch.link.lastUpdatedBy = data.updatedBy; ch.link.lastUpdatedAt = data.updatedAt;
      if (data.updatedAt && (!ch.updatedAt || data.updatedAt > ch.updatedAt)) ch.updatedAt = data.updatedAt;
      LINK._dmSent[ch.id] = LINK.dmSig(ch); // the link already has these numbers — don't echo them back
      LINK._merging = false;
      Store.save();
      if (Store.activeId === ch.id) render();
      if (announce) toast(`Updated from ${esc(data.updatedBy || "the link")}.`);
    } else {
      // nothing new on the link, but this device has edits the link hasn't seen yet → send them
      if (!force && LINK.dirty(ch)) LINK.schedulePush(ch);
      if (announce) toast("Already up to date.");
    }
    return data;
  } catch (e) { console.warn("link pull failed", e); if (announce) toast("Couldn't reach the link server."); }
};

// Cloudflare's free tier allows ~1000 saves a day for EVERYONE together, so a linked character
// uploads at most once every 2 minutes; edits in between ride along with that upload. Leaving the app
// sends anything still waiting.
LINK.PUSH_GAP = 120000;
LINK._pending = new Set();
// What the DM (and teammates) see of a character: name, HP, temp HP, conditions, AC, form, concentration, spell slots.
// A change to any of these goes out within seconds instead of waiting for the 2-minute batch.
LINK.FAST_WAIT = 4000;   // let a quick burst of taps (3× damage) settle into one upload
LINK.FAST_GAP = 15000;   // …but never more than one fast upload per 15 s
LINK._dmSent = {};       // charId -> dmSig at our last upload
LINK.dmSig = function (ch) {
  const v = LINK.viewOf(ch), c = ch.combat || {};
  return JSON.stringify([ch.name, c.hpCur, c.hpMax, c.hpTemp, (ch.conditions || []).map((x) => x.name || x), v.ac, v.form, v.conc, v.slots, v.pact, v.insp]);
};
LINK.schedulePush = function (ch) {
  if (!ch || !ch.link || LINK._merging) return;
  LINK._pending.add(ch.id);
  const fast = LINK._dmSent[ch.id] !== undefined && LINK._dmSent[ch.id] !== LINK.dmSig(ch);
  const since = Date.now() - (LINK._lastPush || 0);
  const wait = fast ? Math.max(LINK.FAST_WAIT, LINK.FAST_GAP - since) : Math.max(1500, LINK.PUSH_GAP - since);
  if (LINK._pushTimer && !(fast && wait < LINK._pushDue - Date.now())) return; // an upload is already due soon enough
  clearTimeout(LINK._pushTimer);
  LINK._pushDue = Date.now() + wait;
  LINK._pushTimer = setTimeout(LINK.flushPush, wait);
};
LINK.flushPush = function () {
  clearTimeout(LINK._pushTimer); LINK._pushTimer = null;
  const ids = [...LINK._pending]; LINK._pending.clear();
  for (const id of ids) { const ch = Store.characters.find((c) => c.id === id); if (ch && ch.link) LINK.push(ch); }
};
// edited on this device since the link last saw it (our last upload or the last copy we pulled)?
LINK.dirty = function (ch) {
  const seen = [ch.link.lastPushedAt, ch.link.lastUpdatedAt].filter(Boolean).sort().pop();
  return !!ch.updatedAt && (!seen || ch.updatedAt > seen);
};

// a sheet that last uploaded from an app older than v95 has no _view on the link, so the DM and
// teammates can't see its name/AC when identity sharing is off. Upload once — but only right after a
// successful pull, so this device holds the newest copy and can't overwrite the other player's edits.
LINK.sendViewOnce = (ch) => (data) => { if (data && ch && ch.link && !ch.link.viewSent) LINK.schedulePush(ch); };
LINK.afterBoot = function () {
  // assume the link already holds what's on this device, so only a real HP/AC/condition change counts as "fast"
  for (const c of Store.characters) if (c.link) LINK._dmSent[c.id] = LINK.dmSig(c);
  const ch = Store.active && Store.active();
  if (ch && ch.link) LINK.pull(ch).then(LINK.sendViewOnce(ch));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") { const c = Store.active(); if (c && c.link) LINK.pull(c).then(LINK.sendViewOnce(c)); }
    else if (LINK._pending.size) LINK.flushPush();
  });
  window.addEventListener("pagehide", () => { if (LINK._pending.size) LINK.flushPush(); });
};

/* ---- turn order from the DM (v102): poll this character's "seat" on the sync server.
   Every 4 s while a fight is running, every 12 s otherwise; only while the app is visible and the
   character has a link code (that's how the DM adds a player to a fight). Reads only — no saves used. */
const TURNS = {
  data: null, timer: null,
  code() { const ch = Store.active && Store.active(); return ch && ch.link && ch.link.code ? ch.link.code.toUpperCase() : null; },
  fightFor(ch) { const d = TURNS.data; return d && d.fight && ch && ch.link && d.code === String(ch.link.code).toUpperCase() ? d.fight : null; },
  schedule(ms) { clearTimeout(TURNS.timer); TURNS.timer = setTimeout(TURNS.poll, ms != null ? ms : (TURNS.data && TURNS.data.fight ? 4000 : 12000)); },
  async poll() {
    const code = TURNS.code();
    if (!code || document.visibilityState !== "visible") { if (!code && TURNS.data) { TURNS.data = null; TURNS.redraw(); } return TURNS.schedule(); }
    try { const r = await fetch(`${LINK.WORKER}/turns/${encodeURIComponent(code)}`, { cache: "no-store" }); if (r.ok) TURNS.apply(await r.json(), code); } catch (e) {}
    TURNS.schedule();
  },
  apply(d, code) {
    let f = d && d.fight; if (f && d.at && Date.now() - Date.parse(d.at) > 6 * 3600e3) f = null; // a fight left running overnight
    const prev = TURNS.data && TURNS.data.code === code ? TURNS.data.fight : null;
    TURNS.data = { fight: f || null, code };
    const meNow = f && f.order.some((o) => o.cur && o.me), wasMe = prev && prev.order.some((o) => o.cur && o.me);
    if (meNow && !(wasMe && prev.round === f.round)) {
      toast("⚔ <b>Your turn!</b>", 4000);
      try { navigator.vibrate && navigator.vibrate([140, 70, 140]); } catch (e) {}
    }
    if (JSON.stringify(prev) !== JSON.stringify(f || null)) TURNS.redraw();
  },
  redraw() {
    const el = document.getElementById("turn-banner");
    if (el && typeof ui !== "undefined" && ui.screen === "sheet") { el.outerHTML = turnBanner(Store.active()); document.body.classList.toggle("has-turns", !!TURNS.fightFor(Store.active())); }
    const m = document.querySelector("#modal .turn-list"); if (m) m.outerHTML = turnListHtml(TURNS.fightFor(Store.active()));
  },
  afterBoot() {
    TURNS.schedule(1500);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") TURNS.schedule(300); });
  },
};
window.TURNS = TURNS;
// the slim bar above the tab bar: round, whose turn, who's next
function turnBanner(ch) {
  const f = TURNS.fightFor(ch);
  document.body.classList.toggle("has-turns", !!f);
  if (!f) return `<div id="turn-banner" hidden></div>`;
  const i = f.order.findIndex((o) => o.cur), cur = f.order[i];
  let next = null; for (let k = 1; k <= f.order.length && i >= 0; k++) { const o = f.order[(i + k) % f.order.length]; if (!o.down || o.pc) { next = o; break; } }
  const mine = cur && cur.me;
  return `<button id="turn-banner" class="turn-banner ${mine ? "mine" : ""}" data-act="turnsOpen">
    <span class="tb-round">R${f.round}</span>
    <span class="tb-now">${mine ? "<b>Your turn!</b>" : `${esc(cur ? cur.n : "—")}’s turn`}</span>
    ${next && !mine ? `<span class="tb-next">${next.me ? "<b>you're next</b>" : "next: " + esc(next.n)}</span>` : ""}
  </button>`;
}
function turnListHtml(f) {
  if (!f) return `<div class="turn-list"><p class="muted">The fight is over.</p></div>`;
  return `<div class="turn-list"><p class="muted small">${esc(f.name || "Fight")} · round ${f.round}</p><ol>${f.order.map((o) => `<li class="${o.cur ? "cur" : ""} ${o.down ? "down" : ""} ${o.me ? "me" : ""} ${o.pc ? "pc" : ""}">${o.cur ? "▸ " : ""}${esc(o.n)}${o.me ? " (you)" : ""}${o.down ? (o.pc ? " — down" : " — defeated") : ""}</li>`).join("")}</ol></div>`;
}

function relTime(iso) {
  if (!iso) return "never";
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return Math.floor(s / 60) + " min ago";
  if (s < 86400) return Math.floor(s / 3600) + " h ago";
  return Math.floor(s / 86400) + " d ago";
}

/* ---------- UI ---------- */
actions.linkOpen = function () {
  const ch = Store.active();
  if (!ch.link) {
    modal("Link this character", `
      <p class="muted small">Share this character with another player. You pick what's shared; updates sync when either of you opens the app. (You won't play at the same time.)</p>
      <button class="btn primary" data-act="linkCreate">Create a link &amp; get a code</button>
      <div class="or">or join an existing one</div>
      <div class="join-row"><input id="link-join" placeholder="CODE e.g. ABCD-2345" maxlength="9"><button class="btn" data-act="linkJoinGo">Join</button></div>`);
    return;
  }
  const L = ch.link;
  const toggles = Object.keys(LINK.GROUPS).map((g) => `
    <button class="grp ${L.groups[g] ? "on" : ""}" data-act="linkToggle" data-group="${g}">
      <span class="grp-dot"></span><span>${esc(LINK.LABELS[g])}</span></button>`).join("");
  modal("Linked character", `
    <div class="link-code">Code: <b>${esc(L.code)}</b> <button class="mini" data-act="linkCopy" data-code="${esc(L.code)}">copy</button></div>
    <p class="muted small">Last update: ${L.lastUpdatedBy ? esc(L.lastUpdatedBy) + " · " + relTime(L.lastUpdatedAt) : "from this device"}</p>
    <h3 class="sec">What's shared</h3>
    <div class="preset-row"><button class="mini" data-act="linkPreset" data-preset="shared">Share everything</button><button class="mini" data-act="linkPreset" data-preset="shapeshift">Shape-shift (body only)</button></div>
    <div class="grps">${toggles}</div>
    <div class="modal-btns"><button class="btn" data-act="linkPull">Pull now</button><button class="btn primary" data-act="linkPushNow">Push now</button></div>
    <button class="btn danger" data-act="linkUnlink" style="width:100%;margin-top:10px">Unlink this device</button>`);
};
actions.linkCreate = function () {
  const ch = Store.active();
  ch.link = { code: genCode(), role: "owner", groups: { ...LINK.PRESETS.shared }, lastPulledVersion: 0, lastPushedAt: null };
  Store.save(); LINK.push(ch).then(() => actions.linkOpen());
  toast("Link created — share the code with your partner.");
};
actions.linkJoinGo = function () {
  const ch = Store.active();
  const code = ($("#link-join").value || "").trim().toUpperCase();
  if (!/^[A-Z0-9]{4}-?[A-Z0-9]{4}$/.test(code)) { toast("Enter a code like ABCD-2345."); return; }
  ch.link = { code: code.includes("-") ? code : code.slice(0, 4) + "-" + code.slice(4), role: "member", groups: { ...LINK.PRESETS.shared }, lastPulledVersion: 0, lastPushedAt: null };
  Store.save(); LINK.pull(ch, { announce: true, force: true }).then(() => actions.linkOpen());
};
actions.linkToggle = function (el) { const ch = Store.active(); const g = el.dataset.group; ch.link.groups[g] = !ch.link.groups[g]; Store.save(); actions.linkOpen(); LINK.schedulePush(ch); };
actions.linkPreset = function (el) { const ch = Store.active(); ch.link.groups = { ...LINK.PRESETS[el.dataset.preset] }; Store.save(); actions.linkOpen(); LINK.schedulePush(ch); };
actions.linkPull = function () { LINK.pull(Store.active(), { announce: true, force: true }); };
actions.linkPushNow = function () { LINK.push(Store.active()).then(() => toast("Pushed your version to the link.")); };
actions.linkCopy = function (el) { const c = el.dataset.code; if (navigator.clipboard) navigator.clipboard.writeText(c).then(() => toast("Code copied.")); else toast(c); };
actions.linkUnlink = function () { const ch = Store.active(); if (confirm("Unlink this device? Your character stays; it just stops syncing.")) { delete ch.link; Store.save(); closeModal(); render(); toast("Unlinked."); } };

/* ===================== Campaign party (live, auto-merging) =====================
   Everyone "connects" to ONE teammate (or the DM). Connected players are merged into a
   single group server-side (union-find), so the whole table ends up in one party — connect
   to anyone already in it and you're pulled in too. A member's personal code IS their link
   code, so the live-HP panel reads each member's link snapshot and DM gifts/HP-pull keep
   working. ch.party = { in:true, roster:[{code,name,role}] }. */
const _partyLive = {}; // code -> {hpCur,hpMax,hpTemp,conditions,ac}
const GROUP = {
  async req(body) {
    try { const r = await fetch(`${LINK.WORKER}/group`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); return await r.json(); }
    catch (e) { console.warn("group req failed", e); return null; }
  },
  // a party member needs a personal publish channel — reuse the link code (created if absent, sharing physical so teammates see HP)
  ensureLink(ch) {
    if (!ch.link) { ch.link = { code: genCode(), role: "owner", groups: { ...LINK.PRESETS.shared }, lastPulledVersion: 0, lastPushedAt: null }; Store.save(); }
    return ch.link.code;
  },
  async sync(ch) {
    if (!ch || !ch.party) return null;
    const code = GROUP.ensureLink(ch);
    if (LINK.dirty(ch)) LINK.schedulePush(ch); // publish only if something changed (uploads cost free-tier saves)
    const r = await GROUP.req({ op: "sync", code, name: ch.name, role: "player" });
    if (r && r.members) { ch.party.roster = r.members; Store.save(); }
    if (Store.activeId === ch.id && document.querySelector("#modal .party-list")) { await partyRefreshLive(ch); partyUpdateList(ch); }
    return r;
  },
  async connect(ch, otherCode) {
    const code = GROUP.ensureLink(ch);
    if (!ch.party) ch.party = { in: true, roster: [] };
    const r = await GROUP.req({ op: "connect", code, name: ch.name, role: "player", withCode: otherCode });
    if (r && r.members) { ch.party.roster = r.members; Store.save(); LINK.schedulePush(ch); } // publish my HP/AC once on joining, so the party sees me straight away
    return r;
  },
  // read-only check: did a teammate (or the DM) connect using MY code? Then I'm in their party too.
  async peek(ch) {
    if (!ch || ch.party || !ch.link || !ch.link.code) return false;
    const r = await GROUP.req({ op: "peek", code: ch.link.code });
    const members = (r && r.members) || [];
    if (members.length < 2 || ch.party) return false;
    ch.party = { in: true, roster: members }; Store.save();
    LINK.schedulePush(ch); // publish my HP/AC once on joining, so the party sees me straight away
    await GROUP.sync(ch); // registers my name, publishes my HP if needed
    const other = members.find((m) => m.code !== ch.link.code && m.name);
    if (Store.activeId === ch.id) {
      toast(`${esc((other && other.name) || "A teammate")} connected — you're in their party now.`);
      if (document.querySelector("#modal #party-join") && !document.querySelector("#modal .party-list")) renderParty(); // swap the "join" screen for the party list
    }
    return true;
  },
  async leave(ch) { if (ch.link) await GROUP.req({ op: "leave", code: ch.link.code }); delete ch.party; Store.save(); },
  afterBoot() {
    const tick = (c) => { if (!c) return; if (c.party) GROUP.sync(c); else if (c.link) GROUP.peek(c); };
    tick(Store.active && Store.active());
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") tick(Store.active()); });
    setInterval(() => { if (document.visibilityState === "visible") tick(Store.active()); }, 45000);
    // while the party screen is open, keep teammates' HP fresh (reads only — no saves used)
    setInterval(async () => { const c = Store.active(); if (c && c.party && document.visibilityState === "visible" && document.querySelector("#modal .party-list")) { await partyRefreshLive(c); partyUpdateList(c); } }, 10000);
  },
};
window.GROUP = GROUP;
// fetch each teammate's live snapshot (HP / conditions / AC) for the party panel
async function partyRefreshLive(ch) {
  const roster = (ch.party && ch.party.roster) || [];
  const me = ch.link && ch.link.code;
  await Promise.all(roster.map(async (mem) => {
    if (mem.role === "dm" || mem.code === me) return;
    try {
      const snap = await LINK.fetchSnapshot(mem.code);
      if (snap) { const c = snap.combat || {}, v = snap._view || {}; _partyLive[mem.code] = { name: v.name || snap.name, hpCur: c.hpCur, hpMax: c.hpMax, hpTemp: c.hpTemp, conditions: snap.conditions || [], form: v.form || null, ac: (typeof dmComputeAC === "function" ? dmComputeAC(snap) : null) }; }
    } catch (e) {}
  }));
}

/* DM gifts — the DM (who has a player's link code) drops items/images into a queue
   keyed by that code; the player's app polls its own link code and receives them. */
const GIFT = {
  async req(code, body) { try { const r = await fetch(`${LINK.WORKER}/gift/${encodeURIComponent(code)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); return await r.json(); } catch (e) { return null; } },
  send(code, from, gift) { return GIFT.req(code, { op: "send", from, gift }); },
  async receive(ch, g) {
    const gift = g.gift || {}, from = g.from || "Your DM";
    if (gift.kind === "item" && gift.item) {
      if (!ch.inventory) ch.inventory = [];
      ch.inventory.push({ id: Gx.uid(), name: gift.item.name || "Item", qty: +gift.item.qty || 1, equipped: false, acBonus: 0, notes: gift.item.notes || "", bonuses: gift.item.bonuses || [], adv: gift.item.adv || [] });
      toast(`${esc(from)} gave you: ${esc(gift.item.name || "an item")}.`);
    } else if (gift.kind === "image" && gift.dataUrl && window.Media) {
      try { const mid = "m" + Gx.uid(); await Media.put({ id: mid, charId: ch.id, type: "dmgift", data: gift.dataUrl, created: nowStamp() }); if (!ch.dmGifts) ch.dmGifts = []; ch.dmGifts.push({ id: Gx.uid(), mediaId: mid, caption: gift.caption || "", from, at: g.at }); toast(`${esc(from)} sent you a ${gift.isDrawing ? "drawing" : "picture"}.`); }
      catch (e) { toast("A picture from your DM couldn't be saved (storage full?)."); }
    }
  },
  async pull(ch) {
    if (!ch || !ch.link || !ch.link.code) return;
    try { const c = await (await fetch(`${LINK.WORKER}/gift/${encodeURIComponent(ch.link.code)}`)).json(); if (!c || !c.count) return; } catch (e) { return; }
    const r = await GIFT.req(ch.link.code, { op: "pull" });
    if (!r || !r.gifts || !r.gifts.length) return;
    for (const g of r.gifts) await GIFT.receive(ch, g);
    Store.save(); if (Store.activeId === ch.id) render();
  },
  afterBoot() {
    const ch = Store.active && Store.active(); if (ch && ch.link) GIFT.pull(ch);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { const c = Store.active(); if (c && c.link) GIFT.pull(c); } });
    setInterval(() => { const c = Store.active(); if (c && c.link && document.visibilityState === "visible") GIFT.pull(c); }, 30000);
  },
};
window.GIFT = GIFT;

function renderParty() {
  const ch = Store.active();
  const myCode = GROUP.ensureLink(ch);
  if (!ch.party) {
    modal("Join your DM's campaign", `
      <p>Type the <b>party code</b> your DM shows on their campaign screen:</p>
      <div class="join-row"><input id="party-join" placeholder="e.g. ABCD-2345" maxlength="9" autocapitalize="characters" autocomplete="off"><button class="btn primary" data-act="partyConnectGo">Join</button></div>
      <p class="muted small">Then your DM sees your live HP, AC and spell slots, can send you items, and you see whose turn it is in fights. A teammate's code works too — everyone ends up in one party.</p>
      <details class="party-mycode"><summary>Or give someone your code</summary><div class="link-code">Your code: <b>${esc(myCode)}</b> <button class="mini" data-act="partyCopy" data-code="${esc(myCode)}">copy</button></div></details>`, () => { const i = $("#party-join"); if (i) i.focus(); });
    return;
  }
  const players = (ch.party.roster || []).filter((mem) => mem.code !== myCode && mem.role !== "dm");
  const rows = partyRowsHtml(ch);
  modal("Your party", `
    <div class="link-code">Your code: <b>${esc(myCode)}</b> <button class="mini" data-act="partyCopy" data-code="${esc(myCode)}">copy</button></div>
    <div class="party-list">${rows}</div>
    <div class="join-row"><input id="party-join" placeholder="add a party code" maxlength="9" autocapitalize="characters" autocomplete="off"><button class="btn" data-act="partyConnectGo">Join</button></div>
    <div class="modal-btns"><button class="btn primary" data-act="partySendOpen" ${players.length ? "" : "disabled"}>Send an item…</button><button class="btn" data-act="partyRefresh">Refresh</button></div>
    <button class="btn danger" data-act="partyLeave" style="width:100%;margin-top:10px">Leave party</button>`);
}
function partyRowsHtml(ch) {
  const myCode = ch.link && ch.link.code;
  const others = ((ch.party && ch.party.roster) || []).filter((mem) => mem.code !== myCode);
  if (!others.length) return `<p class="muted small">Just you so far — share your code or connect to a teammate.</p>`;
  return others.map((mem) => {
    if (mem.role === "dm") return `<div class="party-row"><span class="party-name">${esc(mem.name || "DM")}</span><span class="party-hp muted">DM</span></div>`;
    const L = _partyLive[mem.code];
    const hp = L && L.hpMax != null ? `${L.hpCur != null ? L.hpCur : "?"}/${L.hpMax}${L.hpTemp ? " +" + L.hpTemp : ""} HP${L.ac ? " · AC " + L.ac : ""}` : "—";
    const form = L && L.form ? `<div class="party-cond muted small">as ${esc(L.form.name)}: ${L.form.hpCur != null ? L.form.hpCur : "?"}/${L.form.hpMax} HP${L.form.ac ? " · AC " + L.form.ac : ""}</div>` : "";
    const conds = L && L.conditions && L.conditions.length ? `<div class="party-cond muted small">${L.conditions.map((c) => esc(c.name || c)).join(", ")}</div>` : "";
    return `<div class="party-row"><span class="party-name">${esc((L && L.name) || mem.name || "Adventurer")}${form}${conds}</span><span class="party-hp">${hp}</span></div>`;
  }).join("");
}
function partyUpdateList(ch) { const el = document.querySelector("#modal .party-list"); if (el) el.innerHTML = partyRowsHtml(ch); }
actions.partyOpen = async () => {
  const ch = Store.active(); GROUP.ensureLink(ch);
  if (!ch.party) await GROUP.peek(ch); // a teammate may already have connected with my code
  renderParty();
  if (ch.party) { await GROUP.sync(ch); await partyRefreshLive(ch); renderParty(); }
};
actions.partyConnectGo = async () => {
  const ch = Store.active(); const raw = ($("#party-join").value || "").trim().toUpperCase();
  if (!/^[A-Z0-9]{4}-?[A-Z0-9]{4}$/.test(raw)) { toast("Enter a code like ABCD-2345."); return; }
  const other = raw.includes("-") ? raw : raw.slice(0, 4) + "-" + raw.slice(4);
  if (ch.link && other === ch.link.code) { toast("That's your own code."); return; }
  toast("Connecting…");
  const r = await GROUP.connect(ch, other);
  if (!r) { toast("Couldn't reach the party server."); return; }
  await partyRefreshLive(ch); renderParty(); toast(r.members && r.members.some((m) => m.role === "dm") ? "Joined — your DM can see you now." : "Connected to your party.");
};
actions.partyCopy = (el) => { const c = el.dataset.code; if (navigator.clipboard) navigator.clipboard.writeText(c).then(() => toast("Code copied.")); else toast(c); };
actions.partyRefresh = async () => { const ch = Store.active(); await GROUP.sync(ch); await partyRefreshLive(ch); renderParty(); };
actions.partyLeave = async () => { const ch = Store.active(); if (!confirm("Leave the party? You can reconnect any time with a code.")) return; await GROUP.leave(ch); closeModal(); render(); toast("Left the party."); };
actions.partySendOpen = () => {
  const ch = Store.active(); const myCode = ch.link && ch.link.code;
  const others = ((ch.party && ch.party.roster) || []).filter((mem) => mem.code !== myCode && mem.role !== "dm");
  const items = [...(ch.inventory || []).map((i) => ({ ...i, _list: "inventory" })), ...(ch.bag || []).map((i) => ({ ...i, _list: "bag" }))];
  if (!others.length) { toast("No teammates to send to yet."); return; }
  if (!items.length) { toast("You have no items to send."); return; }
  modal("Send an item", `
    <label class="fld"><span>Item</span><select id="send-item">${items.map((i, idx) => `<option value="${idx}">${esc(i.name)}${i.qty > 1 ? " ×" + i.qty : ""}${i._list === "bag" ? " (bag)" : ""}</option>`).join("")}</select></label>
    <label class="fld"><span>To</span><select id="send-to">${others.map((mem) => `<option value="${esc(mem.code)}">${esc(mem.name || "Adventurer")}</option>`).join("")}</select></label>
    <p class="muted small">It's removed from your sheet and appears in theirs.</p>
    <div class="modal-btns"><button class="btn primary" data-act="partySendGo">Send</button></div>`);
  actions._sendItems = items;
};
actions.partySendGo = async () => {
  const ch = Store.active(); const items = actions._sendItems || []; const it = items[+$("#send-item").value]; const to = $("#send-to").value;
  if (!it || !to) return;
  const payload = { name: it.name, qty: it.qty, notes: it.notes || "", acBonus: it.acBonus || 0, bonuses: it.bonuses || [], adv: it.adv || [] };
  const r = await GIFT.send(to, ch.name, { kind: "item", item: payload });
  if (!r || !r.ok) { toast("Couldn't reach the server."); return; }
  ch[it._list] = ch[it._list].filter((x) => x.id !== it.id); actions._sendItems = null;
  Store.save(); renderParty(); render(); toast(`Sent ${esc(it.name)}.`);
};
