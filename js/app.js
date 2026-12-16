/* Grimoire — behaviour layer: app state, data loading, actions, forms, wiring, boot.
   Helpers live in util.js; rendering in views.js; 5e data in rules.js; math in calc.js;
   storage in state.js; cloud linking in link.js. */
"use strict";

const Grimoire = { spells: { "2014": [], "2024": [] } };
const ui = { screen: "home", tab: "stats", reorder: false, editSlots: false, spellFilter: { q: "", level: "all", list: "available" }, sumCollapsed: new Set(), sumPick: { q: "", type: "all", sort: "crAsc", tab: "all" }, shapePick: { q: "", type: "all", sort: "crAsc", tab: "eligible", src: "wildshape" } };

/* team kill-count tracker (local to this device, separate from characters) */
const Party = {
  KEY: "grimoire.party.v1",
  members: [],
  load() { try { this.members = JSON.parse(localStorage.getItem(this.KEY)) || []; } catch { this.members = []; } },
  save() { localStorage.setItem(this.KEY, JSON.stringify(this.members)); if (window.BACKUP) BACKUP.schedule(); },
};

/* DM mode — saved encounters + a live initiative/combat tracker (device-local, any copy can use it) */
/* DM mode is organised into CAMPAIGNS. One DM can run several games, each with its own
   players, encounters, running combat and feature settings. The four working fields
   (encounters/players/active/settings) are getters that proxy to the current campaign,
   so every existing DM feature keeps working — it just operates on the chosen campaign. */
const DM = {
  KEY: "grimoire.dm.v1",
  campaigns: [],     // [{id, name, encounters:[], players:[], active, settings}]
  currentId: null,   // id of the campaign currently open
  homebrew: [],      // the DM's own monsters (shared by all campaigns), merged into the creature library
  newCampaign(name) { return { id: "cmp" + Gx.uid(), name: name || "My campaign", encounters: [], players: [], active: null, settings: {} }; },
  cur() { return this.campaigns.find((c) => c.id === this.currentId) || null; },
  load() {
    let d = {}; try { d = JSON.parse(localStorage.getItem(this.KEY)) || {}; } catch { d = {}; }
    this.homebrew = Array.isArray(d.homebrew) ? d.homebrew : [];
    if (Array.isArray(d.campaigns)) {
      this.campaigns = d.campaigns;
      this.currentId = this.cur() ? d.currentId : (this.campaigns[0] && this.campaigns[0].id) || null;
    } else if (d.encounters || d.players || d.active || (d.settings && Object.keys(d.settings).length)) {
      // migrate the old single-campaign save into a first campaign
      const c = this.newCampaign("My campaign");
      c.encounters = d.encounters || []; c.players = d.players || []; c.active = d.active || null; c.settings = d.settings || {};
      this.campaigns = [c]; this.currentId = c.id; this.save();
    } else { this.campaigns = []; this.currentId = null; }
  },
  save() { localStorage.setItem(this.KEY, JSON.stringify({ campaigns: this.campaigns, currentId: this.currentId, homebrew: this.homebrew })); if (window.BACKUP) BACKUP.schedule(); if (typeof dmTurnsSync === "function") dmTurnsSync(); },
  // put the DM's homebrew monsters into the shared creature library (picker, encounters, stat blocks)
  syncHomebrew() {
    if (!Grimoire.summonLib) return;
    Grimoire.summonLib = Grimoire.summonLib.filter((d) => !d.homebrew).concat(this.homebrew.map((h) => ({ ...h, homebrew: true, source: "Homebrew", icon: h.type })));
  },
};
// proxy the working fields to the current campaign so all DM features stay campaign-scoped
[["encounters", []], ["players", []], ["active", null], ["settings", {}]].forEach(([k, empty]) => {
  Object.defineProperty(DM, k, {
    get() { const c = this.cur(); return c ? c[k] : empty; },
    set(v) { const c = this.cur(); if (c) c[k] = v; },
  });
});
// feature toggles — default ON; the DM can switch any off for a clean setup
const DM_FEATURES = [
  { key: "conditions", label: "Conditions", note: "tag combatants (poisoned, prone…)" },
  { key: "durations", label: "Condition timers", note: "round countdown on conditions" },
  { key: "conc", label: "Concentration reminder", note: "prompt a save when a flagged caster is hit" },
  { key: "bloodied", label: "Bloodied marker", note: "flag at ≤ half HP" },
  { key: "undo", label: "Undo button", note: "revert the last HP change" },
  { key: "statblock", label: "Stat block on tap", note: "tap a monster for its full block" },
  { key: "ac", label: "Show AC", note: "display each combatant's armor class" },
  { key: "slots", label: "Spell slots", note: "show linked players' spell slots left" },
  { key: "turns", label: "Turn order on players' phones", note: "linked players see whose turn it is (names only, no monster HP)" },
];
function dmOn(key) { return DM.settings[key] !== false; } // default on

/* Sharing one character between two sheets (HP/abilities synced) is switched off for now — the menu
   entry is hidden. The code stays: existing links keep syncing, and the same link code is what the
   party, the DM and turn order use. Set to true to bring the "Link with another player" screen back. */
const SHEET_LINKING = false;
function abNewRedraw() { const box = $("#ab-new"); if (box) box.innerHTML = abNewHtml(); }
// Base class spell lists (names only, no oath/subclass extras) for the classes the SRD data doesn't tag.
const PALADIN_2014 = ["Bless", "Command", "Compelled Duel", "Cure Wounds", "Detect Evil and Good", "Detect Magic", "Detect Poison and Disease", "Divine Favor", "Heroism", "Protection from Evil and Good", "Purify Food and Drink", "Searing Smite", "Shield of Faith", "Thunderous Smite", "Wrathful Smite",
  "Aid", "Branding Smite", "Find Steed", "Lesser Restoration", "Locate Object", "Magic Weapon", "Protection from Poison", "Zone of Truth",
  "Aura of Vitality", "Blinding Smite", "Create Food and Water", "Crusader's Mantle", "Daylight", "Dispel Magic", "Elemental Weapon", "Magic Circle", "Remove Curse", "Revivify",
  "Aura of Life", "Aura of Purity", "Banishment", "Death Ward", "Locate Creature", "Staggering Smite",
  "Banishing Smite", "Circle of Power", "Destructive Wave", "Dispel Evil and Good", "Geas", "Raise Dead"];
const ARTIFICER_SPELLS = ["Acid Splash", "Booming Blade", "Create Bonfire", "Dancing Lights", "Fire Bolt", "Frostbite", "Green-Flame Blade", "Guidance", "Light", "Lightning Lure", "Mage Hand", "Magic Stone", "Mending", "Message", "Poison Spray", "Prestidigitation", "Ray of Frost", "Resistance", "Shocking Grasp", "Spare the Dying", "Sword Burst", "Thorn Whip", "Thunderclap",
  "Absorb Elements", "Alarm", "Catapult", "Cure Wounds", "Detect Magic", "Disguise Self", "Expeditious Retreat", "Faerie Fire", "False Life", "Feather Fall", "Grease", "Identify", "Jump", "Longstrider", "Purify Food and Drink", "Sanctuary", "Snare", "Tasha's Caustic Brew",
  "Aid", "Alter Self", "Arcane Lock", "Blur", "Continual Flame", "Darkvision", "Enhance Ability", "Enlarge/Reduce", "Heat Metal", "Invisibility", "Lesser Restoration", "Levitate", "Magic Mouth", "Magic Weapon", "Protection from Poison", "Pyrotechnics", "Rope Trick", "See Invisibility", "Skywrite", "Spider Climb", "Web",
  "Ashardalon's Stride", "Blink", "Catnap", "Create Food and Water", "Dispel Magic", "Elemental Weapon", "Flame Arrows", "Fly", "Glyph of Warding", "Haste", "Intellect Fortress", "Protection from Energy", "Revivify", "Tiny Servant", "Water Breathing", "Water Walk",
  "Arcane Eye", "Elemental Bane", "Fabricate", "Freedom of Movement", "Leomund's Secret Chest", "Secret Chest", "Mordenkainen's Faithful Hound", "Faithful Hound", "Mordenkainen's Private Sanctum", "Private Sanctum", "Otiluke's Resilient Sphere", "Resilient Sphere", "Stone Shape", "Stoneskin", "Summon Construct",
  "Animate Objects", "Bigby's Hand", "Arcane Hand", "Creation", "Greater Restoration", "Skill Empowerment", "Transmute Rock", "Wall of Stone"];

async function loadSpells() {
  const [a, b, idx, sl, ci] = await Promise.all([
    fetch("data/spells-2014.json?v=92").then((r) => r.json()),
    fetch("data/spells-2024.json?v=92").then((r) => r.json()),
    fetch("data/spell-index.json?v=42").then((r) => r.json()).catch(() => []),
    fetch("data/summons.json?v=86").then((r) => r.json()).catch(() => []),
    fetch("data/creature-index.json?v=44").then((r) => r.json()).catch(() => []),
  ]);
  Grimoire.summonLib = mergeCreatureForms(sl || []); // bundled SRD creature stat library (full stats); shapechangers = one entry with forms
  Grimoire.creatureIndex = ci || [];    // non-SRD creature names -> greyed look-up stubs in the picker
  // The bundled 2014 SRD data has no Paladin tags, and neither edition tags Artificer.
  // Add exactly those base class lists. (The look-up index also tags oath/domain/patron
  // spells, e.g. Moonbeam as "Paladin" — merging it wholesale put subclass spells on
  // every class list, so only these fixed base lists are added.)
  const addTag = (arr, cls, names) => { const set = new Set(names.map((n) => n.toLowerCase())); arr.forEach((sp) => { if (set.has(sp.name.toLowerCase()) && !(sp.classes || []).includes(cls)) sp.classes = [...(sp.classes || []), cls]; }); };
  addTag(a, "Paladin", PALADIN_2014);
  addTag(a, "Artificer", ARTIFICER_SPELLS); addTag(b, "Artificer", ARTIFICER_SPELLS);
  Grimoire.spells["2014"] = a; Grimoire.spells["2024"] = b;
  Grimoire.spellIndex = idx || [];   // factual name index powering the non-SRD stubs in "All spells"
  try { Grimoire.themes = await fetch("data/themes.json?v=47").then((r) => r.json()); } catch (e) { Grimoire.themes = null; }
}

/* persist + (optionally) re-render; schedules a link push if linked */
function commit(rerender = true) { syncDerived(Store.active()); Store.touch(); if (window.LINK) LINK.schedulePush(Store.active()); if (rerender) render(); }

/* apply dark/light mode + the active character's per-class theme (tints the whole palette).
   Off a character (home/party), inline overrides are cleared so the CSS defaults apply. */
