# P5-7: the DM's combat controls and monster actions

The DM opens the same combat screen as everyone else (`/campaigns/:id/combat/:combatId`). It reads `get_combat_dm`
instead of the masked view: hidden combatants (dashed tokens, "hidden" in the strip and the list), exact hit points
and armour class, stat blocks, notes and the whole log. The DM's controls sit under the action panel. Every button is
one request to the combat function; the screen works nothing out.

## Server (supabase/functions/combat/handler.ts)

| Action             | Who           | Body                                                                 | What it does                                                                                                                                                                                                                                                  |
| ------------------ | ------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `preview_damage`   | DM, read-only | `combatantId, parts: [{amount, type}], critical?`                    | Damage by type after resistances, hit points and temporary hit points after, down, and the Concentration DC. Changes nothing.                                                                                                                                 |
| `apply_damage`     | DM            | also `parts` (several types)                                         | As before; `amount`/`type` still work.                                                                                                                                                                                                                        |
| `set_hp`           | DM            | `combatantId, hp`                                                    | Sets hit points (0 to max). A monster at 0 is defeated. Players get a band for monsters.                                                                                                                                                                      |
| `apply_condition`  | DM            | also `duration: {rounds} \| {untilTurnEndOf}`, `save: {ability, dc}` | Adds a `condition` mark: it ends after N rounds (at the start of the turn it was applied on), at the end of a named combatant's turn, or only on a successful save.                                                                                           |
| `remove_condition` | DM            |                                                                      | Also removes the condition's timers.                                                                                                                                                                                                                          |
| `condition_save`   | DM            | `markId`                                                             | Rolls the target's save (bonus and conditions from the server); a success ends the condition and its timer.                                                                                                                                                   |
| `save_action`      | DM            | `attackerId, actionName, targetIds, hidden?, legendary?`             | A saving-throw action from the stat block: damage rolled once, each target saves, a failure takes all of it plus the conditions the text names, a success takes half when the text says "Success: Half damage". Uses the monster's action unless `legendary`. |
| `log_action`       | DM            | `combatantId, kind, name, hidden?`                                   | Legendary, lair, bonus, reaction or other, logged by name. A Bonus Action spends the bonus action, a reaction spends the reaction.                                                                                                                            |
| `set_notes`        | DM            | `combatantId, notes`                                                 | The DM's notes (kept with the stat block in `combatant_secrets`). Not undoable.                                                                                                                                                                               |
| `attack`           |               | also `hidden` (DM)                                                   | A hidden roll: the attack is logged for the DM only.                                                                                                                                                                                                          |

- **Turn timing:** `next_turn` ends timed conditions that run out (logging `condition_ended`), logs `save_due` (DM only)
  for each repeated save of the combatant whose turn ended, and returns them as `conditionSaves`.
- **Opportunity Attacks:** a `move` that leaves an enemy's reach logs `opportunity` for the DM, naming the attackers.
- **Multiattack:** a monster's turn now gives as many attacks per Attack action as its Multiattack lists
  (`multiattackSequence` in the engine reads the stat block text; all 178 SRD Multiattacks parse). Before this a monster
  had one.
- **Engine:** `multiattackSequence(monster)` and `saveActionEffects(description)` in `packages/rules-engine/src/monsters.ts`.

No migration: the marks live in `combats.marks` and everything else in existing columns.

## Web

- [data/combat.ts](../apps/web/src/data/combat.ts): `getCombatDm` (snake_case rows mapped to `DmCombatant`),
  `previewDamage`, `CombatMark`, and `combatAction` takes an explicit version for a macro's later steps.
- [hooks/useCombat.ts](../apps/web/src/hooks/useCombat.ts): `useCombatDmView`, `useDamagePreview`; `useCombatView`
  can be switched off (the DM never fetches the masked view).
- [pages/combat/dm/](../apps/web/src/pages/combat/dm):
  - `DmControls`: Next turn, Undo last action, Add a combatant, Reorder initiative, then the parts below.
  - `DmPrompts`: repeated saves due, Concentration saves, what ended, Opportunity Attacks to confirm (spends the
    reaction) or let go.
  - `MonsterActions`: the active monster's attacks with the function's preview, the Multiattack macro (each attack
    sent with the version the last one made; it stops on a refusal), saving-throw actions with target checkboxes,
    logged actions, and the secret-roll toggle.
  - `DmCombatantPanel`: exact numbers, conditions with their timers, Damage, Heal, Temporary hit points, Conditions,
    Edit hit points, Hide/Reveal, Remove (asks first), the stat block drawer (the library's `StatBlock`) and notes.
  - Dialogs: `HealthDialog`, `ConditionDialog`, `EditHpDialog` (asks for a confirmation), `ReorderDialog` (drag, or
    Move up / Move down from the keyboard), `AddCombatantDialog` (the library picker; initiative rolled straight after).
    They render through `DmDialog`, a portal, so the side panel cannot trap them under the board or the log.
  - `dmText.ts`: timers in words, the prompts due now, `moveItem`, and the `DmAction` type.
- `combatLogText.ts` words the new log entries (undo, damage, conditions, saves, manual actions, the DM's details).

## Tests

- Function: 10 new tests in `handler.test.ts` (43 in all), including `save_action` against two targets.
- Engine: `monsters.test.ts` (made-up fixtures).
- Web: a test for each dialog, `MonsterActions`, `dmText`, the DM's view in `CombatPage.test.tsx`, and the log words.
  Fixtures in `src/test/dmCombat.ts` are invented creatures.
- e2e: `e2e/tests/combat-dm.spec.ts`. The DM damages a player (after the preview), applies a condition for a round,
  runs the wolf's Bite and undoes it. Hit points and the wolf's economy come back exactly, and the log shows the undo
  marker. The player never sees the hidden lurker and gets health bands for the wolves. Passes locally;
  `combat.spec.ts` passes too.

## Not done here

- Lair actions are logged by a name the DM types: the SRD has no lair-action blocks to list.
- Save actions only use the stat block's structured `attacks` (save DC and ability). Areas are not measured; the DM
  picks the targets.
- A character's Opportunity Attack prompt says its player decides; the DM can still attack from the controls.
