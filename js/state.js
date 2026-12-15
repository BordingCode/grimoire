/* Grimoire — character state: model, autosave (localStorage), CRUD, export/import.
   Data loss with no backup is the #1 reason players quit these apps, so saving is
   eager and export/import is first-class and includes hand-added (homebrew) spells. */
"use strict";

const STORE_KEY = "grimoire.characters.v1";
const ACTIVE_KEY = "grimoire.active.v1";

const Store = {
  characters: [],
  activeId: null,

  load() {
    try { this.characters = JSON.parse(localStorage.getItem(STORE_KEY)) || []; }
    catch { this.characters = []; }
    this.activeId = localStorage.getItem(ACTIVE_KEY) || null;
  },
  save() {
    localStorage.setItem(STORE_KEY, JSON.stringify(this.characters));
    if (this.activeId) localStorage.setItem(ACTIVE_KEY, this.activeId);
    if (window.BACKUP) BACKUP.schedule(); // debounced cloud auto-backup (no-op if disabled / no chars)
  },
  active() { return this.characters.find((c) => c.id === this.activeId) || null; },
  setActive(id) { this.activeId = id; this.save(); },

  add(ch) { this.characters.push(ch); this.activeId = ch.id; this.save(); return ch; },
  remove(id) {
    this.characters = this.characters.filter((c) => c.id !== id);
    if (this.activeId === id) this.activeId = this.characters[0]?.id || null;
    this.save();
  },
  touch() { const c = this.active(); if (c) c.updatedAt = nowStamp(); this.save(); },
};

function uid() { return "c" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36); }
function nowStamp() { return new Date().toISOString(); }

/* Fresh character with sensible defaults. abilities are base scores. */
function newCharacter({ name, edition, cls, level }) {
  const def = (RULES.CLASSES[cls] || {});
  const slots = {};
  for (let i = 1; i <= 9; i++) slots[i] = { used: 0, override: null };
  return {
    id: uid(),
    schema: 1,
    name: name || "New Adventurer",
    portrait: "",                  // small data-URL photo (downscaled)
    accent: "",                    // accent colour key override ("" = class default)
    edition: edition === "2024" ? "2024" : "2014",
    cls,
    level: Math.max(1, Math.min(20, level || 1)),
    multiclass: [],                // additional classes: [{cls, level}, ...]
    subclass: "",                  // primary-class subclass (for SRD auto-spells)
    subSpells: [],                 // spell ids the player set for a non-SRD subclass (their owned content)
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    overrides: {},                 // keyed derived-stat overrides (null/undefined = auto)
    skillProf: {},                 // skill name -> 0 none, 1 proficient, 2 expertise
    saveProf: (def.saves || []).reduce((m, a) => ((m[a] = true), m), {}),
    combat: {
      hpMax: 0, hpCur: 0, hpTemp: 0,
      hitDiceUsed: 0,
      death: { succ: 0, fail: 0 },
      speed: 30,
      armorBaseAC: null,           // from equipped armor; null => 10 + Dex (unarmored)
      shield: false,
    },
    spells: {
      slots,                       // standard slots usage
      pact: { used: 0 },           // warlock pact magic usage
      known: [], prepared: [], favorites: [],   // spell ids
      concentratingOn: null,       // spell id or {name}
      abilityOverride: null,       // override spellcasting ability
    },
    resources: [],                 // {id,name,max,used,resetOn:'long'|'short',note}
    weapons: [],                   // {id,name,atk,damage,damageType,notes}
    inventory: [],                 // carried items {id,name,qty,equipped,acBonus,notes,bonuses,adv}
    bag: [],                       // Bag of Holding (stored items, same shape)
    currency: { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 },  // platinum/gold/electrum/silver/copper
    features: [],                  // {id,name,desc} — fighting styles, feats, traits, class features
    conditions: [],                // {name, rounds|null}
    customSpells: [],              // full spell objects (homebrew), with .custom=true & .sourceNote
    proficiencies: { languages: [], armor: [], weapons: [], tools: [] },  // add-one-by-one lists (legacy: string per field, migrated lazily)
    sessions: [],                  // session-book entries: {id,date,title,text,media:[{id,type,caption}]} — media blobs live in IndexedDB (device-only)
    summons: [],                   // active summons: {id,name,count,ac,speed,attacks,hpMax,hps:[],notes,photo,conc} — device-only photos in IndexedDB
    summonKnown: [],               // creature names you've marked as available to you (auto-filled when you add one)
    summonFav: [],                 // starred creature names for quick access in the picker
    shape: { active: null, fav: [], known: [] },  // transformation (Wild Shape / Polymorph): active beast form + HP pool, favorites, known
    notes: "",
    createdAt: nowStamp(),
    updatedAt: nowStamp(),
  };
}

/* Export one character as a downloadable .json file (includes homebrew). */
function exportCharacter(ch) {
  const blob = new Blob([JSON.stringify(ch, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const safe = (ch.name || "character").replace(/[^a-z0-9]+/gi, "-").toLowerCase();
  a.href = url; a.download = `grimoire-${safe}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* Import from a parsed object; assigns a fresh id so it never clobbers an existing one.
   If the file carries embedded session media (_media), restore the blobs into IndexedDB. */
async function importCharacter(obj) {
  if (!obj || !obj.abilities || !obj.cls) throw new Error("Not a Grimoire character file.");
  const media = Array.isArray(obj._media) ? obj._media : [];
  const ch = JSON.parse(JSON.stringify(obj));
  delete ch._media;
  // if the same character (same id) is still on this device, the copy gets its own identity:
  // two sheets pushing to one link code would overwrite each other
  const twin = obj.id && Store.characters.some((c) => c.id === obj.id);
  if (twin) { delete ch.link; delete ch.party; ch.name = (ch.name || "Character") + " (copy)"; }
  importCharacter.wasCopy = !!twin;
  ch.id = uid();
  ch.importedAt = nowStamp();
  Store.add(ch);
  let failed = 0;
  if (media.length && window.Media) { for (const m of media) { try { await Media.put({ ...m, charId: ch.id }); } catch (e) { failed++; } } }
  importCharacter.lastMediaFailed = failed;
  return ch;
}

window.Store = Store;
window.Gx = { newCharacter, exportCharacter, importCharacter, uid, nowStamp };
