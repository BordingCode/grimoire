# Grimoire — Progress / Resume State

**Last updated:** 2026-06-19 (session building Phase 1)
**Live:** https://bordingcode.github.io/grimoire/ · **Repo:** BordingCode/grimoire · **Dir:** ~/cc/grimoire

> This file is the hand-off. If a session stops, read this + `docs/PLAN.md` and continue.

## How to resume
1. `cd ~/cc/grimoire`
2. Read `docs/PLAN.md` (decisions + phase roadmap) and this file.
3. Local test: `python3 -m http.server 8765` then open http://localhost:8765 (or use Playwright at 390×844).
4. Deploy = commit + push; bump `?v=` in index.html + `CACHE` in sw.js when css/js/data change. Verify live URL after (Pages lags 1–3 min).

## Architecture (files) — split into layers at v19
Load order (index.html): rules → state → calc → util → views → app → link. All classic scripts share one global lexical scope (top-level const/function visible across files at runtime).
- `js/rules.js` — static 5e data: ABILITIES, SKILLS, CLASSES, SUBCLASSES, CONDITIONS/CONDITION_INFO, FULL_SLOTS/halfSlots/PACT, profBonus(). → `window.RULES`
- `js/state.js` — `Store` (characters[], activeId, localStorage autosave, CRUD), `Gx` (newCharacter/export/import/uid). Keys `grimoire.characters.v1`, `grimoire.active.v1`. `importCharacter` is a top-level fn (global).
- `js/calc.js` — `Calc`: all derived stats; every value passes through `ov(ch,key,auto)` so `ch.overrides[key]` wins. featBonus(), classList/totalLevel/casterLevel, etc.
- `js/util.js` — generic helpers: $/esc/mdToHtml/sign, dmgMemory, rollDice/d20, toast/modal/closeModal, get/setPath, DMG_KEY. No app state.
- `js/views.js` — rendering only (pure): render(), viewHome/Party/New/Sheet, tab*, spellListSection/spellRow/spellListRowsHtml, read-only spell helpers (spellPool/findSpell/classSpells/subclassSpells/classSummary), FEAT_TARGETS/FEAT_TARGET_LABEL.
- `js/app.js` — behaviour: Grimoire/ui/Party globals, loadSpells, commit, the `actions{}` object, all *Form helpers + optionsMenu/confirmDelete/openSpell/maybeConcentration/spendSlot, event wiring, boot.
- `js/link.js` — cloud sync (Cloudflare worker).
- `data/spells-2014.json` (319), `data/spells-2024.json` (339) — built by `tools/build_spells.py` from Open5e v2.

## Done (Phase 0 + most of Phase 1)
- [x] Offline PWA shell, icons, manifest, SW (CACHE=grimoire-v2)
- [x] Spell pipeline (both editions) + bundled
- [x] New-character flow (name, edition, class, level, abilities) → auto starting HP
- [x] Stats tab: abilities+mods, saves (tap=proficient), skills (tap cycles none/prof/expertise), prof/passive/init chips, override on every derived value
- [x] Combat tab: AC (auto from gear+shield), HP +/- (temp HP absorbs first), max/temp edit, death saves, short/long rest (long resets slots+resources+concentration), conditions WITH round timers, resource trackers
- [x] Spells tab: save DC / attack / prepared-count, slot pips (tap to spend), warlock pact slots, lists (class/prepared/known/favorites), search+level filter, spell detail w/ cast (spend slot + upcast choice), attack roll, damage dice (remembers per spell), concentration start (blocks 2nd)
- [x] Gear tab: armor base AC, shield, inventory w/ equip toggle (AC auto-adjusts)
- [x] Notes tab
- [x] Export/import character (JSON, includes homebrew); char menu (export/rename/level/delete)
- [x] Hand-add spell form WITH source/citation field

## VERIFIED ✅ (Phase 1 complete, live)
- Browser-tested local + live. Wizard L5/INT18: prof +3, DC 15, atk +7, slots 4/3/2, prepared 9, HP 32 — all correct.
- Interactions pass: fav/prepare/known toggles, slot spend, condition timer tick, AC override, dice parse, long rest full restore, export round-trip, spell detail/cast/concentrate modal.
- Live https://bordingcode.github.io/grimoire/ boots clean (0 errors, 319+339 spells). Files serve v=2.
- Added to Bording Hub (Apps section, 'book' icon). Hub SW bumped v2→v3.

## ALSO done & verified (this session, post-Phase-1)
- [x] Spell damage auto-fill: build_spells.py captures damage/damageType/upcast; cast box pre-fills damage + auto-swaps to upcast value at higher slot (Fireball L5→10d6). Verified.
- [x] Concentration CON-save prompt fires on damage (DC max(10,½dmg), adv/dis, fail drops concentration). Verified DC 10 for 5 dmg.
- [x] Advantage/disadvantage buttons on spell attack rolls. Verified.
- [x] Class-aware unarmored AC (Barbarian 10+Dex+Con, Monk 10+Dex+Wis). Verified.
- [x] Hit dice tracker + Spend-to-heal (rolls die+CON). Verified Wizard L5 d6.
- [x] Condition effect descriptions (tap a condition / shown in add-picker) — 15 SRD reminders in RULES.CONDITION_INFO.
- Current cache: **v6** (index.html css/js ?v=6, data ?v=6, sw CACHE=grimoire-v6).
- **Multi-class verification passed** (Barbarian AC15/non-caster, Cleric DC14/slots4-3-2/prep8/wis, Warlock pact 2@L3) — math correct across class types.

## Session end-state (2026-06-19)
Phase 1 + polish is COMPLETE, verified locally & live, all pushed. Live boots clean (0 errors, 658 spells). Grimoire is in the Bording Hub.
**Next collaborative session:** Phase 4 cloud linking — see `docs/LINKING.md` (design ready; needs Mathias present to deploy the Cloudflare Worker + confirm the parameter-group UX). Then Phase 5 polish.

