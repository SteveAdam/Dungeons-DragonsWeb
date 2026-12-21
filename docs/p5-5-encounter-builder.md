# P5-5: the encounter builder (ENC-2, ENC-3)

## The audit: what existed before

- `packages/rules-engine/src/encounters.ts` (P3-2) is about region content only:
  - the content kinds and discovery states
  - spawn rules: validation and their plain-language summary
  - day and night
    It knows nothing about XP or difficulty, and P5-5 leaves it unchanged.
- `packages/rules-engine/src/monsters.ts` (P3-4) already had:
  - the SRD's XP by Challenge Rating
  - `averageDamage` and `damagePerRound`, which reads Multiattack
  - `parseDice`
    The danger estimate reuses these.
- The random encounter (P3-2) is rolled in SQL by `roll_random_encounter`, with secure dice.
  - It returns `{ name, monsterRef, count }` for each creature entry that turns up.
  - The region panel listed the result and offered a log line, but there was no way to act on it.
- SRD monsters (`srd_monsters`) and the DM's own monsters (`custom_content`, kind `monster`) share one stat block
  shape, and the combat function (P5-4) loads either by `srd:<id>` or `custom:<id>`.

## What P5-5 adds

- **Engine** ([danger.ts](../packages/rules-engine/src/combat/danger.ts)):
  - `encounterXp`, `xpPerCharacter` (rounded down) and `hitChance`
  - `characterDangerStats` (from a computed sheet) and `monsterDangerStats` (from a stat block)
  - `dangerEstimate`
- **Web:**
  - [data/combat.ts](../apps/web/src/data/combat.ts) holds `startEncounter` and `getCombatOverview`.
  - [hooks/useEncounter.ts](../apps/web/src/hooks/useEncounter.ts) has the library, the party's numbers and the
    start mutation.
  - [pages/combat/](../apps/web/src/pages/combat) has the builder (`/campaigns/:id/combat/new`, DM only) and a
    placeholder combat screen (`/campaigns/:id/combat/:combatId`).
- **Entry points:**
  - "New encounter" in the hub's DM controls.
  - "Build from random encounter" on a roll's result that turned up at least one creature with a monster linked.
- **Function:** `add_combatants` now takes `hidden` for characters too. Before, only monsters could be hidden.

## The danger estimate (this app's own heuristic)

It is not a published difficulty table, and the builder always shows that it is guidance only. The model is written
out at the top of `danger.ts`. In short:

1. Every combatant becomes four numbers: hit points, armour class, best attack bonus, and damage per round if
   everything hits.
   - A character uses their best usable weapon attack, or an Unarmed Strike. A monster uses `damagePerRound`.
   - A monster with only saving-throw attacks counts its save DC − 8 as its bonus.
2. A hit lands on (21 + bonus − armour class) / 20, kept between 5% and 95%.
3. The party fights one monster at a time. Monsters still standing keep hitting, spread over the party.
4. The ratio is the damage the party is expected to take before the last monster falls, divided by the party's hit
   points. The bands are: below 0.2 light, below 0.45 moderate, below 0.8 heavy, otherwise a deadly risk.
5. Adding a monster never lowers the ratio. A property test with random parties and monsters checks this.

What it leaves out, for the DM to weigh:

