# P6-11: traps on the map

## Rules (from the SRD 5.2.1 PDF)

- A hidden trap is found with the Search action (Wisdom (Perception)) or the Study action (Intelligence (Investigation)); a passive score that meets the DC notices it.
- Thieves' Tools: a DC 15 Dexterity (Sleight of Hand) check disarms a trap (the dart template uses this).
- A save that halves damage: half as much damage (rounded down) on a successful save.
- The SRD has its own example traps (Collapsing Roof, Falling Net, Hidden Pit, Poisoned Darts and others). The app does not copy them: its six templates (covered pit, dart trap, falling net, collapsing ceiling, poison gas vent, alarm wire) are **app defaults**, written for this app and labelled as starting points for the DM to edit.

## App rules

- A group notices a trap passively within 10 feet (TRAP_NOTICE_FT), using the group's best passive score for the trap's skill. With no map scale, only a group standing in the trap's area counts as near.
- Feet per pixel come from the map scale (`maps.scale_width` / `scale_unit`), as in P6-9.
- A group whose token is placed inside a trap's area, or a combatant whose move passes through one, opens a DM prompt "Trap triggered: apply?". Nothing is applied without the DM.
- A failed disarm opens a prompt: the DM leaves it armed or sets it off.
- Odds of a disarm are hidden from players unless the trap's disarm says `showOdds`.

## Where things live

- Engine: `packages/rules-engine/src/traps.ts`, imported as `@dnd-manager/rules-engine/traps` (web) or `_shared/rules-engine/traps.ts` (Edge Functions). It is **not** re-exported by the engine's `index.ts`: Rolldown puts anything the barrel re-exports into the shared chunk of the main bundle.
- Database: `supabase/migrations/0052_traps.sql`: traps, trap_secrets (effect and notes, DM only), trap_detections, trap_prompts, trap_disarms, trap_log (append only). State changes only through the functions. Players read only `get_traps_for_player(map)`: found traps' name, area and how to disarm.
- Roll function actions: `trap-check` (passive check after a token is placed), `trap-resolve` (rolls saves and damage once, then `apply_trap`).
- Combat function: after a move, `trap_check_points` with the centres of the squares crossed.
- Web: `components/traps`, `pages/map/traps` (the DM's Traps tool), `hooks/useTraps.ts`, `data/traps.ts`.

## Tests

- pgTAP T115 (plan 1714), 14 mutations in `scripts/mutation-check.mjs`, engine `traps.test.ts`, roll and combat handler tests, web component and data tests, e2e `traps.spec.ts`.

## Deploying

`supabase db push` (0052), then deploy the `roll` and `combat` functions.