## Phase 4 — Character linking (cloud sync) — DONE & LIVE ✅
- Cloudflare Worker deployed: **https://grimoire-sync.mathiasjob.workers.dev** (worker/index.js, KV namespace LINKS id 607fb02528244acb86c681de239bcaf3). Newest-wins relay keyed by link code.
- `js/link.js` — per-parameter group sync (Physical/Resources/Mental/Identity/Gear) + presets (Share everything / Shape-shift body-only); debounced auto-push on change; pull on boot + visibilitychange; manual pull/push; unlink. Char menu → "Link with another player".
- TOKEN NOTE: `~/.cloudflare-token` is a shell export line — `source ~/.cloudflare-token` (don't read field-by-field). Then `cd worker && npx wrangler deploy` to redeploy.
- `worker/dev-mock.js` = local Node stand-in (workerd won't run on the Pi, so `wrangler dev` fails with tcmalloc OOM — use the mock for local tests, set localStorage `grimoire.worker=http://localhost:8787`).
- Verified end-to-end on the LIVE site + worker: join pulls partner char, HP edits sync, shape-shift shares body not mind.
- Current cache: **v8**.

## Multiclassing — DONE & LIVE ✅ (cache v9)
- Model: primary `cls`/`level` + `ch.multiclass = [{cls,level}]`. Total level → proficiency.
- `Calc.casterLevel` combines for shared slots: full=+lvl, Paladin/Ranger=floor(lvl/2) when multiclassed / ceil when single (fixed a single half-caster rounding bug), Artificer=ceil, Warlock pact separate. `Calc.castingClasses` gives per-class DC/atk/prepared.
- UI: char menu → "Classes & levels" manager; Spells tab shows per-class casting rows + combined slots; spell library merges all classes; hit-dice breakdown (5d10+1d6) with die picker. Linking syncs `multiclass` (identity group).
- Verified live incl. Paladin6/Warlock3 (standard 4/2 + pact 2@L2), Wiz5/Cle1=4/3/3, single Pal5=4/2.

## Weapons / kill-count / resource-edit / safe-delete — DONE & LIVE ✅ (cache v10)
- Weapons: `ch.weapons[{id,name,atk,damage,damageType,notes}]`, Combat tab section, tap → roll attack(adv/dis)+damage. Synced via link gear group.
- Kill count: `Party` (localStorage `grimoire.party.v1`), home → "Kill count" screen, leaderboard +1/−, reset. LOCAL only (not synced) — possible future: sync via a party link code.
- Resources now editable (name/max/reset/note) via `resForm`; note shown on card.
- Two-step delete: `confirmDelete(msg, cb)` modal guards resources/items/weapons/party. Character delete still uses native confirm(); conditions stay one-tap (transient).

## Features & traits — DONE & LIVE ✅ (cache v14)
- v14 added skill bonus targets (skill.all + each skill) to FEAT_TARGETS; Calc.skillBonus applies them (flows into passive perception). Ability-score increases intentionally NOT a bonus target (edit the score directly to avoid double-count). Non-numeric/conditional features (resistances, extra attack, advantage, senses, situational AC) are description-only by design.
- Stats tab "Features & traits": `ch.features[{id,name,desc,bonuses:[{target,value}]}]`, ⋯ edit/delete.
- Auto-bonuses: `Calc.featBonus(ch,target)` sums into AC, initiative, speed, saves (save.all + save.<ab>), spell DC/attack, passive perception, max HP (`Calc.maxHP`), and all-weapon attack/damage (weaponAttack/weaponDamage applied in weapon display + wpnAtk/wpnDmg). Overrides still win. Targets list = FEAT_TARGETS in app.js.
- Cards show gold bonus tags; weapon attack/damage conditional ones (Archery/Dueling) advised to live on the specific weapon. Synced via link mental group.

## v15: bonus slots + off-class spells
- FEAT_TARGETS gains slot.1..9 ("Extra level-N spell slot"); Calc.spellSlots adds featBonus("slot."+i) onto the computed table (override still wins). Handles Pearl of Power / subclass / item slots; persists across level-ups.
- Spellbook "All spells" filter (list==="all" → spellPool) lets you add off-class bonus spells (subclass/item/feat) to Known/Prepared. Prepared count is a guide, not enforced, so always-prepared spells are fine.

## Subclass auto-spells — DONE & LIVE ✅ (cache v16)
- RULES.SUBCLASSES (SRD only): Cleric Life Domain, Paladin Oath of Devotion, Warlock The Fiend, Druid Circle of the Land ×8 lands. Spell-name tables by class level (71 names, verified present both editions).
- ch.subclass set in Classes & levels manager (options from SRD subclasses of the char's classes). subclassSpells(ch) resolves names→edition pool, level-gated. Spellbook "Subclass" tab + badge; auto-prepared (P on), unioned into Prepared view, NOT counted vs prepared limit. Synced via link identity group.
- Non-SRD subclasses (Tempest, Archfey, etc.) = copyright, add via "All" tab.

## Spell tab verified (v17)
- Comprehensive class×level test vs official 5e tables: 0 failures. Full casters (Bard/Cleric/Druid/Sorcerer/Wizard) L1–20, half casters (Paladin/Ranger) L1–20, Artificer, Warlock pact, DC/attack, prepared counts, all-class render.
- BUG FIXED: Paladin/Ranger showed 2 slots at level 1; they have no spellcasting until L2. casterLevel single-class half non-Artificer now contributes 0 below level 2 (Artificer still casts at L1; multiclass uses floor).

## v18–v19: rules audit + modular split
- Full rules-audit harness passes 0 failures (mods, prof, skills+expertise+feat, saves, passive perc, AC variants, init, maxHP, hit-dice pool, short/long rest, export/import, concentration DC, full spell matrix). Bugs fixed: Paladin/Ranger L1 slots (v17), long-rest hit-dice uses total level (v18).
- app.js split into util.js + views.js + app.js (v19); verified 0 console errors + audit/UI smoke clean, live.

## v20: advantage + rollable saves/skills
- Saves & skills tappable to roll (🎲) with dis/normal/adv (rollCheck + actions.checkRoll/rollSave/rollSkill). Saves were previously display-only.
- Features can grant ADVANTAGE: feature.adv = [targets] via "Grants advantage on" section in the feature form. Calc.advSources(ch,target) (handles save.all/skill.all wildcards). Stats lines show green ADV badge; roll dialog + concentration prompt note the source and default to the Advantage button. ADV_TARGETS/ADV_LABEL in views.js. Synced via link (part of feature object, mental group).
- Note: advantage targets include save.concentration (War Caster). Conditional advantage (vs poison only) is description-only; the roller's adv button still lets you choose it.

## v21: items grant bonuses + advantage (when equipped)
- Inventory items now carry `bonuses` + `adv` (same editor as features — shared bonusRowsHtml/advRowsHtml/captureBonusAdvRows in app.js). Calc.featBonus & advSources include EQUIPPED items. Equip/unequip toggles all effects; gear list shows bonus/ADV tags (dimmed when unequipped). Legacy `acBonus` field still honored in armorClass. Synced via link gear group.

## v23: all PHB subclasses (names)
- RULES.SUBCLASSES expanded to every PHB subclass per class (+Artificer's 4). Spell table kept for the 4 SRD spell-granters (auto-spells, marked ✦ in picker); the rest are `null` = name-only (recorded + shown on sheet header, spells added via All tab). Only NAMES added (titles uncopyrightable); non-SRD spell lists/features NOT bundled by design.

## v24: Xanathar's + Tasha's subclass names
- EXTRA_SUBCLASSES merge block in rules.js adds XGE & TCE subclass names per class (108 subclasses total) as name-only nulls, without touching SRD spell tables. Same copyright stance: names only.

## v25: any subclass fully works via player-entered spells
- Non-SRD subclasses get a Subclass tab + "Set subclass spells" picker (actions.editSubSpells/ssToggle/ssSearch/ssDone; subListHtml). Ticked spells → ch.subSpells → behave like always-prepared subclass spells (subclassSpells() falls back to ch.subSpells when no built-in table; subclassHasBuiltin() helper). Picker note = ownership attestation. LEGAL because the player enters content they own; Grimoire still bundles only SRD. subSpells synced via link mental group.
- NOTE on the "ship-it-behind-a-checkbox" request: declined — distributing copyrighted text is infringement regardless of recipient ownership, and it'd sit in the public repo. The player-entry path achieves the same result legally.

## v28: drag-to-reorder in Arrange mode (replaced v27 move buttons)
- ⠿ Arrange toggle in sheet header (ui.reorder, off by default). When on: grip handles + data-sortlist/data-sortid render on rows. Pointer-based sortable (app.js: initSortables/dragStart/dragMove/dragEnd/applySortOrder) works touch+mouse; handle has touch-action:none. Live DOM reorder, commit on drop.
- Reorderable: features, resources, weapons, inventory items, curated spell lists (spell:<list>). Curated spell lists still skip auto-sort to keep manual order. Weapon row = div + .drag-handle + .weapon-main.

## v29: character photo + Appearance (dark/light + per-class accent)
- Photo: ch.portrait (downscaled ~320px JPEG data-URL via downscaleImage); char menu → "Character photo"; avatar in header (tap=change) + home card. Synced (identity group).
- Appearance: global Dark/Light (localStorage grimoire.mode) + per-character accent (ch.accent, default RULES.CLASS_ACCENT[cls]). applyTheme() (called in render) sets --accent/--accent-2 + luminance-based --on-accent. Light theme = :root[data-theme=light] vars. Char menu → "Appearance".
- Each class has a signature accent (RULES.ACCENTS + CLASS_ACCENT in rules.js).

## v30: update prompt (fixes stale-cache for good)
- sw.js no longer auto-skipWaiting (waits); activates on page message "skipWaiting". app.js registration detects updatefound→installed (with controller) and shows a persistent toast with a Reload button (doUpdate). controllerchange reloads once, guarded by _doReload so first install never loops. Hourly reg.update() check. Verified end-to-end.
- Takes effect from v30 onward (v29→v30 auto-updates via old skipWaiting; v30→v31+ shows the prompt).

## v31–v33: portrait-in-notes, illustrative themes, HP damage/heal, force-update, currency/bag/transfer
- v31: portrait banner on Notes; class emblem (CLASS_GLYPH) in header + accent glow (--accent-soft/faint) = illustrative class themes; Combat HP = Take damage/Heal (amount prompt, temp absorbs, heal caps, concentration check) + Set.
- v32: home "↻ Update app (keeps characters)" = unregister SW + clear Cache Storage + reload (localStorage kept). For users stuck on stale cache.
- v33: Coins (ch.currency pp/gp/ep/sp/cp) on Gear; Bag of Holding (ch.bag, storage, no equip); item actions are data-list aware (inventory|bag) with Move between; give/receive items via GRIM1: code (offline, any two players). currency+bag synced via link gear group.

## v34: instant party transfer + emoji removed
- Worker (worker/index.js): new `/party/CODE` endpoint, one KV record per party `{members:{id:name}, inbox:{id:[{from,item,at}]}}`, ops join/leave/send/pull, 180-day TTL. Deployed & curl-verified.
- Client (link.js): `PARTY` object — create/join a party (own code, `ch.party={code,memberId,roster}`, NOT in link sync groups), send an item to a chosen member, auto-pull on boot + visibilitychange + 25s interval; received items append to inventory with a toast. Party UI actions (partyOpen/Create/JoinGo/Copy/Refresh/Leave/SendOpen/SendGo).
- Transfer is now reached via the char Options menu ("Party — transfer items") and the Gear Inventory header ("transfer"), NOT the per-item menu. Old GRIM1 copy-paste give/receive removed.
- Emoji sweep: removed all decorative/pictographic emoji from the UI (CLASS_GLYPH class emblems gone, dice → "roll", Dark/Light text, removed the trash/pencil/camera/sparkle/crown/arrow emoji). Kept monochrome typographic marks (checks, stars, drag handle, minus, bullet). Verified in-browser: zero pictographic emoji in rendered DOM.
- Browser-verified end-to-end: friend joins → sends "Staff of Power" (+2 AC) → recipient pulls → item lands in inventory with bonuses/notes intact.

## Paladin multiclass spell slots — NOT A BUG (confirmed RAW)
- Pure Paladin 5 = caster level 3 (ceil 5/2) → 4×L1 + 2×L2 (Paladin class table).
- Multiclass Paladin 5 / Barb 2 / Fighter 2 = caster level **2** (floor 5/2; Barb & Fighter add 0) → 3×L1 only, per the PHB Multiclass Spellcaster table. Multiclassing a half-caster genuinely reduces slots — famous RAW quirk. The app is correct; calc.js casterLevel uses ceil single-class / floor multiclass for half-casters.

## v35: Level-up helper — DONE & LIVE ✅
- Char ⋯ menu → "Level up": pick which class gains a level (multiclass-aware), choose HP = average (floor(die/2)+1) or rolled, +CON (min 1). Applies level + HP, then a "what changed" summary modal: HP gained & new max, proficiency-bonus increases, new spell slots (diff before/after), pact-magic changes, ASI/feat reminder at the right class levels (Fighter 4/6/8/12/14/16/19, Rogue +10, else 4/8/12/16/19), "add new class features / review spellbook" nudges. `actions.levelUp/levelApply` in app.js. Browser-verified (Wizard 4→5: +6 HP→32, prof +3, +2 L3 slots).

## v36: D&D Beyond look-up + paste-and-parse importer — DONE & LIVE ✅
- LEGAL stance held: app can't auto-fetch/bundle copyrighted spell text. So: (a) "Look it up on D&D Beyond ↗" link on every spell detail = `ddbSearchUrl(name)` (search link, no scraping); (b) **paste-and-parse**: player copies spell text from a source they own, pastes once, `parseSpellsText()` parses name/level/school/casting/range(+/area)/components(+material)/duration/concentration/"at higher levels" into local custom spells. Handles PHB, D&D Beyond ("Source:" line, Range/Area), and 2024 "Level N" layouts (regex is case-insensitive). Entry points: "paste" mini-button in Spellbook header + a link in the hand-add form. Spells go to customSpells + known. Browser-verified (Fireball + Mage Hand + Haste).
- Bundled `data/spell-index.json` = 461 official spell names/levels/schools/classes/source (PHB2014/XGE/EE/SCAG), from community index (asimone/5e-Spell-Data), UA playtest filtered out. NAMES/level/class only — no rules text. Class lists ~2018-era ("good not gospel"; no Tasha's/2024/Artificer).

## v37: "Find more" look-up tab + fixed dead search/level filters — DONE & LIVE ✅
- New Spellbook tab "Find more": `indexStubs(ch)` = index spells castable by the char's classes and NOT already in their book (SRD deduped by name), shown greyed (name + source badge + "L# · school · not included — tap to add"). Tap → `openStub()` detail = level/school/source + disclaimer + D&D Beyond link + "Paste the text to add it" (opens paste modal). Stub ids = `idxId(name)` ("idx-<slug>"). ~108 non-bundled spells for a Wizard.
- **BUG FIXED (pre-existing, app-wide):** spell search box (`data-act=spellSearch`, input event) and level dropdown (`spellLevel`, change event) did nothing — the global input/change listeners only handled `data-bind`, never dispatched `data-act`. Added generic `data-act` dispatch to both (clsLevel/subSelect have no action fn so they fall through to their explicit handlers). Also revives the subclass-spell-picker search (ssSearch).
- Refactored the spell-list pool logic into one shared `spellPoolForList(ch)` used by both the full render (`spellListSection`) and live-search re-render (`spellListRowsHtml`).
- Browser-verified: level filter + search work on Class list AND Find more; focus preserved while typing; full-detail vs stub-detail modals both correct; 0 console errors.

## v38–v44 (current = cache v44 LIVE)
- v38 Proficiencies & Languages box (Stats; `ch.proficiencies`). v39 natural-armor AC (`combat.armorDexMode` none/full/med/con) + fixed feature/item bonus-row delete naming bug.
- v40 Session book (Log: notes/photos/drawing-pad; blobs in IndexedDB `js/media.js`; export embeds `_media`). Editable spell slots (Spells "edit": ±/level → `overrides['slotMax.i']`). Char photo 1024px. SW registered with live `?v=`.
- v41 Stats redesign (left-column bonuses, big ability mods, striping, no roll buttons). Log moved INTO Notes tab. Session media review fixes (char-delete media cleanup, in-mem cache, draw-save-keeps-art). FIX: SRD spell data lacked Paladin/Artificer tags → loadSpells merges class lists from spell-index.
- v42 Spells default tab = Prepared/Known. "All spells" = whole game (SRD + non-SRD stubs; Find-more folded in). All lists sorted level→A–Z under sticky headers. +16 Tasha's spells in spell-index.
- v43 Summons MVP + delete session logs + kill count on Notes tab.
- v44 Summons: 334 SRD creatures full stats (data/summons.json) + 214 non-SRD stubs (data/creature-index.json, D&D Beyond look-up + add-as-custom) + type icons (icons/types/*.svg). Summons UI = Combat→Manage summons sub-screen (`viewSummons`/`summonCard`, `ch.summons`); per-instance HP, edit (Mighty Summoner via "set all to full"), custom, dismiss-all.

## v45–v47 (current = cache v47 LIVE)
- v45 **All dice rolling removed** (Mathias always rolls IRL): spell/weapon attack & damage now info pills (show bonus+dice); hit-die spend → type the HP you rolled (CON added); level-up HP → type your roll (blank=average); concentration on damage → "Kept it / Lost it" (no auto CON roll). Slot-spending kept (no dice). Deleted rollDice/d20/dmgMemory + castAttack/castDamage/wpnAtk/wpnDmg/concRoll/rollCheck/checkRoll/rollSave/rollSkill. Summons moved to a square icon button next to Speed (creature icon + count badge).
- v46 **Per-class themes** (light+dark): `data/themes.json` (13 classes, full palette incl. tinted neutrals); `applyTheme` reads `themes[cls][mode]`, sets CSS vars, clears off-character. Appearance accent picker still overrides accent only. (Also fixed the v45 oversized summons button → fixed 64px square.)
- v47 **Summons full stat blocks + boost buttons.** `data/summons.json` upgraded to full SRD stat blocks (abilities/saves/skills/senses/resist/immune/traits/all actions/reactions/`hd`), 334 creatures, OGL. Tap a summon's name → full stat-block modal (`summonStat`/`openStatBlock` lookup by `ref`). ⋯ menu boost toggles (researched, accurate, reversible): **Mighty Summoner** (+2 HP/Hit Die from `s.hd`, marks attacks magical) and **Undead Thralls** (+wizard level HP, +PB to each attack's damage via `adjustDamage`). Rebuild script: `tools/build_summons_rich.py`.

## v48 (current = cache v48 LIVE)
- **Full per-class theme picker** (Appearance → Theme): every character could only override its single accent colour; the rest of the palette was locked to its class. Now Appearance has a Theme section with a card per class (live palette preview — bg/panel/accent dot) so any character can wear any class's full colour world. Stored as `ch.theme` (default = your class), synced via the **identity** link group. `applyTheme` uses `ch.theme || ch.cls`. Accent picker still overrides the accent on top of the chosen theme. Browser-verified (Wizard wearing the Druid forest palette; 0 console errors).
- **Summon cards show full stat block & actions inline.** Previously you tapped a summon's name → modal to see what it could do. Now each summon card renders the creature's full details inline (abilities, skills, senses, traits, all actions/reactions) so summons are usable at a glance in combat. Shown by default; per-card toggle collapses to "▸ Show stat block & actions" to tidy a long list (transient `ui.sumCollapsed` Set). Quick boosted attack pills stay visible even when collapsed. Refactored stat-block rendering into shared `statBlockBody()` + `creatureDef()`/`creatureHasDetail()` in views.js, used by both the inline card and the pop-up modal (`summonStat`). The name is no longer a button (details are inline); the modal is still reachable via the ⋯ options menu. Browser-verified (Wolf ×4 + Brown Bear, collapse/expand, modal still works, 0 errors).

## v49 — decorative class/alignment frames (current = cache v49 LIVE)
- Themes now go beyond colour. New **opt-in decorative frame** with characteristic per-class details, shaped by alignment.
- **Alignment** (`ch.alignment`: lawful/neutral/evil) = frame personality. Lawful = `3px double` border + squared corner brackets; Neutral = `2px solid` rounded + curl corners; Evil = sharp border + jagged claw corners. Corner ornaments = `CORNER_ORN` SVGs.
- **Class crest** = hand-authored SVG emblem per class (`CLASS_CREST` in views.js, 13 classes): Wizard sparkle, Sorcerer flame, Cleric sun, Druid leaf, Barbarian axe, Fighter crossed swords, Paladin shield, Ranger arrow, Rogue dagger, Monk lotus, Bard note, Warlock eye, Artificer gear. `currentColor` so it tints to the accent. (Barbarian + Fighter were redrawn after an in-browser audit — first pass read as a blob / a "V".)
- **Four opt-in placements** (`ch.frames = {header,cards,sheet,portrait}`, all default off), chosen in Appearance under "Decorative frame": Header nameplate · Home cards · Whole-sheet border · Portrait crest. Home cards tint per-character via `charAccent(ch)` (mirrors applyTheme; needed because the home screen runs off-character so `--accent` is the default).
- Helpers in views.js: `frameOn/frameClass/frameStyle/frameDecor/crestSvg/charAccent`; `ALIGNMENTS`/`FRAME_PLACES` lists. Appearance actions `toggleFrame`/`setAlignment`. CSS: `.frame/.frame-{lawful,neutral,evil}/.frame-corner/.frame-crest/.nameplate/.portrait-frame/.sheet-framed/.cc-crest`. Synced via identity link group (`alignment`,`frames`).
- Browser-verified: all 13 crests audited; all 4 placements together on a Warlock/evil sheet; Appearance toggles + alignment picker; 0 console errors. No migration needed (undefined alignment→neutral, undefined frames→all off).

## v50–v51 — THEMES RETHOUGHT: illustrated class "worlds" (current = cache v51 LIVE)
- Mathias asked to **rethink themes completely**; chose direction "illustrated worlds" (atmospheric art behind the sheet) over flat colour tints. AI art is paywalled + would bloat the offline app, so it's **hand-crafted canvas + CSS** (same approach as Astra/Primordia WebGL bg, but 2D here — no bundler).
- **`js/scene.js`** (new, global `Scene`): one particle engine driven by per-class **recipes** (`RECIPES[cls]`, 13 + `_default`). A recipe = `{sky}` (CSS gradient), optional `{orb}` (soft moon/sun radial), `{silhouette}` (bottom SVG via `hill()`), `{layers[]}` (particles), optional `{shoot}` (shooting stars) / `{flash}` (lightning). Particle layer types: `stars` (twinkle), `drift` (rising/falling motes, `dir` ±1, `sway`, `glow`), `streak` (rain), `fog` (big soft blobs). `vel()` sets velocity per type; `paint()` draws dot/streak/blob.
- Engine hygiene: DPR capped at 2, single rAF loop, **pauses on `visibilitychange`**, honours **prefers-reduced-motion** (one static frame). Lives OUTSIDE `#app` (scene layers in index.html: `#scene > #scene-sky/#scene-fx(canvas)/#scene-silhouette/#scene-veil`) so it survives `render()` innerHTML rewrites.
- Hooked from `applyTheme()` → `applyScene(ch, mode)`: scene ON only for the **active character in dark mode** (and `ch.scene !== false`); OFF on home + light mode so those stay clean/readable. Toggles `body.has-scene`.
- **"Content floats over art"**: under `body.has-scene`, panels become frosted glass via `color-mix(... transparent)` + `backdrop-filter: blur` (one CSS block keyed on the class — no per-component rewrite). Bare text on the art gets a text-shadow.
- 13 worlds: Wizard arcane-night, Druid forest, Barbarian forge, Cleric dawn, Sorcerer storm(+lightning/rain), Warlock eldritch-void, Rogue moonlit-rooftops, Ranger misty-woods, Paladin sacred-hall, Monk jade-mist, Bard festival-lights, Fighter war-camp, Artificer workshop. All browser-verified, readable, 0 errors.
## v52 — removed the old theme picker + alignment/crest frames (cache v52 LIVE)
- Mathias's call: now that the illustrated worlds are the theming, the older theming was dropped.
- **Removed:** the full-palette **theme picker** (`ch.theme` override) and the **alignment + class-crest frames** (v46–v49) — all four placements, the 13 crest SVGs, corner ornaments, `charAccent()`, and all their CSS. Also the related actions (`setTheme/resetTheme/toggleFrame/setAlignment`) and the `theme/alignment/frames` entries in link.js identity group.
- **Appearance** is now just **Mode** (Dark/Light) + **Accent colour**, with a note that dark = your class's world, light = plain sheet.
- **Kept:** per-class colour palettes (`data/themes.json`) as the base tint under the scene (`applyTheme` reads `themes[ch.cls][mode]`). The `concept` field in themes.json is now unused (harmless). Old characters may still carry dead `theme/alignment/frames` fields — harmless, no migration.
- **Bug fixed (latent since v50):** `applyTheme` early-returned for a null character (home), so it never reached `applyScene` → the scene stayed on over the home list. Moved `applyScene(ch, mode)` ABOVE the early return; home + light mode now correctly clear `body.has-scene`.
- **v53:** added the **per-character "Illustrated world" On/Off toggle** in Appearance (sets `ch.scene`; `applyScene` already honoured `ch.scene !== false`). Off = plain dark sheet keeping the class base tint. Synced via identity link group. Browser-verified.
- **v54 fix:** bottom sheet content was hidden behind the fixed `.tabbar` on phones — the bar adds `env(safe-area-inset-bottom)` to its height but `.screen.tabbed` used a static `84px` padding. Now `padding-bottom: calc(84px + env(safe-area-inset-bottom))`. Verified by simulating a 44px inset (old gap 7px → new 51px); desktop unchanged.
- **v55:** **Proficiencies & Languages → add-one-by-one chips** (like weapons). Each topic (Languages/Armor/Weapons/Tools) = a chip list; "+ add" opens `profForm(field)` with a native `<datalist>` of SRD-name suggestions (already-added filtered out) + free custom typing; Enter/Add dedupes case-insensitively & keeps the form open; ✕ removes. `PROF_TOPICS`/`profList` (read, legacy-string tolerant) in views.js; `profArray` (write migrate) + `profAddOpen/profAdd/profRemove` in app.js. `ch.proficiencies` is now `{languages:[],armor:[],weapons:[],tools:[]}` (legacy comma-strings migrate lazily). Synced via mental link group. Also: **removed the leftover "roll" label** on weapon rows (dice removed back in v45; tap = info modal) → now a "›" chevron.
- **v56:** spell look-up link now points to the **D&D 5e Wikidot** (`https://dnd5e.wikidot.com/spell:<slug>`, `wikidotSpellUrl()` in util.js) instead of a D&D Beyond search — on the greyed stubs, full spell detail, and hand-add form. **`parseSpellsText` now handles the Wikidot paste format**: captures the "Spell Lists. Bard, Cleric, …" line → spell's class list (not just the character's class), keeps it out of the description / "At Higher Levels", ignores an in-block "Source:" line, detects ritual from casting time. Verified parsing real Wikidot Fireball / Fire Bolt / Hold Person.
- **v57 fixes:** (1) **Coins reset to 0 on update** — `currency` was in the shared `gear` link group, so a linked character overwrote local coins with the partner's (default-0) snapshot on every boot/pull. Removed `currency` from `LINK.GROUPS.gear` (coins are personal; inventory/bag/weapons still sync). (2) **Condition pills unreadable** — `.cond button` (24×24 circle) out-specified `.cond-name`, crushing the name button into a circle over the −/✕; scoped to `.cond button:not(.cond-name)`. (3) Removed the redundant **"paste" button** from the Spellbook header (paste still reachable via "+ hand-add" and via tapping a greyed spell).
- **v58:** tidied the SW registration — was `sw.js?v=47` (stale literal); now plain `sw.js` (browser re-checks it every load; the SW's `CACHE` const drives updates). Nothing to keep in sync.
- **v59 — Summons picker overhaul + boost details:** Add-summon picker now has tabs (All/Known/Favorites), a type filter (beast/fey/…), CR sort (↑/↓/A–Z via `crToNum`), and ★/✓ marks per row (`ch.summonFav`/`ch.summonKnown`, synced in mental group). Tapping a creature opens its full stat-block **preview card** (`summonPreview` → `statBlockBody`) with an Add button — see before you summon. "Known" auto-fills on add (`markKnown`). Removed dead `summonStub` (its link used `wikidotSpellUrl` on a creature — wrong; **wikidot has NO monster pages**). Summon cards now show **Mighty Summoner / Undead Thralls boost explanations** at the bottom when toggled (`.sm-boost`). `SUMMON_TYPES` (note: `CREATURE_TYPES` already exists in views.js for icons).
- **Wikidot scope note (re Mathias's "link+paste for races/items/weapons/classes"):** dnd5e.wikidot.com has pages for **spells** (`/spell:x`, done), **classes** (`/druid`), **subclasses** (`/druid:circle-of-the-moon`), **races** (likely `/lineage:` or top-level), **feats**, **magic items** (`/wondrous-items:...`) — but **NOT monsters**. So summons can't link there. The others are feasible but each needs its own URL scheme + paste parser + a home in the app (weapons/items exist; races/classes don't have a structured entity yet). NOT yet built — needs scoping with Mathias.
- **v60 — reload/nav fixes:** (1) **Remembers last screen + tab** — `render()` persists `{screen,tab}` to `localStorage["grimoire.nav.v1"]`; `boot()` restores it (sheet/summons/session + tab) instead of resetting to Stats (fixes "iOS killed the PWA → I start over"). (2) **Reload button that did nothing** — the update toast used a captured `_swReg.waiting` that could be stale, falling through to a plain reload of the SAME cached version; `doUpdate` now fetches the registration fresh, messages waiting OR installing, and has a 1.5s fallback reload. (3) Summons screen gained a **humanoid icon back-button** (same 64px tile as the Combat→Summons button) → returns to the sheet.
- **v61:** modal scroll-lock — opening a prompt (e.g. Take damage) auto-focuses an input; the keyboard popping scrolled the sheet behind and left it scrolled. `modal()`/`closeModal()` now freeze the body (`position:fixed` at offset) while open and restore scroll on close (`lockScroll`/`unlockScroll` in util.js).
- **v62:** char ⋯ menu regrouped into labelled sections (Build / Look / At the table / Backup) instead of a flat 9-item list; added a **Kill count: shown/hidden toggle** (global pref `localStorage["grimoire.killcount"]`, default shown; `killsShown()` gates the Notes-tab kill-count section).
- **v63 — Feats & magic items: Wikidot look-up + paste (DONE).** Feature form (→ ch.features) and inventory item form (→ ch.inventory) each got a "Look up '<name>' on the Wikidot ↗" link (`wikidotFeatUrl` = `feat:<slug>`, `wikidotItemUrl` = `wondrous-items:<slug>` — uniform for all magic items incl. rings/weapons) + a "Paste … text ↧" box. Shared `parseEntryText` (first non-empty line = name, rest = body, drops "Source:") + `openPasteEntry`/`pasteEntryDo`; `pasteFeat`/`pasteItem` refill the open form preserving its bonus/adv rows. **Items gained a Notes/description field** (`it.notes`, surfaced in `renderItemForm`/`itemCapture`/`itemSave`, shown via `.it-notes` on the gear list). Numeric bonuses stay manual. `wikidotSlug` helper shared by spell/feat/item URLs.
- **IDEA (Mathias, "for later" — brainstorm before building): a DM feature in the app.** Not scoped yet; Mathias wants to brainstorm the feature set together in a future session. Possible directions to explore then: encounter/initiative tracker, monster stat-block library (the bundled summons.json already has 334 SRD creatures + the new picker), party overview / shared NPC notes, quick monster HP trackers, session prep notes. Decide scope WITH him first.
- **v64 — spell fixes:** (1) **Custom spells are now editable** — spell detail shows "Edit / re-paste" + "Delete" for `s.custom`; `customForm`/`csRender`/`csCapture` (add form doubles as edit), `customSave` updates in place (same id, keeps known/prepared). **"Paste new text to fill these in"** (`pasteSpellFill`→`openSpellPaste`→`spellPasteDo`) re-parses pasted text into the fields so a botched paste is fixable, not just deletable; "At higher levels" folds into desc. `customDelete` clears it from known/prepared/favorites. (2) **Search-clear (✕)** fired a `search` event nothing listened for → added a `search` listener mirroring `input`. (3) Level dropdown verified working — the report was a stale cached build (v60 reload fix delivers updates).
- **DESIGN QUEUED — Druid Wild Shape (Mathias asked "how best to implement?"):** wants it like Summons — transform into a beast, track its HP, see stats/details, with Favorites/Known/all-eligible forms + an "allow beyond limit" escape hatch, while keeping access to the normal combat tab. KEY: reuse the summons infra (beast library `summons.json`, the v59 picker w/ tabs+CR-sort+type-filter+stat preview, `statBlockBody`, per-instance HP). CR limit from level+subclass: non-Moon L2≤¼/L4≤½/L8≤1 (+move restrictions); Circle of the Moon = max(1, floor(level/3)), bonus-action shift, elementals at L10. Store e.g. `ch.wildShape={active, known[], fav[]}`; entry from Resources/Combat; while shaped show a beast card + a "revert" banner, normal tabs still reachable; beast HP pool reverts at 0 with carry-over. Proposed to Mathias — awaiting go-ahead.
- **v65 — Transformation engine (Wild Shape + Polymorph) + auto-update:** `ch.shape = {active, fav, known}`. Shared engine (reuses summons: `makeSummon`, picker, `statBlockBody`, per-instance HP). `SHAPE_SOURCES` config — only the eligible-filter + cost differ. **Wild Shape:** Combat banner/button for Druid L2+; auto-adds a "Wild Shape" uses tracker to Resources (`ensureWildShape`, flag `wildshape`, 2/short); CR by level/subclass (`wildShapeMaxCR`; non-Moon L2≤¼/L4≤½/L8≤1, Moon=max(1,⌊L/3⌋), elementals L10, Moon `shapeHeal`). **Polymorph:** button on Polymorph/True Polymorph spell detail (`polymorphStart`); any beast CR≤totalLevel, concentration. Dedicated `viewShape` screen + `shapeCard` + humanoid back-button; `shapeBanner` on Combat. Damage-to-0 → `revertShape` carries overflow to real HP. Picker = `shapePicker`/`shapePickRows` (Eligible/Known/Favorites/Allow-any). **Auto-update:** removed the "Reload" prompt — new SW now activates + reloads automatically (`autoUpdate`; safe because nav state persists from v60); 30-min checks.
- **v66 — Arrange drag fix:** drag-to-reorder felt "one step at a time" (row never left flow, never followed finger). Rewrote `dragStart/Move/End`: the row lifts out (`position:fixed`, follows finger) with a dashed `.drag-placeholder` showing the drop spot; lands exactly where released, any distance in one drag.
- **Future transform reuse (noted):** True Polymorph (wider creature pool — same engine), Shapechange (keeps your own HP — variant). Elemental forms already wired for Moon L10.
- **v67:** Proficiencies "Done" now saves the typed-but-not-Added entry (`profDone`) instead of dropping it.
- **v68 — DM MODE v1 (research-backed):** ran a deep-research workflow (101 agents, 19 sources, adversarially verified) on what DMs need → built a "DM mode" (home button, any copy; `DM = {encounters, active, settings}` in `localStorage["grimoire.dm.v1"]`). **Encounters:** build/save named encounters (monsters+counts), launch; "Quick fight"; "Resume combat" persists across closes. **Combatants:** monsters from the library (added as ONE group row with per-instance HP — fast-combat trick), saved characters (`dmCharCombatant` pulls AC/HP), or custom (non-app players). **Tracker (`viewDMRun`/`dmCombatantRow`):** auto-sort by initiative (`dmSorted`), round counter, current-turn highlight, Next/Start (`dmNext`, ticks until-your-next-turn condition timers), tap-to-damage/heal (temp-HP aware), conditions with optional round timers, **concentration flag + reminder on damage** (dice-free), **bloodied** (≤½), **undo-last** HP change, tap-monster→stat block. **DM features menu (`dmSettings`/`DM_FEATURES`/`dmOn`):** every feature toggleable (avoids feature-bloat anti-pattern). All offline. Screens route via `ui.screen` dm/dmEdit/dmRun (no scene). **NEXT: live link-pull of party HP/AC** — the research's #1 differentiator (D&D Beyond's most-cited gripe is HP not auto-carrying); the linking infra exists. Non-app players already covered by custom combatants.
- **v69 — DM mode live link-pull (the research's #1 differentiator):** "+ PC → Add by link code (live)" pulls a player's shared snapshot via `LINK.fetchSnapshot(code)` and builds a `kind:"link"` combatant with their real HP/temp/conditions; AC computed from the shared abilities+combat+gear through `Calc.armorClass` (`dmComputeAC`). Per-combatant ↻ refresh (`dmRefreshLink`) + a "↻ Sync PCs" run-bar button (`dmSyncAll`) re-pull live; green "live" badge. **Read-only — never pushes back** to the player's sheet (so it can't clobber their data). Non-app players still use Add custom. Verified end-to-end against the live relay (push linked Fighter → pull AC 18 / 31·44+5 / Frightened → player edits + re-push → refresh shows 12/44 + Prone/Poisoned + auto-bloodied).
- **v70 — DM gifts (give items/pictures/drawings to linked players):** Worker gained a `/gift/CODE` queue keyed by the recipient's **link code** (send/pull, capped 40, 90-day TTL) — **deployed**. DM side: a linked combatant's ⋯ menu → Give item (form) / Give picture (file, downscaled 900px) / Give drawing (`openDrawPad`), sent via `GIFT.send(linkCode, …)`. Player side: `GIFT` in link.js polls own link code on boot/visibility/30s; items → inventory (toast), images → IndexedDB (`Media`) + `ch.dmGifts` shown in a **"From your DM" gallery on the Notes tab** (`dmGiftView`/`dmGiftDelete`; sheet now hydrates `img[data-mid]`). Read-only channel; reuses the party-relay pattern. Verified end-to-end vs the live relay.
- **Still open:** no light-mode scene variant (light = plain by design).
- **NEXT (Mathias, for later) — 2014 vs 2024 edition must NOT mix:** picking an edition should fully scope rules + abilities + spells + everything to that edition; today only the spell *lists* differ by edition (`data/spells-2014.json` vs `-2024.json`), but class rules/slots/DC/feature logic are edition-agnostic (`calc.js`, `rules.js`), and subclass/feat/species handling doesn't branch on edition. Audit everywhere `ch.edition` should gate behaviour (rules, class features, ASIs/feats, weapon mastery, species traits, prepared-vs-known changes in 2024, etc.) and make the two editions self-consistent.

- **v81 — SIGN-IN CLOUD BACKUP (2026-10-27):** Mathias lost everything by clearing his browser — the old random backup code lived in the same wiped storage. Now: **name + password account** (`js/vault.js`, adapted from Lull: PBKDF2 600k → user fingerprint / auth proof / AES-GCM key; server never sees name, password or data). Worker `/account/register|login|pull|push` in KV (`acct:USER`, salted auth hash, 10 wrong → 15-min lock, `acctprev:USER` hourly safety copy) — **deployed**. Payload v2 = chars(+media) + **DM campaigns + kill count** (DM/Party saves now trigger auto-backup too). Sign-in pulls → merges (newer `updatedAt` wins per char) → re-uploads. Home banner: "⚠ Not backed up" / "Lost your characters?" / "☁ Backed up to <name>". `navigator.storage.persist()` asked at boot. Old code restore kept. Browser-verified create→auto-backup→wipe→wrong pw refused→sign in restores.
- **v82 — LINKING BACKGROUND SYNC FIXED:** `window.LINK` was never assigned, so every `if (window.LINK) LINK.schedulePush/afterBoot` was a no-op (linked chars only synced via Pull/Push-now buttons or party sync). Now exported. Because auto-pull suddenly runs, added newest-wins guard: automatic pulls (open/return) compare `ch.updatedAt` vs the link's `updatedAt` — local newer → push instead of overwrite; nothing new remotely but unsent local edits → push. Join + "Pull now" use `force:true` (always take the link's copy). Verified with two origins (localhost vs 127.0.0.1) against a local worker: edit auto-pushes, join pulls, reopen pulls partner's change, offline-newer local kept, newer remote taken, 0 console errors.
- **v83 — FREE-TIER SAVE BUDGET:** KV analytics showed 663 writes on 2026-10-26 (limit ~1000/day, SHARED with Emmas Strik which uses the same worker). Culprits: GIFT polled `op:"pull"` every 30s (server wrote even when empty) and GROUP.sync re-pushed the whole sheet every 25s. Now: gift poll GETs the count (read) and only pulls when >0; worker empty pull = no write; GROUP.sync pushes only if `LINK.dirty(ch)`, interval 45s; link uploads throttled to 1 per 2 min (`LINK.PUSH_GAP`, `_pending` set, flush on app hide); auto-backup at most every 5 min (`BACKUP.GAP`) + flush on hide. Counting-mock test: 30 edits + 15 polls in 75s → 2 writes (was ~60). Check usage: CF GraphQL `kvOperationsAdaptiveGroups` on namespace 607fb025….
- **v84 — DM SEES CHANGES FAST + SUMMON CONCENTRATION PANEL:** (1) `LINK.dmSig(ch)` = name/HP/temp/maxHP/conditions/AC; when it differs from what was last uploaded, `schedulePush` uses a fast lane (4s settle, max one fast upload per 15s) instead of the 2-min batch; baseline seeded at boot + after pulls. DM screen (`dm`/`dmRun`) polls linked combatants every 10s (`dmLivePoll`, reads only), re-renders only if changed and no modal/input focused. Verified: 3 HP taps → 1 save, visible on server in ~5s; notes edit not fast; DM tracker auto-updated to new HP + bloodied in ~15s. (2) Summons screen shows "Concentrating on <spell>" panel with full spell text (`summonConcPanel`, collapsible `sumConcToggle`, drop button) when the concentration spell matches `SUMMON_SPELL_RE` (SRD conjure/summon/find familiar/animate/…, Tasha's "Summon X", pasted) OR a conc-flagged summon is active. Spell details now shared via `spellInfoHtml(s)` (views.js) used by openSpell too.
- **v85 — FIX (regression from v84):** DM's 10s `dmLivePoll` overwrote HP the DM had set by hand on a linked PC (player's sheet still had the old number). `dmApplyLink` now stores `cb._snap` (the snapshot it applied); the poll skips unchanged snapshots, so DM edits stick until the player's own sheet changes. Verified 33→DM 23 kept after poll; player sets 21 → DM shows 21.
- **v86 — DM MODE UPGRADE (Mathias picked all but "end-of-fight XP/loot"):** linked PCs' concentration (`concSpell`, shown "conc · Bless") + death saves (`cb.death`, dying PCs no longer faded) come from their sheet; run bar wraps (◂ Prev · Next · Undo · Initiative · Area dmg · + Add · ↻); **Initiative sheet** (`dmInitSheet`, Start opens it when any initiative is missing, monsters show Dex mod — no dice rolled); **Area damage** (`dmArea`: pick targets per instance, ½ per target, conc DC toasts, multi-target undo — `_undo.list`); **Lair actions** pseudo-combatant (`kind:"lair"`, init 20, loses ties); **Legendary actions + Legendary Resistance pips** (`dmLegendInit`, la refills on own turn) — `data/summons.json` gained `legendary` (32 creatures; `tools/add_legendary.py`, was missing from the build) and stat blocks show it; **Encounter difficulty** (`dmDifficulty`, tables in rules.js VERIFIED vs official 2014 Basic Rules + 2024 DMG; party = linked players' levels via `dmRefreshPartyLevels` or by hand `camp.partyManual`, `camp.edition`); **Homebrew monsters** (`DM.homebrew`, merged into `Grimoire.summonLib` via `DM.syncHomebrew`, form + "Copy as homebrew" on SRD stat blocks, in cloud backup); **Campaign notes** (`camp.notes`, search when >4). Browser-verified all of it, 0 console errors.
- **Not done (Mathias skipped):** end-of-fight XP split + loot hand-out.

## NOT yet done / next steps
- [ ] Phase 5 polish: printable sheet (leveling helper DONE).
- [ ] Optional summon templates: Beast Master/Primal Companion, Steel Defender, Drake Companion (whole stat blocks generated from level/PB — research in transcript; deliberately NOT boost buttons). Tasha's Summon-X spell-level scaling could be a per-spell picker.
- [ ] Optional: extend spell index with PHB-2024 names; Artificer spell-list (index has none).
- [ ] Optional: extend the spell index with Tasha's / PHB-2024 names (need a source with reliable class lists — current index is ~2018-era); add Artificer.
- [ ] Optional: a "show all classes" toggle on Find more (currently filtered to the character's classes).
- [ ] Possible: drag-to-reorder (touch) instead of move buttons, if desired.
- [ ] Minor cosmetic: preparedCount shows ≥1 even for a level-1 Paladin/Ranger (who can't prepare yet) — harmless since they have 0 slots.
- [ ] Maybe: sync the kill-count across the group (own link code); auto-suggest party names from saved characters.
- [ ] Multiclass nicety: hit-dice used isn't tracked per-die-size (single counter); HP not auto-recomputed when adding a class (user sets max HP manually — noted in the manager).
- [ ] Optional: small auto-poll while a linked sheet is open (currently pulls on open + visibility + manual).

## Known limitations / decisions to remember
- Spell damage dice aren't in SRD data cleanly → cast modal has a damage field that REMEMBERS what you type per spell (localStorage `grimoire.dmg.v1`). Not auto-filled first time. (Could enhance build_spells to capture casting_options damage later.)
- Class rules are edition-agnostic for v1 (slots/DC same 2014/2024); only spell *lists* differ by edition. Subclass casters (EK/AT) not auto — use slot override.
- Prepared/known is not hard-enforced; player toggles freely (matches how Spells-5e-style apps work).

## v87 — player side: level-up checklist, house rules, pools, potions, hit dice per size (2026-10-27)
- **Class features & trackers checklist** (js/classfeat.js): after a level-up, a checklist of what the new level brings — SRD feature text (data/features-2014/2024.json, built by tools/build_class_features.py) and class trackers (RULES.CLASS_TRACKERS, both editions) — pre-ticked, numbers + reset editable, "+ feature / + tracker" for homebrew. Also any time: character menu → "Class features & trackers" or Features → "from class" (nothing pre-ticked).
- Trackers that differ from the book are never changed unless ticked ("yours differs"); they can be saved as a **house rule** (max = N × class level + add) — later level-ups then suggest the table's number. House rules can also be set in the tracker edit form, and homebrew trackers can grow with level.
- 2024 "regain one on a short rest" trackers: resetOn long + `regain: 1`.
- One-time fix (`ch._fx1`): 2014 Channel Divinity trackers set to long rest → short rest.
- Point pools (pool flag or max ≥ 10) ask "how many?" on Use / +.
- Healing potions: Drink button on carried potions (asks for the roll, heals, uses one up); other potions/elixirs just get used up.
- Hit dice tracked per die size (`combat.hitDiceBy`); picker shows "d12 · 1 left", long rest restores biggest first.
- Gear: the Add Dex dropdown no longer gets cut off.

## v88 — fixes from an agent-played test session (2026-10-27)
Three player agents (2014 Paladin, 2024 Wizard, 2014 Druid) + a DM agent played a short fight through the app (local copy + in-memory sync mock). Fixed:
- First tap on a search result did nothing (spellbook, Wild Shape, summon and DM monster pickers): the blur "change" event redrew the list under the finger. Text/search inputs no longer re-run on change.
- Prepared counter counted cantrips.
- Linked character edits made just before closing the app could stay unsent until the next open: uploads now use fetch keepalive (<60 KB) and also flush on pagehide.
- Casting a concentration spell now starts concentration (ends the previous one).
- Wild Shape: damage to the beast form asks for the concentration save; the Wild Shape screen shows what you concentrate on; Eligible list respects no-fly (< Druid 8) and no-swim (2014, < Druid 4).
Seen but not changed: DM damage stays on the DM's tracker (players apply their own — by design); beast form still shows the beast's INT/WIS/CHA and uses the druid's CON save; no Shield AC toggle; no reaction tracker; DM undo is one step without redo; hit dice can be spent at full HP.

## v89 — Wild Shape mind, reactions + Shield, DM undo/redo (2026-10-27)
- Wild Shape stat block shows your own INT/WIS/CHA (gold, with a note); concentration saves while wild-shaped use the beast's CON (+ your proficiency if any).
- Combat tab: "Reaction ready / used" chip (tap when your turn starts to reset); casting a reaction spell marks it used. Casting Shield adds +5 AC (on top of any AC override) with a "Shield +5 AC ✕" chip; it ends when you reset your reaction, on a rest, or with ✕.
- DM tracker: undo is a 30-step stack with a Redo button (older single-step saves still undo).

## v90 — fixes from agent session 2 (Tiefling Warlock, Goliath Monk 2024, Halfling Rogue, DM on 2024) (2026-10-27)
- Warlocks couldn't "Cast": Pact Magic slots are now offered (and spent) by the cast flow; the level picker shows slots left.
- 2024 Monk data: Stunning Strike at 5 (was 3), Deflect Attacks at 3 (was missing), "Unarmored Movement" typo (FIX24 in tools/build_class_features.py).
- Speed adds Monk Unarmored Movement (no armor/shield) and Barbarian Fast Movement (not heavy armor) automatically (Calc.classSpeed).
- An empty roll box no longer uses up a healing potion.
- Toasts now appear at the top (they covered bottom-sheet buttons and prompts); links have a readable colour token (--link) in dark and light.
- Skill/save rows: tap the name to toggle; bigger dots with a larger tap area; proficient = green.
- Combat: the Summons tile is labelled.
- `[hidden]` is respected everywhere (the checklist's house-rule row showed while unticked).
- DM: ↻ Sync all keeps the DM's own HP/condition edits unless a player's sheet actually changed; link codes are normalised (abcd2345 → ABCD-2345) and must exist before a player is added; party merge ignores duplicate/malformed codes; amount prompts say OK instead of repeating a question; "End combat" confirm says End combat; leaving a new empty encounter removes it; homebrew CR list sorted numerically.

## v91 — race/species, armor & weapon pickers, rule trackers, DM party tools (2026-10-27)
Everything is a suggestion, never locked — every picker has a "custom / homebrew" option and all numbers stay editable.
- **Race / species** (js/species.js, data/species-2014/2024.json via tools/build_species.py): picker on the new-character form, the Stats tab ("+ Set race / species") and the character menu. SRD races fill a checklist — base speed, ability bonuses (unticked by default), traits as features (src `race:…`), limited-use trackers (RULES.SPECIES_TRACKERS, e.g. Goliath Giant Ancestry = proficiency bonus). Other-book races are name-only; "Custom" takes any name; "+ trait / + tracker" homebrew rows; switching race can remove the old race's traits. `ch.race` syncs over the link (identity group) and shows in headers and the DM roster.
- New-character form also asks for subclass (optional).
- **Armor picker** (RULES.ARMOR) on Gear sets base AC + Dex rule; Custom keeps the fields for magic/natural/homebrew; stealth/STR notes.
- **Weapons**: pick an SRD weapon (RULES.WEAPONS, 2024 dice tweaks) and "Work it out for me" (ability auto/STR/DEX/spell…, proficient, dice, magic bonus) — to-hit/damage follow your stats & level (syncDerived on every commit). "I'll type the numbers" keeps the old manual mode; old weapons stay manual.
- **Tracker rules**: "Max follows" my number / class level × N / proficiency bonus × N / ability modifier (+ add); rule trackers update themselves. Homebrew tracker rows in checklists can follow class level or proficiency bonus.
- Combat shows Pact slots; known-spell casters open the Spells tab on "Known"; Warlock patron spells are a "patron list" (not auto-prepared); hand-added book spells say "added by you" instead of "homebrew".
- DM: new campaign asks 2014/2024 (also switchable in ≡ DM features); "Add the whole party" in the tracker's add menu; difficulty card explains each rating in plain words + what the numbers mean; roster shows class, level, HP and AC (and race).

## v92 — fixes from playtest session 3 (2026-10-28) — see docs/PLAYTEST-3.md
Mathias picked P1 items 2–5 + edition mixing, creation, level-up, rage/exhaustion/DM turns (NOT the class spell-list cleanup, P1-1).
- **HP traits**: Dwarven Toughness (+1/char level) and Draconic Resilience (+1/Sorcerer level) are added to `combat.hpMax` when the trait arrives and on each level-up (`Calc.hpTraitBonus` + `hpBase()/hpFollow()` in app.js — baked into hpMax so it syncs like level-up HP). Max HP also follows **CON changes** (Stats CON box on blur, race ability bonuses) = Δmod × total level, with a toast; skipped on shapeshift links (HP shared, abilities not).
- **Draconic Resilience AC** (no armor): 2014 13+DEX, 2024 10+DEX+CHA. Monk Unarmored Defense no longer applies with a shield. DM AC computation now passes the edition.
- **Death saves / 0 HP** (`hpAfter` in app.js, every HP path incl. potions, hit dice, wild-shape carry): back above 0 resets death saves and removes the auto-added Unconscious; damage at 0 = +1 failed save (toast: crit = tap another); massive damage toast; dropping to 0 adds Unconscious, ends concentration + rage; **Relentless Endurance** prompt if the tracker has a use.
- **Spell attack/damage pills**: `tools/fix_spell_flags.py` (run after build_spells.py) — attack only if the text says "make a … spell attack" (2024 had 24 false ones: Bless, Hex, Hunter's Mark…); healing dice show as "Healing"; untyped non-damage dice dropped (Bless 1d4, Teleport 1d100).
- **Spell counts per edition** (`RULES.SPELL_TABLES`, `Calc.spellLimits`): 2024 = SRD 5.2 prepared table for every caster (open5e class tables); 2014 = known tables (Bard/Sorc/Warlock/Ranger, dnd5eapi) + ability-mod formula for preparers; cantrips for both. Spells tab shows Cantrips / Prepared / Known chips — **amber + a note when over, never blocked**; tap = override (`preparedCount`/`knownCount`/`cantripCount`). Warns about prepared spells above your highest slot.
- **2024 long rest restores all hit dice** (2014 still half).
- **Edition scoping**: new-character race list per edition (`RULES.SPECIES_NAMES`; 2024 has no Half-Elf/Half-Orc; 2014 lists Goliath/Orc as other-book), rebuilt when the ruleset changes; **2024 subclass roster** (`RULES.SUBCLASSES_2024`, PHB 2024 names) with SRD 5.2 spell tables copied from features-2024.json (Life, Land ×4 terrains, Devotion, Draconic Sorcery, Fiend Patron); `RULES.subclassTable` still resolves old 2014 names on 2024 sheets; 2024 Warlock patron spells are always prepared (2014 stays optional); 2024 condition text for Exhaustion/Incapacitated/Invisible/Grappled (`RULES.conditionInfo`).
- **Creation**: race is saved immediately; race sheet from Create pre-ticks ability bonuses; then a pre-ticked "Your class features" checklist (Skip / Tick all / Untick all).
- **Level-up**: title "Cleric 3 → 4"; closing with ✕/backdrop keeps the ticked rows (`modal(..., onClose)` hook in util.js); **Undo level-up** button (JSON snapshot); summary lists real deltas (+1 cantrip, known/prepared change, new spell level).
- **Rage**: using the Rage tracker sets `combat.raging` → red "RAGING +2 · resist B/P/S ✕" chip (tap = rules reminder), +rage damage on worked-out STR melee weapons, advantage on STR saves/Athletics, warns if casting; ends on ✕, long rest, 0 HP. Not in `LINK.dmSig` (no extra writes).
- **Exhaustion levels 1–6**: chip with −/+, adding it again raises the level; per-edition effect line; speed applied (2014 halved/0, 2024 −5 ft/level), 2014 level 4 halves max HP; long rest −1.
- **DM**: Next/Prev skip defeated monsters & custom foes (PCs at 0 keep their turn for death saves); removing the current combatant passes the turn on instead of resetting to round 1 (`dmStep`).
Verified in Chromium (local copy + harness): Hill Dwarf Cleric 2014 (HP 30, +1/level on level-up, ✕-close, undo, CON 16→18 = +4), Draconic Sorcerer 2014 (AC 15, HP 23) and 2024 (AC 15, HP 23, prepared 6, 2024 lists), Half-Orc Barbarian (rage chip/damage/adv, Relentless → 1 HP, Unconscious, fail on hit at 0, heal resets, exhaustion 2 → speed 15, long rest → 1), 2024 Ranger (5/5 hit dice back, prepared 6 at L5), DM turn skipping. 0 console errors.

## v102 (2026-12-16)
- Tablet/desktop (≥900px): two-pane sheet (chosen tab + Combat, or Stats when Combat is chosen; right pane sticky), centred screens, DM fight cards in 2 columns, centred modals.
- Turn order on players' phones: DM tracker POSTs /turns {codes, fight} after real changes (sig compare, 600 ms debounce); worker fans out to one SQLite Durable Object `Seat` per player link code (no KV writes); player polls GET /turns/CODE every 4 s in a fight, 12 s otherwise; banner above the tab bar + "Your turn!" toast/vibrate; DM feature toggle "turns". Names only, never monster HP.
- Print / save as PDF (⋯ menu): `printSheetHtml` → #print-sheet, @media print hides the app.
- (Heroic) Inspiration chip on Combat; 2024 Human gets it on long rest; shown on DM card (`_view.insp`).
- New character: Type in / Standard array (swap) / Point buy (27) / Roll 4d6 drop lowest.
- Ammo counter on ammunition weapons (−1/+1/set/recover half); items can require attunement (bonuses only while attuned, max 3; Artificer 4/5/6).
- "Link with another player" hidden (`SHEET_LINKING = false`); existing links keep syncing. Joining is now "Join your DM's campaign" (⋯ menu + ⚑ chip on Combat tab); DM add-player menu lists the party first; empty fight offers "Add the party".

## v103–v104 (2026-12-16)
- v103: full new-player + new-DM run-through (35 steps, two browsers, all passing). Fixed: closing the race popup with ✕ during creation dropped race traits ("Skip traits" now opts out); encounter difficulty now rates newly joined players (level/edition on the always-shared `_view` card; DM refetches missing levels); DM party-code help points to "⚑ Join campaign".
- v104: new DM campaigns default to 2024 rules (2014 still selectable; existing campaigns unchanged).
- Test scripts live in the session scratchpad (tfull.mjs, crawl.mjs) — not in the repo.