- spells and features (Extra Attack isn't counted, so martial characters and spellcasters are underestimated)
- healing, resistances, terrain and surprise
- party members falling: the model keeps their damage going

## Decisions

- **Numbering:**
  - A creature on its own keeps its name ("Bog Lurker"). Two or more of a kind are numbered in the order they were
    added ("Thornwolf 1", "Thornwolf 2").
  - Removing one renumbers the rest. The builder sends these names to the function.
  - Allies are numbered alongside the enemies of the same kind.
- **Sides:** a library creature fights for the enemy (kind `monster`), for the party (an ally, kind `npc`), or for
  nobody (neutral).
- **Map:** choosing a party group sets the map to the group's map, unless the DM has picked one. A random encounter
  brings its region's map. "No map" is a plain board of 20 by 12 squares.
- **Grid:**
  - Squares are 5 feet and 70 pixels unless the DM changes them.
  - Calibrating means dragging across N squares of the map's own grid: pixels per square = drag length / N, kept
    between 8 and 1000 as the function requires.
- **Placement:**
  - Drag a combatant from the list or the board onto a square, or press "Place …" and click a square.
  - A token on the board moves with the arrow keys; Delete takes it off.
  - Large creatures fill 2 by 2 squares, Huge 3 by 3 and Gargantuan 4 by 4 (the engine's `footprint`). No two
    combatants overlap.
  - "Auto-place in rows" puts the party and its allies from the left edge and the enemy from the right, filling
    columns top to bottom.
- **Surprise:** one toggle per side. The surprised side's combatants roll Initiative with Disadvantage on the server.
- **Start:**
  - Four calls in a row: `create_combat`, `add_combatants`, `roll_initiative` and `start`. They expect versions 0, 1, 2
    and 3, and their keys are the plan's id plus the step.
  - If a step fails, pressing Start again replays the steps that went through (same keys) and carries on.
  - The plan's id becomes the combat's id.
- **XP:** the total is the enemies' XP only (allies are not worth XP), shared among the characters in the fight.
- **The party's numbers** come from each character's computed sheet with their own gear, and the campaign's item
  requirement setting. Effects are not loaded for the estimate.

## Tests

- Engine, [danger.test.ts](../packages/rules-engine/src/combat/danger.test.ts):
  - one wolf against a level 5 party is light
  - ten wolves against a level 1 pair are a deadly risk
  - the bands rise as the pack grows
  - adding monsters never lowers the ratio (property test)
  - characters and monsters are read correctly
- Web:
  - [encounterDraft.test.ts](../apps/web/src/pages/combat/encounterDraft.test.ts): numbering, hiding, placement,
    auto-place and calibration
  - [EncounterBuilderPage.test.tsx](../apps/web/src/pages/combat/EncounterBuilderPage.test.tsx): component tests for
    adding, numbering and hidden toggles, building the Mourning Wood fight, the start plan, placement with the keyboard,
    a random encounter's preload, and axe
  - [data/combat.test.ts](../apps/web/src/data/combat.test.ts): the call order, versions, keys, surprise and replay
  - [useEncounter.test.tsx](../apps/web/src/hooks/useEncounter.test.tsx), [CombatPage.test.tsx](../apps/web/src/pages/combat/CombatPage.test.tsx),
    and the "Build from random encounter" tests in `RegionContentSection.test.tsx`
- Function: `add_combatants` hides characters and takes the builder's names.
- e2e, [encounter.spec.ts](../e2e/tests/encounter.spec.ts):
  - the DM builds the Mourning Wood fight from the library (three Thornwolves and a hidden Bog Lurker, cloned from SRD
    stat blocks), in under two minutes, and starts it
  - the server rolled Initiative for everyone; the combat is active, round 1, version 4
  - the player's view leaves the lurker out and shows the wolves as health bands only

## Manual test script

Local stack, with the functions served (`pnpm functions:serve` in its own terminal) and the app running
(`pnpm dev`). Sign in as a DM of a campaign that has at least one character in its Party.

1. In the library, clone the Wolf as **Thornwolf** and any larger SRD creature as **Bog Lurker**.
2. In the hub, switch DM mode on and choose **New encounter**.
3. Name it _Mourning Wood_, and choose a map (or none).
   - Calibrate: set "Squares to drag across" to the number of squares you will drag over, press **Calibrate by
     dragging**, and drag across them on the map's own grid. The pixels per square change.
4. Choose **The Party** (or a group, whose map becomes the default) and press **Add the characters**.
5. Search _Thornwolf_, set "How many" to 3 and add them. Then add 1 _Bog Lurker_.
   - The list reads Thornwolf 1, 2 and 3 and Bog Lurker.
   - Toggle **Hide Bog Lurker**: a crossed-out eye appears beside it.
6. Check the summary: the total XP, each character's share, the danger band and sentence, and the line that starts
   "Guidance only".
7. Press **Auto-place in rows**. Choose a wolf on the board and move it with the arrow keys. Drag another one to a new
   square. A square that is taken refuses it.
8. Optionally toggle "The enemy is surprised" and "Show players their odds against monsters" off, then press **Start
   the combat**.
   - The button names each step, and the combat screen opens at _Round 1_ with the order of play.
   - The lurker is not in it: the placeholder shows what players see.
9. As the player, open the same address. The same order, without the lurker.
10. Random encounters: on a map, open a region with a creature entry linked to a monster and press **Roll random
    encounter** until something turns up. Then press **Build from random encounter**.
    - The builder opens with those creatures, the region's map, and a note naming the entries that have no monster
      linked.
