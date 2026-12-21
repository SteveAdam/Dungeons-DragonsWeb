# P5-9: spells in combat and areas of effect

A character casts cantrips and prepared spells from the combat screen. Area spells are placed on the grid, and the
combat function spends the slot and the casting time, rolls attacks or each target's save, and applies damage, healing,
conditions and Concentration. Spells without encoded mechanics are logged for the DM to resolve.

## The SRD rules used (SRD 5.2.1)

- **One spell slot per turn:** "On a turn, you can expend only one spell slot to cast a spell." Cantrips are free.
  The function remembers the turn a slot was spent (`resources.slotSpentTurn`) and refuses a second slot that turn.
- **Casting time:** the Magic action, a Bonus Action, a Reaction, or 1 minute or longer. A spell of 1 minute or longer
  cannot be cast in combat from the screen.
- **Components:** logged with the cast. Whether a creature that cannot speak may cast a verbal spell is the DM's call.
- **Areas of effect (Rules Glossary):**
  - Sphere: the size is the radius; the origin point is included.
  - Cube: the size is the side; the origin is on one face and is not included.
  - Cone: its width at any point equals its length from the origin; the origin is not included.
  - Line: a length and a width; the origin is not included.
  - Cylinder: the origin is the centre of its top or bottom, with a radius and a height; the origin is included.
  - Emanation: extends from a creature in every direction; the creature is not included.
- **Concentration:** damage brings a Constitution save of DC 10 or half the damage, whichever is higher, up to DC 30.
  On a failure the spell ends. Starting another Concentration spell ends the first.

The SRD gives no rule for areas on a grid. Our rule: a square is in the area when its centre is inside the shape, and a
creature is in the area when any square of its space is.

## Engine (`packages/rules-engine/src/combat/spells.ts`)

- `spellArea(text)` reads the area from the spell's text ("20-foot-radius Sphere", "15-foot Cube", "60-foot-long,
  5-foot-wide Line" and so on). The SRD data has no area field.
- `cellsInTemplate(template, origin, directionDeg, grid, { board?, from? })` returns the squares covered. Origins are
  grid points in squares (corners are whole numbers). 0° is east, 90° south.
- `creaturesInArea`, `snapToIntersection`, `spellRange`, `rangeLimitFt`.
- `castingKind` and `castingCost` spend the Magic action, the Bonus Action or the Reaction, and enforce one slot a turn.
- `spellDice(spell, slotLevel, characterLevel)` gives damage and healing dice with upcasting and cantrip scaling.
- `spellAttackProfile` turns a spell attack into an attack for `resolveAttack`.
- `spellCondition(spell)` reads the condition a failed save gives ("On a failed save … the X condition", or "succeed
  on a … saving throw or have the X condition"), with its duration and a repeated save.
- `resolveSpell` gives each target's result: saved, damage (half on a success when the spell says so), healing and
  condition. Targets behind total cover are unreached.

## Combat function (`supabase/functions/combat`)

| Action              | Who                                       | Body                                                  |
| ------------------- | ----------------------------------------- | ----------------------------------------------------- |
| `preview_spell`     | the caster's controller (read-only)       | `{ casterId?, spell, slotLevel?, targetIds?, area? }` |
| `cast_spell`        | the current combatant's player, or the DM | the same                                              |
| `end_concentration` | the combatant's controller                | `{ combatantId }`                                     |
| `preview_save`      | the combatant's controller (read-only)    | `{ combatantId }`: the Concentration save's odds      |

- The spell must be one of the character's cantrips or prepared spells. The slot is spent through `public.cast_spell`
  as the caller, so the slot rules stay in the database.
- The area's origin and every named target must be within the spell's range. A Self area starts on the edge of the
  caster's space; an Emanation is centred on the caster.
- Players name at most one target for a spell without an area. The DM may replace an area's targets (up to 40).
- Saves use the target's sheet or stat block, conditions for advantage, and cover from the area's origin for
  Dexterity saves. Damage is rolled once for all targets.
- Conditions from a spell are marked with the spell. When the caster's Concentration ends (a failed save, ending it by
  choice, or starting another), the marks go and `spell_ended` is logged with who was freed. A character's
  Concentration in `character_spell_state` is cleared through `public.break_concentration`.
- Monsters cast through the DM controls (`save_action`, `apply_damage`, `log_action`).

### What players receive

- The preview's targets carry `id`, `name` and `side` only.
- `spell_result` log entries carry each target's save result and damage. The save total appears only for characters,
  and in the result for the DM. A `spell_detail` entry (DC and dice) is for the DM only.
- Players never receive a monster's stat block, bonus or hit points.

## Screen

- **Cast a spell** (`CastPanel.tsx`) appears on the caster's turn: the spell, the slot level (only levels with slots
  left), the target or the area, the function's preview (save DC, attack odds, or why not), and Cast. After the cast,
  each target's result is listed.
- **Placing an area** (`spellAim.ts`): a Sphere or Cylinder snaps to the nearest grid corner; a click or drag on the
  map places it, or a column and row from the keyboard. A Self Cone, Line or Cube points where the map is clicked;
  Cones, Lines and Cubes turn 15° with the buttons. The covered squares are shaded and the creatures in them are
  marked and listed. The DM can tick targets in or out.
- **Concentration** (`ConcentrationBanner`): "X is concentrating on Y", an End button, and when damage brings a save,
  the DC with the chance of success and a Roll button. Players see it for their own characters; the DM sees it for the
  combatant whose turn it is, and the save prompt in the DM prompts as before.

## Tests

- Engine: `spells.test.ts` (shapes on a small grid, ranges, casting cost, upcasting, resolveSpell cases, conditions).
- Function: `handler.test.ts` (area casts, one slot per turn, range refusals, permissions, attack and healing spells,
  the Concentration flow, ending by choice, manual spells, the DM's override).
- Web: `spellAim.test.ts`, `CastPanel.test.tsx`, `useCombatSpells.test.ts`, `combatLogText.test.ts`, and two cases in
  `CombatPage.test.tsx`.
- e2e: `e2e/tests/spells.spec.ts`. A level 1 wizard points Thunderwave at a wolf, a goblin and a skeleton (each save
  logged), holds Sleep with Concentration, fails a DC 30 save after damage through temporary hit points, and Sleep ends.
  No answer the player's browser receives carries a stat block.

## Deploying

No migration. Redeploy the `combat` function. It calls `cast_spell` and `break_concentration` with the caller's token,
using `SUPABASE_ANON_KEY` (set by default in hosted functions).