const THEME_VARS = ["--bg", "--bg-2", "--panel", "--panel-2", "--ink", "--muted", "--line", "--gold", "--accent", "--accent-2", "--accent-soft", "--accent-faint", "--on-accent"];
function applyTheme(ch) {
  const root = document.documentElement;
  const mode = localStorage.getItem("grimoire.mode") || "dark";
  root.dataset.theme = mode;
  applyScene(ch, mode); // also turns the scene OFF on home/light (ch null or light mode)
  // a character uses its class's palette by default, but ch.theme can pick any other class's world
  const themeKey = (ch && ch.theme) || (ch && ch.cls);
  const t = ch && Grimoire.themes && Grimoire.themes[themeKey] && Grimoire.themes[themeKey][mode];
  if (!t) { THEME_VARS.forEach((v) => root.style.removeProperty(v)); return; }
  const p = { ...t };
  // the Appearance accent picker (ch.accent) still overrides just the accent pair
  if (ch.accent && RULES.ACCENTS[ch.accent]) { p.accent = RULES.ACCENTS[ch.accent][0]; p.accent2 = RULES.ACCENTS[ch.accent][1]; }
  const set = (k, v) => root.style.setProperty(k, v);
  // accent2 and gold are used as TEXT on the panels — nudge them until they're readable (WCAG 4.5:1)
  // in this mode: accent pairs were picked for dark mode, so in light mode they came out pale on white
  // (measured against bg-2, the most tinted surface they sit on — e.g. the tab bar)
  if (mode === "light") p.accent = readableOn(p.accent, "#ffffff", 4.6); // white button text must read on it
  p.accent2 = readableOn(p.accent2, p.bg2, 4.6); p.gold = readableOn(p.gold, p.bg2, 4.6); p.muted = readableOn(p.muted, p.bg2, 4.6);
  set("--bg", p.bg); set("--bg-2", p.bg2); set("--panel", p.panel); set("--panel-2", p.panel2);
  set("--ink", p.ink); set("--muted", p.muted); set("--line", p.line); set("--gold", p.gold);
  set("--accent", p.accent); set("--accent-2", p.accent2);
  set("--accent-soft", p.accent + "2b"); set("--accent-faint", p.accent + "14");
  // text on accent-coloured buttons: whichever of white / dark ink reads better
  set("--on-accent", contrastRatio("#ffffff", p.accent) >= contrastRatio("#1c1430", p.accent) ? "#ffffff" : "#1c1430");
}
// WCAG contrast helpers (hex colours)
function hexRgb(h) { h = String(h || "").replace("#", ""); if (h.length === 3) h = h.split("").map((x) => x + x).join(""); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) || 0); }
function relLum(h) { return hexRgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0); }
function contrastRatio(a, b) { const x = relLum(a), y = relLum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
// darken (on a light background) or lighten (on a dark one) a colour in small steps until it reaches the target contrast
function readableOn(fg, bg, target) {
  if (!/^#?[0-9a-f]{3,6}$/i.test(String(fg || "")) || !/^#?[0-9a-f]{3,6}$/i.test(String(bg || ""))) return fg;
  const toward = relLum(bg) > 0.4 ? 0 : 255; let c = hexRgb(fg);
  const hex = (v) => "#" + v.map((x) => Math.round(x).toString(16).padStart(2, "0")).join("");
  for (let i = 0; i < 20 && contrastRatio(hex(c), bg) < target; i++) c = c.map((x) => x + (toward - x) * 0.12);
  return hex(c);
}
/* the illustrated class "world" behind the sheet — on for a character in dark mode
   (unless they switched it off); cleared on home/light so those stay clean & readable */
function applyScene(ch, mode) {
  if (!window.Scene) return;
  const on = !!ch && mode === "dark" && ch.scene !== false;
  document.body.classList.toggle("has-scene", on);
  if (on) Scene.set(ch.theme || ch.cls, mode); else Scene.stop();
}
// shrink a chosen image to a small JPEG data-URL so it doesn't bloat storage
function downscaleImage(img, max = 320) {
  const s = Math.min(1, max / Math.max(img.width, img.height));
  const w = Math.round(img.width * s), h = Math.round(img.height * s);
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  cv.getContext("2d").drawImage(img, 0, 0, w, h);
  return cv.toDataURL("image/jpeg", 0.82);
}

/* ===================================================================== */
/*  ACTIONS                                                              */
/* ===================================================================== */
const actions = {
  goHome() { ui.screen = "home"; render(); },
  goNew() { ui.screen = "new"; ui.newAb = null; render(); },
  goParty() { ui.screen = "party"; render(); },
  async forceUpdate() {
    if (!confirm("Reload a fresh copy of the app? This clears the cached app files and reloads. Your characters are KEPT.")) return;
    try {
      if ("serviceWorker" in navigator) { const regs = await navigator.serviceWorker.getRegistrations(); await Promise.all(regs.map((r) => r.unregister())); }
      if ("caches" in window) { const keys = await caches.keys(); await Promise.all(keys.map((k) => caches.delete(k))); }
    } catch {}
    location.reload();
  },
  partyAdd() { const n = ($("#party-name").value || "").trim(); if (!n) return; Party.members.push({ id: Gx.uid(), name: n, kills: 0 }); Party.save(); render(); },
  partyKill(el) { const m = Party.members.find((x) => x.id === el.dataset.id); if (m) { m.kills++; Party.save(); render(); } },
  partyUnkill(el) { const m = Party.members.find((x) => x.id === el.dataset.id); if (m && m.kills > 0) { m.kills--; Party.save(); render(); } },
  partyRemove(el) { const m = Party.members.find((x) => x.id === el.dataset.id); confirmDelete(`Remove ${m ? m.name : "this member"} from the kill count?`, () => { Party.members = Party.members.filter((x) => x.id !== el.dataset.id); Party.save(); render(); }); },
  partyReset() { if (confirm("Reset everyone's kills to 0?")) { Party.members.forEach((m) => (m.kills = 0)); Party.save(); render(); } },
  open(el) { Store.setActive(el.dataset.id); ui.screen = "sheet"; ui.tab = "stats"; ui.spellFilter.list = defaultSpellList(Store.active()); render(); },
  tab(el) { ui.tab = el.dataset.tab; render(); },

  createChar() {
    const get = (id) => $("#" + id);
    const ch = Gx.newCharacter({
      name: get("f-name").value.trim(),
      edition: get("f-ed").value,
      cls: get("f-cls").value,
      level: parseInt(get("f-lvl").value, 10) || 1,
    });
    RULES.ABILITIES.forEach((a) => (ch.abilities[a] = parseInt((get("f-" + a) || {}).value, 10) || 10)); // no boxes yet (Roll not tapped) → 10s
    ui.newAb = null;
    // sensible starting HP: max die + con at lvl1, average after
    const die = (RULES.CLASSES[ch.cls] || {}).hitDie || 8;
    const con = Calc.abilityMod(ch, "con");
    ch.combat.hpMax = die + con + (ch.level - 1) * (Math.floor(die / 2) + 1 + con);
    ch.combat.hpCur = ch.combat.hpMax;
    ch.subclass = get("f-sub").value || "";
    const race = get("f-race") ? get("f-race").value : ""; // read before render() swaps the form away
    if (race && race !== "__custom") ch.race = { name: race, ed: ch.edition }; // kept even if the race sheet is closed
    Store.add(ch);
    ui.screen = "sheet"; ui.tab = "stats"; ui.spellFilter.list = defaultSpellList(Store.active()); render();
    // a new character: the race's traits (ability bonuses pre-ticked), then the class features up to
    // this level — all pre-ticked, all optional
    if (race) actions.speciesOpen({ dataset: { pre: race, create: "1" } });
    else actions.classChecklist({ dataset: { create: "1" } });
  },
  newClsChange(el) { const sub = $("#f-sub"); if (sub) sub.innerHTML = newSubOptions(el.value, $("#f-ed").value); },
  // 2014 and 2024 have different races and subclasses — rebuild both lists, keeping a pick that still exists
  // ability-score helpers on the New character screen (see abNewHtml in views.js)
  abMode(el) {
    const st = abNewState(); st.mode = el.dataset.mode;
    if (st.mode === "point") st.vals = Object.fromEntries(RULES.ABILITIES.map((a) => [a, 8]));
    if (st.mode === "array") { st.pool = STD_ARRAY.slice(); st.slot = Object.fromEntries(RULES.ABILITIES.map((a, i) => [a, i])); }
    if (st.mode === "roll") { st.pool = null; st.slot = null; }
    if (st.mode === "type") st.vals = Object.fromEntries(RULES.ABILITIES.map((a) => [a, 10]));
    abNewRedraw();
  },
  abStep(el) { const st = abNewState(); const a = el.dataset.ab; const v = Math.max(8, Math.min(15, st.vals[a] + (+el.dataset.d))); const old = st.vals[a]; st.vals[a] = v; if (pointBuySpent(st.vals) > 27) st.vals[a] = old; abNewRedraw(); },
  abType(el) { const st = abNewState(); st.vals[el.dataset.ab] = parseInt(el.value, 10) || 10; },
  abPick(el) {
    // choosing a slot another ability holds swaps the two, so each value is used exactly once
    const st = abNewState(); const a = el.dataset.ab; const i = +el.selectedOptions[0].dataset.i;
    const other = RULES.ABILITIES.find((x) => x !== a && st.slot[x] === i);
    if (other) st.slot[other] = st.slot[a];
    st.slot[a] = i; abNewRedraw();
  },
  abRoll() {
    const st = abNewState(); const d6 = () => 1 + Math.floor(Math.random() * 6);
    st.pool = Array.from({ length: 6 }, () => { const r = [d6(), d6(), d6(), d6()].sort((x, y) => x - y); return r[1] + r[2] + r[3]; }).sort((x, y) => y - x);
    st.slot = Object.fromEntries(RULES.ABILITIES.map((a, i) => [a, i])); st.mode = "roll"; abNewRedraw();
  },
  newEdChange(el) {
    const ed = el.value, race = $("#f-race"), sub = $("#f-sub");
    if (race) { const v = race.value; race.innerHTML = newRaceOptions(ed); if ([...race.options].some((o) => o.value === v)) race.value = v; }
    if (sub) { const v = sub.value; sub.innerHTML = newSubOptions($("#f-cls").value, ed); if ([...sub.options].some((o) => o.value === v)) sub.value = v; }
  },

  override(el) {
    const ch = Store.active(); const key = el.dataset.key;
    const cur = ch.overrides[key];
    const auto = el.dataset.auto;
    modal("Override: " + el.dataset.label, `
      <p class="muted">Auto value: <b>${esc(auto)}</b>. Leave blank to use auto.</p>
      <input id="ov-in" type="number" value="${cur ?? ""}" placeholder="auto">
      <div class="modal-btns">
        <button class="btn ghost" data-act="ovClear">Use auto</button>
        <button class="btn primary" data-act="ovSave">Save</button>
      </div>`, () => $("#ov-in").focus());
    actions._ovKey = key;
  },
  ovSave() { const ch = Store.active(); const v = $("#ov-in").value; if (v === "") delete ch.overrides[actions._ovKey]; else ch.overrides[actions._ovKey] = Number(v); closeModal(); commit(); },
  ovClear() { const ch = Store.active(); delete ch.overrides[actions._ovKey]; closeModal(); commit(); },

  toggleSave(el) { const ch = Store.active(); const a = el.dataset.ab; ch.saveProf[a] = !ch.saveProf[a]; commit(); },
  cycleSkill(el) { const ch = Store.active(); const s = el.dataset.skill; ch.skillProf[s] = ((ch.skillProf[s] || 0) + 1) % 3; commit(); },

  /* features & traits */
  addFeature() { featureForm(null); },
  featureOptions(el) { const f = (Store.active().features || []).find((x) => x.id === el.dataset.id); optionsMenu(f ? f.name : "Feature", "feature", `data-id="${el.dataset.id}"`); },
  featureEdit(el) { featureForm((Store.active().features || []).find((x) => x.id === el.dataset.id)); },
  featureDel(el) { const ch = Store.active(); const hb = hpBase(ch); ch.features = (ch.features || []).filter((x) => x.id !== el.dataset.id); closeModal(); toast("Feature deleted."); hpFollow(ch, hb); commit(); },
  featBonusAdd() { const meta = featCapture(); actions._featBonuses.push({ target: "ac", value: "" }); renderFeatureForm(meta.name, meta.desc); },
  featBonusRemove(el) { const meta = featCapture(); actions._featBonuses.splice(+el.dataset.i, 1); renderFeatureForm(meta.name, meta.desc); },
  featAdvAdd() { const meta = featCapture(); actions._featAdv.push("save.all"); renderFeatureForm(meta.name, meta.desc); },
  featAdvRemove(el) { const meta = featCapture(); actions._featAdv.splice(+el.dataset.i, 1); renderFeatureForm(meta.name, meta.desc); },
  featureSave() {
    const ch = Store.active(); const name = $("#ft-name").value.trim(); if (!name) { toast("Name required."); return; }
    featCapture();
    const bonuses = actions._featBonuses
      .filter((b) => b.target && b.value !== "" && b.value != null && !isNaN(+b.value))
      .map((b) => ({ target: b.target, value: +b.value }));
    const adv = [...new Set(actions._featAdv.filter(Boolean))];
    const desc = $("#ft-desc").value.trim();
    if (!ch.features) ch.features = [];
    const ed = actions._featEditId ? ch.features.find((x) => x.id === actions._featEditId) : null;
    const hb = hpBase(ch);
    if (ed) { ed.name = name; ed.desc = desc; ed.bonuses = bonuses; ed.adv = adv; } else ch.features.push({ id: Gx.uid(), name, desc, bonuses, adv });
    actions._featEditId = null; actions._featBonuses = []; actions._featAdv = []; closeModal(); hpFollow(ch, hb); commit();
  },

  /* combat */
  hp(el) { const ch = Store.active(); const d = +el.dataset.d; const c = ch.combat; const prev = c.hpCur; let rest = -d;
    if (d < 0 && c.hpTemp > 0) { const fromTemp = Math.min(c.hpTemp, -d); c.hpTemp -= fromTemp; rest = -d - fromTemp; c.hpCur = Math.max(0, c.hpCur - rest); }
    else c.hpCur = Math.max(0, Math.min(Calc.maxHP(ch), c.hpCur + d));
    const up = hpAfter(ch, prev, d < 0 ? rest : 0);
    commit();
    if (d < 0 && up) maybeConcentration(ch, -d);
  },
  hpDamage() { amountPrompt("Take damage", "How much damage?", (n) => applyDamage(n)); },
  hpHeal() { amountPrompt("Heal", "How much healing?", (n) => applyHeal(n)); },
  hpEdit() { const ch = Store.active(); modal("Set current HP", `<input id="hp-in" type="number" value="${ch.combat.hpCur}"><div class="modal-btns"><button class="btn primary" data-act="hpSet">Set</button></div>`, () => $("#hp-in").focus()); },
  hpSet() { const ch = Store.active(); const prev = ch.combat.hpCur; const next = Math.max(0, Math.min(Calc.maxHP(ch), +$("#hp-in").value || 0)); ch.combat.hpCur = next; closeModal();
    const up = hpAfter(ch, prev, Math.max(0, prev - next)); commit(); if (next < prev && up) maybeConcentration(ch, prev - next); },
  death(el) { const ch = Store.active(); const t = el.dataset.t, i = +el.dataset.i; const cur = ch.combat.death[t]; ch.combat.death[t] = cur > i ? i : i + 1; commit(); },

  // rests act at once (no "are you sure?") — so each one can be undone, in case of a stray tap mid-fight
  restUndo() {
    const u = actions._restUndo, ch = Store.active(); actions._restUndo = null;
    if (!u || !ch || ch.id !== u.id) { closeModal(); toast("Nothing to undo."); return; }
    closeModal(); const old = JSON.parse(u.json); for (const k of Object.keys(ch)) delete ch[k]; Object.assign(ch, old);
    commit(); if (window.LINK) LINK.schedulePush(ch); $("#toast") && ($("#toast").className = ""); toast(`${u.kind} undone.`);
  },
  shortRest() { const ch = Store.active(); actions._restUndo = { id: ch.id, json: JSON.stringify(ch), kind: "Short rest" }; ch.combat.reactionUsed = false; ch.combat.shieldSpell = false; const p = Calc.pactMagic(ch); if (p) ch.spells.pact.used = 0; (ch.resources || []).forEach((r) => { if (r.resetOn === "short") r.used = 0; else if (r.regain) r.used = Math.max(0, r.used - r.regain); }); commit(); toast(`Short rest — ${p ? "pact slots & " : ""}short-rest trackers restored. Spend hit dice to heal. <button class="toast-btn" data-act="restUndo">Undo</button>`, 6000); },
  spendHitDie() {
    const ch = Store.active(); const c = ch.combat;
    const left = hitDiceLeft(ch);
    const dice = Object.keys(left).map(Number).sort((a, b) => b - a);
    if (!dice.some((d) => left[d] > 0)) { toast("No hit dice left."); return; }
    if (dice.length === 1) return spendHitDieManual(dice[0]);
    modal("Spend which hit die?", `<div class="modal-btns">${dice.map((d) => `<button class="btn" data-act="hitDiePick" data-die="${d}" ${left[d] > 0 ? "" : "disabled"}>d${d} · ${left[d]} left</button>`).join("")}</div>`);
  },
  hitDiePick(el) { closeModal(); spendHitDieManual(+el.dataset.die); },
  longRest() {
    const ch = Store.active(); const c = ch.combat;
    actions._restUndo = { id: ch.id, json: JSON.stringify(ch), kind: "Long rest" };
    const before = {
      hpCur: c.hpCur, hpMax: Calc.maxHP(ch),
      death: { ...c.death },
      hitDiceUsed: c.hitDiceUsed,
      slotsUsed: Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => [i, ch.spells.slots[i].used])),
      pactUsed: ch.spells.pact.used,
      resourcesUsed: (ch.resources || []).map((r) => ({ name: r.name, used: r.used })),
      concentratingOn: ch.spells.concentratingOn,
    };

    // exhaustion drops a level first (2014 HP max is halved at level 4+, so it changes max HP)
    const exh = (ch.conditions || []).find((x) => x.name === "Exhaustion"); const exhBefore = exh ? (+exh.level || 1) : 0;
    if (exh) { if (exhBefore <= 1) ch.conditions = ch.conditions.filter((x) => x !== exh); else exh.level = exhBefore - 1; }
    ch.conditions = (ch.conditions || []).filter((x) => !(x.name === "Unconscious" && x.auto));
    const wasRaging = c.raging; c.raging = false;
    c.hpCur = Calc.maxHP(ch); c.hpTemp = 0; c.death = { succ: 0, fail: 0 }; c.reactionUsed = false; c.shieldSpell = false;
    // 2014: regain up to half your hit dice (min 1). 2024: regain all of them.
    const diceRestore = ch.edition === "2024" ? Calc.totalLevel(ch) : Math.max(1, Math.floor(Calc.totalLevel(ch) / 2));
    const diceRestored = Math.min(before.hitDiceUsed, diceRestore);
    restoreHitDice(ch, diceRestore);
    for (let i = 1; i <= 9; i++) ch.spells.slots[i].used = 0;
    ch.spells.pact.used = 0;
    (ch.resources || []).forEach((r) => (r.used = 0));
    ch.spells.concentratingOn = null;
    // 2024 Human (Resourceful): Heroic Inspiration every long rest
    const resourceful = ch.edition === "2024" && /^human\b/i.test((ch.race && ch.race.name) || "") && !c.inspiration;
    if (resourceful) c.inspiration = true;
    commit(); if (window.LINK) LINK.schedulePush(ch);

    const lines = [];
    const hpGain = before.hpMax - before.hpCur;
    lines.push(hpGain > 0 ? `<b>+${hpGain} HP</b> — ${before.hpCur} → ${before.hpMax}.` : `HP was already full (${before.hpMax}).`);
    if (before.death.succ || before.death.fail) lines.push(`<b>Death saves cleared</b> (${before.death.succ} success, ${before.death.fail} fail).`);
    if (diceRestored > 0) lines.push(`<b>${diceRestored} hit ${diceRestored === 1 ? "die" : "dice"}</b> restored.`);
    const slotsRestored = [];
    for (let i = 1; i <= 9; i++) if (before.slotsUsed[i] > 0) slotsRestored.push(`${before.slotsUsed[i]}× level-${i}`);
    if (slotsRestored.length) lines.push(`<b>Spell slots restored:</b> ${slotsRestored.join(", ")}.`);
    if (before.pactUsed > 0) lines.push(`<b>Pact magic slots restored:</b> ${before.pactUsed}.`);
    const resRestored = before.resourcesUsed.filter((r) => r.used > 0);
    if (resRestored.length) lines.push(`<b>Resources restored:</b> ${resRestored.map((r) => esc(r.name)).join(", ")}.`);
    if (before.concentratingOn) { const sp = findSpell(ch, before.concentratingOn); lines.push(`Concentration on <b>${esc(sp ? sp.name : "a spell")}</b> ended.`); }
    if (exhBefore) lines.push(exhBefore > 1 ? `<b>Exhaustion</b> ${exhBefore} → ${exhBefore - 1}.` : `<b>Exhaustion</b> gone.`);
    if (wasRaging) lines.push(`Rage ended.`);
    if (resourceful) lines.push(`<b>Heroic Inspiration</b> gained (Resourceful).`);

    modal("Long rest", `
      <p>Eight hours pass. ${ch.name ? esc(ch.name) : "Your character"} wakes rested.</p>
      <ul class="lvl-sum">${lines.map((l) => `<li>${l}</li>`).join("")}</ul>
      <div class="modal-btns"><button class="btn ghost" data-act="restUndo">Undo rest</button><button class="btn primary" data-act="closeModal">Done</button></div>`,
      () => render());
  },

  rageEnd() { const ch = Store.active(); ch.combat.raging = false; closeModal(); commit(); toast("Rage ended."); },
  rageInfo() {
    const ch = Store.active(); const n = rageDamage(ch);
    modal("Raging", `<ul class="lvl-sum">
      <li><b>${sign(n)} damage</b> on weapon attacks that use Strength${ch.edition === "2024" ? " (or unarmed strikes)" : " (melee)"}.</li>
      <li><b>Resistance</b> to bludgeoning, piercing and slashing damage — halve it before you tap Take damage.</li>
      <li><b>Advantage</b> on Strength checks and Strength saving throws.</li>
      <li>You can't cast spells or concentrate on them.</li>
      <li>${ch.edition === "2024" ? "Lasts until the end of your next turn; keep it going by attacking, forcing a save, or a bonus action. Up to 10 minutes." : "Lasts 1 minute. It ends early if your turn ends without you attacking or taking damage since your last turn, or if you're knocked out."}</li>
    </ul><div class="modal-btns"><button class="btn danger" data-act="rageEnd">End rage</button><button class="btn primary" data-act="closeModal">OK</button></div>`);
  },
  exhaustion(el) {
    const ch = Store.active(); const c = (ch.conditions || []).find((x) => x.name === "Exhaustion"); if (!c) return;
    const lv = Math.max(0, Math.min(6, (+c.level || 1) + (+el.dataset.d)));
    if (!lv) ch.conditions = ch.conditions.filter((x) => x !== c); else c.level = lv;
    commit(); if (lv >= 6) toast("Exhaustion 6 — your character dies.", 5000);
  },

  /* conditions */
  addCond() {
    const opts = RULES.CONDITIONS.map((c) => `<option>${c}</option>`).join("");
    modal("Add condition", `
      <label class="fld"><span>Condition</span><select id="cond-name">${opts}</select></label>
      <p id="cond-desc" class="muted small"></p>
      <label class="fld"><span>Duration (rounds, optional)</span><input id="cond-rounds" type="number" min="1" placeholder="∞"></label>
      <div class="modal-btns"><button class="btn primary" data-act="condAdd">Add</button></div>`, (wrap) => {
        const sel = wrap.querySelector("#cond-name"), desc = wrap.querySelector("#cond-desc");
        const upd = () => (desc.textContent = RULES.conditionInfo(sel.value, Store.active().edition));
        sel.addEventListener("change", upd); upd();
      });
  },
  condInfo(el) { const name = el.dataset.name; const ch = Store.active(); modal(name, `<p>${esc(RULES.conditionInfo(name, ch && ch.edition) || "No description.")}</p>`); },
  condAdd() {
    const ch = Store.active(); const r = $("#cond-rounds").value; const name = $("#cond-name").value;
    const ex = name === "Exhaustion" && ch.conditions.find((x) => x.name === "Exhaustion");
    if (ex) { ex.level = Math.min(6, (+ex.level || 1) + 1); toast(`Exhaustion is now level ${ex.level}.`); }
    else ch.conditions.push({ name, rounds: r ? +r : null, ...(name === "Exhaustion" ? { level: 1 } : {}) });
    closeModal(); commit();
  },
  condTick(el) { const ch = Store.active(); const i = +el.dataset.i; const c = ch.conditions[i]; if (c.rounds != null) { c.rounds -= 1; if (c.rounds <= 0) ch.conditions.splice(i, 1); } commit(); },
  condRemove(el) { const ch = Store.active(); ch.conditions.splice(+el.dataset.i, 1); commit(); },

  /* resources */
  addRes() { resForm(null); },
  resEdit(el) { const ch = Store.active(); resForm(ch.resources.find((x) => x.id === el.dataset.id)); },
  resSave() {
    const ch = Store.active(); const name = $("#res-name").value.trim(); if (!name) { toast("Name required."); return; }
    const rk = $("#res-reset").value;
    const fields = { name, max: Math.max(1, +$("#res-max").value || 1), resetOn: rk === "short" ? "short" : "long", regain: rk === "long1" ? 1 : 0, note: $("#res-note").value.trim() };
    const kind = $("#res-kind").value, add = +$("#res-add").value || 0;
    fields.rule = kind === "level" ? { kind, mult: +$("#res-mult").value || 0, cls: $("#res-cls").value, add }
      : kind === "prof" ? { kind, mult: +$("#res-pmult").value || 1, add }
      : kind === "mod" ? { kind, ab: $("#res-ab").value, add } : null;
    if (fields.rule) fields.max = ruleMax(ch, fields.rule);
    const editing = actions._resEditId ? ch.resources.find((x) => x.id === actions._resEditId) : null;
    if (editing) { Object.assign(editing, fields); editing.used = Math.min(editing.used, editing.max); }
    else ch.resources.push({ id: Gx.uid(), used: 0, ...fields });
    actions._resEditId = null; closeModal(); commit();
  },
  resUse(el) {
    const ch = Store.active(); const r = ch.resources.find((x) => x.id === el.dataset.id); if (!r) return;
    if (isRage(r)) { if (r.used < r.max) { r.used++; startRage(ch); } else toast("No rages left — a long rest brings them back."); commit(); return; }
    if (!isPool(r)) { if (r.used < r.max) r.used++; commit(); return; }
    amountPrompt(`Use ${r.name}`, `How many? (${r.max - r.used} left)`, (n) => {
      const take = Math.min(n, r.max - r.used); if (take <= 0) return;
      r.used += take; commit(); toast(`${esc(r.name)}: used ${take} — ${r.max - r.used} left.`);
    });
  },
  resRestore(el) {
    const ch = Store.active(); const r = ch.resources.find((x) => x.id === el.dataset.id); if (!r) return;
    if (!isPool(r)) { if (r.used > 0) r.used--; commit(); return; }
    amountPrompt(`Restore ${r.name}`, `How many back? (${r.used} spent)`, (n) => { r.used = Math.max(0, r.used - n); commit(); });
  },
  resOptions(el) { const r = Store.active().resources.find((x) => x.id === el.dataset.id); optionsMenu(r ? r.name : "Resource", "res", `data-id="${el.dataset.id}"`); },
  resDel(el) { const ch = Store.active(); ch.resources = ch.resources.filter((x) => x.id !== el.dataset.id); closeModal(); commit(); toast("Tracker deleted."); },

  /* spells */
  spellList(el) { ui.spellFilter.list = el.dataset.list; render(); },
  spellSearch(el) { ui.spellFilter.q = el.value; const rows = $(".spell-rows"); if (rows) rows.innerHTML = spellListRowsHtml(Store.active()); },
  spellLevel(el) { ui.spellFilter.level = el.value; render(); },
  fav(el) { toggleList("favorites", el.dataset.id); },
  prep(el) { toggleList("prepared", el.dataset.id); },
  know(el) { toggleList("known", el.dataset.id); },
  slot(el) { const ch = Store.active(); const lvl = +el.dataset.lvl, k = +el.dataset.k; const s = ch.spells.slots[lvl]; s.used = (k < s.used) ? k : k + 1; commit(); },
  toggleEditSlots() { ui.editSlots = !ui.editSlots; render(); },
  slotInc(el) { const ch = Store.active(); const i = +el.dataset.lvl; ch.overrides["slotMax." + i] = Math.min(20, Calc.spellSlots(ch)[i].max + 1); commit(); },
  slotDec(el) { const ch = Store.active(); const i = +el.dataset.lvl; ch.overrides["slotMax." + i] = Math.max(0, Calc.spellSlots(ch)[i].max - 1); commit(); },
  slotReset(el) { const ch = Store.active(); delete ch.overrides["slotMax." + el.dataset.lvl]; commit(); },
  pactSlot(el) { const ch = Store.active(); const k = +el.dataset.k; ch.spells.pact.used = (k < ch.spells.pact.used) ? k : k + 1; commit(); },

  spellDetail(el) { const id = el.dataset.id; if (id.startsWith("idx-")) return openStub(id); openSpell(Store.active(), id); },

  addCustom() { customForm(null); },
  customEdit(el) { const s = findSpell(Store.active(), el.dataset.id); if (s && s.custom) customForm(s); },
  customDelete(el) {
    const id = el.dataset.id, ch = Store.active(), s = findSpell(ch, id);
    confirmDelete(`Delete “${s ? s.name : "this spell"}”? It’s removed from your spellbook.`, () => {
      ch.customSpells = (ch.customSpells || []).filter((x) => x.id !== id);
      ["known", "prepared", "favorites"].forEach((k) => { ch.spells[k] = (ch.spells[k] || []).filter((x) => x !== id); });
      closeModal(); commit(); toast("Spell deleted.");
    });
  },
  pasteSpellFill() {
    const cur = csCapture();
    openSpellPaste((parsed) => {
      if (!parsed) { toast("Couldn’t read a spell — include the level/school line, e.g. “3rd-level Evocation”."); csRender(cur); return; }
      const desc = (parsed.desc || "") + (parsed.higher_level ? `\n\nAt higher levels. ${parsed.higher_level}` : "");
      csRender({
        name: parsed.name || cur.name, level: parsed.level, school: parsed.school,
        casting_time: parsed.casting_time, range: parsed.range, duration: parsed.duration,
        comp: compStr(parsed.components), concentration: parsed.concentration,
        desc: desc.trim(), sourceNote: cur.sourceNote || "Pasted",
      });
    });
  },
  spellPasteDo() {
    const t = $("#sp-paste") ? $("#sp-paste").value : "", ch = Store.active();
    const parsed = parseSpellsText(t, ch.edition, ch.cls)[0] || null;
    const cb = actions._spellPasteCb; actions._spellPasteCb = null;
    if (cb) cb(parsed);
  },
  customSave() {
    const ch = Store.active(); const v = csCapture(); const name = (v.name || "").trim(); if (!name) { toast("Name required."); return; }
    const comp = (v.comp || "").toUpperCase();
    const data = {
      name, level: +v.level || 0, school: (v.school || "").trim(),
      casting_time: (v.casting_time || "").trim(), range: (v.range || "").trim(), duration: (v.duration || "").trim(),
      components: { v: comp.includes("V"), s: comp.includes("S"), m: comp.includes("M") },
      concentration: !!v.concentration, desc: (v.desc || "").trim(), sourceNote: (v.sourceNote || "").trim(),
    };
    if (actions._csEditId) {
      const sp = (ch.customSpells || []).find((x) => x.id === actions._csEditId);
      if (sp) Object.assign(sp, data);  // keep id/known/prepared + fields the form doesn't touch
      actions._csEditId = null; closeModal(); commit(); toast("Spell updated.");
    } else {
      const sp = { id: "hb-" + Gx.uid(), ...data, material: "", classes: [ch.cls], ritual: false, save: null, attack: false, higher_level: "", edition: ch.edition, custom: true, source: "Homebrew" };
      ch.customSpells.push(sp); ch.spells.known.push(sp.id); closeModal(); commit(); toast("Spell added & marked known.");
    }
  },

  /* Paste-and-parse: YOU copy spell text from a source you own (book/PDF/your D&D
     Beyond page) and paste it; we parse it into local spells. Nothing is fetched or
     published — it only lives on this device, same as hand-add. */
  pasteSpells() {
    modal("Paste spells", `
      <p class="muted small">Copy a spell’s text from a source you own — e.g. its page on the <b>D&amp;D 5e Wikidot</b> (the “Look it up” link) — and paste below. Include the “<i>3rd-level Evocation</i>” / “<i>Evocation cantrip</i>” line so each spell is recognised; the Wikidot “Spell Lists” line sets which classes can cast it. Saved only on this phone — never uploaded.</p>
      <label class="fld"><span>Pasted text</span><textarea id="ps-text" rows="10" placeholder="Fireball\n3rd-level Evocation\nCasting Time: 1 action\nRange: 150 feet\nComponents: V, S, M (a tiny ball of bat guano and sulfur)\nDuration: Instantaneous\nA bright streak flashes from your pointing finger…\nAt Higher Levels. When you cast this spell using a slot of 4th level or higher…"></textarea></label>
      <div class="modal-btns"><button class="btn" data-act="closeModal">Cancel</button><button class="btn primary" data-act="pasteImport">Import</button></div>`,
      () => $("#ps-text").focus());
  },
  pasteImport() {
    const ch = Store.active();
    const text = $("#ps-text").value;
    const parsed = parseSpellsText(text, ch.edition, ch.cls);
    if (!parsed.length) { toast("Couldn't find a spell. Include the level/school line, e.g. “3rd-level Evocation”."); return; }
    const existing = new Set((ch.customSpells || []).map((s) => s.name.toLowerCase()));
    let added = 0, skipped = 0;
    for (const sp of parsed) {
      if (existing.has(sp.name.toLowerCase())) { skipped++; continue; }
      ch.customSpells.push(sp); ch.spells.known.push(sp.id); existing.add(sp.name.toLowerCase()); added++;
    }
    closeModal(); commit();
    toast(`Imported ${added} spell${added === 1 ? "" : "s"}${skipped ? ` (${skipped} already added)` : ""}, marked known.`);
  },
  // generic "paste a feat / magic item" → fill the open form's name + description.
  // kind = "feature" | "item"; reopens the matching form with parsed values.
  pasteFeat() { const cur = featCapture(); openPasteEntry("feat", (p) => renderFeatureForm(p.name || cur.name, joinDesc(cur.desc, p.body))); },
  pasteItem() { const cur = itemCapture(); openPasteEntry("magic item", (p) => renderItemForm({ name: p.name || cur.name, qty: cur.qty, equipped: cur.equipped, notes: joinDesc(cur.notes, p.body) })); },
  pasteEntryDo() { const t = $("#pe-text") ? $("#pe-text").value : ""; const cb = actions._pasteEntryCb; actions._pasteEntryCb = null; if (cb) cb(parseEntryText(t)); },

  /* gear */
  addItem() { itemForm(null, "inventory"); },
  addBagItem() { itemForm(null, "bag"); },
  itemOptions(el) {
    const list = el.dataset.list || "inventory"; const id = el.dataset.id;
    const it = (Store.active()[list] || []).find((x) => x.id === id);
    const other = list === "inventory" ? "Bag of Holding" : "carried";
    const da = `data-id="${id}" data-list="${list}"`;
    modal(it ? it.name : "Item", `<div class="menu-list">
      <button class="btn ghost" data-act="itemEdit" ${da}>Edit</button>
      <button class="btn ghost" data-act="itemMove" ${da}>Move to ${other}</button>
      <button class="btn danger" data-act="itemDel" ${da}>Delete</button>
    </div>`);
  },
  itemEdit(el) { const list = el.dataset.list || "inventory"; itemForm((Store.active()[list] || []).find((x) => x.id === el.dataset.id), list); },
  itemMove(el) {
    const ch = Store.active(); const from = el.dataset.list || "inventory"; const to = from === "inventory" ? "bag" : "inventory";
    const i = (ch[from] || []).findIndex((x) => x.id === el.dataset.id); if (i < 0) return;
    const [it] = ch[from].splice(i, 1); if (to === "bag") it.equipped = false;
    (ch[to] = ch[to] || []).push(it); closeModal(); commit(); toast(`Moved to ${to === "bag" ? "Bag of Holding" : "carried"}.`);
  },
  itemBonusAdd() { const m = itemCapture(); actions._itemBonuses.push({ target: "ac", value: "" }); renderItemForm(m); },
  itemBonusRemove(el) { const m = itemCapture(); actions._itemBonuses.splice(+el.dataset.i, 1); renderItemForm(m); },
  itemAdvAdd() { const m = itemCapture(); actions._itemAdv.push("save.all"); renderItemForm(m); },
  itemAdvRemove(el) { const m = itemCapture(); actions._itemAdv.splice(+el.dataset.i, 1); renderItemForm(m); },
  itemSave() {
    const ch = Store.active(); const cap = itemCapture(); const name = (cap.name || "").trim(); if (!name) { toast("Name required."); return; }
    const list = actions._itemList || "inventory";
    const bonuses = actions._itemBonuses
      .filter((b) => b.target && b.value !== "" && b.value != null && !isNaN(+b.value))
      .map((b) => ({ target: b.target, value: +b.value }));
    const adv = [...new Set(actions._itemAdv.filter(Boolean))];
    const notes = (cap.notes || "").trim();
    const data = { name, qty: +cap.qty || 1, equipped: !!cap.equipped, notes, bonuses, adv, attune: !!cap.attune };
    if (!data.attune) data.attuned = false;
    if (!ch[list]) ch[list] = [];
    const ed = actions._itemEditId ? ch[list].find((x) => x.id === actions._itemEditId) : null;
    if (ed) Object.assign(ed, data); else ch[list].push({ id: Gx.uid(), acBonus: 0, ...data });
    actions._itemEditId = null; actions._itemBonuses = []; actions._itemAdv = []; actions._itemList = null; closeModal(); commit();
  },
  attuneToggle(el) {
    const ch = Store.active(); const it = (ch.inventory || []).find((x) => x.id === el.dataset.id); if (!it) return;
    if (!it.attuned) {
      const n = (ch.inventory || []).filter((x) => x.attuned).length, max = attuneMax(ch);
      if (n >= max) { toast(`You're already attuned to ${n} items (max ${max}). End attunement to one first.`, 5000); return; }
      it.attuned = true; commit(); toast(`Attuned to ${esc(it.name)}.${it.equipped ? "" : " Equip it too for its bonuses."}`);
    } else { it.attuned = false; commit(); toast(`Attunement to ${esc(it.name)} ended.`); }
  },
  equip(el) { const ch = Store.active(); const list = el.dataset.list || "inventory"; const it = (ch[list] || []).find((x) => x.id === el.dataset.id); if (it) { it.equipped = !it.equipped; commit(); } },
  itemDel(el) { const ch = Store.active(); const list = el.dataset.list || "inventory"; ch[list] = (ch[list] || []).filter((x) => x.id !== el.dataset.id); closeModal(); commit(); toast("Item deleted."); },

  /* weapons & attacks */
  addWeapon() { weaponForm(null); },
  weaponOpen(el) {
    const ch = Store.active(); const i = +el.dataset.i; const w = ch.weapons[i];
    const wAtkBon = Calc.featBonus(ch, "weaponAttack");
    const atk = (w.atk !== "" && w.atk != null) ? +w.atk + wAtkBon : null;
    const wDmgBon = atk != null ? Calc.featBonus(ch, "weaponDamage") : 0; // no to-hit = extra damage row, not a weapon attack
    modal(w.name, `
      <p class="muted small">${w.damage ? esc(w.damage) + (wDmgBon ? " " + sign(wDmgBon) : "") + (w.damageType ? " " + esc(w.damageType) : "") + " damage" : "no damage set"}${w.notes ? " · " + esc(w.notes) : ""}${(wAtkBon || wDmgBon) ? ` <span class="feat-incl">(incl. features)</span>` : ""}</p>
      <div class="cast-box">
        <div class="cast-info">
          ${atk != null ? `<span class="cast-pill">Attack ${sign(atk)}</span>` : '<span class="muted small">no to-hit set</span>'}
          ${w.damage ? `<span class="cast-pill">Damage ${esc(w.damage)}${wDmgBon ? " " + sign(wDmgBon) : ""}${w.damageType ? " " + esc(w.damageType) : ""}</span>` : ""}
        </div>
        <div class="wpn-opts-row"><button class="opt-btn" data-act="weaponOptions" data-i="${i}">⋯ Edit / Delete</button></div>
      </div>`);
  },
  weaponOptions(el) { const w = Store.active().weapons[+el.dataset.i]; optionsMenu(w ? w.name : "Weapon", "weapon", `data-i="${el.dataset.i}"`); },
  weaponEdit(el) { weaponForm(Store.active().weapons[+el.dataset.i], +el.dataset.i); },
  weaponDel(el) { const ch = Store.active(); ch.weapons.splice(+el.dataset.i, 1); closeModal(); commit(); toast("Weapon deleted."); },
  weaponSave() {
    const ch = Store.active(); const name = $("#wp-name").value.trim(); if (!name) { toast("Name required."); return; }
    const ammoV = $("#wp-ammo") ? $("#wp-ammo").value.trim() : "";
    const data = { name, damageType: $("#wp-type").value.trim(), notes: $("#wp-notes").value.trim(), ammo: ammoV === "" ? null : Math.max(0, parseInt(ammoV, 10) || 0), ammoName: $("#wp-ammoname") ? $("#wp-ammoname").value.trim() : "" };
    if (data.ammo == null) data.ammoSpent = 0;
    if (actions._wpnMode === "auto") { data.auto = wpnAutoRead(); const n = weaponNumbers(ch, data.auto); data.atk = n.atk; data.damage = n.damage; }
    else { data.auto = null; data.atk = $("#wp-atk").value.trim(); data.damage = $("#wp-dmg").value.trim(); }
    if (actions._wpnEditIdx != null && ch.weapons[actions._wpnEditIdx]) Object.assign(ch.weapons[actions._wpnEditIdx], data);
    else { if (!ch.weapons) ch.weapons = []; ch.weapons.push({ id: Gx.uid(), ...data }); }
    actions._wpnEditIdx = null; closeModal(); commit();
  },

  /* armor picker: fills the base AC + Dex rule; the fields below stay editable for magic/homebrew armor */
  armorPick(el) {
    const ch = Store.active(); const c = ch.combat; const v = el.value;
    if (v === "custom") { if (c.armorBaseAC == null) c.armorBaseAC = 10; c.armorName = "custom"; }
    else if (!v) { c.armorBaseAC = null; c.armorDexMode = "none"; c.armorName = ""; }
    else { const a = RULES.ARMOR.find((x) => x.n === v); if (a) { c.armorBaseAC = a.ac; c.armorDexMode = a.dex; c.armorName = a.n; } }
    commit(); toast(`AC is now ${Calc.armorClass(ch)}.`);
  },

  /* potions: drink one from the carried inventory */
  drinkItem(el) {
    const ch = Store.active(); const it = (ch.inventory || []).find((x) => x.id === el.dataset.id); if (!it) return;
    const dice = healPotionDice(it.name);
    if (dice) amountPrompt(`Drink ${it.name}`, `Roll ${dice} and enter the total`, (n) => { if (n <= 0) { toast("Type the total you rolled — the potion wasn't used."); return; } consumeItem(ch, it); commit(); applyHeal(n); });
    else modal(`Drink ${it.name}?`, `<p>One will be used up${it.notes ? ` — ${esc(it.notes)}` : ""}.</p><div class="modal-btns"><button class="btn" data-act="closeModal">Cancel</button><button class="btn primary" data-act="drinkConfirm" data-id="${it.id}">Drink</button></div>`);
  },
  drinkConfirm(el) { const ch = Store.active(); const it = (ch.inventory || []).find((x) => x.id === el.dataset.id); closeModal(); if (!it) return; consumeItem(ch, it); commit(); toast(`Drank ${esc(it.name)}.`); },

  /* concentration */
  dropConc() { const ch = Store.active(); ch.spells.concentratingOn = null; commit(); },

  /* char menu */
  charMenu() {
    const ch = Store.active();
    const killsOn = killsShown();
    modal(ch.name, `
      <div class="menu-group">
        <h4 class="menu-h">Build</h4>
        <button class="btn ghost" data-act="levelUp">Level up</button>
        <button class="btn ghost" data-act="manageClasses">Classes &amp; levels</button>
        <button class="btn ghost" data-act="speciesOpen">Race / species${ch.race && ch.race.name ? ` — ${esc(ch.race.name)}` : ""}</button>
        <button class="btn ghost" data-act="classChecklist">Class features &amp; trackers</button>
        <button class="btn ghost" data-act="renameChar">Rename</button>
      </div>
      <div class="menu-group">
        <h4 class="menu-h">Look</h4>
        <button class="btn ghost" data-act="charPhoto">Character photo</button>
        <button class="btn ghost" data-act="appearance">Appearance &amp; world</button>
      </div>
      <div class="menu-group">
        <h4 class="menu-h">At the table</h4>
        <button class="btn ghost" data-act="partyOpen">${ch.party ? "Your party — live HP &amp; items" : "Join your DM's campaign"}</button>
        ${SHEET_LINKING ? `<button class="btn ghost" data-act="linkOpen">${ch.link ? "Linked — manage sharing" : "Link with another player"}</button>` : ""}
        <button class="btn ghost" data-act="toggleKills">Kill count on Notes tab: ${killsOn ? "on" : "off"}</button>
      </div>
      <div class="menu-group">
        <h4 class="menu-h">Backup</h4>
        <button class="btn ghost" data-act="printSheet">Print / save as PDF</button>
        <button class="btn ghost" data-act="exportChar">Export character (backup / share)</button>
        <button class="btn danger" data-act="deleteChar">Delete character</button>
      </div>`);
  },
  toggleKills() { localStorage.setItem("grimoire.killcount", killsShown() ? "off" : "on"); render(); actions.charMenu(); },
  async exportChar() {
    const ch = Store.active();
    const out = JSON.parse(JSON.stringify(ch));
    try { out._media = window.Media ? await Media.forChar(ch.id) : []; } catch (e) { out._media = []; }
    Gx.exportCharacter(out); closeModal();
    toast(`Exported${out._media && out._media.length ? ` with ${out._media.length} session picture${out._media.length === 1 ? "" : "s"}` : ""}. Keep it as a backup or send it to share.`);
  },
  renameChar() { const ch = Store.active(); modal("Rename", `<input id="rn" value="${esc(ch.name)}"><div class="modal-btns"><button class="btn primary" data-act="renameSave">Save</button></div>`, () => $("#rn").focus()); },
  renameSave() { const ch = Store.active(); ch.name = $("#rn").value.trim() || ch.name; closeModal(); commit(); },
  manageClasses() {
    const ch = Store.active();
    const list = Calc.classList(ch);
    const taken = list.map((c) => c.cls);
    const rows = list.map((c, i) => `
      <div class="cls-row">
        <span class="cls-name">${esc(c.cls)}${i === 0 ? ' <em>primary</em>' : ""}</span>
        <input type="number" min="1" max="20" value="${c.level}" data-act="clsLevel" data-i="${i}" class="cls-lvl">
        ${i > 0 ? `<button class="del" data-act="clsRemove" data-i="${i}">✕</button>` : '<span class="del-spacer"></span>'}
      </div>`).join("");
    const avail = Object.keys(RULES.CLASSES).filter((c) => !taken.includes(c));
    const subOpts = [];
    list.forEach((c) => { const m = RULES.subclassesFor(ch.edition, c.cls); Object.keys(m).forEach((sc) => subOpts.push({ name: sc, spells: !!m[sc] })); });
    // a subclass picked earlier (other edition, or typed) stays selectable
    if (ch.subclass && !subOpts.some((s) => s.name === ch.subclass)) subOpts.push({ name: ch.subclass, spells: list.some((c) => !!RULES.subclassTable(ch.edition, c.cls, ch.subclass)) });
    modal("Classes & levels", `
      <p class="muted small">Total level ${Calc.totalLevel(ch)}. Proficiency bonus & spell slots combine across classes; saving-throw proficiencies come from your <b>first</b> class only. Set HP yourself on the Combat tab after changing classes.</p>
      <div class="cls-list">${rows}</div>
      ${subOpts.length ? `<h3 class="sec">Subclass</h3>
      <select id="mc-sub" data-act="subSelect">
        <option value="">— none —</option>
        ${subOpts.map((sc) => `<option value="${esc(sc.name)}" ${ch.subclass === sc.name ? "selected" : ""}>${esc(sc.name)}${sc.spells ? " ✦" : ""}</option>`).join("")}
      </select>
      <p class="muted small">✦ = spells auto-fill (SRD subclasses). For any other subclass the name is recorded — add its spells from the spellbook's “All” tab.</p>` : ""}
      ${avail.length ? `<h3 class="sec">Add a class</h3>` : ""}
      ${avail.length ? `
      <div class="cls-add">
        <select id="mc-cls">${avail.map((c) => `<option>${c}</option>`).join("")}</select>
        <input id="mc-lvl" type="number" min="1" max="20" value="1">
        <button class="btn" data-act="clsAdd">Add</button>
      </div>` : ""}`);
  },
  clsAdd() { const ch = Store.active(); const cls = $("#mc-cls").value; const lvl = Math.max(1, Math.min(20, +$("#mc-lvl").value || 1)); if (!cls) return; if (!ch.multiclass) ch.multiclass = []; ch.multiclass.push({ cls, level: lvl }); commit(); if (window.LINK) LINK.schedulePush(ch); actions.manageClasses(); },
  clsRemove(el) { const ch = Store.active(); ch.multiclass.splice(+el.dataset.i - 1, 1); commit(); if (window.LINK) LINK.schedulePush(ch); actions.manageClasses(); },

  /* ---- Level-up helper: pick a class, choose HP, apply, then show what changed ---- */
  levelUp() {
    const ch = Store.active();
    const list = Calc.classList(ch);
    const opts = list.map((c, i) => {
      const die = (RULES.CLASSES[c.cls] || {}).hitDie || 8;
      return `<option value="${i}">${esc(c.cls)} ${c.level} → ${c.level + 1} (d${die})</option>`;
    }).join("");
    const con = Calc.abilityMod(ch, "con");
    modal("Level up", `
      <p class="muted small">Total level ${Calc.totalLevel(ch)}. Choose which class gains a level.</p>
      <label class="fld"><span>Class</span><select id="lvl-cls">${opts}</select></label>
      <label class="fld"><span>HP rolled on the hit die</span><input id="lvl-hp-roll" type="number" min="1" inputmode="numeric" placeholder="leave blank for average"></label>
      <p class="muted small">Roll your class's hit die and enter it (blank = average). CON ${sign(con)} is added, min 1 HP.</p>
      <div class="modal-btns"><button class="btn" data-act="closeModal">Cancel</button><button class="btn primary" data-act="levelApply">Level up</button></div>`);
  },
  async levelApply() {
    const ch = Store.active();
    const idx = +$("#lvl-cls").value || 0;
    const hpInput = $("#lvl-hp-roll").value;
    const list = Calc.classList(ch);
    const target = list[idx];
    if (!target) { closeModal(); return; }
    if (target.level >= 20) { toast("That class is already level 20."); return; }

    // snapshot BEFORE so we can show the diff (and undo the whole level-up)
    const before = { prof: Calc.prof(ch), slots: Calc.spellSlots(ch), pact: Calc.pactMagic(ch), lim: Calc.spellLimits(ch, target.cls, target.level) };
    const prevClsLevel = target.level;
    actions._lvlUndo = { id: ch.id, json: JSON.stringify(ch) };
    const hb = hpBase(ch);

    // apply the level to the right place (primary class or a multiclass entry)
    if (idx === 0) ch.level += 1;
    else { const m = (ch.multiclass || [])[idx - 1]; if (m) m.level += 1; }
    const newClsLevel = idx === 0 ? ch.level : ch.multiclass[idx - 1].level;

    // hit points
    const die = (RULES.CLASSES[target.cls] || {}).hitDie || 8;
    const con = Calc.abilityMod(ch, "con");
    const manual = hpInput !== "" && +hpInput > 0;
    const rolled = manual ? +hpInput : Math.floor(die / 2) + 1;
    const gain = Math.max(1, rolled + con);
    ch.combat.hpMax = (ch.combat.hpMax || 0) + gain;
    ch.combat.hpCur = Math.min(Calc.maxHP(ch), (ch.combat.hpCur || 0) + gain);
    const traitHp = hpFollow(ch, hb, true); // +1 for Dwarven Toughness / Draconic Resilience

    commit(); if (window.LINK) LINK.schedulePush(ch);

    // build the "what changed" summary
    const after = { prof: Calc.prof(ch), slots: Calc.spellSlots(ch), pact: Calc.pactMagic(ch) };
    const lines = [];
    const hpHow = manual ? `rolled ${rolled}` : `average ${rolled}`;
    lines.push(`<b>+${gain + traitHp} HP</b> (${hpHow} ${sign(con)} CON${traitHp ? ` ${sign(traitHp)} ${Calc.hasFeature(ch, "dwarven toughness") ? "Dwarven Toughness" : "Draconic Resilience"}` : ""}) — max HP now ${Calc.maxHP(ch)}.`);
    if (after.prof > before.prof) lines.push(`<b>Proficiency bonus</b> rises to ${sign(after.prof)}.`);
    const slotGains = [];
    for (let i = 1; i <= 9; i++) { const d = after.slots[i].max - before.slots[i].max; if (d > 0) slotGains.push(`${d}× level-${i}`); }
    if (slotGains.length) lines.push(`<b>New spell slots:</b> ${slotGains.join(", ")}.`);
    if (after.pact && (!before.pact || after.pact.max > before.pact.max || after.pact.level > before.pact.level))
      lines.push(`<b>Pact magic:</b> ${after.pact.max} slot${after.pact.max === 1 ? "" : "s"} at level ${after.pact.level}.`);

    const ASI = { Fighter: [4, 6, 8, 12, 14, 16, 19], Rogue: [4, 8, 10, 12, 16, 19] };
    const asiLevels = ASI[target.cls] || [4, 8, 12, 16, 19];
    if (asiLevels.includes(newClsLevel)) lines.push(`<b>Ability Score Improvement / feat</b> available — edit your abilities or add a feature.`);

    const reminders = [];
    const lim = Calc.spellLimits(ch, target.cls, newClsLevel);
    if ((lim.cantrips || 0) > (before.lim.cantrips || 0)) lines.push(`<b>+${lim.cantrips - (before.lim.cantrips || 0)} cantrip</b> — ${lim.cantrips} in total.`);
    if (lim.known != null && lim.known > (before.lim.known || 0)) lines.push(`<b>+${lim.known - (before.lim.known || 0)} spell${lim.known - (before.lim.known || 0) === 1 ? "" : "s"} known</b> — ${lim.known} in total (you may also swap one).`);
    if (lim.prep != null && lim.prep > (before.lim.prep || 0)) lines.push(`<b>Prepared spells:</b> ${before.lim.prep || 0} → ${lim.prep}.`);
    const newTop = [9, 8, 7, 6, 5, 4, 3, 2, 1].find((i) => after.slots[i].max > 0 && !before.slots[i].max);
    if (newTop) reminders.push(`You can now ${lim.known != null ? "learn" : "prepare"} level-${newTop} spells.`);

    // checklist of what this level brings (features + trackers), pre-ticked, all editable
    const feats = await loadClassFeatures(ch.edition === "2024" ? "2024" : "2014");
    const rows = checklistRows(ch, [{ cls: target.cls, prev: prevClsLevel, to: newClsLevel }], "levelup", feats);
    actions._cl = { rows };
    render();
    modal(`Leveled up: ${target.cls} ${prevClsLevel} → ${newClsLevel}`, `
      <p>${esc(target.cls)} is now <b>level ${newClsLevel}</b> (total ${Calc.totalLevel(ch)}).</p>
      <ul class="lvl-sum">${lines.map((l) => `<li>${l}</li>`).join("")}</ul>
      ${reminders.length ? `<ul class="lvl-sum muted">${reminders.map((r) => `<li>${r}</li>`).join("")}</ul>` : ""}
      <p class="muted small">New at this level — untick anything your table does differently, change the numbers, or add your own.</p>
      ${checklistHtml(ch, rows, !!feats[target.cls])}
      <div class="modal-btns"><button class="btn ghost" data-act="levelUndo">Undo level-up</button><button class="btn primary" data-act="clSave">Save</button></div>`,
      (wrap) => checklistWire(wrap, ch),
      // closing with ✕ or the backdrop keeps what's ticked (it used to silently drop it)
      () => { if (actions._cl) { applyChecklist.hp = 0; const n = applyChecklist(); if (n) toast(`Saved the ${n} ticked thing${n === 1 ? "" : "s"} from your level-up.`); } });
  },
  levelUndo() {
    const u = actions._lvlUndo, ch = Store.active(); if (!u || !ch || ch.id !== u.id) { closeModal(); return; }
    actions._cl = null; actions._lvlUndo = null; closeModal();
    const old = JSON.parse(u.json); for (const k of Object.keys(ch)) delete ch[k]; Object.assign(ch, old);
    commit(); if (window.LINK) LINK.schedulePush(ch); toast("Level-up undone.");
  },
  async deleteChar() { const ch = Store.active(); if (confirm(`Delete ${ch.name}? This can't be undone (export first to keep a copy).`)) { if (window.Media) { try { for (const m of await Media.forChar(ch.id)) { try { await Media.del(m.id); } catch (e) {} } } catch (e) {} } Store.remove(ch.id); closeModal(); ui.screen = "home"; render(); } },

  importFile() { const inp = document.createElement("input"); inp.type = "file"; inp.accept = "application/json,.json"; inp.onchange = () => { const f = inp.files[0]; if (!f) return; const r = new FileReader(); r.onload = async () => { try { await importCharacter(JSON.parse(r.result)); ui.screen = "sheet"; ui.tab = "stats"; ui.spellFilter.list = defaultSpellList(Store.active()); render(); const f = importCharacter.lastMediaFailed || 0; toast(f ? `Imported, but ${f} picture${f === 1 ? "" : "s"} couldn't be saved (storage full).` : importCharacter.wasCopy ? "That character is already here — imported as a separate copy (not linked)." : "Character imported.", importCharacter.wasCopy ? 4500 : undefined); } catch (e) { toast("Couldn't read that file."); } }; r.readAsText(f); }; inp.click(); },

  closeModal() { closeModal(); },
};

/* ===================== Cloud backup & restore =====================
   Two ways to keep everything safe in the cloud:
   1. ACCOUNT (preferred): sign in with a name + password you choose. Backups are encrypted
      on the phone (js/vault.js). After a cleared browser or on a new phone you just sign in
      again — nothing to have written down except what you already remember.
   2. CODE (older): a random backup code. Still works, but the code itself lives in browser
      storage, so clearing the browser loses it unless it was written down.
   Both back up ALL characters (sheets + portraits + session media), DM campaigns and the kill
   count. Auto-backup runs a few seconds after any change; newest upload wins. */
const BACKUP = {
  KEY: "grimoire.backup.v1",
  ACCT_KEY: "grimoire.account.v1",
  base() { return (typeof LINK !== "undefined" && LINK.WORKER) || "https://grimoire-sync.mathiasjob.workers.dev"; },
  load() { try { return JSON.parse(localStorage.getItem(this.KEY)) || {}; } catch { return {}; } },
  saveMeta(m) { localStorage.setItem(this.KEY, JSON.stringify(m)); },
  ensureCode() { const m = this.load(); if (!m.code) { m.code = genCode(); this.saveMeta(m); } return m.code; },
  account() { try { return JSON.parse(localStorage.getItem(this.ACCT_KEY)) || null; } catch { return null; } },
  hasData() { return Store.characters.length > 0 || DM.campaigns.length > 0 || DM.homebrew.length > 0 || Party.members.length > 0; },
  async buildPayload() {
    const chars = JSON.parse(JSON.stringify(Store.characters));
    if (window.Media) { for (const ch of chars) { try { ch._media = await Media.forChar(ch.id); } catch (e) { ch._media = []; } } }
    const extra = { dm: { campaigns: DM.campaigns, currentId: DM.currentId, homebrew: DM.homebrew }, party: Party.members };
    let payload = { v: 2, chars, ...extra };
    if (JSON.stringify(payload).length > 20 * 1024 * 1024) { chars.forEach((c) => delete c._media); payload = { v: 2, chars, ...extra, mediaSkipped: true }; }
    return payload;
  },
  async backup() {
    const payload = await this.buildPayload();
    const acct = this.account();
    try {
      let at;
      if (acct) {
        const blob = await VAULT.seal(payload, acct.keyHex, acct.user);
        const d = await this._acct("push", { user: acct.user, auth: acct.auth, blob });
        if (!d || !d.ok) return { ok: false, reason: d && d.error };
        at = new Date(d.updated).toISOString();
      } else {
        const r = await fetch(`${this.base()}/backup/${this.ensureCode()}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ payload }) });
        const d = await r.json();
        if (!d || !d.ok) return { ok: false };
        at = d.updatedAt;
      }
      const m = this.load(); m.lastAt = at; m.lastCount = payload.chars.length; m.lastSig = this._sig(); this.saveMeta(m);
      return { ok: true, count: payload.chars.length, mediaSkipped: payload.mediaSkipped };
    } catch (e) { return { ok: false }; }
  },
  // cheap signature of everything backed up, to skip redundant auto-backups (navigation, switching active char)
  _sig() { try { const s = JSON.stringify([Store.characters, DM.campaigns, DM.homebrew, Party.members, !!this.account()]); let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return s.length + ":" + h; } catch (e) { return ""; } },
  enabled() { return this.load().auto !== false; }, // default ON
  // auto-backup, called whenever characters / DM / kill count are saved. At most once every
  // 5 minutes (free-tier save budget is shared by everyone) — and right away when you leave the app.
  GAP: 5 * 60000,
  schedule() {
    if (!this.enabled()) return;
    if (!this.hasData()) return; // never overwrite a good cloud backup with an empty one
    if (this._timer) return;
    const wait = Math.max(8000, this.GAP - (Date.now() - (this._lastRun || 0)));
    this._timer = setTimeout(() => this._autoRun(), wait);
  },
  flush() { if (this._timer) this._autoRun(); },
  async _autoRun() {
    clearTimeout(this._timer); this._timer = null; this._lastRun = Date.now();
    if (!this.enabled() || !this.hasData()) return;
    const sig = this._sig();
    if (sig && sig === this.load().lastSig) return; // nothing actually changed
    await this.backup();
  },
  // fold a backup into this device. preferNewer: a character already here is replaced when the
  // backup's copy is newer (used by sign-in); otherwise it's kept as-is (code restore never overwrites).
  async merge(payload, preferNewer) {
    let added = 0, updated = 0, skipped = 0, mediaFail = 0;
    for (const c of payload.chars || []) {
      const i = Store.characters.findIndex((x) => x.id === c.id);
      if (i >= 0 && !(preferNewer && (c.updatedAt || "") > (Store.characters[i].updatedAt || ""))) { skipped++; continue; }
      const media = Array.isArray(c._media) ? c._media : [];
      const ch = JSON.parse(JSON.stringify(c)); delete ch._media;
      if (i >= 0) { Store.characters[i] = ch; updated++; } else { Store.characters.push(ch); added++; }
      if (media.length && window.Media) { for (const mm of media) { try { await Media.put({ ...mm, charId: ch.id }); } catch (e) { mediaFail++; } } }
    }
    if (added || updated) { if (!Store.active()) Store.activeId = Store.characters[0].id; Store.save(); fixupChars(); }
    const dm = payload.dm && Array.isArray(payload.dm.campaigns) ? payload.dm.campaigns : [];
    let camps = 0;
    for (const c of dm) if (!DM.campaigns.some((x) => x.id === c.id)) { DM.campaigns.push(c); camps++; }
    let brews = 0;
    for (const h of (payload.dm && payload.dm.homebrew) || []) if (!DM.homebrew.some((x) => x.id === h.id)) { DM.homebrew.push(h); brews++; }
    if (brews) DM.syncHomebrew();
    if (camps || brews) { if (camps && !DM.cur()) DM.currentId = payload.dm.currentId || DM.campaigns[0].id; DM.save(); }
    let kills = 0;
    for (const p of payload.party || []) if (!Party.members.some((x) => x.id === p.id)) { Party.members.push(p); kills++; }
    if (kills) Party.save();
    return { ok: true, added, updated, skipped, mediaFail, camps };
  },
  async restore(code) {
    let payload;
    try { const r = await fetch(`${this.base()}/backup/${encodeURIComponent(code)}`); const d = await r.json(); payload = d && d.payload; }
    catch (e) { return { ok: false, reason: "net" }; }
    if (!payload || !Array.isArray(payload.chars)) return { ok: false, reason: "empty" };
    return this.merge(payload, false);
  },
  async _acct(op, body) {
    const r = await fetch(`${this.base()}/account/${op}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return r.json();
  },
  // create a new account and back everything up to it straight away
  async signUp(name, password) {
    const a = await VAULT.deriveAccount(name, password);
    let d; try { d = await this._acct("register", { user: a.user, auth: a.auth }); } catch (e) { return { ok: false, reason: "net" }; }
    if (!d || !d.ok) return { ok: false, reason: d && d.error };
    localStorage.setItem(this.ACCT_KEY, JSON.stringify({ name: name.trim(), ...a }));
    const b = this.hasData() ? await this.backup() : { ok: true };
    return { ok: b.ok, reason: b.ok ? null : "net" };
  },
  // sign in: pull the account's backup, fold it into this device, then upload the combined result
  async signIn(name, password) {
    const a = await VAULT.deriveAccount(name, password);
    let d; try { d = await this._acct("pull", { user: a.user, auth: a.auth }); } catch (e) { return { ok: false, reason: "net" }; }
    if (!d || d.error) return { ok: false, reason: d && d.error, retryAfter: d && d.retryAfter };
    let res = { ok: true, added: 0, updated: 0, camps: 0 };
    if (d.blob) {
      let payload; try { payload = await VAULT.open(d.blob, a.keyHex, a.user); } catch (e) { return { ok: false, reason: "decrypt" }; }
      res = await this.merge(payload, true);
    }
    localStorage.setItem(this.ACCT_KEY, JSON.stringify({ name: name.trim(), ...a }));
    if (this.hasData()) await this.backup();
    return res;
  },
  signOut() { localStorage.removeItem(this.ACCT_KEY); const m = this.load(); delete m.lastSig; delete m.lastAt; this.saveMeta(m); },
};
window.BACKUP = BACKUP;
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") BACKUP.flush(); });
function renderBackup() {
  const m = BACKUP.load();
  const acct = BACKUP.account();
  const rel = (window.relTime ? relTime(m.lastAt) : m.lastAt);
  const last = m.lastAt ? `Last backup: ${esc(rel)} · ${m.lastCount || 0} character${m.lastCount === 1 ? "" : "s"}` : "Not backed up yet.";
  const auto = m.auto !== false;
  const autoBtn = `<button class="btn ${auto ? "primary" : "ghost"}" data-act="cloudAutoToggle" style="width:100%">Auto-backup: ${auto ? "On" : "Off"}</button>
    <p class="muted small">${auto ? "Backs up automatically a few seconds after you change anything." : "Turn on to back up automatically whenever you change something."}</p>`;
  const acctPart = acct ? `
    <div class="acct-ok">✓ Signed in as <b>${esc(acct.name)}</b></div>
    <p class="muted small">Your characters, DM campaigns and kill count are backed up, encrypted, to your account. If this browser is ever cleared — or you get a new phone — just sign in again with the same name and password.</p>
    <p class="muted small">${last}</p>
    ${autoBtn}
    <div class="modal-btns"><button class="btn ghost" data-act="cloudSignOut">Sign out</button><button class="btn" data-act="cloudBackupNow">Back up now</button></div>` : `
    <p class="muted small">Pick a <b>name</b> and <b>password</b> you'll remember. Everything is backed up, encrypted, to that account — so if this browser is cleared or you get a new phone, you just sign in again.</p>
    <div class="acct-form">
      <input id="ac-name" placeholder="Name (e.g. your name or email)" autocomplete="username" autocapitalize="off" maxlength="80">
      <input id="ac-pass" type="password" placeholder="Password (at least 8 characters)" autocomplete="current-password" maxlength="200">
    </div>
    <p class="muted small warn-note">⚠ Nobody can reset a forgotten password — not even the app's maker — because only your phone holds the key. Write it down somewhere safe.</p>
    <div class="modal-btns"><button class="btn" data-act="cloudSignUp">Create account</button><button class="btn primary" data-act="cloudSignIn">Sign in</button></div>`;
  const codePart = acct ? "" : `
    <h3 class="sec">Old backup code</h3>
    <p class="muted small">Have a backup code (like ABCD-2345) from before? Enter it to bring those characters back. Characters already here are kept — nothing is overwritten.</p>
    <div class="join-row"><input id="bk-code" placeholder="backup code" maxlength="9" autocapitalize="characters"><button class="btn" data-act="cloudRestore">Restore</button></div>`;
  modal(acct ? "Cloud backup" : "Sign in to keep your characters safe", acctPart + codePart);
}
// make the browser keep our storage instead of clearing it on its own (e.g. iPhone after a few unused weeks)
async function askPersistentStorage() {
  try { if (navigator.storage && navigator.storage.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch (e) {}
}
function acctFormValues() {
  const name = ($("#ac-name") ? $("#ac-name").value : "").trim();
  const pass = $("#ac-pass") ? $("#ac-pass").value : "";
  if (name.length < 3) { toast("Pick a name of at least 3 letters."); return null; }
  if (pass.length < 8) { toast("The password needs at least 8 characters."); return null; }
  return { name, pass };
}
const ACCT_ERR = { exists: "That name is taken — sign in instead, or pick another name.", wrong_login: "Wrong name or password.", decrypt: "Wrong name or password.", locked: "Too many wrong tries — wait 15 minutes and try again.", net: "Couldn't reach the backup server — check your internet." };
actions.cloudBackup = () => renderBackup();
actions.cloudSignUp = async () => {
  const v = acctFormValues(); if (!v) return;
  toast("Creating your account…", 8000);
  const r = await BACKUP.signUp(v.name, v.pass);
  if (!r.ok) { toast(ACCT_ERR[r.reason] || "Something went wrong — try again."); return; }
  askPersistentStorage(); render(); renderBackup();
  toast("Account created — you're backed up. Remember your password!", 4000);
};
actions.cloudSignIn = async () => {
  const v = acctFormValues(); if (!v) return;
  toast("Signing in…", 8000);
  const r = await BACKUP.signIn(v.name, v.pass);
  if (!r.ok) { toast(ACCT_ERR[r.reason] || "Something went wrong — try again."); return; }
  askPersistentStorage(); render(); renderBackup();
  const n = r.added + r.updated;
  toast(n ? `Signed in — brought back ${n} character${n === 1 ? "" : "s"}${r.camps ? ` and ${r.camps} DM campaign${r.camps === 1 ? "" : "s"}` : ""}.` : "Signed in — you're backed up.", 4000);
};
actions.cloudSignOut = () => {
  if (!confirm("Sign out of cloud backup on this device? Your characters stay here, but stop being backed up until you sign in again.")) return;
  BACKUP.signOut(); render(); renderBackup();
};
actions.cloudAutoToggle = () => {
  const m = BACKUP.load(); m.auto = m.auto === false ? true : false; BACKUP.saveMeta(m);
  renderBackup();
  if (m.auto) { toast("Auto-backup on."); BACKUP.schedule(); } else toast("Auto-backup off.");
};
actions.cloudBackupNow = async () => {
  toast("Backing up…");
  const r = await BACKUP.backup();
  if (r.ok) { toast(`Backed up ${r.count} character${r.count === 1 ? "" : "s"}${r.mediaSkipped ? " (session photos too big — skipped)" : ""}.`); renderBackup(); }
  else toast("Couldn't reach the backup server.");
};
actions.cloudRestore = async () => {
  const raw = ($("#bk-code") ? $("#bk-code").value : "").trim().toUpperCase();
  if (!/^[A-Z0-9]{4}-?[A-Z0-9]{4}$/.test(raw)) { toast("Enter a code like ABCD-2345."); return; }
  const code = raw.includes("-") ? raw : raw.slice(0, 4) + "-" + raw.slice(4);
  toast("Restoring…");
  const r = await BACKUP.restore(code);
  if (!r.ok) { toast(r.reason === "empty" ? "Nothing backed up on that code." : "Couldn't reach the backup server."); return; }
  render();
  toast(r.added ? `Restored ${r.added} character${r.added === 1 ? "" : "s"}${r.skipped ? ` (${r.skipped} already here)` : ""}.` : "All characters are already on this device.");
  renderBackup();
};

/* ---------- shared action helpers ---------- */
function toggleList(list, id) { const ch = Store.active(); const arr = ch.spells[list]; const i = arr.indexOf(id); if (i >= 0) arr.splice(i, 1); else arr.push(id); commit(); }
/* Spent hit dice per die size ({12: 1, 10: 3}). Older saves only kept a total, so when the
   two disagree the total is re-spread biggest die first. c.hitDiceUsed stays the total. */
function hitDiceUsedBy(ch) {
  const c = ch.combat, pool = Calc.hitDicePool(ch);
  let by = c.hitDiceBy && typeof c.hitDiceBy === "object" ? c.hitDiceBy : null;
  const sum = by ? Object.values(by).reduce((a, b) => a + (+b || 0), 0) : -1;
  if (!by || sum !== (c.hitDiceUsed || 0) || Object.keys(by).some((d) => by[d] > (pool[d] || 0))) {
    by = {}; let rest = c.hitDiceUsed || 0;
    for (const d of Object.keys(pool).map(Number).sort((a, b) => b - a)) { const t = Math.min(rest, pool[d]); if (t) by[d] = t; rest -= t; }
    c.hitDiceBy = by; c.hitDiceUsed = Object.values(by).reduce((a, b) => a + b, 0);
  }
  return by;
}
function hitDiceLeft(ch) { const pool = Calc.hitDicePool(ch), by = hitDiceUsedBy(ch); return Object.fromEntries(Object.keys(pool).map((d) => [d, pool[d] - (by[d] || 0)])); }
// long rest: give back up to n dice, biggest first
function restoreHitDice(ch, n) {
  const by = hitDiceUsedBy(ch);
  for (const d of Object.keys(by).map(Number).sort((a, b) => b - a)) { const t = Math.min(n, by[d]); by[d] -= t; n -= t; if (!by[d]) delete by[d]; }
  ch.combat.hitDiceUsed = Object.values(by).reduce((a, b) => a + b, 0);
}
function spendHitDieManual(die) {
  const ch = Store.active(); const con = Calc.abilityMod(ch, "con");
  amountPrompt(`Spend a d${die}`, `You rolled the d${die} — enter it (CON ${sign(con)} is added)`, (n) => {
    const c = Store.active().combat; const heal = Math.max(1, (n || 0) + con);
    const by = hitDiceUsedBy(Store.active()); by[die] = (by[die] || 0) + 1; c.hitDiceUsed++; const prev = c.hpCur; c.hpCur = Math.min(Calc.maxHP(Store.active()), c.hpCur + heal); hpAfter(Store.active(), prev, 0); commit();
    toast(`Spent d${die}: healed ${heal} (${n || 0} ${sign(con)} CON).`);
  });
}

/* Parse pasted spell text → spell objects. Tolerant of D&D 5e Wikidot / D&D Beyond /
   PHB / 2024 layouts. A spell is anchored by its level/school line ("3rd-level
   Evocation", "Level 3 Evocation", or "Evocation cantrip"); the line above it is the
   name. The Wikidot "Spell Lists." line (if present) sets the spell's class list. */
function parseSpellsText(text, edition, defaultClass) {
  const LEVELED = /^(?:(\d+)(?:st|nd|rd|th)[\s-]*level|level\s+(\d+))\s+([a-zA-Z]+)/i;
  const CANTRIP = /^([a-zA-Z]+)\s+cantrip\b/i;
  const isHeader = (l) => LEVELED.test(l) || CANTRIP.test(l);
  const isMeta = (l) => l === "" || /^source\s*:/i.test(l);
  const lines = text.replace(/\r/g, "").split("\n").map((l) => l.trim());
  const heads = [];
  for (let i = 0; i < lines.length; i++) if (isHeader(lines[i])) heads.push(i);
  if (!heads.length) return [];
  const nameIdx = heads.map((h) => { let j = h - 1; while (j >= 0 && isMeta(lines[j])) j--; return j; });
  const out = [];
  for (let k = 0; k < heads.length; k++) {
    const h = heads[k], ni = nameIdx[k];
    const name = ni >= 0 ? lines[ni].replace(/\s*\([^)]*\)\s*$/, "").trim() : "";
    if (!name) continue;
    const end = (k + 1 < heads.length) ? nameIdx[k + 1] : lines.length;
    const lm = lines[h].match(LEVELED), cm = lines[h].match(CANTRIP);
    const level = lm ? +(lm[1] || lm[2]) : 0;
    const school = lm ? lm[3] : (cm ? cm[1] : "");
    let ct = "", range = "", comp = "", dur = "", material = "", classesLine = "";
    const descLines = [];
    for (let i = h + 1; i < end; i++) {
      const l = lines[i]; let m;
      if (l === "") { if (descLines.length) descLines.push(""); continue; }
      if (m = l.match(/^casting time\s*[:.]?\s*(.+)/i)) ct = m[1];
      else if (m = l.match(/^range(?:\/area)?\s*[:.]?\s*(.+)/i)) range = m[1];
      else if (m = l.match(/^components?\s*[:.]?\s*(.+)/i)) { comp = m[1]; const pm = comp.match(/\(([^)]+)\)/); if (pm) material = pm[1]; }
      else if (m = l.match(/^duration\s*[:.]?\s*(.+)/i)) dur = m[1];
      else if (m = l.match(/^spell list[s]?\s*[:.]?\s*(.+)/i)) classesLine = m[1]; // Wikidot "Spell Lists. Bard, Cleric, …"
      else if (/^source\s*[:.]/i.test(l)) { /* ignore a Source: line inside the block */ }
      else descLines.push(l);
    }
    let desc = descLines.join("\n").trim(), higher = "";
    const hm = desc.match(/\b(?:at higher levels?|using a (?:higher[- ]level spell slot|spell slot of level)|cantrip upgrade)\b\s*[:.]?\s*/i);
    if (hm) { higher = desc.slice(hm.index + hm[0].length).trim(); desc = desc.slice(0, hm.index).trim(); }
    // classes from the Wikidot "Spell Lists" line if present, else default to the character's class
    let classes = [defaultClass];
    if (classesLine) {
      const cs = classesLine.split(/[,;]/).map((s) => s.replace(/\([^)]*\)/g, "").trim()).filter(Boolean);
      if (cs.length) classes = cs;
    }
    const cu = comp.toUpperCase();
    out.push({
      id: "hb-" + Gx.uid(), name, level, school,
      casting_time: ct, range, duration: dur,
      components: { v: /\bV\b/.test(cu), s: /\bS\b/.test(cu), m: /\bM\b/.test(cu) }, material,
      classes, concentration: /concentration/i.test(dur),
      ritual: /\britual\b/i.test(lines[h]) || /\britual\b/i.test(ct), save: null, attack: false,
      desc, higher_level: higher, edition,
      custom: true, sourceNote: "Pasted (local copy)", source: "Homebrew",
    });
  }
  return out;
}

/* Simple paste for feats / magic items: first non-empty line = name, the rest = body
   (Wikidot "Source:" line dropped). Numeric effects stay manual — too varied to parse. */
function parseEntryText(text) {
  const lines = (text || "").replace(/\r/g, "").split("\n").map((l) => l.trim());
  if (!lines.some(Boolean)) return { name: "", body: "" };
  const name = lines.find(Boolean).replace(/\s*\([^)]*\)\s*$/, "").trim();
  const rest = []; let seenName = false;
  for (const l of lines) {
    if (!seenName) { if (l) seenName = true; continue; } // skip blank lines + the name line itself
    if (/^source\s*[:.]/i.test(l)) continue;             // drop the Wikidot "Source:" line
    rest.push(l);
  }
  return { name, body: rest.join("\n").replace(/^\n+|\n+$/g, "").trim() };
}
function joinDesc(existing, body) { return (body && body.trim()) ? body.trim() : (existing || ""); }

/* hand-add / edit a custom spell (s=null to add). The form doubles as the edit form,
   and 'Paste text to fill this in' re-parses pasted text into the fields — so a botched
   paste can be fixed by re-pasting, not just deleted. */
function compStr(c) { return [c && c.v && "V", c && c.s && "S", c && c.m && "M"].filter(Boolean).join(", "); }
function customForm(s) { actions._csEditId = s ? s.id : null; csRender(s ? { ...s, comp: compStr(s.components) } : {}); }
function csCapture() {
  const g = (id) => { const e = $(id); return e ? e.value : ""; };
  return {
    name: g("#cs-name"), level: $("#cs-level") ? +$("#cs-level").value : 0, school: g("#cs-school"),
    casting_time: g("#cs-ct"), range: g("#cs-range"), duration: g("#cs-dur"), comp: g("#cs-comp"),
    concentration: $("#cs-conc") ? $("#cs-conc").checked : false, desc: g("#cs-desc"), sourceNote: g("#cs-source"),
  };
}
function csRender(v) {
  const editing = !!actions._csEditId;
  modal(editing ? "Edit spell" : "Hand-add a spell", `
    <label class="fld"><span>Name *</span><input id="cs-name" value="${esc(v.name || "")}"></label>
    <p class="muted small">Got the full text${editing ? " — or pasted the wrong one" : ""}? <a href="#" data-act="pasteSpellFill">Paste ${editing ? "new text" : "it"} to fill these in ↧</a></p>
    <div class="grid2">
      <label class="fld"><span>Level</span><select id="cs-level">${Array.from({ length: 10 }, (_, i) => `<option value="${i}" ${String(v.level) === String(i) ? "selected" : ""}>${i === 0 ? "Cantrip" : i}</option>`).join("")}</select></label>
      <label class="fld"><span>School</span><input id="cs-school" value="${esc(v.school || "")}" placeholder="Evocation"></label>
    </div>
    <div class="grid2">
      <label class="fld"><span>Casting time</span><input id="cs-ct" value="${esc(v.casting_time || "")}" placeholder="action"></label>
      <label class="fld"><span>Range</span><input id="cs-range" value="${esc(v.range || "")}" placeholder="60 feet"></label>
    </div>
    <div class="grid2">
      <label class="fld"><span>Duration</span><input id="cs-dur" value="${esc(v.duration || "")}" placeholder="Instantaneous"></label>
      <label class="fld"><span>Components</span><input id="cs-comp" value="${esc(v.comp != null ? v.comp : compStr(v.components))}" placeholder="V, S, M"></label>
    </div>
    <label class="chk"><input type="checkbox" id="cs-conc" ${v.concentration ? "checked" : ""}> Concentration</label>
    <label class="fld"><span>Description</span><textarea id="cs-desc" rows="4">${esc(v.desc || "")}</textarea></label>
    <label class="fld"><span>Source (where it's from)</span><input id="cs-source" value="${esc(v.sourceNote || "")}" placeholder="e.g. Xanathar's, or homebrew doc"></label>
    <div class="modal-btns"><button class="btn primary" data-act="customSave">${editing ? "Save" : "Add spell"}</button></div>`, () => $("#cs-name").focus());
}
function openSpellPaste(cb) {
  actions._spellPasteCb = cb;
  modal("Paste spell text", `
    <p class="muted small">Copy one spell's text from a source you own — e.g. its page on the D&amp;D 5e Wikidot — and paste it. Include the “3rd-level Evocation” / “Evocation cantrip” line so it's recognised. Saved only on this phone.</p>
    <label class="fld"><span>Pasted text</span><textarea id="sp-paste" rows="9" placeholder="Fireball\n3rd-level evocation\nCasting Time: 1 action\nRange: 150 feet\nComponents: V, S, M\nDuration: Instantaneous\nA bright streak flashes…"></textarea></label>
    <div class="modal-btns"><button class="btn" data-act="closeModal">Cancel</button><button class="btn primary" data-act="spellPasteDo">Fill in</button></div>`, () => { const t = $("#sp-paste"); if (t) t.focus(); });
}
function openPasteEntry(kind, cb) {
  actions._pasteEntryCb = cb;
  modal(`Paste ${kind} text`, `
    <p class="muted small">Copy the ${esc(kind)}'s text from a source you own — e.g. its page on the D&amp;D 5e Wikidot — and paste it. The first line becomes the name; the rest becomes the description. Saved only on this phone.</p>
    <label class="fld"><span>Pasted text</span><textarea id="pe-text" rows="8" placeholder="Alert\nSource: Player’s Handbook\nAlways on the lookout for danger, you gain the following benefits:\n• You can’t be surprised while you are conscious.\n…"></textarea></label>
    <div class="modal-btns"><button class="btn" data-act="closeModal">Cancel</button><button class="btn primary" data-act="pasteEntryDo">Fill in</button></div>`, () => { const t = $("#pe-text"); if (t) t.focus(); });
}

/* two-step delete guard so a single tap never destroys data */
let _confirmCb = null;
function confirmDelete(msg, onYes, yes = "Delete") {
  _confirmCb = onYes;
  modal("Please confirm", `<p>${esc(msg)}</p><p class="muted small">This can't be undone.</p>
    <div class="modal-btns"><button class="btn" data-act="closeModal">Cancel</button><button class="btn danger" data-act="confirmYes">${esc(yes)}</button></div>`);
}
actions.confirmYes = () => { const cb = _confirmCb; _confirmCb = null; closeModal(); if (cb) cb(); };

/* small Edit/Delete menu behind the ⋯ options button (kind = res|item|weapon|feature) */
function optionsMenu(title, kind, dataAttr) {
  modal(title, `<div class="menu-list">
    <button class="btn ghost" data-act="${kind}Edit" ${dataAttr}>Edit</button>
    <button class="btn danger" data-act="${kind}Del" ${dataAttr}>Delete</button>
  </div>`);
}

function resForm(r) {
  actions._resEditId = r ? r.id : null;
  modal(r ? "Edit resource" : "Add resource tracker", `
    <label class="fld"><span>Name</span><input id="res-name" placeholder="e.g. Rage, Ki, Channel Divinity" value="${r ? esc(r.name) : ""}"></label>
    <label class="fld"><span>Max uses</span><input id="res-max" type="number" min="1" value="${r ? r.max : 3}"></label>
    <label class="fld"><span>Resets on</span>${resetSelect("", r ? resetKey(r.resetOn, r.regain) : "long").replace("<select", '<select id="res-reset"')}</label>
    <label class="fld"><span>Max follows</span><select id="res-kind" onchange="document.querySelectorAll('.res-k').forEach((e) => (e.hidden = !e.classList.contains('k-' + this.value)))">
      ${[["", "My number (fixed)"], ["level", "Class level (× a number)"], ["prof", "Proficiency bonus"], ["mod", "An ability modifier"]].map(([v, l]) => `<option value="${v}" ${(r && r.rule ? (r.rule.kind || "level") : "") === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
    ${(() => { const k = r && r.rule ? (r.rule.kind || "level") : ""; const R = (r && r.rule) || {};
      return `<div id="res-rule" class="cl-rule">
        <span class="res-k k-level" ${k === "level" ? "" : "hidden"}>Max = <input id="res-mult" type="number" min="0" value="${k === "level" ? R.mult : 1}"> × <select id="res-cls">${Calc.classList(Store.active()).map((c) => `<option ${R.cls === c.cls ? "selected" : ""}>${esc(c.cls)}</option>`).join("")}</select> level</span>
        <span class="res-k k-prof" ${k === "prof" ? "" : "hidden"}>Max = <input id="res-pmult" type="number" min="1" value="${k === "prof" ? R.mult || 1 : 1}"> × proficiency bonus</span>
        <span class="res-k k-mod" ${k === "mod" ? "" : "hidden"}>Max = <select id="res-ab">${RULES.ABILITIES.map((a) => `<option value="${a}" ${R.ab === a ? "selected" : ""}>${a.toUpperCase()}</option>`).join("")}</select> modifier</span>
        <span class="res-k k-level k-prof k-mod" ${k ? "" : "hidden"}>+ <input id="res-add" type="number" value="${R.add || 0}"></span>
      </div>`; })()}
    <p class="muted small">A rule keeps the max up to date by itself as you level up — use it for your table's homebrew too.</p>
    <label class="fld"><span>Note (optional)</span><textarea id="res-note" rows="2" placeholder="what it does, reminders…">${r && r.note ? esc(r.note) : ""}</textarea></label>
    <div class="modal-btns"><button class="btn primary" data-act="resSave">${r ? "Save" : "Add"}</button></div>`, () => $("#res-name").focus());
}

/* shared bonus + advantage editor (used by feature and item forms). prefix = "featBonus"/"itemBonus" etc. */
function captureBonusAdvRows() {
  return {
    bonuses: [...document.querySelectorAll(".bonus-row")].map((r) => ({ target: r.querySelector("select").value, value: r.querySelector("input").value })),
    adv: [...document.querySelectorAll(".adv-row select")].map((s) => s.value),
  };
}
function bonusRowsHtml(list, prefix) {
  return list.map((b, i) => `
    <div class="bonus-row">
      <select>${FEAT_TARGETS.map(([v, l]) => `<option value="${v}" ${b.target === v ? "selected" : ""}>${l}</option>`).join("")}</select>
      <input type="number" inputmode="numeric" placeholder="+/–" value="${b.value ?? ""}">
      <button class="opt-btn" data-act="${prefix}Remove" data-i="${i}">✕</button>
    </div>`).join("");
}
function advRowsHtml(list, prefix) {
  return list.map((t, i) => `
    <div class="adv-row">
      <select>${ADV_TARGETS.map(([v, l]) => `<option value="${v}" ${t === v ? "selected" : ""}>${l}</option>`).join("")}</select>
      <button class="opt-btn" data-act="${prefix}Remove" data-i="${i}">✕</button>
    </div>`).join("");
}

function featureForm(f) {
  actions._featEditId = f ? f.id : null;
  actions._featBonuses = f && f.bonuses ? f.bonuses.map((b) => ({ target: b.target, value: b.value })) : [];
  actions._featAdv = f && f.adv ? [...f.adv] : [];
  renderFeatureForm(f ? f.name : "", f ? f.desc : "");
}
function featCapture() {
  const cap = captureBonusAdvRows();
  actions._featBonuses = cap.bonuses; actions._featAdv = cap.adv;
  return { name: $("#ft-name") ? $("#ft-name").value : "", desc: $("#ft-desc") ? $("#ft-desc").value : "" };
}
function renderFeatureForm(name, desc) {
  const rows = bonusRowsHtml(actions._featBonuses, "featBonus");
  const advRows = advRowsHtml(actions._featAdv, "featAdv");
  modal(actions._featEditId ? "Edit feature" : "Add feature / trait", `
    <label class="fld"><span>Name *</span><input id="ft-name" placeholder="Fighting Style: Dueling, Lucky, Darkvision…" value="${esc(name)}"></label>
    <p class="muted small">${name ? `<a href="${wikidotFeatUrl(name)}" target="_blank" rel="noopener">Look up “${esc(name)}” on the Wikidot ↗</a> · ` : ""}<a href="#" data-act="pasteFeat">Paste a feat’s text ↧</a></p>
    <label class="fld"><span>What it does</span><textarea id="ft-desc" rows="3" placeholder="description / reminder…">${esc(desc)}</textarea></label>
    <h3 class="sec">Auto bonuses <small>added to your sheet automatically</small></h3>
    <div class="bonus-list">${rows || '<span class="muted small">none yet — e.g. +1 Armor Class, +2 all weapon damage</span>'}</div>
    <button class="btn small-b add-bonus" data-act="featBonusAdd">+ add a bonus</button>
    <h3 class="sec">Grants advantage on <small>rolls default to advantage</small></h3>
    <div class="adv-list">${advRows || '<span class="muted small">none — e.g. advantage on CON saves, or all saving throws</span>'}</div>
    <button class="btn small-b add-bonus" data-act="featAdvAdd">+ add advantage</button>
    <p class="muted small">Tip: conditional advantage (e.g. only vs poison) is best left as a note — but a tap still lets you choose advantage on any save/skill roll.</p>
    <div class="modal-btns"><button class="btn primary" data-act="featureSave">${actions._featEditId ? "Save" : "Add"}</button></div>`, () => $("#ft-name").focus());
}

function itemForm(it, listKey) {
  actions._itemEditId = it ? it.id : null;
  actions._itemList = listKey || "inventory";
  actions._itemBonuses = it && it.bonuses ? it.bonuses.map((b) => ({ target: b.target, value: b.value })) : [];
  actions._itemAdv = it && it.adv ? [...it.adv] : [];
  renderItemForm(it ? { name: it.name, qty: it.qty, equipped: it.equipped, notes: it.notes, attune: it.attune } : { name: "", qty: 1, equipped: false, notes: "", attune: false });
}
function itemCapture() {
  const cap = captureBonusAdvRows();
  actions._itemBonuses = cap.bonuses; actions._itemAdv = cap.adv;
  return { name: $("#it-name") ? $("#it-name").value : "", qty: $("#it-qty") ? $("#it-qty").value : 1, equipped: $("#it-eq") ? $("#it-eq").checked : false, notes: $("#it-notes") ? $("#it-notes").value : "", attune: $("#it-att") ? $("#it-att").checked : false };
}
function renderItemForm(d) {
  modal(actions._itemEditId ? "Edit item" : "Add item", `
    <label class="fld"><span>Name *</span><input id="it-name" value="${esc(d.name)}"></label>
    <p class="muted small">${d.name ? `<a href="${wikidotItemUrl(d.name)}" target="_blank" rel="noopener">Look up “${esc(d.name)}” on the Wikidot ↗</a> · ` : ""}<a href="#" data-act="pasteItem">Paste an item’s text ↧</a></p>
    <div class="grid2">
      <label class="fld"><span>Quantity</span><input id="it-qty" type="number" min="1" value="${d.qty || 1}"></label>
      <label class="chk it-eq-chk"><input type="checkbox" id="it-eq" ${d.equipped ? "checked" : ""}> Equipped</label>
    </div>
    <label class="chk"><input type="checkbox" id="it-att" ${d.attune || /requires attunement/i.test(d.notes || "") ? "checked" : ""}> Requires attunement <em class="muted small">(bonuses only work while attuned; max ${attuneMax(Store.active())})</em></label>
    <label class="fld"><span>Notes / description</span><textarea id="it-notes" rows="3" placeholder="what it does, rarity, attunement…">${esc(d.notes || "")}</textarea></label>
    <p class="muted small">Bonuses &amp; advantage below apply only while the item is <b>equipped</b> (e.g. Cloak of Protection: +1 AC, +1 all saves).</p>
    <h3 class="sec">Auto bonuses</h3>
    <div class="bonus-list">${bonusRowsHtml(actions._itemBonuses, "itemBonus") || '<span class="muted small">none — e.g. +1 Armor Class, +1 all saving throws</span>'}</div>
    <button class="btn small-b add-bonus" data-act="itemBonusAdd">+ add a bonus</button>
    <h3 class="sec">Grants advantage on</h3>
    <div class="adv-list">${advRowsHtml(actions._itemAdv, "itemAdv") || '<span class="muted small">none</span>'}</div>
    <button class="btn small-b add-bonus" data-act="itemAdvAdd">+ add advantage</button>
    <div class="modal-btns"><button class="btn primary" data-act="itemSave">${actions._itemEditId ? "Save" : "Add"}</button></div>`, () => $("#it-name").focus());
}

/* proficiencies & languages — add one by one, with suggestions + free custom entry */
// get a topic's items as a real array, migrating a legacy comma-string in place
function profArray(ch, field) {
  if (!ch.proficiencies) ch.proficiencies = {};
  const v = ch.proficiencies[field];
  if (Array.isArray(v)) return v;
  const arr = (typeof v === "string" && v.trim()) ? v.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean) : [];
  ch.proficiencies[field] = arr;
  return arr;
}
function profForm(field) {
  const topic = PROF_TOPICS.find((t) => t.key === field); if (!topic) return;
  const ch = Store.active();
  const items = profList(ch, field);
  const have = new Set(items.map((x) => x.toLowerCase()));
  const chips = items.map((it, i) => `<span class="prof-chip">${esc(it)}<button class="prof-x" data-act="profRemove" data-field="${field}" data-i="${i}" aria-label="remove ${esc(it)}">✕</button></span>`).join("")
    || `<span class="muted small">none yet</span>`;
  const options = topic.suggest.filter((s) => !have.has(s.toLowerCase())).map((s) => `<option value="${esc(s)}"></option>`).join("");
  modal(`Add ${topic.noun}`, `
    <div class="prof-chips mb">${chips}</div>
    <label class="fld"><span>${esc(topic.label)}</span>
      <input id="prof-in" list="prof-dl" placeholder="${esc(topic.placeholder)}" autocomplete="off" enterkeyhint="done"></label>
    <datalist id="prof-dl">${options}</datalist>
    <p class="muted small">Pick a suggestion or type your own. Add keeps the box open for more; Done also saves what's typed.</p>
    <div class="modal-btns"><button class="btn primary" data-act="profAdd" data-field="${field}">Add</button><button class="btn" data-act="profDone" data-field="${field}">Done</button></div>`,
    () => { const inp = $("#prof-in"); if (!inp) return; inp.focus(); inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); actions.profAdd({ dataset: { field } }); } }); });
}
actions.profAddOpen = (el) => profForm(el.dataset.field);
actions.profDone = (el) => {
  const field = el.dataset.field, inp = $("#prof-in"), val = inp ? (inp.value || "").trim() : "";
  if (val) { const arr = profArray(Store.active(), field); if (!arr.some((x) => x.toLowerCase() === val.toLowerCase())) arr.push(val); if (window.LINK) LINK.schedulePush(Store.active()); }
  closeModal(); commit(); // commit saves + re-renders the chips on the sheet
};
actions.profAdd = (el) => {
  const field = el.dataset.field, inp = $("#prof-in"); if (!inp) return;
  const val = (inp.value || "").trim(); if (!val) { inp.focus(); return; }
  const arr = profArray(Store.active(), field);
  if (!arr.some((x) => x.toLowerCase() === val.toLowerCase())) arr.push(val);
  commit(); if (window.LINK) LINK.schedulePush(Store.active());
  profForm(field); // reopen, refreshed + focused, ready for the next one
};
actions.profRemove = (el) => {
  const field = el.dataset.field, i = +el.dataset.i;
  const arr = profArray(Store.active(), field);
  if (i >= 0 && i < arr.length) arr.splice(i, 1);
  commit(); if (window.LINK) LINK.schedulePush(Store.active());
  if (document.getElementById("prof-in")) profForm(field); // refresh modal if open
};

function weaponForm(w, idx) {
  actions._wpnEditIdx = (idx != null) ? idx : null;
  const ch = Store.active();
  const a = w && w.auto ? w.auto : null;
  const mode = w && !w.auto ? "manual" : "auto"; // new weapons start on auto; old hand-typed ones stay hand-typed
  const A = a || { ab: "auto", prof: true, dice: "1d8", magic: 0, props: "" };
  const abOpts = [["auto", "Automatic (finesse = best, ranged = DEX)"], ["str", "Strength"], ["dex", "Dexterity"], ["spell", "Spellcasting ability"], ["con", "Constitution"], ["int", "Intelligence"], ["wis", "Wisdom"], ["cha", "Charisma"]];
  const groups = ["Simple", "Martial"].map((c) => `<optgroup label="${c} weapons">${RULES.WEAPONS.filter((x) => x.cat === c).map((x) => `<option>${x.n}</option>`).join("")}</optgroup>`).join("");
  modal(w ? "Edit weapon" : "Add weapon / attack", `
    <label class="fld"><span>Pick a weapon (fills in the details)</span><select id="wp-pick" data-act="weaponPick"><option value="">— custom / homebrew —</option>${groups}</select></label>
    <label class="fld"><span>Name *</span><input id="wp-name" placeholder="Longsword, Dagger, Fire Bolt…" value="${w ? esc(w.name) : ""}"></label>
    <div class="seg wp-mode"><button class="${mode === "auto" ? "on" : ""}" data-act="weaponMode" data-m="auto">Work it out for me</button><button class="${mode === "manual" ? "on" : ""}" data-act="weaponMode" data-m="manual">I'll type the numbers</button></div>
    <div id="wp-auto" ${mode === "auto" ? "" : "hidden"}>
      <label class="fld"><span>Uses which ability</span><select id="wp-ab">${abOpts.map(([v, l]) => `<option value="${v}" ${A.ab === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <div class="grid2">
        <label class="fld"><span>Damage dice</span><input id="wp-dice" placeholder="1d8" value="${esc(A.dice || "")}"></label>
        <label class="fld"><span>Magic bonus (+1, +2…)</span><input id="wp-magic" type="number" value="${+A.magic || 0}"></label>
      </div>
      <label class="chk"><input type="checkbox" id="wp-prof" ${A.prof ? "checked" : ""}> Proficient (adds your proficiency bonus to hit)</label>
      <p class="wp-preview" id="wp-preview"></p>
    </div>
    <div id="wp-manual" ${mode === "manual" ? "" : "hidden"}>
      <div class="grid2">
        <label class="fld"><span>To hit (+)</span><input id="wp-atk" type="number" placeholder="e.g. 5" value="${w && w.atk != null ? esc(w.atk) : ""}"></label>
        <label class="fld"><span>Damage</span><input id="wp-dmg" placeholder="1d8+3" value="${w ? esc(w.damage) : ""}"></label>
      </div>
    </div>
    <input type="hidden" id="wp-props" value="${esc(A.props || "")}">
    <label class="fld"><span>Damage type</span><input id="wp-type" placeholder="slashing, fire…" value="${w ? esc(w.damageType) : ""}"></label>
    <label class="fld"><span>Notes (properties, range)</span><input id="wp-notes" placeholder="versatile, finesse, 20/60 ft…" value="${w ? esc(w.notes) : ""}"></label>
    <div class="grid2">
      <label class="fld"><span>Ammo left <em class="muted small">(blank = don't count)</em></span><input id="wp-ammo" type="number" min="0" inputmode="numeric" value="${w && w.ammo != null ? w.ammo : ""}"></label>
      <label class="fld"><span>Ammo name</span><input id="wp-ammoname" placeholder="Arrows, Bolts…" value="${w && w.ammoName ? esc(w.ammoName) : ""}"></label>
    </div>
    <div class="modal-btns"><button class="btn primary" data-act="weaponSave">${w ? "Save" : "Add"}</button></div>`, (wrap) => {
      actions._wpnMode = mode;
      const upd = () => { const p = $("#wp-preview"); if (!p) return; const n = weaponNumbers(ch, wpnAutoRead()); p.innerHTML = `→ <b>${sign(n.atk)}</b> to hit · <b>${esc(n.damage)}</b> damage`; };
      wrap.addEventListener("input", upd); wrap.addEventListener("change", upd); upd();
      if (!w) $("#wp-pick").focus();
    });
}
function wpnAutoRead() { return { ab: $("#wp-ab").value, prof: $("#wp-prof").checked, dice: $("#wp-dice").value.trim() || "1", magic: +$("#wp-magic").value || 0, props: $("#wp-props").value }; }
actions.weaponMode = (el) => {
  actions._wpnMode = el.dataset.m;
  $("#wp-auto").hidden = el.dataset.m !== "auto"; $("#wp-manual").hidden = el.dataset.m !== "manual";
  document.querySelectorAll(".wp-mode button").forEach((b) => b.classList.toggle("on", b === el));
};
// picking a weapon fills name/dice/type/notes; everything stays editable (homebrew welcome)
actions.weaponPick = (el) => {
  const x = RULES.weaponFor(el.value, Store.active().edition); if (!x) return;
  const props = (x.p || "").split(" ").filter(Boolean);
  $("#wp-name").value = x.n; $("#wp-dice").value = x.d; $("#wp-type").value = x.t; $("#wp-props").value = " " + props.join(" ") + " ";
  $("#wp-ab").value = "auto";
  $("#wp-notes").value = [...props.map((k) => RULES.WEAPON_PROPS[k]), x.v ? `versatile (${x.v})` : "", x.range ? `${x.range} ft` : ""].filter(Boolean).join(", ");
  if (actions._wpnMode !== "auto") actions.weaponMode(document.querySelector('.wp-mode [data-m="auto"]'));
  $("#wp-dice").dispatchEvent(new Event("input", { bubbles: true }));
};

/* spell detail + cast */
/* a non-bundled spell from the look-up index: name/level/school only, no rules text */
function openStub(id) {
  const s = (Grimoire.spellIndex || []).find((x) => idxId(x.name) === id);
  if (!s) return;
  const lvl = s.level === 0 ? "Cantrip" : "Level " + s.level;
  modal(s.name, `
    <p class="sp-line">${lvl} · ${esc(s.school)} · <span class="muted">${esc(s.source)}</span></p>
    <p class="muted small">Not bundled — Grimoire only ships the free SRD spells. Class &amp; level here come from a community index, so confirm the details at the source. Then paste the full text to add it to this character (stays on your phone).</p>
    <p class="sp-lookup"><a href="${wikidotSpellUrl(s.name)}" target="_blank" rel="noopener">Look it up on the D&amp;D 5e Wikidot ↗</a></p>
    <div class="modal-btns"><button class="btn" data-act="closeModal">Close</button><button class="btn primary" data-act="pasteSpells">Paste the text to add it</button></div>`);
}

function openSpell(ch, id) {
  const s = findSpell(ch, id); if (!s) return;
  const dc = Calc.spellSaveDC(ch), atk = Calc.spellAttack(ch);
  ui.openSpellId = id;
  modal(s.name, `
    <div class="sp-detail">
      ${spellInfoHtml(s)}
      <div class="cast-box">
        <div class="cast-info">
          ${s.attack && atk != null ? `<span class="cast-pill">Spell attack ${sign(atk)}</span>` : ""}
          ${s.save ? `<span class="save-pill">Save: ${esc(s.save.toUpperCase())} vs DC ${dc}</span>` : ""}
          ${s.damage ? `<span class="cast-pill">${s.heal ? "Healing" : "Damage"} ${esc(s.damage)}${s.damageType ? " " + esc(s.damageType) : ""}${s.upcast ? " (+upcast)" : ""}</span>` : ""}
        </div>
        ${s.level > 0 && Calc.isCaster(ch) ? `<button class="btn primary" data-act="castSpell" data-id="${esc(id)}" data-lvl="${s.level}">Cast (spend a slot)</button>` : ""}
        ${s.concentration ? `<button class="btn ghost" data-act="startConc" data-id="${esc(id)}">Concentrate</button>` : ""}
        ${/^(?:true )?polymorph$/i.test(s.name) ? `<button class="btn ghost" data-act="polymorphStart">Transform into a beast ↗</button>` : ""}
      </div>
      ${s.custom ? `<div class="modal-btns sp-edit-row"><button class="btn ghost" data-act="customEdit" data-id="${esc(id)}">Edit / re-paste</button><button class="btn danger" data-act="customDelete" data-id="${esc(id)}">Delete</button></div>` : ""}
    </div>`);
}
/* HP take-damage / heal with an amount prompt (temp HP absorbs damage; heal caps at max) */
function applyDamage(n) {
  n = Math.max(0, n | 0); if (!n) return;
  const ch = Store.active(); const c = ch.combat; const prev = c.hpCur;
  const fromTemp = Math.min(c.hpTemp, n); c.hpTemp -= fromTemp;
  c.hpCur = Math.max(0, c.hpCur - (n - fromTemp));
  toast(`Took ${n} damage.`);
  const up = hpAfter(ch, prev, n - fromTemp);
  commit(); if (up) maybeConcentration(ch, n);
}
/* After current HP changes (prev → now; dmg = damage that got past temp HP):
   back above 0 → death saves reset, Unconscious goes; damage while at 0 → a failed death save
   (or instant death from massive damage); dropping to 0 → Unconscious, concentration and rage end
   (Relentless Endurance is offered first if you have uses). Returns false if you're down. */
function hpAfter(ch, prev, dmg) {
  const c = ch.combat, max = Calc.maxHP(ch);
  if (!c.death) c.death = { succ: 0, fail: 0 };
  const dropUncon = () => { ch.conditions = (ch.conditions || []).filter((x) => !(x.name === "Unconscious" && x.auto)); };
  if (c.hpCur > 0) {
    if (prev === 0) { c.death = { succ: 0, fail: 0 }; dropUncon(); toast("Back on your feet — death saves reset."); }
    return true;
  }
  if (prev === 0) {
    if (dmg <= 0) return false;
    if (dmg >= max) { c.death.fail = 3; toast("Massive damage at 0 HP (≥ your max HP) — that's instant death. (Undo with the ✗ marks if your table plays it differently.)", 8000); return false; }
    c.death.fail = Math.min(3, (c.death.fail || 0) + 1);
    toast(c.death.fail >= 3 ? "Third failed death save — your character dies." : `Hit at 0 HP: 1 failed death save (${c.death.fail}/3). A critical hit counts as 2 — tap another ✗.`, 6000);
    return false;
  }
  // just dropped to 0
  const over = dmg - prev;
  const massive = dmg > 0 && over >= max;
  const re = (ch.resources || []).find((r) => /relentless endurance/i.test(r.name) && r.used < r.max);
  if (re && dmg > 0 && over < max) {
    actions._relentless = re.id;
    setTimeout(() => modal("Relentless Endurance", `<p>You dropped to 0 HP. Use <b>Relentless Endurance</b> to drop to <b>1 HP</b> instead?</p>
      <div class="modal-btns"><button class="btn" data-act="relentlessNo">No, I go down</button><button class="btn primary" data-act="relentlessYes" data-d="${dmg}">Use it — 1 HP</button></div>`), 0);
    return false;
  }
  goDown(ch);
  // massive damage: the damage left over after 0 HP is at least your max HP → instant death
  if (massive) { c.death.fail = 3; toast(`Massive damage: ${over} left over after 0 HP ≥ your max HP (${max}) — instant death. (Clear the ✗ marks if your table plays it differently.)`, 8000); }
  return false;
}
/* Rage (Barbarian): using the Rage tracker turns on ch.combat.raging — a chip on the Combat tab,
   rage damage on Strength weapons, advantage on STR checks/saves (Calc.advSources). It ends with
   the chip's End rage, a long rest or dropping to 0 HP. Not in the fast DM sync (LINK.dmSig). */
const isRage = (r) => r.auto === "barbarian.rage" || /^rage\b/i.test(r.name || "");
function rageDamage(ch) { const l = (Calc.classList(ch).find((c) => c.cls === "Barbarian") || {}).level || 1; return l >= 16 ? 4 : l >= 9 ? 3 : 2; }
function startRage(ch) {
  ch.combat.raging = true;
  let extra = "";
  if (ch.spells.concentratingOn) { const sp = findSpell(ch, ch.spells.concentratingOn); extra = ` Concentration on ${esc(sp ? sp.name : "your spell")} ended.`; ch.spells.concentratingOn = null; }
  toast(`RAGE! ${sign(rageDamage(ch))} Strength damage, resistance to bludgeoning/piercing/slashing, advantage on STR checks & saves.${extra}`, 5000);
}
// does this weapon get rage damage? (worked-out weapons only: Strength, not a ranged weapon)
function rageWeapon(ch, w) {
  if (!ch.combat.raging || !w.auto) return false;
  const p = " " + (w.auto.props || "") + " ";
  if (w.auto.ab && w.auto.ab !== "str" && w.auto.ab !== "auto" && w.auto.ab !== "") return false;
  if (p.includes(" a ")) return false;
  if (p.includes(" f ") && (!w.auto.ab || w.auto.ab === "auto") && Calc.abilityMod(ch, "dex") > Calc.abilityMod(ch, "str")) return false;
  return true;
}

/* Max HP follows "+1 HP per level" traits (Dwarven Toughness, Draconic Resilience) and CON
   changes: take hpBase() before a change, hpFollow() after — the difference goes onto combat.hpMax
   (so it syncs like level-up HP) and a toast says why. Hand-typed HP is still yours to edit. */
function hpBase(ch) { return { trait: Calc.hpTraitBonus(ch), con: Calc.abilityMod(ch, "con"), lvl: Calc.totalLevel(ch) }; }
function hpFollow(ch, before, quiet) {
  const a = hpBase(ch);
  const dT = a.trait - before.trait, dC = (a.con - before.con) * a.lvl, d = dT + dC;
  if (!d) return 0;
  // a shape-shift link shares HP but not abilities — CON there belongs to the other form
  const conOk = !(ch.link && ch.link.groups && ch.link.groups.physical && !ch.link.groups.mental);
  const delta = conOk ? d : dT; if (!delta) return 0;
  ch.combat.hpMax = Math.max(1, (ch.combat.hpMax || 0) + delta);
  ch.combat.hpCur = Math.max(0, Math.min(Calc.maxHP(ch), (ch.combat.hpCur || 0) + Math.max(0, delta)));
  const why = [dT ? `${sign(dT)} from ${Calc.hasFeature(ch, "dwarven toughness") && Calc.hasFeature(ch, "draconic resilience") ? "your HP traits" : Calc.hasFeature(ch, "dwarven toughness") ? "Dwarven Toughness" : Calc.hasFeature(ch, "draconic resilience") ? "Draconic Resilience" : "removing an HP trait"}` : "", conOk && dC ? `${sign(dC)} from your CON modifier × ${a.lvl} levels` : ""].filter(Boolean).join(", ");
  if (!quiet) toast(`Max HP ${sign(delta)} (${why}) — now ${Calc.maxHP(ch)}. You can still edit it on the Combat tab.`, 5000);
  return delta;
}
let _conEdit = null; // {id, base} while the CON box on the Stats tab is being typed in
function goDown(ch) {
  if (!(ch.conditions || []).some((x) => x.name === "Unconscious")) (ch.conditions = ch.conditions || []).push({ name: "Unconscious", rounds: null, auto: true });
  const lost = [];
  if (ch.spells.concentratingOn) { const sp = findSpell(ch, ch.spells.concentratingOn); lost.push(`concentration on ${esc(sp ? sp.name : "your spell")}`); ch.spells.concentratingOn = null; }
  if (ch.combat.raging) { ch.combat.raging = false; lost.push("your rage"); }
  toast(`Down to 0 HP — Unconscious. Make death saves on your turns.${lost.length ? " Ended: " + lost.join(", ") + "." : ""}`, 6000);
}
actions.relentlessYes = (el) => {
  const ch = Store.active(); const re = (ch.resources || []).find((r) => r.id === actions._relentless);
  if (re) re.used = Math.min(re.max, re.used + 1);
  ch.combat.hpCur = 1; closeModal(); commit(); toast("Relentless Endurance — you stay up at 1 HP.");
  maybeConcentration(ch, +el.dataset.d || 0);
};
actions.relentlessNo = () => { const ch = Store.active(); closeModal(); goDown(ch); commit(); };
const POTION_RE = /\b(potion|elixir|philter)\b/i;
function healPotionDice(name) {
  if (!/potion/i.test(name) || !/heal/i.test(name)) return null; // "Potion of Healing", "Greater healing potion"…
  return /supreme/i.test(name) ? "10d4+20" : /superior/i.test(name) ? "8d4+8" : /greater/i.test(name) ? "4d4+4" : "2d4+2";
}
// use one of a stack; the last one leaves the inventory
function consumeItem(ch, it) {
  const q = (+it.qty || 1) - 1;
  if (q <= 0) ch.inventory = ch.inventory.filter((x) => x !== it); else it.qty = q;
}
function applyHeal(n) {
  n = Math.max(0, n | 0); if (!n) return;
  const ch = Store.active(); const prev = ch.combat.hpCur; ch.combat.hpCur = Math.min(Calc.maxHP(ch), ch.combat.hpCur + n);
  toast(`Healed ${n}.`); hpAfter(ch, prev, 0); commit();
}
function amountPrompt(title, label, cb) {
  // the title doubles as the button ("Take damage") unless it's a question or a "X — name" heading
  const btn = /[?—]/.test(title) ? "OK" : title;
  modal(title, `
    <label class="fld"><span>${esc(label)}</span><input id="amt-in" type="number" inputmode="numeric" min="0" placeholder="type a number"></label>
    <div class="modal-btns"><button class="btn primary" data-act="amtApply">${esc(btn)}</button></div>`, () => {
      const i = $("#amt-in"); if (i) { i.focus(); i.addEventListener("keydown", (e) => { if (e.key === "Enter") actions.amtApply(); }); }
    });
  actions._amtCb = cb;
}
actions.amtApply = () => { const n = parseInt($("#amt-in").value, 10) || 0; const cb = actions._amtCb; actions._amtCb = null; closeModal(); if (cb) cb(n); };

function maybeConcentration(ch, dmg) {
  if (!dmg || !ch.spells.concentratingOn) return;
  const dc = Math.max(10, Math.floor(dmg / 2));
  const sp = findSpell(ch, ch.spells.concentratingOn);
  // wild-shaped: the beast's Constitution, plus your proficiency if you have it in CON saves
  const form = ch.shape && ch.shape.active, fdef = form && form.source === "wildshape" ? creatureDef(form) : null;
  const bonus = fdef && fdef.abilities ? Calc.mod(fdef.abilities.con) + (ch.saveProf.con ? Calc.prof(ch) : 0) : Calc.saveBonus(ch, "con");
  const adv = [...new Set([...Calc.advSources(ch, "save.con"), ...Calc.advSources(ch, "save.concentration")])];
  modal("Concentration", `
    <p>Took <b>${dmg}</b> damage while concentrating on <b>${esc(sp?.name || "a spell")}</b>.</p>
    <p>Make a Constitution save vs <b>DC ${dc}</b> — your CON save ${sign(bonus)}${adv.length ? `, advantage from ${adv.map(esc).join(", ")}` : ""}.</p>
    <div class="modal-btns">
      <button class="btn primary" data-act="closeModal">Kept it</button>
      <button class="btn danger" data-act="concDrop">Lost it</button>
    </div>`);
}
actions.sumConcToggle = () => { const k = "conc-spell"; if (ui.sumCollapsed.has(k)) ui.sumCollapsed.delete(k); else ui.sumCollapsed.add(k); render(); };
actions.concDrop = () => { const ch = Store.active(); ch.spells.concentratingOn = null; closeModal(); commit(); toast("Concentration lost."); };
actions.castSpell = (el) => {
  const ch = Store.active(); const min = +el.dataset.lvl; const slots = Calc.spellSlots(ch);
  if (ch.combat.raging) toast("Heads-up: you can't cast spells while raging (rules) — casting anyway.", 4000);
  actions._castId = el.dataset.id;
  const avail = []; for (let i = min; i <= 9; i++) if (slots[i].max - slots[i].used > 0) avail.push(i);
  // Warlock Pact Magic slots are a separate pool (always cast at the pact level)
  const pact = Calc.pactMagic(ch);
  if (pact && pact.level >= min && pact.used < pact.max) avail.unshift("pact");
  if (!avail.length) { toast("No slots of level " + min + "+ left."); return; }
  if (avail.length === 1) { spendSlot(avail[0]); return; }
  modal("Cast at which level?", `<div class="modal-btns">${avail.map((i) => i === "pact"
    ? `<button class="btn" data-act="spend" data-lvl="pact">Pact slot (level ${pact.level}) · ${pact.max - pact.used} left</button>`
    : `<button class="btn" data-act="spend" data-lvl="${i}">Level ${i} · ${slots[i].max - slots[i].used} left</button>`).join("")}</div>`);
};
actions.spend = (el) => spendSlot(el.dataset.lvl === "pact" ? "pact" : +el.dataset.lvl);
function spendSlot(lvl) {
  const ch = Store.active(); closeModal();
  let what;
  if (lvl === "pact") { ch.spells.pact.used = (ch.spells.pact.used || 0) + 1; what = `a Pact slot (level ${Calc.pactMagic(ch).level})`; }
  else { ch.spells.slots[lvl].used++; what = `a level ${lvl} slot`; }
  // casting a concentration spell starts concentrating on it (and ends any other)
  const sp = actions._castId ? findSpell(ch, actions._castId) : null; actions._castId = null;
  let extra = "";
  if (sp && sp.concentration) {
    const prev = ch.spells.concentratingOn && ch.spells.concentratingOn !== sp.id ? findSpell(ch, ch.spells.concentratingOn) : null;
    ch.spells.concentratingOn = sp.id;
    extra = ` Concentrating on ${sp.name}${prev ? ` (${prev.name} ended)` : ""}.`;
  }
  if (sp && /reaction/i.test(sp.casting_time || "")) ch.combat.reactionUsed = true;
  if (sp && sp.name === "Shield") { ch.combat.shieldSpell = true; extra += " AC +5 until your next turn."; }
  commit();
  toast(`Cast — spent ${what}.${extra}`);
}
/* (Heroic) Inspiration: one tap to gain it, one tap to spend it (reroll any one die you roll, keep the new roll).
   You can only have one at a time. Shared with the DM via _view.insp. */
actions.inspToggle = () => {
  const ch = Store.active(); const c = ch.combat; const nm = ch.edition === "2024" ? "Heroic Inspiration" : "Inspiration";
  if (c.inspiration) {
    c.inspiration = false; commit();
    toast(`${nm} spent — ${ch.edition === "2024" ? "reroll one die you just rolled and use the new roll" : "take advantage on that roll"}. <button class="toast-btn" data-act="inspUndo">Undo</button>`, 6000);
  } else { c.inspiration = true; commit(); toast(`${nm} gained ✦ — you can hold one at a time.`); }
  if (window.LINK) LINK.schedulePush(ch);
};
actions.inspUndo = () => { const ch = Store.active(); ch.combat.inspiration = true; commit(); if (window.LINK) LINK.schedulePush(ch); toast("Inspiration back."); };
/* ammunition on ranged weapons: −1 per shot, +1, tap the number to set it; "recover" gives back half of
   what was shot since the last recover (the rule for finding ammo after a fight) */
const ammoW = (el) => (Store.active().weapons || []).find((w) => w.id === el.dataset.id);
actions.ammoShoot = (el) => { const w = ammoW(el); if (!w || !(w.ammo > 0)) return; w.ammo -= 1; w.ammoSpent = (w.ammoSpent || 0) + 1; commit(); if (w.ammo === 0) toast(`Out of ${esc((w.ammoName || "ammo").toLowerCase())}!`); };
actions.ammoAdd = (el) => { const w = ammoW(el); if (!w) return; w.ammo = (w.ammo || 0) + 1; commit(); };
actions.ammoSet = (el) => { const w = ammoW(el); if (!w) return; amountPrompt(`${w.ammoName || "Ammo"} — ${w.name}`, "How many do you have?", (n) => { w.ammo = Math.max(0, n | 0); w.ammoSpent = 0; closeModal(); commit(); }); };
actions.ammoRecover = (el) => { const w = ammoW(el); if (!w || !w.ammoSpent) return; const back = Math.floor(w.ammoSpent / 2); w.ammo = (w.ammo || 0) + back; w.ammoSpent = 0; commit(); toast(`Recovered ${back} ${esc((w.ammoName || "ammo").toLowerCase())} (half of what you shot).`); };
/* ---- Print / save as PDF: a plain black-on-white sheet built from the same numbers as the app.
   It's put in #print-sheet (only visible when printing, see @media print) and the phone's own
   print dialog does the rest ("Save as PDF" on Android/iOS/desktop). ---- */
function printSheetHtml(ch) {
  const c = ch.combat, ab = RULES.ABILITIES, P = Calc.prof(ch);
  const box = (n) => n > 0 ? `<span class="pr-boxes">${"☐".repeat(Math.min(n, 30))}</span>` : "";
  const row = (l, v) => `<div class="pr-kv"><b>${v}</b><span>${l}</span></div>`;
  const abil = ab.map((a) => `<div class="pr-ab"><span>${a.toUpperCase()}</span><b>${sign(Calc.abilityMod(ch, a))}</b><em>${ch.abilities[a]}</em></div>`).join("");
  const saves = ab.map((a) => `<li>${ch.saveProf[a] ? "●" : "○"} ${sign(Calc.saveBonus(ch, a))} ${RULES.ABILITY_NAMES[a]}</li>`).join("");
  const skills = Object.keys(RULES.SKILLS).map((k) => { const p = ch.skillProf[k] || 0; return `<li>${p === 2 ? "◉" : p ? "●" : "○"} ${sign(Calc.skillBonus(ch, k))} ${esc(k)} <em>${RULES.SKILLS[k].toUpperCase()}</em></li>`; }).join("");
  const weapons = (ch.weapons || []).map((w) => `<tr><td>${esc(w.name)}</td><td>${w.atk !== "" && w.atk != null ? sign(+w.atk + Calc.featBonus(ch, "weaponAttack")) : "—"}</td><td>${esc(w.damage || "")} ${esc(w.damageType || "")}</td><td>${esc(w.notes || "")}${w.ammo != null ? ` · ${esc(w.ammoName || "ammo")}: ${w.ammo}` : ""}</td></tr>`).join("");
  const res = (ch.resources || []).map((r) => `<li><b>${esc(r.name)}</b> ${box(r.max)} <em>${r.resetOn === "short" ? "short rest" : r.resetOn === "long" ? "long rest" : esc(r.resetOn || "")}</em></li>`).join("");
  const feats = (ch.features || []).map((f) => `<div class="pr-feat"><b>${esc(f.name)}</b>${f.desc ? ` — ${esc(f.desc)}` : ""}</div>`).join("");
  const profs = PROF_TOPICS.map((t) => { const l = profList(ch, t.key); return l.length ? `<div><b>${t.label}:</b> ${l.map(esc).join(", ")}</div>` : ""; }).join("");
  // spells: everything prepared, known or granted by the subclass, by level
  let spellsHtml = "";
  if (Calc.isCaster(ch) || (ch.customSpells || []).length) {
    const ids = new Set([...(ch.spells.prepared || []), ...(ch.spells.known || [])]);
    const list = [...ids].map((id) => findSpell(ch, id)).filter(Boolean);
    try { subclassSpells(ch).forEach((s) => { if (!list.some((x) => x.id === s.id)) list.push(s); }); } catch (e) {}
    const slots = Calc.spellSlots(ch); const pact = Calc.pactMagic(ch);
    const byL = {}; list.forEach((s) => (byL[s.level] = byL[s.level] || []).push(s));
    const lv = Object.keys(byL).map(Number).sort((x, y) => x - y);
    spellsHtml = `<h3>Spells</h3><div class="pr-row">${row("Save DC", Calc.spellSaveDC(ch))}${row("Spell attack", sign(Calc.spellAttack(ch)))}</div>
      <div class="pr-slots">${[1, 2, 3, 4, 5, 6, 7, 8, 9].filter((i) => slots[i].max > 0).map((i) => `<span>L${i} ${box(slots[i].max)}</span>`).join("")}${pact && pact.max ? `<span>Pact (L${pact.level}) ${box(pact.max)}</span>` : ""}</div>
      ${lv.map((l) => `<div class="pr-spl"><b>${l === 0 ? "Cantrips" : "Level " + l}:</b> ${byL[l].sort((x, y) => x.name.localeCompare(y.name)).map((s) => `${esc(s.name)}${s.concentration ? " <i>(C)</i>" : ""}${s.ritual ? " <i>(R)</i>" : ""}`).join(", ")}</div>`).join("") || '<p class="pr-muted">No spells prepared or known yet.</p>'}`;
  }
  const items = (ch.inventory || []).map((i) => `${esc(i.name)}${i.qty > 1 ? " ×" + i.qty : ""}${i.equipped ? " (equipped)" : ""}${i.attuned ? " ◆" : ""}`).join(", ");
  const bag = (ch.bag || []).map((i) => `${esc(i.name)}${i.qty > 1 ? " ×" + i.qty : ""}`).join(", ");
  const cur = ch.currency || {};
  const coins = ["pp", "gp", "ep", "sp", "cp"].filter((k) => +cur[k]).map((k) => `${cur[k]} ${k.toUpperCase()}`).join(" · ");
  const hd = Object.entries(Calc.hitDicePool(ch)).map(([d, n]) => `${n}d${d}`).join(" + ");
  return `<div class="pr-page">
    <header class="pr-head"><h1>${esc(ch.name)}</h1><p>${ch.race && ch.race.name ? esc(ch.race.name) + " · " : ""}${esc(classSummary(ch))}${ch.subclass ? " (" + esc(ch.subclass) + ")" : ""} · level ${Calc.totalLevel(ch)} · ${ch.edition} rules</p></header>
    <div class="pr-row">${row("AC", Calc.armorClass(ch))}${row("Max HP", Calc.maxHP(ch))}${row("HP now", "<span class='pr-blank'></span>")}${row("Speed", Calc.speed(ch) + " ft")}${row("Initiative", sign(Calc.initiative(ch)))}${row("Proficiency", sign(P))}${row("Passive Perc.", Calc.passivePerception(ch))}${row("Hit dice", hd)}</div>
    <div class="pr-abil">${abil}</div>
    <div class="pr-cols"><div><h3>Saving throws</h3><ul class="pr-list">${saves}</ul><h3>Death saves</h3><p>Successes ☐☐☐ &nbsp; Failures ☐☐☐ &nbsp; ${ch.edition === "2024" ? "Heroic Inspiration" : "Inspiration"} ☐</p>${res ? `<h3>Trackers</h3><ul class="pr-list">${res}</ul>` : ""}</div>
      <div><h3>Skills</h3><ul class="pr-list pr-skills">${skills}</ul><p class="pr-muted">● proficient · ◉ expertise</p></div></div>
    ${weapons ? `<h3>Weapons &amp; attacks</h3><table class="pr-table"><tr><th>Name</th><th>Hit</th><th>Damage</th><th>Notes</th></tr>${weapons}</table>` : ""}
    ${spellsHtml}
    ${feats ? `<h3>Features &amp; traits</h3><div class="pr-feats">${feats}</div>` : ""}
    ${profs ? `<h3>Proficiencies &amp; languages</h3><div class="pr-small">${profs}</div>` : ""}
    <h3>Equipment</h3><div class="pr-small">${items || "—"}${bag ? `<br><b>Bag of Holding:</b> ${bag}` : ""}${coins ? `<br><b>Coins:</b> ${coins}` : ""}</div>
    <footer class="pr-foot">Printed from Grimoire · ${new Date().toLocaleDateString()}</footer>
  </div>`;
}
actions.printSheet = () => {
  const ch = Store.active(); if (!ch) return;
  closeModal();
  let el = document.getElementById("print-sheet");
  if (!el) { el = document.createElement("div"); el.id = "print-sheet"; document.body.appendChild(el); }
  el.innerHTML = printSheetHtml(ch);
  const prevTitle = document.title; document.title = (ch.name || "Character") + " — character sheet"; // the PDF's file name
  const done = () => { document.title = prevTitle; window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  setTimeout(() => { try { window.print(); } catch (e) { toast("This browser can't print — try Chrome or Safari."); } }, 60);
};
actions.turnsOpen = () => { modal("Turn order", turnListHtml(TURNS.fightFor(Store.active())) + `<p class="muted small">From your DM's tracker — updates by itself.</p>`); };
// reaction: tap to mark it used; tap again when your turn starts (that also ends the Shield spell)
actions.reactionToggle = () => { const c = Store.active().combat; if (c.reactionUsed) { c.reactionUsed = false; c.shieldSpell = false; } else c.reactionUsed = true; commit(); };
actions.shieldEnd = () => { Store.active().combat.shieldSpell = false; commit(); };
actions.startConc = (el) => { const ch = Store.active(); const id = el.dataset.id; if (ch.spells.concentratingOn && ch.spells.concentratingOn !== id) { const prev = findSpell(ch, ch.spells.concentratingOn)?.name || "another spell"; if (!confirm(`You're already concentrating on ${prev}. Switch concentration?`)) return; } ch.spells.concentratingOn = id; commit(); closeModal(); toast("Now concentrating. If you take damage you'll be prompted to keep or drop it."); };

/* ---------- subclass spell picker (player enters their own owned content) ---------- */
function subListHtml(ch, q) {
  const set = new Set(ch.subSpells || []);
  let pool = spellPool(ch);
  if (q) pool = pool.filter((s) => s.name.toLowerCase().includes(q.toLowerCase()));
  pool = pool.slice().sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)).slice(0, 250);
  return pool.map((s) => `<button class="spell-main pick ${set.has(s.id) ? "on" : ""}" data-act="ssToggle" data-id="${esc(s.id)}">
      <span class="sp-name">${set.has(s.id) ? "✓ " : ""}${esc(s.name)}</span>
      <span class="sp-meta">${s.level === 0 ? "Cantrip" : "L" + s.level} · ${esc(s.school)}</span>
    </button>`).join("") || `<p class="muted pad">No match.</p>`;
}
actions.editSubSpells = () => {
  const ch = Store.active();
  modal(`${ch.subclass} — spells`, `
    <p class="muted small">Tick the spells your subclass grants. Adding them confirms you <b>own the source book</b>; they then behave like always-prepared subclass spells. (Grimoire bundles only the free SRD content.)</p>
    <input id="ss-q" type="search" placeholder="Search spells…" data-act="ssSearch">
    <div id="ss-list" class="spell-rows pick-list">${subListHtml(ch, "")}</div>
    <div class="modal-btns"><button class="btn primary" data-act="ssDone">Done</button></div>`);
};
actions.ssSearch = (el) => { const l = $("#ss-list"); if (l) l.innerHTML = subListHtml(Store.active(), el.value); };
actions.ssToggle = (el) => {
  const ch = Store.active(); if (!ch.subSpells) ch.subSpells = []; const id = el.dataset.id;
  const i = ch.subSpells.indexOf(id); if (i >= 0) ch.subSpells.splice(i, 1); else ch.subSpells.push(id);
  Store.touch(); if (window.LINK) LINK.schedulePush(ch);
  const l = $("#ss-list"); if (l) l.innerHTML = subListHtml(ch, $("#ss-q") ? $("#ss-q").value : "");
};
actions.ssDone = () => { closeModal(); render(); };

/* ---------- character photo ---------- */
actions.charPhoto = () => {
  const ch = Store.active();
  modal("Character photo", `
    ${ch.portrait ? `<img src="${ch.portrait}" class="portrait-preview" alt="">` : '<p class="muted small">No photo yet. A small copy is stored on this device.</p>'}
    <div class="modal-btns">
      <button class="btn primary" data-act="photoPick">${ch.portrait ? "Change photo" : "Add photo"}</button>
      ${ch.portrait ? `<button class="btn danger" data-act="photoRemove">Remove</button>` : ""}
    </div>`);
};
actions.photoPick = () => {
  const inp = document.createElement("input"); inp.type = "file"; inp.accept = "image/*";
  inp.onchange = () => {
    const f = inp.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => { const img = new Image(); img.onload = () => { Store.active().portrait = downscaleImage(img, 1024); commit(); if (window.LINK) LINK.schedulePush(Store.active()); closeModal(); toast("Photo added."); }; img.onerror = () => toast("Couldn't read that image."); img.src = r.result; };
    r.readAsDataURL(f);
  };
  inp.click();
};
actions.photoRemove = () => { const ch = Store.active(); ch.portrait = ""; commit(); if (window.LINK) LINK.schedulePush(ch); closeModal(); };

/* ===================================================================== */
/*  SESSION BOOK (per-character journal: text + photos + drawings)        */
/*  Text/metadata live in the character (localStorage); image blobs live  */
/*  in IndexedDB (Media), so they never blow the small localStorage cap.  */
/* ===================================================================== */
function activeSession() { const ch = Store.active(); return ch && (ch.sessions || []).find((s) => s.id === ui.sessionId); }

actions.newSession = () => {
  const ch = Store.active(); if (!ch.sessions) ch.sessions = [];
  const d = new Date();
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const s = { id: "s" + Gx.uid(), date: iso, title: "", text: "", media: [] };
  ch.sessions.push(s); Store.save();
  ui.sessionId = s.id; ui.screen = "session"; render();
};
actions.openSession = (el) => { ui.sessionId = el.dataset.id; ui.screen = "session"; render(); };
actions.sessionBack = () => { ui.screen = "sheet"; ui.tab = "notes"; ui.sessionId = null; render(); };
actions.sessionTitle = (el) => { const s = activeSession(); if (s) { s.title = el.value; Store.save(); } };
actions.sessionDate = (el) => { const s = activeSession(); if (s) { s.date = el.value; Store.save(); } };
actions.sessionText = (el) => { const s = activeSession(); if (s) { s.text = el.value; Store.save(); } };
actions.sessionDelete = (el) => {
  const ch = Store.active(); const s = (ch.sessions || []).find((x) => x.id === el.dataset.id); if (!s) return;
  confirmDelete(`Delete this session${s.title ? ` “${s.title}”` : ""} and its photos/drawings?`, async () => {
    for (const m of (s.media || [])) { try { await Media.del(m.id); } catch (e) {} }
    ch.sessions = ch.sessions.filter((x) => x.id !== s.id); Store.save();
    ui.screen = "sheet"; ui.tab = "notes"; ui.sessionId = null; render();
  });
};
async function addSessionMedia(sid, type, dataUrl) {
  const ch = Store.active(); const s = (ch.sessions || []).find((x) => x.id === sid); if (!s) return;
  const id = "m" + Gx.uid();
  await Media.put({ id, charId: ch.id, type, data: dataUrl, created: nowStamp() });
  if (!s.media) s.media = []; s.media.push({ id, type, caption: "" });
  Store.save(); render(); toast(type === "photo" ? "Photo added." : "Drawing saved.");
}
actions.sessionAddPhoto = (el) => {
  const sid = el.dataset.id;
  const inp = document.createElement("input"); inp.type = "file"; inp.accept = "image/*";
  inp.onchange = () => {
    const f = inp.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => { const img = new Image(); img.onload = async () => { try { await addSessionMedia(sid, "photo", downscaleImage(img, 1280)); } catch (e) { toast("Couldn't save the photo (storage full?)."); } }; img.onerror = () => toast("Couldn't read that image."); img.src = r.result; };
    r.readAsDataURL(f);
  };
  inp.click();
};
actions.sessionDraw = (el) => {
  const sid = el.dataset.id;
  openDrawPad((dataUrl) => addSessionMedia(sid, "drawing", dataUrl)); // errors propagate to the pad so it keeps your art
};
actions.mediaView = async (el) => {
  let rec = null; try { rec = await Media.get(el.dataset.mid); } catch (e) {}
  if (!rec) { toast("Image not found on this device."); return; }
  modal("", `<img class="media-full" src="${rec.data}" alt=""><div class="modal-btns"><button class="btn" data-act="closeModal">Close</button></div>`);
};
actions.dmGiftView = async (el) => {
  const ch = Store.active(); const g = (ch.dmGifts || []).find((x) => x.id === el.dataset.gid); if (!g) return;
  let rec = null; try { rec = await Media.get(g.mediaId); } catch (e) {}
  if (!rec) { toast("Image not found on this device."); return; }
  modal(`From ${g.from || "your DM"}`, `<img class="media-full" src="${rec.data}" alt="">${g.caption ? `<p class="muted small">${esc(g.caption)}</p>` : ""}<div class="modal-btns"><button class="btn" data-act="closeModal">Close</button></div>`);
};
actions.dmGiftDelete = (el) => {
  const gid = el.dataset.gid;
  confirmDelete("Delete this gift?", async () => { const ch = Store.active(); const g = (ch.dmGifts || []).find((x) => x.id === gid); if (g) { try { await Media.del(g.mediaId); } catch (e) {} } ch.dmGifts = (ch.dmGifts || []).filter((x) => x.id !== gid); Store.save(); render(); });
};
actions.mediaDelete = (el) => {
  const sid = el.dataset.sid, mid = el.dataset.mid;
  confirmDelete("Delete this picture?", async () => {
    const ch = Store.active(); const s = (ch.sessions || []).find((x) => x.id === sid); if (!s) return;
    try { await Media.del(mid); } catch (e) {}
    s.media = (s.media || []).filter((m) => m.id !== mid); Store.save(); render();
  });
};
// after a session screen renders, fill thumbnails from IndexedDB (async)
async function hydrateSessionMedia() {
  for (const img of document.querySelectorAll("img[data-mid]")) {
    const cached = Media.peek(img.dataset.mid);
    if (cached) { img.src = cached; continue; }
    try { const rec = await Media.get(img.dataset.mid); if (rec && document.contains(img)) img.src = rec.data; } catch (e) {}
  }
}

/* ---------- Drawing pad: finger sketch, optional photo/map underneath ---------- */
function openDrawPad(onSave) {
  const COLORS = ["#1c1430", "#ffffff", "#e23b3b", "#2e7d32", "#1f6feb", "#f5a623"];
  const SIZES = [3, 6, 12], SIZE_L = ["S", "M", "L"];
  const wrap = document.createElement("div");
  wrap.className = "drawpad";
  wrap.innerHTML = `
    <div class="dp-bar dp-top">
      <button class="dp-btn" data-dp="cancel">Cancel</button>
      <span class="dp-colors">${COLORS.map((c, i) => `<button class="dp-color${i === 0 ? " on" : ""}" data-dp="color" data-c="${c}" style="background:${c}"></button>`).join("")}</span>
      <button class="dp-btn primary" data-dp="save">Save</button>
    </div>
    <div class="dp-canvas-wrap"><canvas class="dp-canvas"></canvas></div>
    <div class="dp-bar dp-bottom">
      <button class="dp-btn" data-dp="pen">Pen</button>
      <button class="dp-btn" data-dp="erase">Eraser</button>
      <button class="dp-btn" data-dp="size">Size: M</button>
      <button class="dp-btn" data-dp="undo">Undo</button>
      <button class="dp-btn" data-dp="clear">Clear</button>
      <button class="dp-btn" data-dp="photo">Photo/map</button>
    </div>`;
  document.body.appendChild(wrap);

  const canvas = wrap.querySelector(".dp-canvas"), ctx = canvas.getContext("2d");
  const strokesCv = document.createElement("canvas"), sctx = strokesCv.getContext("2d");
  let bgImg = null, color = COLORS[0], erasing = false, sizeIdx = 1;
  let strokes = [], cur = null, drawing = false;

  function drawBg() {
    ctx.fillStyle = "#fffdf7"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (bgImg) { const s = Math.min(canvas.width / bgImg.width, canvas.height / bgImg.height); const w = bgImg.width * s, h = bgImg.height * s; ctx.drawImage(bgImg, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h); }
  }
  function composite() { drawBg(); ctx.drawImage(strokesCv, 0, 0); }
  function seg(a, b, st) { sctx.lineCap = "round"; sctx.lineJoin = "round"; sctx.globalCompositeOperation = st.erase ? "destination-out" : "source-over"; sctx.strokeStyle = st.color; sctx.lineWidth = st.size; sctx.beginPath(); sctx.moveTo(a.x, a.y); sctx.lineTo(b.x, b.y); sctx.stroke(); }
  function dot(p, st) { sctx.globalCompositeOperation = st.erase ? "destination-out" : "source-over"; sctx.fillStyle = st.color; sctx.beginPath(); sctx.arc(p.x, p.y, st.size / 2, 0, Math.PI * 2); sctx.fill(); }
  function paint(st) { if (st.pts.length === 1) dot(st.pts[0], st); else for (let i = 1; i < st.pts.length; i++) seg(st.pts[i - 1], st.pts[i], st); }
  function redraw() { sctx.clearRect(0, 0, strokesCv.width, strokesCv.height); sctx.globalCompositeOperation = "source-over"; for (const st of strokes) paint(st); composite(); }
  function fit() { const el = wrap.querySelector(".dp-canvas-wrap"); const w = el.clientWidth, h = el.clientHeight; canvas.width = w; canvas.height = h; strokesCv.width = w; strokesCv.height = h; redraw(); }
  function pos(e) { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  function markTool() { wrap.querySelector('[data-dp="pen"]').classList.toggle("on", !erasing); wrap.querySelector('[data-dp="erase"]').classList.toggle("on", erasing); }

  canvas.addEventListener("pointerdown", (e) => { e.preventDefault(); try { canvas.setPointerCapture(e.pointerId); } catch (x) {} drawing = true; cur = { color, size: SIZES[sizeIdx], erase: erasing, pts: [pos(e)] }; strokes.push(cur); dot(cur.pts[0], cur); composite(); });
  canvas.addEventListener("pointermove", (e) => { if (!drawing) return; e.preventDefault(); const p = pos(e); const a = cur.pts[cur.pts.length - 1]; cur.pts.push(p); seg(a, p, cur); composite(); });
  const end = () => { drawing = false; cur = null; };
  canvas.addEventListener("pointerup", end); canvas.addEventListener("pointercancel", end);

  function pickBg() { const inp = document.createElement("input"); inp.type = "file"; inp.accept = "image/*"; inp.onchange = () => { const f = inp.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => { const im = new Image(); im.onload = () => { bgImg = im; redraw(); }; im.src = r.result; }; r.readAsDataURL(f); }; inp.click(); }
  function close() { wrap.remove(); window.removeEventListener("resize", fit); }
  async function save() {
    const out = document.createElement("canvas"); out.width = canvas.width; out.height = canvas.height; const o = out.getContext("2d");
    o.fillStyle = "#fffdf7"; o.fillRect(0, 0, out.width, out.height);
    if (bgImg) { const s = Math.min(out.width / bgImg.width, out.height / bgImg.height); const w = bgImg.width * s, h = bgImg.height * s; o.drawImage(bgImg, (out.width - w) / 2, (out.height - h) / 2, w, h); }
    o.drawImage(strokesCv, 0, 0);
    const data = out.toDataURL("image/jpeg", 0.85);
    const btn = wrap.querySelector('[data-dp="save"]'); if (btn) { btn.disabled = true; btn.textContent = "Saving…"; }
    try { await onSave(data); close(); }   // only close on success so the drawing isn't lost if storage fails
    catch (e) { if (btn) { btn.disabled = false; btn.textContent = "Save"; } toast("Couldn't save — storage may be full. Your drawing is still here."); }
  }

  wrap.addEventListener("click", (e) => {
    const b = e.target.closest("[data-dp]"); if (!b) return;
    const a = b.dataset.dp;
    if (a === "cancel") close();
    else if (a === "save") save();
    else if (a === "color") { color = b.dataset.c; erasing = false; wrap.querySelectorAll(".dp-color").forEach((x) => x.classList.toggle("on", x === b)); markTool(); }
    else if (a === "pen") { erasing = false; markTool(); }
    else if (a === "erase") { erasing = true; markTool(); }
    else if (a === "size") { sizeIdx = (sizeIdx + 1) % SIZES.length; b.textContent = "Size: " + SIZE_L[sizeIdx]; }
    else if (a === "undo") { strokes.pop(); redraw(); }
    else if (a === "clear") { strokes = []; redraw(); }
    else if (a === "photo") pickBg();
  });
  window.addEventListener("resize", fit);
  requestAnimationFrame(() => { fit(); markTool(); });
}

/* ===================================================================== */
/*  SUMMONS — per-character; SRD library + custom; HP management in/out of combat */
/* ===================================================================== */
/* shapechangers (werebear, werewolf, vampire…) come in the SRD as one stat block per form
   ("Werebear, Bear Form"). Like D&D Beyond, they become ONE creature with a form switch: the forms
   share hit points, and switching swaps AC, speed, attacks, actions etc. Old names keep working
   through Grimoire.formAlias (saved summons, encounters, favourites). */
const FORM_DEFAULTS = ["Human", "Vampire"];
function mergeCreatureForms(lib) {
  const groups = new Map(), out = [];
  Grimoire.formAlias = {};
  for (const d of lib) {
    const m = /^(.*), (\w+) Form$/.exec(d.name || "");
    if (!m) { out.push(d); continue; }
    if (!groups.has(m[1])) { groups.set(m[1], []); out.push({ _formGroup: m[1] }); }
    groups.get(m[1]).push({ key: m[2], def: d });
    Grimoire.formAlias[d.name.toLowerCase()] = { name: m[1], form: m[2] };
  }
  return out.map((d) => {
    if (!d._formGroup) return d;
    const forms = groups.get(d._formGroup).sort((a, b) => (FORM_DEFAULTS.includes(b.key) - FORM_DEFAULTS.includes(a.key)) || a.key.localeCompare(b.key));
    return { ...forms[0].def, name: d._formGroup, forms, formDefault: forms[0].key };
  });
}
// a creature's stat block in one of its forms (or the def itself if it has no forms)
function creatureInForm(def, form) {
  if (!def || !def.forms) return def;
  const f = def.forms.find((x) => x.key === form) || def.forms[0];
  return { ...f.def, name: def.name, forms: def.forms, formDefault: def.formDefault, form: f.key };
}
// old per-form name ("Werebear, Bear Form") → { name: "Werebear", form: "Bear" }, else null
function formAliasOf(name) { return (Grimoire.formAlias || {})[String(name || "").toLowerCase()] || null; }
// set a summon / DM combatant to another form: same HP, new AC/speed/attacks
function applyCreatureForm(x, def, form) {
  const f = creatureInForm(def, form); if (!f) return;
  x.form = f.form; x.ref = def.name; x.ac = f.ac;
  if (/, \w+ Form$/.test(x.name || "")) x.name = def.name;
  if ("speed" in x) x.speed = f.speed || "";
  if ("attacks" in x) x.attacks = JSON.parse(JSON.stringify(f.attacks || [])).map((a) => x._thrallDmg ? { ...a, damage: adjustDamage(a.damage, x._thrallDmg) } : a);
}
function activeSummon(id) { const ch = Store.active(); return ch && (ch.summons || []).find((s) => s.id === id); }
function makeSummon(def, count) {
  const fd = def.forms ? creatureInForm(def, def.formDefault) : def;
  return { id: "sm" + Gx.uid(), name: def.name, ref: def.name, ...(def.forms ? { form: fd.form } : {}), ac: fd.ac, speed: fd.speed || "", attacks: JSON.parse(JSON.stringify(fd.attacks || [])), hpMax: def.hp, hd: def.hd || null, hps: Array(Math.max(1, count | 0)).fill(def.hp), notes: def.notes || "", icon: def.icon || "", photo: null, conc: false };
}
// adjust a damage string's flat modifier by delta (e.g. Undead Thralls +PB to damage)
function adjustDamage(dmg, delta) {
  if (!dmg || !delta) return dmg;
  const m = String(dmg).match(/^(\d*d\d+)\s*([+-]\s*\d+)?(.*)$/i);
  if (m) { const mod = (m[2] ? parseInt(m[2].replace(/\s/g, ""), 10) : 0) + delta; return m[1] + (mod ? (mod > 0 ? "+" : "") + mod : "") + (m[3] || ""); }
  const n = parseInt(dmg, 10); return isNaN(n) ? dmg : String(n + delta);
}
const SUMMON_TYPES = ["aberration", "beast", "celestial", "construct", "dragon", "elemental", "fey", "fiend", "giant", "humanoid", "monstrosity", "ooze", "plant", "swarm", "undead"];
// CR string ("1/4", "5", "—") → sortable number
function crToNum(cr) {
  cr = String(cr == null ? "" : cr).trim();
  if (cr === "" || cr === "—") return -1;
  if (cr.includes("/")) { const [a, b] = cr.split("/").map(Number); return b ? a / b : -1; }
  const n = parseFloat(cr); return isNaN(n) ? -1 : n;
}
// the whole creature pool: bundled stat-block library + non-bundled name stubs
function summonCandidates() {
  const lib = Grimoire.summonLib || [], idx = Grimoire.creatureIndex || [];
  const have = new Set(lib.map((d) => d.name.toLowerCase()));
  return [...lib.map((d) => ({ d, stub: false })), ...idx.filter((d) => !have.has(d.name.toLowerCase())).map((d) => ({ d, stub: true }))];
}
function creatureFind(name) {
  const al = formAliasOf(name); if (al) name = al.name;
  const nl = (name || "").toLowerCase();
  return (Grimoire.summonLib || []).find((d) => d.name.toLowerCase() === nl)
    || (Grimoire.creatureIndex || []).find((d) => d.name.toLowerCase() === nl) || null;
}
function summonLibRows(ch) {
  const p = ui.sumPick;
  const canon = (s) => ((formAliasOf(s) || {}).name || s).toLowerCase(); // old per-form names count for the merged creature
  const fav = new Set((ch.summonFav || []).map(canon));
  const known = new Set((ch.summonKnown || []).map(canon));
  let items = summonCandidates();
  if (p.tab === "fav") items = items.filter(({ d }) => fav.has(d.name.toLowerCase()));
  else if (p.tab === "known") items = items.filter(({ d }) => known.has(d.name.toLowerCase()));
  if (p.type !== "all") items = items.filter(({ d }) => (d.type || "").toLowerCase() === p.type);
  if (p.q) { const ql = p.q.toLowerCase(); items = items.filter(({ d }) => d.name.toLowerCase().includes(ql)); }
  const byName = (a, b) => a.d.name.localeCompare(b.d.name);
  items.sort((a, b) => p.sort === "az" ? byName(a, b) : p.sort === "crDesc" ? (crToNum(b.d.cr) - crToNum(a.d.cr) || byName(a, b)) : (crToNum(a.d.cr) - crToNum(b.d.cr) || byName(a, b)));
  if (!items.length) return `<p class="muted small pad">Nothing here${p.tab === "fav" ? " — tap ★ on a creature to favorite it" : p.tab === "known" ? " — tap ✓ to mark what you can summon (or just add one)" : " — try a different filter"}.</p>`;
  return items.map(({ d, stub }) => {
    const isFav = fav.has(d.name.toLowerCase()), isKnown = known.has(d.name.toLowerCase());
    const meta = stub
      ? `${d.cr && d.cr !== "—" ? "CR " + esc(d.cr) + " · " : ""}${esc(d.type || "")} · not bundled`
      : `CR ${esc(d.cr)} · ${esc(d.type || "")} · AC ${d.ac} · ${d.hp} HP`;
    return `<div class="sum-row">
      <button class="sum-pick ${stub ? "stub" : ""}" data-act="summonPreview" data-name="${esc(d.name)}">
        <span class="sp-ic">${creatureIcon(d.type || d.icon)}</span>
        <span class="sp-col"><span class="sp-n">${esc(d.name)}${d.homebrew ? ` <span class="hb-badge">homebrew</span>` : ""}</span><span class="muted small">${meta}</span></span></button>
      <button class="sum-mark ${isKnown ? "on" : ""}" data-act="summonKnownToggle" data-name="${esc(d.name)}" title="Known / available to you">✓</button>
      <button class="sum-mark star ${isFav ? "on" : ""}" data-act="summonFavToggle" data-name="${esc(d.name)}" title="Favorite">★</button>
    </div>`;
  }).join("");
}
actions.openSummons = () => { ui.screen = "summons"; render(); };
actions.summonBack = () => { ui.screen = "sheet"; ui.tab = "combat"; render(); };
actions.summonAdd = () => {
  actions._sumPreviewName = null;
  const ch = Store.active(); const p = ui.sumPick;
  const present = new Set(summonCandidates().map(({ d }) => (d.type || "").toLowerCase()));
  const types = SUMMON_TYPES.filter((t) => present.has(t));
  const tab = (k, l) => `<button class="${p.tab === k ? "on" : ""}" data-act="summonTab" data-tab="${k}">${l}</button>`;
  const sort = (k, l) => `<button class="${p.sort === k ? "on" : ""}" data-act="summonSort" data-sort="${k}">${l}</button>`;
  const typeOpts = `<option value="all">All types</option>` + types.map((t) => `<option value="${t}" ${p.type === t ? "selected" : ""}>${t[0].toUpperCase() + t.slice(1)}</option>`).join("");
  modal("Add summon", `
    <div class="seg">${tab("all", "All")}${tab("known", "Known")}${tab("fav", "Favorites")}</div>
    <input class="search" id="sum-search" data-act="summonSearch" placeholder="Search creatures…" value="${esc(p.q)}">
    <div class="sum-controls">
      <select id="sum-type" data-act="summonType" aria-label="Filter by type">${typeOpts}</select>
      <div class="seg sm">${sort("crAsc", "CR ↑")}${sort("crDesc", "CR ↓")}${sort("az", "A–Z")}</div>
    </div>
    <div class="sum-lib" id="sum-lib">${summonLibRows(ch)}</div>
    <div class="modal-btns"><button class="btn" data-act="summonCustom">Custom summon</button></div>`);
};
function summonListRefresh() { const box = $("#sum-lib"); if (box) box.innerHTML = summonLibRows(Store.active()); }
// after marking ★/✓: refresh the list if the picker is open, else refresh the preview
function summonMarkRefresh() {
  if ($("#sum-lib")) summonListRefresh();
  else if (actions._sumPreviewName) actions.summonPreview({ dataset: { name: actions._sumPreviewName } });
}
actions.summonSearch = (el) => { ui.sumPick.q = el.value; summonListRefresh(); };
actions.summonType = (el) => { ui.sumPick.type = el.value; summonListRefresh(); };
actions.summonTab = (el) => { ui.sumPick.tab = el.dataset.tab; actions.summonAdd(); };
actions.summonSort = (el) => { ui.sumPick.sort = el.dataset.sort; actions.summonAdd(); };
actions.summonFavToggle = (el) => { const ch = Store.active(); const n = el.dataset.name; ch.summonFav = ch.summonFav || []; const i = ch.summonFav.findIndex((x) => x.toLowerCase() === n.toLowerCase()); if (i >= 0) ch.summonFav.splice(i, 1); else ch.summonFav.push(n); Store.touch(); if (window.LINK) LINK.schedulePush(ch); summonMarkRefresh(); };
actions.summonKnownToggle = (el) => { const ch = Store.active(); const n = el.dataset.name; ch.summonKnown = ch.summonKnown || []; const i = ch.summonKnown.findIndex((x) => x.toLowerCase() === n.toLowerCase()); if (i >= 0) ch.summonKnown.splice(i, 1); else ch.summonKnown.push(n); Store.touch(); if (window.LINK) LINK.schedulePush(ch); summonMarkRefresh(); };
function markKnown(ch, name) { ch.summonKnown = ch.summonKnown || []; if (!ch.summonKnown.some((x) => x.toLowerCase() === name.toLowerCase())) ch.summonKnown.push(name); }
// preview a creature's full stat card before committing to add it
actions.summonPreview = (el) => {
  const name = el.dataset.name, def = creatureFind(name); if (!def) return;
  actions._sumPreviewName = name;
  const ch = Store.active();
  const isFav = (ch.summonFav || []).some((x) => x.toLowerCase() === name.toLowerCase());
  const isKnown = (ch.summonKnown || []).some((x) => x.toLowerCase() === name.toLowerCase());
  const stub = !(Grimoire.summonLib || []).some((d) => d.name.toLowerCase() === name.toLowerCase());
  const head = `<p class="sp-line">${def.cr && def.cr !== "—" ? "CR " + esc(def.cr) + " · " : ""}${esc(def.type || "")}</p>
    ${!stub ? `<div class="stat-top"><span>AC <b>${def.ac}</b></span><span>HP <b>${def.hp ?? "?"}</b>${def.hd ? ` (${def.hd} HD)` : ""}</span><span>${esc(def.speed || "")}</span></div>` : ""}`;
  const body = stub
    ? `<p class="muted small">Not bundled (SRD-only library). Add it as a custom summon, then fill in or paste its stats.</p>`
    : statBlockBody(def, null);
  const marks = `<div class="seg"><button class="${isKnown ? "on" : ""}" data-act="summonKnownToggle" data-name="${esc(name)}">✓ Known</button><button class="${isFav ? "on" : ""}" data-act="summonFavToggle" data-name="${esc(name)}">★ Favorite</button></div>`;
  const addBtn = stub
    ? `<button class="btn primary" data-act="summonCustom" data-name="${esc(name)}" data-type="${esc(def.type || "")}">Add as custom</button>`
    : `<button class="btn primary" data-act="summonAddDo" data-name="${esc(name)}">Add to summons</button>`;
  modal(def.name, `${head}${marks}${body}
    <div class="modal-btns"><button class="btn" data-act="summonAdd">‹ Back</button>${addBtn}</div>`);
};
actions.summonAddDo = (el) => {
  const def = (Grimoire.summonLib || []).find((d) => d.name === el.dataset.name); if (!def) return;
  amountPrompt(`How many ${def.name}?`, "Count (e.g. 8 for Conjure Animals)", (n) => {
    const ch = Store.active(); if (!ch.summons) ch.summons = []; const c = Math.max(1, n || 1);
    ch.summons.push(makeSummon(def, c)); markKnown(ch, def.name); commit(); toast(`Added ${c}× ${esc(def.name)}.`);
  });
};
actions.summonStep = (el) => { const s = activeSummon(el.dataset.id); if (!s) return; const i = +el.dataset.i; s.hps[i] = Math.max(0, Math.min(s.hpMax, s.hps[i] + (+el.dataset.d || 0))); commit(); };
actions.summonDmg = (el) => { const s = activeSummon(el.dataset.id); if (!s) return; const i = +el.dataset.i; amountPrompt("Damage", "How much damage?", (n) => { s.hps[i] = Math.max(0, s.hps[i] - (n || 0)); commit(); }); };
actions.summonKill = (el) => { const s = activeSummon(el.dataset.id); if (!s) return; s.hps.splice(+el.dataset.i, 1); commit(); };
actions.summonAddOne = (el) => { const s = activeSummon(el.dataset.id); if (!s) return; s.hps.push(s.hpMax); commit(); };
actions.summonDismissAll = () => { confirmDelete("Dismiss ALL summons?", async () => { const ch = Store.active(); for (const s of (ch.summons || [])) if (s.photo) { try { await Media.del(s.photo); } catch (e) {} } ch.summons = []; commit(); }); };
actions.summonOptions = (el) => {
  const s = activeSummon(el.dataset.id); if (!s) return;
  modal(s.name, `<div class="menu-list">
    <button class="btn ghost" data-act="summonStat" data-id="${esc(s.id)}">View full stat block</button>
    <button class="btn ghost" data-act="summonEdit" data-id="${esc(s.id)}">Edit stats / count</button>
    <button class="btn ghost" data-act="summonPhoto" data-id="${esc(s.id)}">${s.photo ? "Change picture" : "Add picture"}</button>
    ${s.photo ? `<button class="btn ghost" data-act="summonPhotoRemove" data-id="${esc(s.id)}">Remove picture</button>` : ""}
    <h3 class="sec">Feature boosts</h3>
    <button class="btn ${s.mighty ? "primary" : "ghost"}" data-act="summonMighty" data-id="${esc(s.id)}">${s.mighty ? "✓ " : ""}Mighty Summoner (+2 HP/Hit Die)</button>
    <button class="btn ${s.thralls ? "primary" : "ghost"}" data-act="summonThralls" data-id="${esc(s.id)}">${s.thralls ? "✓ " : ""}Undead Thralls (+level HP, +PB dmg)</button>
    <button class="btn danger" data-act="summonRemove" data-id="${esc(s.id)}">Remove summon</button>
  </div>`);
};
// Mighty Summoner (Druid Shepherd L6): +2 HP per Hit Die; attacks count as magical. Toggle.
actions.summonMighty = (el) => {
  const s = activeSummon(el.dataset.id); if (!s) return;
  const apply = (hd) => {
    const delta = 2 * hd;
    if (!s.mighty) { s.hpMax += delta; s.hps = s.hps.map((h) => h + delta); s.mighty = true; s.attacksMagical = true; s._mightyDelta = delta; }
    else { const d = s._mightyDelta || delta; s.hpMax = Math.max(1, s.hpMax - d); s.hps = s.hps.map((h) => Math.max(0, Math.min(s.hpMax, h - d))); s.mighty = false; s.attacksMagical = false; s._mightyDelta = null; }
    commit(); actions.summonOptions(el);
  };
  if (s.mighty) return apply(0); // toggling off uses stored delta
  if (s.hd) return apply(s.hd);
  amountPrompt("Mighty Summoner", "How many Hit Dice does this creature have?", (n) => { s.hd = Math.max(1, n || 1); apply(s.hd); });
};
// Undead Thralls (Wizard Necromancy L6): +your level HP; +proficiency to damage rolls. Toggle.
actions.summonThralls = (el) => {
  const s = activeSummon(el.dataset.id); if (!s) return;
  const ch = Store.active();
  if (!s.thralls) {
    const wiz = Calc.classList(ch).find((c) => c.cls === "Wizard");
    const lvl = wiz ? wiz.level : Calc.totalLevel(ch);
    const pb = Calc.prof(ch);
    s.hpMax += lvl; s.hps = s.hps.map((h) => h + lvl);
    s.attacks = (s.attacks || []).map((a) => ({ ...a, damage: adjustDamage(a.damage, pb) }));
    s.thralls = true; s._thrallHp = lvl; s._thrallDmg = pb;
  } else {
    const lvl = s._thrallHp || 0, pb = s._thrallDmg || 0;
    s.hpMax = Math.max(1, s.hpMax - lvl); s.hps = s.hps.map((h) => Math.max(0, Math.min(s.hpMax, h - lvl)));
    s.attacks = (s.attacks || []).map((a) => ({ ...a, damage: adjustDamage(a.damage, -pb) }));
    s.thralls = false; s._thrallHp = null; s._thrallDmg = null;
  }
  commit(); actions.summonOptions(el);
};
// full SRD stat block (from the library by ref, falling back to what the summon stores)
actions.summonStat = (el) => {
  const s = activeSummon(el.dataset.id); if (!s) return;
  const def = creatureDef(s);
  modal(def.name, `
    <p class="sp-line">${def.cr && def.cr !== "—" ? "CR " + esc(def.cr) + " · " : ""}${esc(def.type || "")}</p>
    <div class="stat-top">
      <span>AC <b>${def.ac}</b></span><span>HP <b>${def.hp ?? s.hpMax}</b>${def.hd ? ` (${def.hd} HD)` : ""}</span><span>${esc(def.speed || "")}</span>
    </div>
    ${statBlockBody(def, s)}
    <div class="modal-btns"><button class="btn" data-act="closeModal">Close</button></div>`);
};
/* toggle the inline stat block on a summon card (details show by default) */
actions.summonToggle = (el) => { const id = el.dataset.id; if (ui.sumCollapsed.has(id)) ui.sumCollapsed.delete(id); else ui.sumCollapsed.add(id); render(); };
actions.summonRemove = (el) => { const id = el.dataset.id; confirmDelete("Remove this summon?", async () => { const ch = Store.active(); const s = (ch.summons || []).find((x) => x.id === id); if (s && s.photo) { try { await Media.del(s.photo); } catch (e) {} } ch.summons = (ch.summons || []).filter((x) => x.id !== id); commit(); }); };
actions.summonEdit = (el) => {
  const s = activeSummon(el.dataset.id); if (!s) return; actions._sumEditId = s.id;
  modal("Edit summon", `
    <label class="fld"><span>Name</span><input id="se-name" value="${esc(s.name)}"></label>
    <div class="grid2">
      <label class="fld"><span>Count</span><input id="se-count" type="number" min="0" value="${s.hps.length}"></label>
      <label class="fld"><span>AC</span><input id="se-ac" type="number" value="${s.ac}"></label>
    </div>
    <div class="grid2">
      <label class="fld"><span>Max HP each</span><input id="se-hp" type="number" min="1" value="${s.hpMax}"></label>
      <label class="fld"><span>Speed</span><input id="se-speed" value="${esc(s.speed || "")}"></label>
    </div>
    <label class="fld"><span>Notes</span><textarea id="se-notes" rows="2">${esc(s.notes || "")}</textarea></label>
    <label class="chk"><input type="checkbox" id="se-conc" ${s.conc ? "checked" : ""}> Concentration</label>
    <label class="chk"><input type="checkbox" id="se-full"> Set all to full HP</label>
    <p class="muted small">Mighty Summoner / higher-level scaling: raise “Max HP each”, then tick “Set all to full HP”.</p>
    <div class="modal-btns"><button class="btn primary" data-act="summonEditSave">Save</button></div>`, () => $("#se-name").focus());
};
actions.summonEditSave = () => {
  const s = activeSummon(actions._sumEditId); if (!s) { closeModal(); return; }
  s.name = $("#se-name").value.trim() || s.name;
  s.ac = +$("#se-ac").value || s.ac;
  s.hpMax = Math.max(1, +$("#se-hp").value || s.hpMax);
  s.speed = $("#se-speed").value.trim();
  s.notes = $("#se-notes").value.trim();
  s.conc = $("#se-conc").checked;
  const cnt = Math.max(0, +$("#se-count").value || 0), full = $("#se-full").checked;
  while (s.hps.length > cnt) s.hps.pop();
  while (s.hps.length < cnt) s.hps.push(s.hpMax);
  s.hps = s.hps.map((hp) => full ? s.hpMax : Math.min(hp, s.hpMax));
  actions._sumEditId = null; closeModal(); commit();
};
actions.summonCustom = (el) => {
  const pname = el && el.dataset ? (el.dataset.name || "") : "";
  actions._sumType = el && el.dataset ? (el.dataset.type || "") : "";
  modal("Custom summon", `
    <label class="fld"><span>Name *</span><input id="sc-name" value="${esc(pname)}" placeholder="e.g. Spectral Wolf"></label>
    <div class="grid2">
      <label class="fld"><span>Count</span><input id="sc-count" type="number" min="1" value="1"></label>
      <label class="fld"><span>AC</span><input id="sc-ac" type="number" value="12"></label>
    </div>
    <div class="grid2">
      <label class="fld"><span>Max HP each</span><input id="sc-hp" type="number" min="1" value="10"></label>
      <label class="fld"><span>Speed</span><input id="sc-speed" placeholder="30 ft."></label>
    </div>
    <div class="grid2">
      <label class="fld"><span>Attack</span><input id="sc-atkname" placeholder="Bite"></label>
      <label class="fld"><span>To-hit</span><input id="sc-atk" type="number" value="0"></label>
    </div>
    <div class="grid2">
      <label class="fld"><span>Damage</span><input id="sc-dmg" placeholder="1d6+2"></label>
      <label class="fld"><span>Type</span><input id="sc-dtype" placeholder="piercing"></label>
    </div>
    <label class="fld"><span>Notes</span><textarea id="sc-notes" rows="2" placeholder="special abilities, riders…"></textarea></label>
    <div class="modal-btns"><button class="btn primary" data-act="summonCustomSave">Add</button></div>`, () => $("#sc-name").focus());
};
actions.summonCustomSave = () => {
  const name = $("#sc-name").value.trim(); if (!name) { toast("Name required."); return; }
  const count = Math.max(1, +$("#sc-count").value || 1), hp = Math.max(1, +$("#sc-hp").value || 1);
  const atks = []; const an = $("#sc-atkname").value.trim();
  if (an) atks.push({ name: an, atk: +$("#sc-atk").value || 0, damage: $("#sc-dmg").value.trim(), type: $("#sc-dtype").value.trim(), notes: "" });
  const ch = Store.active(); if (!ch.summons) ch.summons = [];
  ch.summons.push({ id: "sm" + Gx.uid(), name, ac: +$("#sc-ac").value || 10, speed: $("#sc-speed").value.trim(), attacks: atks, hpMax: hp, hps: Array(count).fill(hp), notes: $("#sc-notes").value.trim(), icon: actions._sumType || "", photo: null, conc: false });
  markKnown(ch, name); actions._sumType = null; closeModal(); commit(); toast(`Added ${count}× ${esc(name)}.`);
};
actions.summonPhoto = (el) => {
  const id = el.dataset.id; closeModal();
  const inp = document.createElement("input"); inp.type = "file"; inp.accept = "image/*";
  inp.onchange = () => { const f = inp.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => { const img = new Image(); img.onload = async () => {
    try { const s = activeSummon(id); if (!s) return; if (s.photo) { try { await Media.del(s.photo); } catch (e) {} } const mid = "m" + Gx.uid(); await Media.put({ id: mid, charId: Store.active().id, type: "summon", data: downscaleImage(img, 640), created: nowStamp() }); s.photo = mid; commit(); }
    catch (e) { toast("Couldn't save the picture (storage full?)."); }
  }; img.onerror = () => toast("Couldn't read that image."); img.src = r.result; }; r.readAsDataURL(f); };
  inp.click();
};
actions.summonPhotoRemove = (el) => { const s = activeSummon(el.dataset.id); if (!s || !s.photo) return; const mid = s.photo; s.photo = null; closeModal(); commit(); Media.del(mid).catch(() => {}); };

/* ===================================================================== */
/*  TRANSFORMATION ENGINE — Wild Shape & Polymorph (shared)              */
/*  You become a beast from the library: separate HP pool, its stat block,*/
/*  revert at 0 (leftover damage carries over). Only the eligible-form    */
/*  filter + cost differ by "source".                                     */
/* ===================================================================== */
function druidLevel(ch) { const c = Calc.classList(ch).find((x) => x.cls === "Druid"); return c ? c.level : 0; }
function isMoonDruid(ch) { return druidLevel(ch) >= 2 && /moon/i.test(ch.subclass || ""); }
function wildShapeMaxCR(ch) { const L = druidLevel(ch); if (L < 2) return 0; return isMoonDruid(ch) ? Math.max(1, Math.floor(L / 3)) : (L >= 8 ? 1 : L >= 4 ? 0.5 : 0.25); }
function canElemental(ch) { return isMoonDruid(ch) && druidLevel(ch) >= 10; }
function fmtCR(n) { return n === 0.125 ? "1/8" : n === 0.25 ? "1/4" : n === 0.5 ? "1/2" : String(n); }
const SHAPE_SOURCES = {
  wildshape: {
    label: "Wild Shape", banner: "Wild-shaped", conc: false,
    eligible(ch, d) {
      const t = (d.type || "").toLowerCase(), cr = crToNum(d.cr);
      if (t === "beast") {
        // no flying speed before Druid 8 (both editions); no swimming before 4 (2014 only)
        const lvl = druidLevel(ch), sp = String(d.speed || "");
        if (lvl < 8 && /\bfly\b/i.test(sp)) return false;
        if (ch.edition !== "2024" && lvl < 4 && /\bswim\b/i.test(sp)) return false;
        return cr <= wildShapeMaxCR(ch) + 1e-9;
      }
      if (t === "elemental" && canElemental(ch)) return /(air|earth|fire|water) elemental/i.test(d.name);
      return false;
    },
    note(ch) {
      const L = druidLevel(ch);
      if (isMoonDruid(ch)) return `Circle of the Moon: beasts up to CR ${fmtCR(wildShapeMaxCR(ch))}${canElemental(ch) ? ", or an elemental (2 uses)" : ""}.`;
      return `Beasts up to CR ${fmtCR(wildShapeMaxCR(ch))}${L < 4 ? " · no flying or swimming speed" : L < 8 ? " · no flying speed" : ""}.`;
    },
    cost(ch, def) { return ((def.type || "").toLowerCase() === "elemental") ? 2 : 1; },
  },
  polymorph: {
    label: "Polymorph", banner: "Polymorphed", conc: true,
    eligible(ch, d) { return (d.type || "").toLowerCase() === "beast" && crToNum(d.cr) <= Calc.totalLevel(ch) + 1e-9; },
    note(ch) { return `Any beast up to CR ${fmtCR(Calc.totalLevel(ch))} (your level). You gain the beast's HP; at 0 you revert and leftover damage carries over.`; },
    cost() { return 0; },
  },
};
function shapeEligible(ch, d, src) { const S = SHAPE_SOURCES[src]; return !!(S && S.eligible(ch, d)); }
// ensure Druids L2+ have the Wild Shape uses tracker in Resources (idempotent)
function ensureWildShape(ch) {
  if (!ch || druidLevel(ch) < 2) return;
  if (!ch.resources) ch.resources = [];
  if (!ch.resources.some((r) => r.wildshape)) ch.resources.push({ id: Gx.uid(), name: "Wild Shape", max: 2, used: 0, resetOn: "short", note: "Regain on a short or long rest", wildshape: true });
}
function wildShapeRes(ch) { return (ch.resources || []).find((r) => r.wildshape); }
function shapeActive(ch) { return ch.shape && ch.shape.active; }
function shapeMarkKnown(ch, name) { ch.shape.known = ch.shape.known || []; if (!ch.shape.known.some((x) => x.toLowerCase() === name.toLowerCase())) ch.shape.known.push(name); }

actions.openWildShape = () => { const ch = Store.active(); ensureWildShape(ch); if (!shapeActive(ch)) ui.shapePick.src = "wildshape"; ui.screen = "shape"; commit(); };
actions.openShapeActive = () => { const ch = Store.active(); ui.shapePick.src = (shapeActive(ch) || {}).source || "wildshape"; ui.screen = "shape"; render(); };
actions.polymorphStart = () => { ui.shapePick = { q: "", type: "all", sort: "crAsc", tab: "eligible", src: "polymorph" }; closeModal(); ui.screen = "shape"; render(); actions.shapePicker(); };
actions.shapeBack = () => { ui.screen = "sheet"; ui.tab = "combat"; render(); };

/* ---- the form picker (beasts within your limit, with Eligible/Fav/Known/All tabs) ---- */
function shapePickRows(ch) {
  const p = ui.shapePick;
  const fav = new Set((ch.shape.fav || []).map((s) => s.toLowerCase()));
  const known = new Set((ch.shape.known || []).map((s) => s.toLowerCase()));
  let items = (Grimoire.summonLib || []).map((d) => ({ d })); // bundled creatures only (need full stats to track HP)
  if (p.tab === "fav") items = items.filter(({ d }) => fav.has(d.name.toLowerCase()));
  else if (p.tab === "known") items = items.filter(({ d }) => known.has(d.name.toLowerCase()));
  else if (p.tab === "eligible") items = items.filter(({ d }) => shapeEligible(ch, d, p.src));
  if (p.type !== "all") items = items.filter(({ d }) => (d.type || "").toLowerCase() === p.type);
  if (p.q) { const ql = p.q.toLowerCase(); items = items.filter(({ d }) => d.name.toLowerCase().includes(ql)); }
  const byName = (a, b) => a.d.name.localeCompare(b.d.name);
  items.sort((a, b) => p.sort === "az" ? byName(a, b) : p.sort === "crDesc" ? (crToNum(b.d.cr) - crToNum(a.d.cr) || byName(a, b)) : (crToNum(a.d.cr) - crToNum(b.d.cr) || byName(a, b)));
  if (!items.length) return `<p class="muted small pad">No creatures here${p.tab === "eligible" ? " within your limit — check “Allow any” if your DM permits." : "."}</p>`;
  return items.map(({ d }) => {
    const isFav = fav.has(d.name.toLowerCase()), isKnown = known.has(d.name.toLowerCase()), elig = shapeEligible(ch, d, p.src);
    return `<div class="sum-row">
      <button class="sum-pick ${elig ? "" : "stub"}" data-act="shapePreview" data-name="${esc(d.name)}">
        <span class="sp-ic">${creatureIcon(d.type || d.icon)}</span>
        <span class="sp-col"><span class="sp-n">${esc(d.name)}${d.homebrew ? ` <span class="hb-badge">homebrew</span>` : ""}</span><span class="muted small">CR ${esc(d.cr)} · ${esc(d.type || "")} · AC ${d.ac} · ${d.hp} HP${elig ? "" : " · beyond limit"}</span></span></button>
      <button class="sum-mark ${isKnown ? "on" : ""}" data-act="shapeKnownToggle" data-name="${esc(d.name)}" title="Known">✓</button>
      <button class="sum-mark star ${isFav ? "on" : ""}" data-act="shapeFavToggle" data-name="${esc(d.name)}" title="Favorite">★</button>
    </div>`;
  }).join("");
}
function shapeListRefresh() { const box = $("#shape-lib"); if (box) box.innerHTML = shapePickRows(Store.active()); }
function shapeMarkRefresh() { if ($("#shape-lib")) shapeListRefresh(); else if (actions._shapePrev) actions.shapePreview({ dataset: { name: actions._shapePrev } }); }
actions.shapePicker = () => {
  const ch = Store.active(); const p = ui.shapePick; actions._shapePrev = null;
  const present = new Set((Grimoire.summonLib || []).map((d) => (d.type || "").toLowerCase()));
  const types = SUMMON_TYPES.filter((t) => present.has(t));
  const tab = (k, l) => `<button class="${p.tab === k ? "on" : ""}" data-act="shapeTab" data-tab="${k}">${l}</button>`;
  const sort = (k, l) => `<button class="${p.sort === k ? "on" : ""}" data-act="shapeSort" data-sort="${k}">${l}</button>`;
  const typeOpts = `<option value="all">All types</option>` + types.map((t) => `<option value="${t}" ${p.type === t ? "selected" : ""}>${t[0].toUpperCase() + t.slice(1)}</option>`).join("");
  modal((SHAPE_SOURCES[p.src] || {}).label || "Transform", `
    <p class="muted small">${esc((SHAPE_SOURCES[p.src] || {}).note ? SHAPE_SOURCES[p.src].note(ch) : "")}</p>
    <div class="seg">${tab("eligible", "Eligible")}${tab("known", "Known")}${tab("fav", "Favorites")}${tab("all", "Allow any")}</div>
    <input class="search" id="shape-search" data-act="shapeSearch" placeholder="Search creatures…" value="${esc(p.q)}">
    <div class="sum-controls"><select id="shape-type" data-act="shapeType" aria-label="Filter by type">${typeOpts}</select>
      <div class="seg sm">${sort("crAsc", "CR ↑")}${sort("crDesc", "CR ↓")}${sort("az", "A–Z")}</div></div>
    <div class="sum-lib" id="shape-lib">${shapePickRows(ch)}</div>`);
};
actions.shapeSearch = (el) => { ui.shapePick.q = el.value; shapeListRefresh(); };
actions.shapeType = (el) => { ui.shapePick.type = el.value; shapeListRefresh(); };
actions.shapeTab = (el) => { ui.shapePick.tab = el.dataset.tab; actions.shapePicker(); };
actions.shapeSort = (el) => { ui.shapePick.sort = el.dataset.sort; actions.shapePicker(); };
actions.shapeFavToggle = (el) => { const ch = Store.active(); const n = el.dataset.name; ch.shape.fav = ch.shape.fav || []; const i = ch.shape.fav.findIndex((x) => x.toLowerCase() === n.toLowerCase()); if (i >= 0) ch.shape.fav.splice(i, 1); else ch.shape.fav.push(n); Store.touch(); shapeMarkRefresh(); };
actions.shapeKnownToggle = (el) => { const ch = Store.active(); const n = el.dataset.name; ch.shape.known = ch.shape.known || []; const i = ch.shape.known.findIndex((x) => x.toLowerCase() === n.toLowerCase()); if (i >= 0) ch.shape.known.splice(i, 1); else ch.shape.known.push(n); Store.touch(); shapeMarkRefresh(); };
actions.shapePreview = (el) => {
  const name = el.dataset.name, def = creatureFind(name); if (!def) return;
  actions._shapePrev = name;
  const ch = Store.active(), p = ui.shapePick, S = SHAPE_SOURCES[p.src] || {};
  const isFav = (ch.shape.fav || []).some((x) => x.toLowerCase() === name.toLowerCase());
  const isKnown = (ch.shape.known || []).some((x) => x.toLowerCase() === name.toLowerCase());
  const elig = shapeEligible(ch, def, p.src);
  const head = `<p class="sp-line">${def.cr && def.cr !== "—" ? "CR " + esc(def.cr) + " · " : ""}${esc(def.type || "")}</p>
    <div class="stat-top"><span>AC <b>${def.ac}</b></span><span>HP <b>${def.hp ?? "?"}</b>${def.hd ? ` (${def.hd} HD)` : ""}</span><span>${esc(def.speed || "")}</span></div>`;
  const marks = `<div class="seg"><button class="${isKnown ? "on" : ""}" data-act="shapeKnownToggle" data-name="${esc(name)}">✓ Known</button><button class="${isFav ? "on" : ""}" data-act="shapeFavToggle" data-name="${esc(name)}">★ Favorite</button></div>`;
  modal(def.name, `${head}${marks}${!elig ? `<p class="muted small">Beyond your normal ${esc(S.label || "")} limit — only with your DM's say-so.</p>` : ""}${statBlockBody(def, null)}
    <div class="modal-btns"><button class="btn" data-act="shapePicker">‹ Back</button><button class="btn primary" data-act="shapeInto" data-name="${esc(name)}">${esc(S.label || "Transform")} into this</button></div>`);
};
actions.shapeInto = (el) => {
  const ch = Store.active(), def = (Grimoire.summonLib || []).find((d) => d.name === el.dataset.name); if (!def) return;
  const src = ui.shapePick.src, S = SHAPE_SOURCES[src] || {};
  const form = makeSummon(def, 1);
  form.source = src; form.conc = !!S.conc; form.icon = def.type || def.icon || "";
  ch.shape.active = form; shapeMarkKnown(ch, def.name);
  if (src === "wildshape") { const r = wildShapeRes(ch); if (r) r.used = Math.min(r.max, r.used + (S.cost ? S.cost(ch, def) : 1)); }
  ui.screen = "shape"; closeModal(); commit();
  toast(`${S.banner || "Transformed"} into ${esc(def.name)}.`);
};
actions.shapeStep = (el) => { const f = shapeActive(Store.active()); if (!f) return; f.hps[0] = Math.max(0, Math.min(f.hpMax, f.hps[0] + (+el.dataset.d || 0))); commit(); };
actions.shapeSetHp = () => { const f = shapeActive(Store.active()); if (!f) return; amountPrompt("Set form HP", "Current HP", (n) => { f.hps[0] = Math.max(0, Math.min(f.hpMax, n | 0)); commit(); }); };
actions.shapeHeal = () => { const f = shapeActive(Store.active()); if (!f) return; amountPrompt("Heal (spell slot)", "HP regained (1d8 per slot level)", (n) => { f.hps[0] = Math.max(0, Math.min(f.hpMax, f.hps[0] + (n | 0))); commit(); }); };
actions.shapeDmg = () => {
  const ch = Store.active(), f = shapeActive(ch); if (!f) return;
  amountPrompt("Damage to your form", "How much damage?", (n) => {
    n = Math.max(0, n | 0); const after = f.hps[0] - n; f.hps[0] = Math.max(0, after);
    if (after <= 0) revertShape(ch, -after); else commit();
    maybeConcentration(ch, n); // damage to the beast form still forces a concentration save
  });
};
actions.shapeRevert = () => { revertShape(Store.active(), 0); };
function revertShape(ch, carry) {
  ch.shape.active = null;
  if (carry > 0) { const c = ch.combat; const prev = c.hpCur; const fromTemp = Math.min(c.hpTemp, carry); c.hpTemp -= fromTemp; c.hpCur = Math.max(0, c.hpCur - (carry - fromTemp)); hpAfter(ch, prev, carry - fromTemp); }
  ui.screen = "sheet"; ui.tab = "combat"; commit();
  toast(carry > 0 ? `Reverted — ${carry} leftover damage carried to you.` : "Reverted to your normal form.");
}

/* ===================================================================== */
/*  DM MODE — saved encounters + live initiative/combat tracker          */
/* ===================================================================== */
function dmCreatureCombatant(def, count, form) {
  const fd = def.forms ? creatureInForm(def, form || def.formDefault) : def;
  return dmLegendInit({ id: "cb" + Gx.uid(), name: def.name, kind: "monster", ref: def.name, ...(def.forms ? { form: fd.form } : {}), ac: fd.ac, hpMax: def.hp, hps: Array(Math.max(1, count | 0)).fill(def.hp), hpTemp: 0, init: null, conditions: [], conc: false, icon: def.type || def.icon || "" });
}
// legendary actions (3 per round, back at the start of its turn) and Legendary Resistance (n/day)
function dmLegendInit(cb) {
  if (cb.kind !== "monster" || cb.la !== undefined) return cb;
  const def = creatureFind(cb.ref || cb.name) || {};
  cb.la = def.legendary && def.legendary.length ? { max: 3, left: 3 } : null;
  const lrT = (def.traits || []).find((t) => /legendary resistance/i.test(t.name || ""));
  const lrN = lrT && /\((\d+)\s*\/\s*day\)/i.exec((lrT.name || "") + " " + (lrT.desc || "")); // "(3/Day)" sits in the name or at the end of the text
  cb.lr = lrT ? { max: lrN ? +lrN[1] : 3, left: lrN ? +lrN[1] : 3 } : null;
  return cb;
}
function dmCharCombatant(ch) {
  const max = Calc.maxHP(ch);
  return { id: "cb" + Gx.uid(), name: ch.name, kind: "char", ref: null, ac: Calc.armorClass(ch), hpMax: max, hps: [ch.combat ? ch.combat.hpCur : max], hpTemp: ch.combat ? (ch.combat.hpTemp || 0) : 0, init: null, conditions: [], conc: false, icon: "" };
}
function dmCustomCombatant(name, hp, ac) { hp = Math.max(1, hp | 0); return { id: "cb" + Gx.uid(), name: name || "Combatant", kind: "custom", ref: null, ac: (ac | 0) || 10, hpMax: hp, hps: [hp], hpTemp: 0, init: null, conditions: [], conc: false, icon: "" }; }
function dmInstantiate(enc) { const cbs = []; (enc.monsters || []).forEach((m) => { const def = creatureFind(m.name); if (def && (Grimoire.summonLib || []).some((d) => d.name === def.name)) cbs.push(dmCreatureCombatant(def, m.count || 1, (formAliasOf(m.name) || {}).form)); }); return cbs; }
// initiative order; the lair loses ties (it acts on 20 after anyone who rolled 20)
function dmSorted(a) { return (a.combatants || []).slice().sort((x, y) => (y.init ?? -999) - (x.init ?? -999) || (x.kind === "lair") - (y.kind === "lair") || x.name.localeCompare(y.name)); }
function dmCbDown(cb) { return cb.hps.every((h) => h <= 0); }
function dmCbHpNow(cb) { return cb.hps.reduce((t, h) => t + Math.max(0, h), 0); }
function dmCbBloodied(cb) { return !dmCbDown(cb) && dmCbHpNow(cb) <= (cb.hpMax * cb.hps.length) / 2; }
function dmActiveEnc() { return DM.active; }
/* ---- turn order on players' phones: after any change to the running fight, send linked players
   the order (names, whose turn, who's down — never monster HP) to their "seat" on the sync server
   (POST /turns; Durable Objects, so no KV saves are used). Only sent when it actually changed. */
const DM_TURNS = { sig: null, codes: [], timer: null };
function dmTurnsPayload() {
  const a = DM.active;
  if (!a || !a.turnId || !dmOn("turns")) return null;
  return { name: a.name || "Fight", round: a.round || 1, order: dmSorted(a).map((c) => ({
    n: c.kind === "lair" ? "Lair action" : c.name + (c.hps && c.hps.length > 1 && c.hps.some((h) => h > 0) ? ` ×${c.hps.filter((h) => h > 0).length}` : ""),
    pc: c.kind === "link" || c.kind === "char", code: c.kind === "link" ? (c.linkCode || "").toUpperCase() : undefined,
    cur: c.id === a.turnId, down: c.kind !== "lair" && dmCbDown(c) })) };
}
function dmTurnsSync() {
  if (typeof LINK === "undefined" || !LINK.WORKER) return;
  const fight = dmTurnsPayload();
  const now = fight ? fight.order.filter((o) => o.code).map((o) => o.code) : [];
  const codes = [...new Set([...now, ...DM_TURNS.codes])]; // players who left the fight get "no fight"
  if (!codes.length) { DM_TURNS.codes = []; return; }
  const sig = JSON.stringify([fight, codes]);
  if (sig === DM_TURNS.sig) return;
  clearTimeout(DM_TURNS.timer);
  DM_TURNS.timer = setTimeout(async () => {
    try {
      const r = await fetch(`${LINK.WORKER}/turns`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ codes, fight }) });
      if (r.ok) { DM_TURNS.sig = sig; DM_TURNS.codes = now; }
    } catch (e) { /* offline: the next change tries again */ }
  }, 600);
}
function dmFindCb(id) { return DM.active && DM.active.combatants.find((c) => c.id === id); }
/* HP undo/redo: a stack of snapshots (last 30 changes). A new change clears the redo stack. */
const dmSnap = (cbs) => ({ list: [].concat(cbs).map((cb) => ({ id: cb.id, hps: cb.hps.slice(), hpTemp: cb.hpTemp })) });
function dmUndoStacks(a) {
  if (!a._undos) a._undos = a._undo ? [a._undo] : []; // older saves kept a single step
  if (!a._redos) a._redos = [];
  delete a._undo; return a;
}
function dmPushUndo(cbs) { const a = dmUndoStacks(DM.active); a._undos.push(dmSnap(cbs)); if (a._undos.length > 30) a._undos.shift(); a._redos = []; }
// put a snapshot back, returning a snapshot of what it replaced (for the other stack)
function dmRestoreSnap(a, snap) {
  const cbs = (snap.list || []).map((u) => a.combatants.find((c) => c.id === u.id)).filter(Boolean);
  const back = dmSnap(cbs);
  for (const u of snap.list || []) { const cb = a.combatants.find((c) => c.id === u.id); if (cb) { cb.hps = u.hps.slice(); cb.hpTemp = u.hpTemp; } }
  return back;
}

/* --- encounter difficulty --- */
// party used for difficulty: set by hand, or the levels of the campaign's linked players
function dmPartyInfo(camp) {
  camp = camp || DM.cur(); if (!camp) return { levels: [], edition: "2014", source: "none" };
  const linked = (camp.players || []).filter((p) => p.level > 0);
  const edVotes = linked.map((p) => p.edition).filter(Boolean);
  const edition = camp.edition || (edVotes.filter((e) => e === "2024").length > edVotes.length / 2 ? "2024" : "2014");
  if (camp.partyManual) return { levels: Array(camp.partyManual.count).fill(camp.partyManual.level), edition, source: "manual" };
  return { levels: linked.map((p) => Math.min(20, p.level)), names: linked.map((p) => p.name), edition, source: linked.length ? "linked" : "none" };
}
// refresh each linked player's level/edition from their shared sheet (reads only)
async function dmRefreshPartyLevels() {
  const camp = DM.cur(); if (!camp || typeof LINK === "undefined") return;
  let changed = false;
  for (const p of camp.players || []) {
    try {
      const s = await LINK.fetchSnapshot(p.code); if (!s) continue;
      const v = s._view || {}; // the always-shared name card (works even with identity sharing off)
      const lvl = v.level || ((s.level || 0) + (s.multiclass || []).reduce((t, m) => t + (m.level || 0), 0));
      if (lvl && lvl !== p.level) { p.level = lvl; changed = true; }
      const ed = v.ed || s.edition;
      if (ed && ed !== p.edition) { p.edition = ed; changed = true; }
      // a quick look at who they are, for the roster (class, race, HP, AC)
      const look = { cls: (s.multiclass || []).length ? [s.cls, ...s.multiclass.map((m) => m.cls)].join("/") : s.cls, race: s.race && s.race.name || "", hp: s.combat ? s.combat.hpCur : null, hpMax: s.combat ? s.combat.hpMax : null, ac: dmComputeAC(s) || null };
      for (const k in look) if (look[k] != null && look[k] !== p[k]) { p[k] = look[k]; changed = true; }
    } catch (e) {}
  }
  if (changed) { DM.save(); if (["dm", "dmEdit"].includes(ui.screen) && !$("#modal")) render(); }
}
function crXP(cr) { return RULES.XP_BY_CR[String(cr)] || 0; }
// monsters = [{name, count}] → rating for the party (null if no party is known)
function dmDifficulty(monsters, party) {
  party = party || dmPartyInfo();
  let xp = 0, n = 0;
  for (const m of monsters || []) { const d = creatureFind(m.name); if (!d) continue; xp += crXP(d.cr) * (m.count || 1); n += m.count || 1; }
  if (!party.levels.length || !n) return { xp, n, party, rating: null };
  if (party.edition === "2024") {
    const b = [0, 1, 2].map((k) => party.levels.reduce((t, l) => t + RULES.XP_BUDGET_2024[l][k], 0));
    const rating = xp <= b[0] ? "Low" : xp <= b[1] ? "Moderate" : xp <= b[2] ? "High" : "Beyond High";
    return { xp, n, party, rating, edition: "2024", tiers: [["Low", b[0]], ["Moderate", b[1]], ["High", b[2]]], level: rating === "Beyond High" ? 4 : rating === "High" ? 3 : rating === "Moderate" ? 2 : 1 };
  }
  let mi = RULES.xpMultIndex(n);
  if (party.levels.length < 3) mi += 1; else if (party.levels.length >= 6) mi -= 1;
  const mult = RULES.XP_MULT_STEPS[mi], adj = Math.round(xp * mult);
  const t = [0, 1, 2, 3].map((k) => party.levels.reduce((s, l) => s + RULES.XP_THRESH_2014[l][k], 0));
  const level = adj >= t[3] ? 4 : adj >= t[2] ? 3 : adj >= t[1] ? 2 : adj >= t[0] ? 1 : 0;
  return { xp, n, party, mult, adj, edition: "2014", rating: ["Trivial", "Easy", "Medium", "Hard", "Deadly"][level], level, tiers: [["Easy", t[0]], ["Medium", t[1]], ["Hard", t[2]], ["Deadly", t[3]]] };
}
actions.dmPartySetup = () => {
  const camp = DM.cur(); if (!camp) return;
  const linked = (camp.players || []).filter((p) => p.level > 0);
  const man = camp.partyManual || { count: Math.max(1, linked.length || 4), level: (linked[0] && linked[0].level) || 1 };
  const info = dmPartyInfo(camp);
  modal("Party for difficulty", `
    <p class="muted small">Difficulty compares the monsters' XP against your party's levels.</p>
    <div class="seg"><button class="${!camp.partyManual ? "on" : ""}" data-act="dmPartyMode" data-m="linked">Linked players</button><button class="${camp.partyManual ? "on" : ""}" data-act="dmPartyMode" data-m="manual">Set by hand</button></div>
    ${!camp.partyManual ? `<p class="small">${linked.length ? linked.map((p) => `${esc(p.name)} <b>lvl ${p.level}</b>`).join(" · ") : "No linked players with a level yet — add players by link code, or set the party by hand."}</p>`
      : `<div class="grid2"><label class="fld"><span>Players</span><input id="dmp-count" type="number" min="1" max="12" value="${man.count}"></label><label class="fld"><span>Level</span><input id="dmp-level" type="number" min="1" max="20" value="${man.level}"></label></div>`}
    <h3 class="sec">Rules</h3>
    <div class="seg"><button class="${info.edition === "2014" ? "on" : ""}" data-act="dmPartyEd" data-e="2014">2014 (Easy → Deadly)</button><button class="${info.edition === "2024" ? "on" : ""}" data-act="dmPartyEd" data-e="2024">2024 (Low → High)</button></div>
    <div class="modal-btns"><button class="btn primary" data-act="dmPartySave">Done</button></div>`);
};
actions.dmPartyMode = (el) => { const camp = DM.cur(); if (el.dataset.m === "manual") { const l = (camp.players || []).filter((p) => p.level > 0); camp.partyManual = camp.partyManual || { count: Math.max(1, l.length || 4), level: (l[0] && l[0].level) || 1 }; } else camp.partyManual = null; DM.save(); actions.dmPartySetup(); };
actions.dmPartyEd = (el) => { const camp = DM.cur(); dmPartyReadForm(camp); camp.edition = el.dataset.e; DM.save(); actions.dmPartySetup(); };
function dmPartyReadForm(camp) { if (camp.partyManual && $("#dmp-count")) camp.partyManual = { count: Math.max(1, Math.min(12, +$("#dmp-count").value || 1)), level: Math.max(1, Math.min(20, +$("#dmp-level").value || 1)) }; }
actions.dmPartySave = () => { const camp = DM.cur(); dmPartyReadForm(camp); DM.save(); closeModal(); render(); };

/* --- homebrew monsters: the DM's own stat blocks, kept across campaigns --- */
// trait/action text: one per paragraph, "Name. What it does" (blank line between them)
function hbParseBlocks(txt) {
  return String(txt || "").split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean).map((b) => {
    const m = /^([^.\n]{1,80})\.\s*([\s\S]*)$/.exec(b);
    return m ? { name: m[1].trim(), desc: m[2].trim() } : { name: "", desc: b };
  });
}
function hbBlocksText(arr) { return (arr || []).map((a) => (a.name ? a.name + ". " : "") + a.desc).join("\n\n"); }
actions.dmHomebrewEdit = (el) => {
  const id = el && el.dataset && el.dataset.id;
  const h = (id && DM.homebrew.find((x) => x.id === id)) || (DM._hbDraft) || { id: "", name: "", cr: "1", type: "monstrosity", ac: 12, hp: 20, speed: "30 ft.", abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } };
  DM._hbDraft = null; DM._hbEditId = h.id || "";
  const ab = h.abilities || {};
  const f = (k, label, v, attrs = "") => `<label class="fld"><span>${label}</span><input id="hb-${k}" value="${esc(v == null ? "" : String(v))}" ${attrs}></label>`;
  const ta = (k, label, arr, ph) => `<label class="fld"><span>${label}</span><textarea id="hb-${k}" rows="4" placeholder="${esc(ph)}">${esc(hbBlocksText(arr))}</textarea></label>`;
  modal(h.id ? "Edit homebrew monster" : "New homebrew monster", `
    ${f("name", "Name *", h.name, 'placeholder="e.g. Goblin Warlord"')}
    <div class="grid2">
      <label class="fld"><span>CR</span><select id="hb-cr">${Object.keys(RULES.XP_BY_CR).sort((a, b) => crToNum(a) - crToNum(b)).map((c) => `<option ${String(h.cr) === c ? "selected" : ""}>${c}</option>`).join("")}</select></label>
      <label class="fld"><span>Type</span><select id="hb-type">${SUMMON_TYPES.map((t) => `<option ${h.type === t ? "selected" : ""}>${t}</option>`).join("")}</select></label>
      ${f("ac", "AC", h.ac, 'type="number" inputmode="numeric"')}${f("hp", "HP", h.hp, 'type="number" inputmode="numeric"')}
    </div>
    ${f("speed", "Speed", h.speed)}
    <div class="hb-abis">${["str", "dex", "con", "int", "wis", "cha"].map((k) => `<label class="fld"><span>${k.toUpperCase()}</span><input id="hb-${k}" type="number" inputmode="numeric" value="${ab[k] ?? 10}"></label>`).join("")}</div>
    ${f("saves", "Saving throws", h.saves, 'placeholder="DEX +5, WIS +3"')}${f("skills", "Skills", h.skills, 'placeholder="Perception +4, Stealth +6"')}
    ${f("resist", "Damage resistances", h.resist)}${f("immune", "Damage immunities", h.immune)}${f("condImmune", "Condition immunities", h.condImmune)}
    ${f("senses", "Senses", h.senses, 'placeholder="darkvision 60 ft., passive Perception 14"')}${f("languages", "Languages", h.languages)}
    <p class="muted small">Traits &amp; actions: write each as <b>Name. What it does</b>, with an empty line between them.</p>
    ${ta("traits", "Traits", h.traits, "Pack Tactics. Advantage on attacks if an ally is within 5 ft. of the target.")}
    ${ta("actions", "Actions", h.actions, "Scimitar. Melee Weapon Attack: +5 to hit, reach 5 ft. Hit: 6 (1d6 + 3) slashing damage.")}
    ${ta("reactions", "Reactions", h.reactions, "Parry. Adds 2 to its AC against one melee attack that would hit it.")}
    ${ta("legendary", "Legendary actions (3 per round)", h.legendary, "Tail Attack. Makes one tail attack.")}
    <div class="modal-btns">${h.id ? `<button class="btn danger" data-act="dmHomebrewDelete">Delete</button>` : ""}<button class="btn primary" data-act="dmHomebrewSave">Save</button></div>`);
};
actions.dmHomebrewSave = () => {
  const v = (k) => ($("#hb-" + k) ? $("#hb-" + k).value.trim() : "");
  const name = v("name"); if (!name) { toast("Give it a name."); return; }
  const clash = (Grimoire.summonLib || []).find((d) => d.name.toLowerCase() === name.toLowerCase() && d.id !== DM._hbEditId);
  if (clash) { toast(clash.homebrew ? "You already have a homebrew monster with that name." : "That's an SRD monster's name — pick a different one (e.g. add a title)."); return; }
  const h = {
    id: DM._hbEditId || "hb" + Gx.uid(), name, cr: v("cr"), type: v("type"), ac: Math.max(0, +v("ac") | 0), hp: Math.max(1, +v("hp") | 0), speed: v("speed"),
    abilities: Object.fromEntries(["str", "dex", "con", "int", "wis", "cha"].map((k) => [k, Math.max(1, Math.min(30, +v(k) || 10))])),
    saves: v("saves"), skills: v("skills"), resist: v("resist"), immune: v("immune"), vuln: "", condImmune: v("condImmune"), senses: v("senses"), languages: v("languages"),
    traits: hbParseBlocks(v("traits")), actions: hbParseBlocks(v("actions")), reactions: hbParseBlocks(v("reactions")), legendary: hbParseBlocks(v("legendary")), attacks: [],
  };
  const i = DM.homebrew.findIndex((x) => x.id === h.id);
  if (i >= 0) DM.homebrew[i] = h; else DM.homebrew.push(h);
  DM.syncHomebrew(); DM.save(); closeModal(); render(); toast(`${esc(name)} saved.`);
};
actions.dmHomebrewDelete = () => {
  const id = DM._hbEditId; const h = DM.homebrew.find((x) => x.id === id); if (!h) return;
  confirmDelete(`Delete ${h.name}? Saved encounters that use it will skip it.`, () => { DM.homebrew = DM.homebrew.filter((x) => x.id !== id); DM.syncHomebrew(); DM.save(); render(); });
};
// start a homebrew monster from an SRD one (reskins, tougher variants)
actions.dmHomebrewCopy = (el) => {
  let def = creatureFind(el.dataset.name); if (!def) return;
  def = creatureInForm(def, el.dataset.form); // a shapechanger: copy the form being shown, as a plain stat block
  const draft = JSON.parse(JSON.stringify(def)); delete draft.forms; delete draft.formDefault; delete draft.form;
  DM._hbDraft = { ...draft, id: "", name: def.name + (def.form ? ` (${def.form} form, variant)` : " (variant)"), homebrew: undefined, source: undefined };
  actions.dmHomebrewEdit();
};

/* --- campaign notes: NPCs, plot hooks, what happened last session --- */
actions.dmNoteEdit = (el) => {
  const camp = DM.cur(); if (!camp) return;
  const n = (el && el.dataset && el.dataset.id && (camp.notes || []).find((x) => x.id === el.dataset.id)) || { id: "", title: "", text: "" };
  DM._noteId = n.id;
  modal(n.id ? "Edit note" : "New note", `
    <label class="fld"><span>Title</span><input id="dmn-title" value="${esc(n.title)}" placeholder="e.g. Sildar Hallwinter (NPC)"></label>
    <label class="fld"><span>Note</span><textarea id="dmn-text" rows="10" placeholder="Who they are, what the party knows, loose threads…">${esc(n.text)}</textarea></label>
    <div class="modal-btns">${n.id ? `<button class="btn danger" data-act="dmNoteDelete">Delete</button>` : ""}<button class="btn primary" data-act="dmNoteSave">Save</button></div>`,
    () => { if (!n.id) $("#dmn-title").focus(); });
};
actions.dmNoteSave = () => {
  const camp = DM.cur(); if (!camp) return;
  const title = $("#dmn-title").value.trim(), text = $("#dmn-text").value;
  if (!title && !text.trim()) { closeModal(); return; }
  camp.notes = camp.notes || [];
  const n = camp.notes.find((x) => x.id === DM._noteId);
  if (n) Object.assign(n, { title, text, updated: nowStamp() }); else camp.notes.push({ id: "n" + Gx.uid(), title, text, updated: nowStamp() });
  DM.save(); closeModal(); render();
};
actions.dmNoteDelete = () => { const camp = DM.cur(); const id = DM._noteId; confirmDelete("Delete this note?", () => { camp.notes = (camp.notes || []).filter((x) => x.id !== id); DM.save(); render(); }); };
actions.dmNoteSearch = (el) => { ui.dmNoteQ = el.value; const b = $("#dm-notes"); if (b) b.innerHTML = dmNotesList(); };

/* --- navigation --- */
actions.openDM = () => { ui.screen = DM.cur() ? "dm" : "dmCampaigns"; render(); if (DM.cur()) { dmPartyAutoSync(); dmRefreshPartyLevels(); } };
actions.dmHome = () => { // leaving the encounter editor any way drops a still-empty "Untitled encounter"
  const before = DM.encounters.length;
  DM.encounters = DM.encounters.filter((e) => (e.name || "").trim() || (e.monsters || []).length || e.id !== DM._editId);
  if (DM.encounters.length !== before) DM.save();
  ui.screen = "dm"; render(); };
actions.dmBackHome = () => { ui.screen = "home"; render(); };
/* ---- Campaigns: one DM can run several games, each with its own players/encounters/combat ---- */
actions.dmCampaigns = () => { ui.screen = "dmCampaigns"; render(); };
actions.dmOpenCampaign = (el) => { DM.currentId = el.dataset.id; DM.save(); ui.screen = "dm"; render(); dmPartyAutoSync(); dmRefreshPartyLevels(); };
actions.dmNewCampaign = () => {
  modal("New campaign", `
    <label class="fld"><span>Campaign name</span><input id="dmc-cname" placeholder="e.g. Curse of Strahd" autocomplete="off"></label>
    <label class="fld"><span>Rules</span><select id="dmc-ed"><option value="2024" selected>2024 rules (difficulty: Low → High)</option><option value="2014">2014 rules (difficulty: Easy → Deadly)</option></select></label>
    <p class="muted small">Used for the encounter difficulty. You can change it later in the campaign's DM features.</p>
    <div class="modal-btns"><button class="btn" data-act="closeModal">Cancel</button><button class="btn primary" data-act="dmNewCampaignGo">Create</button></div>`, () => { const i = $("#dmc-cname"); if (i) i.focus(); });
};
actions.dmNewCampaignGo = () => {
  const name = ($("#dmc-cname") ? $("#dmc-cname").value : "").trim() || "My campaign";
  const c = DM.newCampaign(name); c.edition = $("#dmc-ed") ? $("#dmc-ed").value : "2024"; DM.campaigns.push(c); DM.currentId = c.id; DM.save(); closeModal(); ui.screen = "dm"; render();
  dmPartyAutoSync(); // register the party code as the DM's straight away (else players who join first see a nameless "Adventurer")
};
actions.dmCampaignMenu = (el) => {
  const c = DM.campaigns.find((x) => x.id === el.dataset.id); if (!c) return;
  modal(c.name, `<div class="menu-list">
    <button class="btn ghost" data-act="dmOpenCampaign" data-id="${esc(c.id)}">Open this campaign</button>
    <button class="btn ghost" data-act="dmRenameCampaign" data-id="${esc(c.id)}">Rename</button>
    <button class="btn danger" data-act="dmDeleteCampaign" data-id="${esc(c.id)}">Delete campaign</button>
  </div>`);
};
actions.dmRenameCampaign = (el) => {
  const c = DM.campaigns.find((x) => x.id === el.dataset.id); if (!c) return;
  modal("Rename campaign", `
    <label class="fld"><span>Campaign name</span><input id="dmc-rname" value="${esc(c.name)}" autocomplete="off"></label>
    <div class="modal-btns"><button class="btn" data-act="closeModal">Cancel</button><button class="btn primary" data-act="dmRenameCampaignGo" data-id="${esc(c.id)}">Save</button></div>`, () => { const i = $("#dmc-rname"); if (i) { i.focus(); i.select(); } });
};
actions.dmRenameCampaignGo = (el) => {
  const c = DM.campaigns.find((x) => x.id === el.dataset.id); if (!c) return;
  const n = ($("#dmc-rname") ? $("#dmc-rname").value : "").trim(); if (n) c.name = n; DM.save(); closeModal(); render();
};
actions.dmDeleteCampaign = (el) => {
  const c = DM.campaigns.find((x) => x.id === el.dataset.id); if (!c) return;
  confirmDelete(`Delete “${c.name}”? Its players, encounters and combat are removed (saved characters and their sheets are not affected).`, () => {
    DM.campaigns = DM.campaigns.filter((x) => x.id !== el.dataset.id);
    if (DM.currentId === el.dataset.id) DM.currentId = (DM.campaigns[0] && DM.campaigns[0].id) || null;
    DM.save(); closeModal(); ui.screen = DM.cur() ? "dm" : "dmCampaigns"; render();
  });
};
actions.dmSettings = () => {
  const camp = DM.cur(); const ed = (camp && camp.edition) || "2014";
  modal("DM features", `
    <h3 class="sec">Rules for this campaign</h3>
    <div class="seg"><button class="${ed === "2014" ? "on" : ""}" data-act="dmSetEd" data-e="2014">2014 rules</button><button class="${ed === "2024" ? "on" : ""}" data-act="dmSetEd" data-e="2024">2024 rules</button></div>
    <h3 class="sec">Features</h3>
    <p class="muted small">Switch features on or off — keep it lean or turn everything on.</p>
    <div class="menu-list">${DM_FEATURES.map((f) => `<button class="btn ${dmOn(f.key) ? "primary" : "ghost"}" data-act="dmToggle" data-key="${f.key}">${dmOn(f.key) ? "✓ " : ""}${esc(f.label)} <span class="muted small">${esc(f.note)}</span></button>`).join("")}</div>`);
};
actions.dmSetEd = (el) => { const camp = DM.cur(); if (!camp) return; camp.edition = el.dataset.e; DM.save(); actions.dmSettings(); render(); };
actions.dmToggle = (el) => { const k = el.dataset.key; DM.settings[k] = !dmOn(k); DM.save(); actions.dmSettings(); render(); };

/* --- encounters (prep) --- */
actions.dmNewEncounter = () => { const e = { id: Gx.uid(), name: "", monsters: [] }; DM.encounters.push(e); DM._editId = e.id; DM.save(); ui.screen = "dmEdit"; render(); dmRefreshPartyLevels(); };
actions.dmEditEncounter = (el) => { DM._editId = el.dataset.id; ui.screen = "dmEdit"; render(); dmRefreshPartyLevels(); };
actions.dmEncName = (el) => { const e = DM.encounters.find((x) => x.id === DM._editId); if (e) { e.name = el.value; DM.save(); } };
actions.dmEncDone = () => { const e = DM.encounters.find((x) => x.id === DM._editId); if (e && !e.name.trim() && !e.monsters.length) DM.encounters = DM.encounters.filter((x) => x.id !== e.id); DM.save(); ui.screen = "dm"; render(); };
actions.dmEncDelete = (el) => { const id = el.dataset.id; confirmDelete("Delete this encounter?", () => { DM.encounters = DM.encounters.filter((x) => x.id !== id); DM.save(); ui.screen = "dm"; render(); }); };
actions.dmEncAddMonster = () => { DM._pickInto = "enc"; dmOpenMonsterPick(); };
actions.dmEncMonStep = (el) => { const e = DM.encounters.find((x) => x.id === DM._editId); if (!e) return; const m = e.monsters.find((x) => x.name === el.dataset.name); if (m) { m.count = Math.max(0, m.count + (+el.dataset.d || 0)); if (m.count <= 0) e.monsters = e.monsters.filter((x) => x !== m); DM.save(); render(); } };

/* --- monster picker (shared by encounter editor & live combat) --- */
function dmOpenMonsterPick() {
  ui.dmPick = ui.dmPick || { q: "", type: "all", sort: "crAsc" }; const p = ui.dmPick;
  const present = new Set((Grimoire.summonLib || []).map((d) => (d.type || "").toLowerCase()));
  const types = SUMMON_TYPES.filter((t) => present.has(t));
  const sort = (k, l) => `<button class="${p.sort === k ? "on" : ""}" data-act="dmPickSort" data-sort="${k}">${l}</button>`;
  const typeOpts = `<option value="all">All types</option>` + types.map((t) => `<option value="${t}" ${p.type === t ? "selected" : ""}>${t[0].toUpperCase() + t.slice(1)}</option>`).join("");
  modal("Add monster", `
    <input class="search" id="dm-search" data-act="dmPickSearch" placeholder="Search creatures…" value="${esc(p.q)}">
    <div class="sum-controls"><select id="dm-type" data-act="dmPickType">${typeOpts}</select><div class="seg sm">${sort("crAsc", "CR ↑")}${sort("crDesc", "CR ↓")}${sort("az", "A–Z")}</div></div>
    <div class="sum-lib" id="dm-lib">${dmPickRows()}</div>`);
}
function dmPickRows() {
  const p = ui.dmPick; let items = (Grimoire.summonLib || []).slice();
  if (p.type !== "all") items = items.filter((d) => (d.type || "").toLowerCase() === p.type);
  if (p.q) { const ql = p.q.toLowerCase(); items = items.filter((d) => d.name.toLowerCase().includes(ql)); }
  const byName = (a, b) => a.name.localeCompare(b.name);
  items.sort((a, b) => p.sort === "az" ? byName(a, b) : p.sort === "crDesc" ? (crToNum(b.cr) - crToNum(a.cr) || byName(a, b)) : (crToNum(a.cr) - crToNum(b.cr) || byName(a, b)));
  if (!items.length) return `<p class="muted small pad">No match.</p>`;
  return items.map((d) => `<div class="sum-row"><button class="sum-pick" data-act="dmPickAdd" data-name="${esc(d.name)}">
    <span class="sp-ic">${creatureIcon(d.type || d.icon)}</span>
    <span class="sp-col"><span class="sp-n">${esc(d.name)}${d.homebrew ? ` <span class="hb-badge">homebrew</span>` : ""}</span><span class="muted small">CR ${esc(d.cr)} · ${esc(d.type || "")} · AC ${d.ac} · ${d.hp} HP</span></span></button></div>`).join("");
}
actions.dmPickSearch = (el) => { ui.dmPick.q = el.value; const b = $("#dm-lib"); if (b) b.innerHTML = dmPickRows(); };
actions.dmPickType = (el) => { ui.dmPick.type = el.value; const b = $("#dm-lib"); if (b) b.innerHTML = dmPickRows(); };
actions.dmPickSort = (el) => { ui.dmPick.sort = el.dataset.sort; dmOpenMonsterPick(); };
actions.dmPickAdd = (el) => {
  const name = el.dataset.name, def = (Grimoire.summonLib || []).find((d) => d.name === name); if (!def) return;
  if (DM._pickInto === "enc") {
    amountPrompt(`How many ${name}?`, "Count", (n) => { const e = DM.encounters.find((x) => x.id === DM._editId); if (!e) return; const m = e.monsters.find((x) => x.name === name); if (m) m.count += Math.max(1, n || 1); else e.monsters.push({ name, count: Math.max(1, n || 1) }); DM.save(); render(); });
  } else {
    amountPrompt(`How many ${name}? (one shared turn)`, "Count", (n) => { DM.active.combatants.push(dmCreatureCombatant(def, Math.max(1, n || 1))); DM.save(); closeModal(); render(); });
  }
};

/* --- running combat --- */
// starting a new fight replaces the one in progress — ask first if there is one worth keeping
function dmStartFight(make) {
  const go = () => { DM.active = make(); DM.save(); ui.screen = "dmRun"; render(); };
  const a = DM.active;
  if (a && a.combatants && a.combatants.length) confirmDelete(`A fight is still going (${a.name} · round ${a.round || 1} · ${a.combatants.length} in play). Starting a new one ends it.`, go, "End it & start new");
  else go();
}
actions.dmRunEncounter = (el) => { const e = DM.encounters.find((x) => x.id === el.dataset.id); if (!e) return; dmStartFight(() => ({ name: e.name || "Encounter", round: 0, turnId: null, combatants: dmInstantiate(e), _undo: null })); };
actions.dmQuickFight = () => { dmStartFight(() => ({ name: "Quick fight", round: 0, turnId: null, combatants: [], _undo: null })); };
actions.dmResume = () => { ui.screen = "dmRun"; render(); };
actions.dmRunBack = () => { ui.screen = "dm"; render(); };
actions.dmEndCombat = () => { confirmDelete("End this combat? The tracker is cleared.", () => { DM.active = null; DM.save(); ui.screen = "dm"; render(); }, "End combat"); };
actions.dmAddMonster = () => { DM._pickInto = "run"; dmOpenMonsterPick(); };
actions.dmAddChar = () => {
  const list = Store.characters.map((c) => `<button class="btn ghost" data-act="dmAddCharGo" data-id="${esc(c.id)}">${esc(c.name)} <span class="muted small">${esc(classSummary(c))} · AC ${Calc.armorClass(c)} · ${Calc.maxHP(c)} HP</span></button>`).join("") || `<p class="muted small">No saved characters on this device.</p>`;
  const saved = (DM.players || []).map((p) => `<button class="btn ghost" data-act="dmAddSavedPlayer" data-id="${esc(p.id)}">${esc(p.name)} <span class="muted small">live HP/AC</span></button>`).join("");
  modal("Add a player", `<h3 class="sec">Your party <span class="muted small">— live HP/AC from their phones</span></h3>
    ${(DM.players || []).length > 1 ? `<button class="btn primary" data-act="dmAddParty">Add the whole party (${DM.players.length})</button>` : ""}
    ${saved ? `<div class="menu-list">${saved}</div>` : `<p class="muted small">No players yet. They join by typing your <b>party code</b> (shown on the campaign screen) in their app — then they appear here.</p>`}
    <button class="btn ghost" data-act="dmAddLink">+ Add a player by their code</button>
    ${list ? `<h3 class="sec">Sheets on this phone</h3><div class="menu-list">${list}</div>` : ""}
    <p class="muted small">For players without the app, use “Custom”.</p>`);
};
actions.dmAddSavedPlayer = async (el) => {
  const p = DM.players.find((x) => x.id === el.dataset.id); if (!p || !DM.active) return;
  if (DM.active.combatants.some((c) => c.kind === "link" && c.linkCode && c.linkCode.toUpperCase() === p.code.toUpperCase())) { toast(`${esc(p.name)} is already in this fight.`); closeModal(); return; }
  toast("Fetching the player…");
  try {
    const snap = await LINK.fetchSnapshot(p.code);
    if (!snap) { toast("Nothing shared on that code yet — the player must link & sync once."); return; }
    DM.active.combatants.push(dmLinkCombatant(snap, p.code)); DM.save(); closeModal(); render();
    dmConnectToPlayer(p.code);
    toast(`Added ${esc(dmLinkName(snap, p.code) || p.name)} — live.`);
  } catch (e) { toast("Couldn't reach the link server (offline?)."); }
};
// every roster player not already in the fight, with live HP/AC
actions.dmAddParty = async () => {
  const a = DM.active; if (!a) return;
  const inFight = new Set(a.combatants.filter((c) => c.kind === "link" && c.linkCode).map((c) => normLinkCode(c.linkCode)));
  const todo = (DM.players || []).filter((p) => !inFight.has(normLinkCode(p.code)));
  if (!todo.length) { closeModal(); toast("The whole party is already in this fight."); return; }
  closeModal(); toast("Fetching the party…");
  let added = 0, missed = [];
  for (const p of todo) {
    try { const snap = await LINK.fetchSnapshot(p.code); if (snap) { a.combatants.push(dmLinkCombatant(snap, p.code)); added++; } else missed.push(p.name); }
    catch (e) { missed.push(p.name); }
  }
  DM.save(); render();
  toast(`Added ${added} player${added === 1 ? "" : "s"}${missed.length ? ` — couldn't reach ${missed.join(", ")}` : ""}.`);
};
actions.dmAddCharGo = (el) => { const c = Store.characters.find((x) => x.id === el.dataset.id); if (!c) return; DM.active.combatants.push(dmCharCombatant(c)); DM.save(); closeModal(); render(); };
/* live link-pull: a player who uses the app shares their link code; the tracker pulls
   their real HP/AC (and conditions) and can refresh anytime — read-only, never pushes back */
function dmComputeAC(p) {
  if (p && p._view && p._view.ac != null) return p._view.ac; // the player's own sheet's AC (exact, whatever they share)
  try { if (!p.abilities || !p.combat) return null; return Calc.armorClass({ combat: p.combat, abilities: p.abilities, inventory: p.inventory || [], features: p.features || [], overrides: p.overrides || {}, cls: p.cls || "", multiclass: p.multiclass || [], level: p.level || 1, edition: p.edition || "2014" }); } catch (e) { return null; }
}
// "yzd3nrv3" / "YZD3 NRV3" → "YZD3-NRV3"; null if it isn't a link code
function normLinkCode(s) { const c = String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); return c.length === 8 ? c.slice(0, 4) + "-" + c.slice(4) : null; }
// a linked player's name: their own sheet's (_view), else the shared name, else what the campaign roster
// knows (the party server has it), else who last saved the link — never just "Player" if we can help it
function dmLinkName(p, code) {
  const v = (p && p._view && p._view.name) || (p && p.name); if (v) return v;
  const n = normLinkCode(code), r = n && (DM.players || []).find((x) => normLinkCode(x.code) === n);
  if (r && r.name && r.name !== "Player") return r.name;
  return (p && p._by) || null;
}
function dmApplyLink(cb, p) {
  cb._snap = JSON.stringify(p); // what the player's sheet said when we last applied it (see dmLivePoll)
  if (p.combat) { cb.hpMax = p.combat.hpMax || cb.hpMax; cb.hps = [p.combat.hpCur != null ? p.combat.hpCur : cb.hps[0]]; cb.hpTemp = p.combat.hpTemp || 0; }
  const ac = dmComputeAC(p); if (ac) cb.ac = ac;
  const nm = dmLinkName(p, cb.linkCode); if (nm) cb.name = nm;
  cb.form = (p._view && p._view.form) || null; // Wild Shape / Polymorph form, shown on the card
  if (p.conditions) cb.conditions = p.conditions.map((c) => ({ name: c.name, rounds: c.rounds || null }));
  const v = p._view || {};
  cb.insp = !!v.insp; // ✦ Heroic Inspiration on the DM card
  if ("conc" in v) { cb.conc = !!v.conc; cb.concSpell = v.conc || ""; } // name from the player's own sheet (works for hand-added spells)
  else if ("spells.concentratingOn" in p) { const id = p["spells.concentratingOn"]; cb.conc = !!id; cb.concSpell = id ? dmSpellName(id, p) : ""; } // older app versions
  cb.slots = Array.isArray(v.slots) ? v.slots : null; cb.pact = v.pact || null;
  cb.death = p.combat && p.combat.death ? { succ: p.combat.death.succ || 0, fail: p.combat.death.fail || 0 } : null;
}
function dmSpellName(id, p) {
  const all = [].concat(Grimoire.spells["2014"] || [], Grimoire.spells["2024"] || [], (p && p.customSpells) || []);
  const s = all.find((x) => x.id === id); return s ? s.name : "a spell";
}
function dmLinkCombatant(p, code) {
  const cb = { id: "cb" + Gx.uid(), name: dmLinkName(p, code) || "Player", kind: "link", ref: null, linkCode: code, ac: 10, hpMax: (p.combat && p.combat.hpMax) || 10, hps: [(p.combat && p.combat.hpCur != null) ? p.combat.hpCur : ((p.combat && p.combat.hpMax) || 10)], hpTemp: 0, init: null, conditions: [], conc: false, icon: "" };
  dmApplyLink(cb, p); return cb;
}
actions.dmAddLink = () => {
  modal("Add a player by link code", `
    <p class="muted small">Enter a player's link code (players find it in their character's <b>⋯ menu → Join your DM's campaign</b> — or simply have them type your <b>party code</b> there). Pulls their live HP, AC &amp; conditions; refresh anytime. Read-only — it never changes their sheet.</p>
    <label class="fld"><span>Link code</span><input id="dm-link-code" placeholder="paste the code" autocapitalize="characters" autocomplete="off"></label>
    <div class="modal-btns"><button class="btn" data-act="closeModal">Cancel</button><button class="btn primary" data-act="dmAddLinkGo">Add</button></div>`, () => { const i = $("#dm-link-code"); if (i) i.focus(); });
};
actions.dmAddLinkGo = async () => {
  const code = normLinkCode($("#dm-link-code") ? $("#dm-link-code").value : ""); if (!code) { toast("Enter a code like ABCD-2345."); return; }
  toast("Fetching the player…");
  try {
    const p = await LINK.fetchSnapshot(code);
    if (!p) { toast("Nothing shared on that code yet — the player must link & sync once."); return; }
    DM.active.combatants.push(dmLinkCombatant(p, code));
    const known = DM.players.find((x) => normLinkCode(x.code) === code), nm = dmLinkName(p, code);
    if (!known) DM.players.push({ id: "pl" + Gx.uid(), name: nm || "Player", code });
    else if (nm && known.name === "Player") known.name = nm;
    DM.save(); closeModal(); render();
    dmConnectToPlayer(code); // also link them into the campaign party
    toast(`Added ${esc((p._view && p._view.name) || p.name || "the player")} — live.`);
  } catch (e) { toast("Couldn't reach the link server (offline?)."); }
};
actions.dmRefreshLink = async (el) => {
  const cb = dmFindCb(el.dataset.id); if (!cb || !cb.linkCode) return;
  try { const p = await LINK.fetchSnapshot(cb.linkCode); if (!p) { toast("No data."); return; } dmApplyLink(cb, p); DM.save(); render(); toast(`${esc(cb.name)} refreshed.`); }
  catch (e) { toast("Couldn't reach the link server."); }
};
actions.dmSyncAll = async () => {
  const a = DM.active; if (!a) return; const links = a.combatants.filter((c) => c.kind === "link" && c.linkCode);
  if (!links.length) { toast("No linked players to sync."); return; }
  toast("Syncing linked players…");
  // like the live poll: only take a player's numbers when their sheet changed, so HP/conditions
  // the DM set by hand aren't thrown away (use a player's own ↻ to force their values)
  let n = 0;
  for (const cb of links) { try { const p = await LINK.fetchSnapshot(cb.linkCode); if (p && JSON.stringify(p) !== cb._snap) { dmApplyLink(cb, p); n++; } } catch (e) {} }
  DM.save(); render(); toast(n ? `Updated ${n} player${n === 1 ? "" : "s"} from their sheets.` : "No player sheets changed — your own edits are kept.");
};
// While the DM is on the campaign / combat screen, quietly re-read linked players every 10 s
// (reads are cheap; only players' uploads count against the save budget). Re-draws only when
// something changed and the DM isn't typing or in a pop-up.
async function dmLivePoll() {
  if (document.visibilityState !== "visible" || !["dm", "dmRun"].includes(ui.screen) || typeof LINK === "undefined") return;
  const a = DM.active; const links = a ? a.combatants.filter((c) => c.kind === "link" && c.linkCode) : [];
  if (!links.length) return;
  let changed = false;
  for (const cb of links) {
    try {
      const p = await LINK.fetchSnapshot(cb.linkCode); if (!p) continue;
      if (cb._snap === JSON.stringify(p)) continue; // player's sheet unchanged → keep any HP the DM set by hand
      const before = JSON.stringify(cb); dmApplyLink(cb, p); if (JSON.stringify(cb) !== before) changed = true;
    } catch (e) {}
  }
  if (!changed) return;
  DM.save();
  const busy = $("#modal") || (document.activeElement && ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName));
  if (!busy) render(); // otherwise the DM's next tap redraws with the fresh numbers
}
setInterval(dmLivePoll, 10000);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") dmLivePoll(); });
actions.dmSetAC = (el) => { const cb = dmFindCb(el.dataset.id); if (!cb) return; amountPrompt(`AC — ${cb.name}`, "Armor Class", (n) => { cb.ac = Math.max(0, n | 0); DM.save(); render(); }); };
/* DM gives loot / handouts to a linked player (lands on their sheet via the gift queue).
   Target resolves from EITHER a saved roster player (data-code) or a live combatant (data-id),
   so gifting works from the DM home roster as well as inside the combat tracker. */
function dmGiftTarget(el) {
  if (el.dataset.code) return { code: el.dataset.code, name: el.dataset.name || "the player" };
  const cb = dmFindCb(el.dataset.id); if (cb && cb.linkCode) return { code: cb.linkCode, name: cb.name };
  return null;
}
actions.dmGiveItem = (el) => {
  const t = dmGiftTarget(el); if (!t) return; actions._giveTo = t;
  modal(`Give an item to ${t.name}`, `
    <label class="fld"><span>Item name *</span><input id="gi-name" placeholder="Potion of Healing"></label>
    <label class="fld"><span>Notes / description</span><textarea id="gi-notes" rows="3" placeholder="what it does…"></textarea></label>
    <label class="fld"><span>Quantity</span><input id="gi-qty" type="number" min="1" value="1"></label>
    <div class="modal-btns"><button class="btn primary" data-act="dmGiveItemGo">Send</button></div>`, () => $("#gi-name").focus());
};
actions.dmGiveItemGo = async () => {
  const t = actions._giveTo; if (!t) return; const name = ($("#gi-name").value || "").trim(); if (!name) { toast("Name required."); return; }
  const gift = { kind: "item", item: { name, notes: ($("#gi-notes").value || "").trim(), qty: Math.max(1, +$("#gi-qty").value || 1) } };
  closeModal(); toast("Sending…");
  const r = await GIFT.send(t.code, "Your DM", gift); toast(r && r.ok ? `“${name}” sent to ${t.name}.` : "Couldn't reach the link server.");
};
actions.dmGivePic = (el) => {
  const t = dmGiftTarget(el); if (!t) return; const code = t.code, nm = t.name; closeModal();
  const inp = document.createElement("input"); inp.type = "file"; inp.accept = "image/*";
  inp.onchange = () => { const f = inp.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => { const im = new Image(); im.onload = async () => { const data = downscaleImage(im, 900); toast("Sending picture…"); const res = await GIFT.send(code, "Your DM", { kind: "image", dataUrl: data }); toast(res && res.ok ? `Picture sent to ${nm}.` : "Couldn't reach the link server."); }; im.onerror = () => toast("Couldn't read that image."); im.src = r.result; }; r.readAsDataURL(f); };
  inp.click();
};
actions.dmGiveDraw = (el) => {
  const t = dmGiftTarget(el); if (!t) return; const code = t.code, nm = t.name; closeModal();
  openDrawPad(async (data) => { toast("Sending drawing…"); const res = await GIFT.send(code, "Your DM", { kind: "image", dataUrl: data, isDrawing: true }); toast(res && res.ok ? `Drawing sent to ${nm}.` : "Couldn't reach the link server."); });
};
/* ---- DM party roster: save players by link code so the DM can gift any time (not only mid-combat) ---- */
actions.dmAddPlayer = () => {
  modal("Add a player", `
    <p class="muted small">Save a player by their link code (players find it in their character's <b>⋯ menu → Join your DM's campaign</b> — or simply have them type your <b>party code</b> there). They stay on your roster so you can hand them items, pictures &amp; drawings any time — no fight needed.</p>
    <label class="fld"><span>Link code</span><input id="dmp-code" placeholder="paste the code" autocapitalize="characters" autocomplete="off"></label>
    <div class="modal-btns"><button class="btn" data-act="closeModal">Cancel</button><button class="btn primary" data-act="dmAddPlayerGo">Add</button></div>`, () => { const i = $("#dmp-code"); if (i) i.focus(); });
};
actions.dmAddPlayerGo = async () => {
  const code = normLinkCode($("#dmp-code") ? $("#dmp-code").value : ""); if (!code) { toast("Enter a code like ABCD-2345."); return; }
  if (DM.players.some((p) => normLinkCode(p.code) === code)) { toast("That player's already on your roster."); closeModal(); return; }
  toast("Looking up the player…");
  let name = "Player";
  try {
    const p = await LINK.fetchSnapshot(code);
    if (!p) { toast("No character is shared on that code — check it, or ask the player to link & sync once."); return; }
    name = dmLinkName(p, code) || name;
  } catch (e) { toast("Couldn't reach the link server — try again."); return; }
  DM.players.push({ id: "pl" + Gx.uid(), name, code }); DM.save(); closeModal(); render();
  dmConnectToPlayer(code); // pull them into the campaign party so they (and other players) all link up
  toast(`${esc(name)} added to your roster.`);
};
/* ---- Campaign party (DM side): the DM is a member of the same auto-merging group as the players.
   The campaign's dmCode is the DM's personal code; connecting it to any player merges the whole
   table into one party, and the roster auto-fills from the group's player members. ---- */
function dmGroupCode(camp) { camp = camp || DM.cur(); if (!camp) return null; if (!camp.dmCode) { camp.dmCode = genCode(); DM.save(); } return camp.dmCode; }
function dmMergePartyMembers(camp, members) {
  if (!camp || !members) return false; let changed = false, added = false;
  members.forEach((mem) => {
    const code = normLinkCode(mem.code);
    if (mem.role === "dm" || !code) return;
    // compare normalised codes, so a mistyped "abcd2345" from an older version can't add a ghost twin
    const ex = camp.players.find((p) => normLinkCode(p.code) === code);
    if (ex) { if (mem.name && ex.name !== mem.name) { ex.name = mem.name; changed = true; } }
    else { camp.players.push({ id: "pl" + Gx.uid(), name: mem.name || "Player", code, fromParty: true }); changed = true; added = true; }
  });
  if (changed) DM.save();
  // a new player: fetch their level/class/HP straight away, so encounter difficulty can rate the party
  if (added && camp === DM.cur()) dmRefreshPartyLevels();
  return changed;
}
async function dmConnectToPlayer(code) {
  const camp = DM.cur(); if (!camp || !code || !window.GROUP) return;
  const r = await GROUP.req({ op: "connect", code: dmGroupCode(camp), name: "DM · " + camp.name, role: "dm", withCode: code });
  if (r && r.members && dmMergePartyMembers(camp, r.members)) render();
}
actions.dmPartySync = async () => {
  const camp = DM.cur(); if (!camp || !window.GROUP) return;
  toast("Syncing the party…");
  const r = await GROUP.req({ op: "sync", code: dmGroupCode(camp), name: "DM · " + camp.name, role: "dm" });
  if (r && r.members) { const ch = dmMergePartyMembers(camp, r.members); render(); toast(ch ? "Party synced — new players added." : "Party up to date."); }
  else toast("Couldn't reach the party server.");
};
// quietly pull party members when the DM opens a campaign (no toast)
async function dmPartyAutoSync() {
  const camp = DM.cur(); if (!camp || !window.GROUP) return;
  try {
    const r = await GROUP.req({ op: "sync", code: dmGroupCode(camp), name: "DM · " + camp.name, role: "dm" });
    // someone who just joined may not have uploaded their sheet yet — keep looking until we know every level
    if ((camp.players || []).some((p) => !p.level)) dmRefreshPartyLevels();
    if (r && r.members && dmMergePartyMembers(camp, r.members)) {
      const busy = $("#modal") || (document.activeElement && ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName));
      if (!busy) render();
    }
  } catch (e) {}
}
// players who join the party show up on the DM's roster by themselves (sync on an existing code is a read — no saves used)
setInterval(() => { if (document.visibilityState === "visible" && ["dm", "dmRun"].includes(ui.screen) && typeof DM !== "undefined" && DM.cur()) dmPartyAutoSync(); }, 30000);
actions.dmPlayerMenu = (el) => {
  const p = DM.players.find((x) => x.id === el.dataset.id); if (!p) return;
  modal(p.name, `<div class="menu-list">
    <h3 class="sec">Give to ${esc(p.name)}</h3>
    <button class="btn ghost" data-act="dmGiveItem" data-code="${esc(p.code)}" data-name="${esc(p.name)}">Give an item</button>
    <button class="btn ghost" data-act="dmGivePic" data-code="${esc(p.code)}" data-name="${esc(p.name)}">Give a picture</button>
    <button class="btn ghost" data-act="dmGiveDraw" data-code="${esc(p.code)}" data-name="${esc(p.name)}">Give a drawing</button>
    <button class="btn ghost" data-act="dmPlayerRefresh" data-id="${esc(p.id)}">Refresh name from link</button>
    <button class="btn danger" data-act="dmPlayerRemove" data-id="${esc(p.id)}">Remove from roster</button>
  </div>`);
};
actions.dmPlayerRefresh = async (el) => {
  const p = DM.players.find((x) => x.id === el.dataset.id); if (!p) return;
  try { const s = await LINK.fetchSnapshot(p.code); const nm = s && dmLinkName(s, p.code); if (!s) toast("Nothing shared on that code yet."); else if (nm) { p.name = nm; DM.save(); render(); toast(`Updated to ${esc(p.name)}.`); } else toast("Their sheet doesn't share a name yet — it will once they open the app."); }
  catch (e) { toast("Couldn't reach the link server."); }
  closeModal();
};
actions.dmPlayerRemove = (el) => {
  const p = DM.players.find((x) => x.id === el.dataset.id); if (!p) return;
  confirmDelete(`Remove ${p.name} from your roster? (Their sheet isn't affected.)`, () => { DM.players = DM.players.filter((x) => x.id !== el.dataset.id); DM.save(); closeModal(); render(); });
};
actions.dmAddCustom = () => {
  modal("Add combatant", `
    <label class="fld"><span>Name *</span><input id="dmc-name" placeholder="e.g. Sera (player), or an NPC"></label>
    <div class="grid2"><label class="fld"><span>HP</span><input id="dmc-hp" type="number" min="1" value="10"></label>
      <label class="fld"><span>AC</span><input id="dmc-ac" type="number" value="12"></label></div>
    <div class="modal-btns"><button class="btn primary" data-act="dmAddCustomGo">Add</button></div>`, () => $("#dmc-name").focus());
};
actions.dmAddCustomGo = () => { const n = ($("#dmc-name").value || "").trim(); if (!n) { toast("Name required."); return; } DM.active.combatants.push(dmCustomCombatant(n, +$("#dmc-hp").value, +$("#dmc-ac").value)); DM.save(); closeModal(); render(); };
// "Remove from combat": ask first, then a toast with Undo puts them back exactly as they were
actions.dmRemoveCb = (el) => {
  const cb = dmFindCb(el.dataset.id); if (!cb) return;
  const hp = cb.hps.length > 1 ? `${cb.hps.filter((h) => h > 0).length} of ${cb.hps.length} standing` : `${Math.max(0, cb.hps[0])}/${cb.hpMax} HP`;
  modal("Remove from combat?", `<p>Remove <b>${esc(cb.name)}</b> (${hp}) from this fight?</p><p class="muted small">You can undo it right after.</p>
    <div class="modal-btns"><button class="btn" data-act="closeModal">Cancel</button><button class="btn danger" data-act="dmRemoveCbGo" data-id="${esc(cb.id)}">Remove</button></div>`);
};
actions.dmRemoveCbGo = (el) => {
  const id = el.dataset.id, a = DM.active; if (!a) return;
  const idx = a.combatants.findIndex((c) => c.id === id); if (idx < 0) { closeModal(); return; }
  const before = { turnId: a.turnId, round: a.round };
  // removing whoever's turn it is passes the turn on (it used to reset the round counter to 1)
  if (a.turnId === id) { const nx = dmStep(a, 1, id); if (nx) { if (nx.wrap) a.round = (a.round || 1) + 1; a.turnId = nx.id; } else a.turnId = null; }
  const [gone] = a.combatants.splice(idx, 1);
  DM._removed = { fight: a, cb: gone, idx, before, after: { turnId: a.turnId, round: a.round } };
  DM.save(); closeModal(); render();
  toast(`Removed ${esc(gone.name)}. <button class="toast-btn" data-act="dmRemoveUndo">Undo</button>`, 8000);
};
actions.dmRemoveUndo = () => {
  const r = DM._removed, a = DM.active; DM._removed = null;
  const t = $("#toast"); if (t) t.className = "";
  if (!r || !a || r.fight !== a || a.combatants.some((c) => c.id === r.cb.id)) { toast("Nothing to undo."); return; }
  a.combatants.splice(Math.min(r.idx, a.combatants.length), 0, r.cb);
  // give the turn back too, unless the fight has moved on since
  if (a.turnId === r.after.turnId && a.round === r.after.round) { a.turnId = r.before.turnId; a.round = r.before.round; }
  DM.save(); render(); toast(`${esc(r.cb.name)} is back in the fight.`);
};
/* the next (dir 1) or previous (-1) combatant whose turn it is. Defeated monsters and custom foes are
   skipped (they're out of the fight); player characters at 0 HP keep their turn for death saves.
   skip = an id to pass over too (one being removed). Returns {id, wrap} or null. */
function dmStep(a, dir, skip) {
  const order = dmSorted(a); if (!order.length) return null;
  const out = (c) => c.id === skip || (dmCbDown(c) && c.kind !== "char" && c.kind !== "link" && c.kind !== "lair");
  if (order.every(out)) return null;
  let i = order.findIndex((c) => c.id === a.turnId), wrap = false;
  if (i < 0) i = dir > 0 ? -1 : 0;
  for (let n = 0; n < order.length; n++) {
    i += dir;
    if (i >= order.length) { i = 0; wrap = true; } else if (i < 0) { i = order.length - 1; wrap = true; }
    if (!out(order[i])) return { id: order[i].id, wrap };
  }
  return null;
}
actions.dmCbMenu = (el) => {
  const cb = dmFindCb(el.dataset.id); if (!cb) return;
  modal(cb.name, `<div class="menu-list">
    ${cb.kind === "monster" && dmOn("statblock") ? `<button class="btn ghost" data-act="dmStat" data-id="${esc(cb.id)}">View stat block</button>` : ""}
    <button class="btn ghost" data-act="dmSetInit" data-id="${esc(cb.id)}">Set initiative</button>
    <button class="btn ghost" data-act="dmHeal" data-id="${esc(cb.id)}" data-i="0">Heal</button>
    <button class="btn ghost" data-act="dmTemp" data-id="${esc(cb.id)}">Set temp HP</button>
    <button class="btn ghost" data-act="dmSetAC" data-id="${esc(cb.id)}">Set AC</button>
    ${cb.kind === "link" ? `<button class="btn ghost" data-act="dmRefreshLink" data-id="${esc(cb.id)}">Refresh from link</button>
    <h3 class="sec">Give to ${esc(cb.name)}</h3>
    <button class="btn ghost" data-act="dmGiveItem" data-id="${esc(cb.id)}">Give an item</button>
    <button class="btn ghost" data-act="dmGivePic" data-id="${esc(cb.id)}">Give a picture</button>
    <button class="btn ghost" data-act="dmGiveDraw" data-id="${esc(cb.id)}">Give a drawing</button>` : ""}
    <button class="btn danger" data-act="dmRemoveCb" data-id="${esc(cb.id)}">Remove from combat</button>
  </div>`);
};
actions.dmTemp = (el) => { const cb = dmFindCb(el.dataset.id); if (!cb) return; amountPrompt(`Temp HP — ${cb.name}`, "Temporary HP", (n) => { cb.hpTemp = Math.max(0, n | 0); DM.save(); render(); }); };
actions.dmSetInit = (el) => { const cb = dmFindCb(el.dataset.id); if (!cb) return; amountPrompt(`Initiative — ${cb.name}`, "Initiative roll", (n) => { cb.init = n | 0; DM.save(); render(); }); };
actions.dmDmg = (el) => { const cb = dmFindCb(el.dataset.id); const i = +el.dataset.i || 0; if (!cb) return; amountPrompt(`Damage — ${cb.name}`, "How much damage?", (n) => { n = Math.max(0, n | 0); if (!n) return; dmPushUndo(cb); let rem = n; if (i === 0 && cb.hpTemp) { const ft = Math.min(cb.hpTemp, rem); cb.hpTemp -= ft; rem -= ft; } cb.hps[i] = Math.max(0, cb.hps[i] - rem); if (cb.conc) toast(`${esc(cb.name)}: concentration check — DC ${Math.max(10, Math.floor(n / 2))}.`); DM.save(); render(); }); };
actions.dmHeal = (el) => { const cb = dmFindCb(el.dataset.id); const i = +el.dataset.i || 0; if (!cb) return; amountPrompt(`Heal — ${cb.name}`, "How much healing?", (n) => { dmPushUndo(cb); cb.hps[i] = Math.max(0, Math.min(cb.hpMax, cb.hps[i] + (n | 0))); DM.save(); render(); }); };
actions.dmHpStep = (el) => { const cb = dmFindCb(el.dataset.id); const i = +el.dataset.i || 0; if (!cb) return; dmPushUndo(cb); cb.hps[i] = Math.max(0, Math.min(cb.hpMax, cb.hps[i] + (+el.dataset.d || 0))); DM.save(); render(); };
actions.dmInstKill = (el) => { const cb = dmFindCb(el.dataset.id); if (!cb || cb.hps.length <= 1) return; cb.hps.splice(+el.dataset.i, 1); DM.save(); render(); };
actions.dmRedo = () => {
  const a = DM.active; if (!a) return; dmUndoStacks(a);
  const snap = a._redos.pop(); if (!snap) return;
  a._undos.push(dmRestoreSnap(a, snap)); DM.save(); render();
};
actions.dmUndo = () => {
  const a = DM.active; if (!a) return; dmUndoStacks(a);
  const snap = a._undos.pop(); if (!snap) return;
  a._redos.push(dmRestoreSnap(a, snap.list ? snap : { list: [snap] }));
  DM.save(); render();
};
actions.dmForm = (el) => { const cb = dmFindCb(el.dataset.id); if (!cb) return; const def = creatureFind(cb.ref || cb.name); if (!def || !def.forms) return; applyCreatureForm(cb, def, el.dataset.form); DM.save(); render(); };
actions.summonForm = (el) => { const s = activeSummon(el.dataset.id); if (!s) return; const def = creatureFind(s.ref || s.name); if (!def || !def.forms) return; applyCreatureForm(s, def, el.dataset.form); commit(); if (window.LINK) LINK.schedulePush(Store.active()); };
actions.dmConc = (el) => { const cb = dmFindCb(el.dataset.id); if (cb) { cb.conc = !cb.conc; DM.save(); render(); } };
actions.dmStat = (el) => { const cb = dmFindCb(el.dataset.id); if (!cb || cb.kind !== "monster") return; const def = creatureDef({ ref: cb.ref, form: cb.form }); modal(def.name + (def.form ? ` — ${def.form} form` : ""), `<p class="sp-line">${def.cr && def.cr !== "—" ? "CR " + esc(def.cr) + " · " : ""}${esc(def.type || "")}</p><div class="stat-top"><span>AC <b>${def.ac}</b></span><span>HP <b>${def.hp}</b></span><span>${esc(def.speed || "")}</span></div>${statBlockBody(def, null)}<div class="modal-btns"><button class="btn ghost" data-act="dmHomebrewCopy" data-name="${esc(def.name)}" data-form="${esc(def.form || "")}">Copy as homebrew</button><button class="btn" data-act="closeModal">Close</button></div>`); };
/* conditions on a combatant (with optional round timer) */
actions.dmCondOpen = (el) => {
  const id = el.dataset.id;
  modal("Add condition", `<div class="dm-cond-grid">${RULES.CONDITIONS.map((c) => `<button class="btn ghost small-b" data-act="dmCondAdd" data-id="${id}" data-name="${esc(c)}">${esc(c)}</button>`).join("")}</div>
    <label class="fld"><span>Lasts (rounds, optional)</span><input id="dm-cond-rounds" type="number" min="1" placeholder="∞"></label>`);
};
actions.dmCondAdd = (el) => { const cb = dmFindCb(el.dataset.id); if (!cb) return; const r = $("#dm-cond-rounds") ? +$("#dm-cond-rounds").value : 0; cb.conditions = cb.conditions || []; if (!cb.conditions.some((c) => c.name === el.dataset.name)) cb.conditions.push({ name: el.dataset.name, rounds: r > 0 ? r : null }); DM.save(); closeModal(); render(); };
actions.dmCondRemove = (el) => { const cb = dmFindCb(el.dataset.id); if (!cb) return; cb.conditions = (cb.conditions || []).filter((c) => c.name !== el.dataset.name); DM.save(); render(); };
actions.dmNext = () => {
  const a = DM.active; if (!a) return; const order = dmSorted(a); if (!order.length) return;
  if (!a.turnId && a.combatants.some((c) => c.kind !== "lair" && c.init == null)) { actions.dmInitSheet(null, true); return; }
  if (!a.turnId) { const f = dmStep(a, 1); a.turnId = f ? f.id : order[0].id; a.round = 1; }
  else { const nx = dmStep(a, 1); if (!nx) return; if (nx.wrap) a.round = (a.round || 1) + 1; a.turnId = nx.id; }
  const cur = a.combatants.find((c) => c.id === a.turnId); // tick this combatant's conditions (until your next turn)
  if (cur) cur.conditions = (cur.conditions || []).filter((cd) => { if (cd.rounds == null) return true; cd.rounds -= 1; return cd.rounds > 0; });
  if (cur && cur.la) cur.la.left = cur.la.max;
  DM.save(); render();
};
// step back one turn (to fix a mis-tap); condition timers that already ticked are not restored
actions.dmPrev = () => {
  const a = DM.active; if (!a || !a.turnId) return;
  const pv = dmStep(a, -1); if (!pv) return;
  if (pv.wrap) { if ((a.round || 1) <= 1) return; a.round -= 1; }
  a.turnId = pv.id;
  DM.save(); render();
};
/* one sheet to type everyone's initiative (players roll their own dice; monsters show their Dex bonus) */
actions.dmInitSheet = (el, thenStart) => {
  const a = DM.active; if (!a) return;
  const rows = a.combatants.filter((c) => c.kind !== "lair").map((cb) => {
    const def = cb.kind === "monster" ? creatureFind(cb.ref || cb.name) : null;
    const dex = def && def.abilities ? Calc.mod(def.abilities.dex) : null;
    return `<label class="ini-row"><span>${esc(cb.name)}${cb.hps.length > 1 ? ` ×${cb.hps.length}` : ""}${dex != null ? ` <span class="muted small">Dex ${sign(dex)}</span>` : ""}</span><input type="number" inputmode="numeric" data-ini="${esc(cb.id)}" value="${cb.init == null ? "" : cb.init}" placeholder="—"></label>`;
  }).join("");
  modal("Initiative", `${thenStart ? `<p class="muted small">Type everyone's initiative, then start.</p>` : ""}<div class="ini-list">${rows}</div>
    <div class="modal-btns"><button class="btn" data-act="dmInitSave">Save</button>${!a.turnId ? `<button class="btn primary" data-act="dmInitSave" data-start="1">Save &amp; start</button>` : ""}</div>`,
    () => { const f = document.querySelector("[data-ini]"); if (f && thenStart) f.focus(); });
};
actions.dmInitSave = (el) => {
  const a = DM.active; if (!a) return;
  document.querySelectorAll("[data-ini]").forEach((inp) => { const cb = a.combatants.find((c) => c.id === inp.dataset.ini); if (cb) cb.init = inp.value === "" ? null : (+inp.value | 0); });
  DM.save(); closeModal();
  if (el && el.dataset.start) { a.turnId = null; const order = dmSorted(a); if (order.length) { a.turnId = order[0].id; a.round = 1; if (order[0].la) order[0].la.left = order[0].la.max; } DM.save(); }
  render();
};
/* area damage: one number, many targets, each can be halved for a successful save */
actions.dmArea = () => {
  const a = DM.active; if (!a) return;
  ui.dmArea = { sel: {}, half: {} };
  const rows = dmSorted(a).filter((c) => c.kind !== "lair" && !dmCbDown(c)).map((cb) => cb.hps.map((h, i) => h > 0 ? `<div class="area-row">
      <button class="area-pick" data-act="dmAreaPick" data-k="${esc(cb.id)}:${i}" data-kind="${cb.kind === "monster" || cb.kind === "custom" ? "foe" : "pc"}">${esc(cb.name)}${cb.hps.length > 1 ? ` #${i + 1}` : ""} <span class="muted small">${h} HP</span></button>
      <button class="area-half" data-act="dmAreaHalf" data-k="${esc(cb.id)}:${i}" title="saved — half damage">½</button></div>` : "").join("")).join("");
  modal("Area damage", `<label class="fld"><span>Damage</span><input id="dm-area-amt" type="number" inputmode="numeric" min="0" placeholder="e.g. 28"></label>
    <div class="area-quick"><button class="mini" data-act="dmAreaAll" data-kind="foe">All monsters</button><button class="mini" data-act="dmAreaAll" data-kind="pc">All players</button><button class="mini" data-act="dmAreaAll" data-kind="none">None</button></div>
    <p class="muted small">Tap who's hit. Tap ½ for anyone who made their save.</p>
    <div class="area-list">${rows || `<p class="muted small">No one standing.</p>`}</div>
    <div class="modal-btns"><button class="btn primary" data-act="dmAreaApply">Deal damage</button></div>`);
};
actions.dmAreaPick = (el) => { const k = el.dataset.k; ui.dmArea.sel[k] = !ui.dmArea.sel[k]; el.classList.toggle("on", ui.dmArea.sel[k]); };
actions.dmAreaHalf = (el) => { const k = el.dataset.k; ui.dmArea.half[k] = !ui.dmArea.half[k]; el.classList.toggle("on", ui.dmArea.half[k]); if (ui.dmArea.half[k] && !ui.dmArea.sel[k]) { const p = el.previousElementSibling; ui.dmArea.sel[k] = true; p.classList.add("on"); } };
actions.dmAreaAll = (el) => { document.querySelectorAll(".area-pick").forEach((b) => { const on = el.dataset.kind !== "none" && b.dataset.kind === el.dataset.kind; ui.dmArea.sel[b.dataset.k] = on; b.classList.toggle("on", on); }); };
actions.dmAreaApply = () => {
  const a = DM.active; const n = Math.max(0, +($("#dm-area-amt") || {}).value | 0);
  const keys = Object.keys(ui.dmArea.sel).filter((k) => ui.dmArea.sel[k]);
  if (!n) { toast("Type the damage first."); return; }
  if (!keys.length) { toast("Tap who's hit."); return; }
  const hit = [...new Set(keys.map((k) => k.split(":")[0]))].map((id) => a.combatants.find((c) => c.id === id)).filter(Boolean);
  dmPushUndo(hit);
  const checks = [];
  for (const k of keys) {
    const [id, si] = k.split(":"); const i = +si; const cb = a.combatants.find((c) => c.id === id); if (!cb) continue;
    let dmg = ui.dmArea.half[k] ? Math.floor(n / 2) : n, rem = dmg;
    if (i === 0 && cb.hpTemp) { const ft = Math.min(cb.hpTemp, rem); cb.hpTemp -= ft; rem -= ft; }
    cb.hps[i] = Math.max(0, cb.hps[i] - rem);
    if (cb.conc && dmg) checks.push(`${cb.name} DC ${Math.max(10, Math.floor(dmg / 2))}`);
  }
  DM.save(); closeModal(); render();
  toast(`Hit ${keys.length} target${keys.length === 1 ? "" : "s"}.${checks.length ? ` Concentration: ${checks.join(", ")}.` : ""}`, checks.length ? 5000 : 2600);
};
/* the "+ Add" menu, lair actions and legendary pips */
actions.dmAddMenu = () => {
  const a = DM.active; const lair = a && a.combatants.some((c) => c.kind === "lair");
  modal("Add to combat", `<div class="menu-list">
    <button class="btn ghost" data-act="dmAddMonster">Monster</button>
    <button class="btn ghost" data-act="dmAddChar">Players</button>
    <button class="btn ghost" data-act="dmAddCustom">Custom (NPC / quick stats)</button>
    <button class="btn ghost" data-act="dmLairToggle">${lair ? "Remove lair actions" : "Lair actions (initiative 20)"}</button>
  </div>`);
};
actions.dmLairToggle = () => {
  const a = DM.active; if (!a) return;
  if (a.combatants.some((c) => c.kind === "lair")) { a.combatants = a.combatants.filter((c) => c.kind !== "lair"); if (!a.combatants.some((c) => c.id === a.turnId)) a.turnId = null; }
  else a.combatants.push({ id: "cb" + Gx.uid(), name: "Lair action", kind: "lair", ref: null, ac: 0, hpMax: 1, hps: [1], hpTemp: 0, init: 20, conditions: [], conc: false, icon: "" });
  DM.save(); closeModal(); render();
};
actions.dmPip = (el) => { const cb = dmFindCb(el.dataset.id); if (!cb) return; const pool = cb[el.dataset.pool]; if (!pool) return; const i = +el.dataset.i; pool.left = i < pool.left ? i : i + 1; DM.save(); render(); };

/* ---------- appearance (dark/light + accent) ---------- */
actions.appearance = () => {
  const ch = Store.active();
  const mode = localStorage.getItem("grimoire.mode") || "dark";
  const cur = ch.accent || RULES.CLASS_ACCENT[ch.cls] || "violet";
  const swatches = Object.entries(RULES.ACCENTS).map(([k, v]) => `<button class="swatch ${cur === k ? "on" : ""}" data-act="setAccent" data-key="${k}" style="background:${v[0]}" title="${k}"></button>`).join("");
  const sceneOn = ch.scene !== false;
  // theme picker: any full colour world. Class worlds default to your own class;
  // the non-class themes (not in RULES.CLASSES) are listed separately below.
  const themes = Grimoire.themes || {};
  const curTheme = ch.theme || ch.cls;
  const card = (k) => {
    const d = themes[k].dark || {};
    return `<button class="theme-card ${curTheme === k ? "on" : ""}" data-act="setTheme" data-key="${esc(k)}" title="${esc(themes[k].concept || "")}">
      <span class="theme-swatch" style="background:linear-gradient(135deg, ${d.bg2 || "#222"} 0%, ${d.panel || "#333"} 60%);">
        <span class="theme-dot" style="background:${d.accent || "#888"}"></span>
        <span class="theme-dot" style="background:${d.accent2 || "#aaa"}"></span>
      </span>
      <span class="theme-name">${esc(k)}${k === ch.cls ? " ·" : ""}</span>
    </button>`;
  };
  const keys = Object.keys(themes);
  const classCards = keys.filter((k) => RULES.CLASSES[k]).map(card).join("");
  const extraCards = keys.filter((k) => !RULES.CLASSES[k]).map(card).join("");
  modal("Appearance", `
    <h3 class="sec">Mode</h3>
    <div class="mode-row">
      <button class="btn ${mode === "dark" ? "primary" : "ghost"}" data-act="setMode" data-mode="dark">Dark</button>
      <button class="btn ${mode === "light" ? "primary" : "ghost"}" data-act="setMode" data-mode="light">Light</button>
    </div>
    <p class="muted small">Dark mode paints your class's illustrated world behind the sheet. Light mode is a clean, plain sheet.</p>
    <h3 class="sec">Illustrated world <small>${sceneOn ? "on" : "off"}</small></h3>
    <div class="mode-row">
      <button class="btn ${sceneOn ? "primary" : "ghost"}" data-act="setScene" data-on="1">On</button>
      <button class="btn ${!sceneOn ? "primary" : "ghost"}" data-act="setScene" data-on="0">Off</button>
    </div>
    <p class="muted small">The animated ${esc(ch.theme || ch.cls)} scene behind this character's sheet (dark mode only). Turn it off for a plain dark sheet.</p>
    <h3 class="sec">Theme <small>${ch.theme ? "custom" : "class default"}</small></h3>
    <p class="muted small">Pick any colour world for this character — your own class (·) is the default.</p>
    <p class="theme-grouplabel">Class worlds</p>
    <div class="theme-grid">${classCards}</div>
    <p class="theme-grouplabel">Other themes</p>
    <div class="theme-grid">${extraCards}</div>
    ${ch.theme ? `<button class="btn ghost" data-act="resetTheme">Use class default (${esc(ch.cls)})</button>` : ""}
    <h3 class="sec">Accent colour <small>${ch.accent ? "custom" : "class default"}</small></h3>
    <div class="swatches">${swatches}</div>
    ${ch.accent ? `<button class="btn ghost" data-act="resetAccent">Use class default</button>` : ""}`);
};
actions.setMode = (el) => { localStorage.setItem("grimoire.mode", el.dataset.mode); render(); actions.appearance(); };
actions.setScene = (el) => { const ch = Store.active(); ch.scene = el.dataset.on === "1"; commit(); if (window.LINK) LINK.schedulePush(ch); actions.appearance(); };
actions.setAccent = (el) => { const ch = Store.active(); ch.accent = el.dataset.key; commit(); if (window.LINK) LINK.schedulePush(ch); actions.appearance(); };
actions.resetAccent = () => { const ch = Store.active(); ch.accent = ""; commit(); if (window.LINK) LINK.schedulePush(ch); actions.appearance(); };
// theme: picking your own class clears the override; picking another stores it
actions.setTheme = (el) => { const ch = Store.active(); ch.theme = el.dataset.key === ch.cls ? "" : el.dataset.key; commit(); if (window.LINK) LINK.schedulePush(ch); actions.appearance(); };
actions.resetTheme = () => { const ch = Store.active(); ch.theme = ""; commit(); if (window.LINK) LINK.schedulePush(ch); actions.appearance(); };

/* ---------- drag-to-reorder (only active in Arrange mode) ---------- */
actions.toggleReorder = () => { ui.reorder = !ui.reorder; render(); };

let _drag = null;
function initSortables() {
  if (!ui.reorder) return;
  document.querySelectorAll(".drag-handle").forEach((h) => h.addEventListener("pointerdown", dragStart));
}
function dragStart(e) {
  const handle = e.currentTarget;
  const row = handle.closest("[data-sortid]"), container = handle.closest("[data-sortlist]");
  if (!row || !container) return;
  e.preventDefault();
  const rect = row.getBoundingClientRect();
  // a placeholder holds the gap; the row lifts out of flow and follows the finger
  const ph = document.createElement("div");
  ph.className = "drag-placeholder"; ph.style.height = rect.height + "px";
  row.parentNode.insertBefore(ph, row);
  Object.assign(row.style, { position: "fixed", left: rect.left + "px", top: rect.top + "px", width: rect.width + "px", zIndex: "1000", pointerEvents: "none" });
  row.classList.add("dragging");
  _drag = { row, container, ph, handle, grabDy: e.clientY - rect.top, moved: false };
  try { handle.setPointerCapture(e.pointerId); } catch {}
  handle.addEventListener("pointermove", dragMove);
  handle.addEventListener("pointerup", dragEnd);
  handle.addEventListener("pointercancel", dragEnd);
}
function dragMove(e) {
  if (!_drag) return;
  _drag.moved = true;
  const { container, row, ph } = _drag;
  row.style.top = (e.clientY - _drag.grabDy) + "px"; // follow the finger
  // drop the placeholder wherever the finger is, freely — among the OTHER rows
  const others = [...container.querySelectorAll("[data-sortid]")].filter((r) => r !== row);
  let before = null;
  for (const r of others) { const rect = r.getBoundingClientRect(); if (e.clientY < rect.top + rect.height / 2) { before = r; break; } }
  if (before) container.insertBefore(ph, before); else container.appendChild(ph);
}
function dragEnd(e) {
  if (!_drag) return;
  const { container, row, ph, handle, moved } = _drag;
  container.insertBefore(row, ph); ph.remove(); // land where the placeholder is
  Object.assign(row.style, { position: "", left: "", top: "", width: "", zIndex: "", pointerEvents: "" });
  row.classList.remove("dragging");
  try { handle.releasePointerCapture(e.pointerId); } catch {}
  handle.removeEventListener("pointermove", dragMove);
  handle.removeEventListener("pointerup", dragEnd);
  handle.removeEventListener("pointercancel", dragEnd);
  const listName = container.dataset.sortlist; _drag = null;
  if (moved) applySortOrder(listName);
}
function applySortOrder(listName) {
  const ch = Store.active(); if (!ch) return;
  const container = document.querySelector(`[data-sortlist="${listName}"]`); if (!container) return;
  const ids = [...container.querySelectorAll("[data-sortid]")].map((el) => el.dataset.sortid);
  if (listName.startsWith("spell:")) {
    const key = listName.slice(6); const set = new Set(ids);
    const out = ids.filter((id) => ch.spells[key].includes(id));
    ch.spells[key].forEach((id) => { if (!set.has(id)) out.push(id); });
    ch.spells[key] = out;
  } else {
    const arr = ch[listName] || []; const map = new Map(arr.map((x) => [x.id, x]));
    const out = ids.map((id) => map.get(id)).filter(Boolean);
    arr.forEach((x) => { if (!ids.includes(x.id)) out.push(x); });
    ch[listName] = out;
  }
  commit();
}

/* ===================================================================== */
/*  WIRING                                                               */
/* ===================================================================== */
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-act]"); if (!t) return;
  // data-act selects run on "change" — acting on the tap re-renders and kills the open dropdown
  if (t.tagName === "SELECT" || t.tagName === "OPTION") return;
  const fn = actions[t.dataset.act]; if (fn) { e.preventDefault(); fn(t); }
});
document.addEventListener("input", (e) => {
  // data-act inputs (e.g. spell search) — fire as you type
  const a = e.target.closest("[data-act]");
  if (a && a.tagName === "SELECT") return; // selects fire once, on "change"
  if (a && actions[a.dataset.act]) { actions[a.dataset.act](a); return; }
  const t = e.target.closest("[data-bind]"); if (!t) return;
  const ch = Store.active(); if (!ch) return;
  let v = t.type === "checkbox" ? t.checked : t.value;
  if (t.type === "number") v = (t.value === "" ? (t.dataset.bind === "combat.armorBaseAC" ? null : 0) : Number(t.value));
  if (t.dataset.bind === "abilities.con" && (!_conEdit || _conEdit.id !== ch.id)) _conEdit = { id: ch.id, base: hpBase(ch) };
  setPath(ch, t.dataset.bind, v); syncDerived(ch); Store.touch(); if (window.LINK) LINK.schedulePush(ch);
  // live-update small computed readouts without rebuilding inputs
  if (t.dataset.bind.startsWith("abilities.")) { const card = t.closest(".ab-card"); if (card) card.querySelector(".ab-mod").textContent = sign(Calc.abilityMod(ch, t.dataset.bind.split(".")[1])); }
});
// the native clear (✕) on a type="search" input fires a "search" event, not always "input"
document.addEventListener("search", (e) => {
  const a = e.target.closest("[data-act]");
  if (a && actions[a.dataset.act]) actions[a.dataset.act](a);
});
document.addEventListener("change", (e) => {
  // CON box finished (blur/enter): max HP follows the new modifier once, not on every keystroke
  if (_conEdit && e.target.dataset && e.target.dataset.bind === "abilities.con") {
    const ch = Store.active(), ce = _conEdit; _conEdit = null;
    if (ch && ch.id === ce.id && hpFollow(ch, ce.base)) { Store.touch(); if (window.LINK) LINK.schedulePush(ch); render(); }
    return;
  }
  // data-act selects (e.g. spell level filter) — fire on change
  const a = e.target.closest("[data-act]");
  // text/search boxes already ran on "input"; re-running on blur redraws the list under the
  // finger and swallows the tap on a result
  if (a && a === e.target && a.tagName === "INPUT" && /^(text|search)$/.test(a.type)) return;
  if (a && actions[a.dataset.act]) { actions[a.dataset.act](a); return; }
  const cl = e.target.closest('[data-act="clsLevel"]');
  if (cl) {
    const ch = Store.active(); const i = +cl.dataset.i; const v = Math.max(1, Math.min(20, +cl.value || 1));
    if (i === 0) ch.level = v; else ch.multiclass[i - 1].level = v;
    commit(); if (window.LINK) LINK.schedulePush(ch); actions.manageClasses(); return;
  }
  const sub = e.target.closest('[data-act="subSelect"]');
  if (sub) { const ch = Store.active(); ch.subclass = sub.value; commit(); if (window.LINK) LINK.schedulePush(ch); actions.manageClasses(); return; }
  const t = e.target.closest("[data-bind]"); if (!t) return;
  if (t.tagName === "TEXTAREA") return; // don't yank focus from notes
  if (["combat.hpMax", "combat.armorBaseAC", "combat.armorDexMode", "combat.shield"].includes(t.dataset.bind)) render();
});

/* service worker + "new version available" prompt */
let _swReg = null, _doReload = false;
// Auto-update: when a new version has installed, activate it and reload — no prompt.
// Safe because nav state is persisted (v60), so the reload resumes where you were.
function autoUpdate(reg) {
  const w = reg.waiting || reg.installing; if (!w) return;
  _doReload = true;
  w.postMessage("skipWaiting");
  setTimeout(() => { if (_doReload) location.reload(); }, 2000); // fallback if controllerchange doesn't fire
}
if ("serviceWorker" in navigator) {
  // when the new SW takes control, refresh once (guarded so first-ever install doesn't loop)
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (_doReload) location.reload(); });
  window.addEventListener("load", async () => {
    try {
      // No ?v= here: the browser re-checks sw.js on every load and the SW's own
      // CACHE constant drives updates, so there's no version to keep in sync.
      const reg = await navigator.serviceWorker.register("sw.js");
      _swReg = reg;
      if (reg.waiting && navigator.serviceWorker.controller) autoUpdate(reg); // update already pending → apply now
      reg.addEventListener("updatefound", () => {
        const nw = reg.installing; if (!nw) return;
        nw.addEventListener("statechange", () => {
          // only when there's already a controller (an UPDATE, not the first install)
          if (nw.state === "installed" && navigator.serviceWorker.controller) autoUpdate(reg);
        });
      });
      setInterval(() => reg.update().catch(() => {}), 30 * 60 * 1000); // check for updates every 30 min
    } catch {}
  });
}
(async function boot() {
  Store.load();
  Party.load();
  DM.load();
  try { await loadSpells(); } catch (e) { toast("Spell data offline — connect once to install."); }
  DM.syncHomebrew();
  fixupChars();
  if (Store.active()) {
    // resume where the user left off (screen + tab) instead of always resetting to Stats
    let nav = null; try { nav = JSON.parse(localStorage.getItem("grimoire.nav.v1") || "null"); } catch (e) {}
    ui.screen = (nav && ["sheet", "summons", "session"].includes(nav.screen)) ? nav.screen : "sheet";
    if (nav && ["stats", "combat", "spells", "gear", "notes"].includes(nav.tab)) ui.tab = nav.tab;
    ui.spellFilter.list = defaultSpellList(Store.active());
  }
  render();
  if (Store.characters.length) askPersistentStorage();
  if (window.LINK) LINK.afterBoot();
  if (window.GROUP) GROUP.afterBoot();
  if (window.TURNS) TURNS.afterBoot();
  if (window.GIFT) GIFT.afterBoot();
})();
