# P6-12: the Phase 6 end-to-end test

`e2e/tests/phase6.spec.ts`, tagged `@phase6-e2e`. A DM and two players in real browsers: Brannoc, a human fighter of
the Vanguard, and Mira, a human wizard of the Lanterns. Most actions go through the API with each person's own token,
as the screens send them; the browsers check what a player reads (the path, the injury card, the odds popup) and
record every response the players' pages receive.

## Certain outcomes, no test switches

- Checks the scenario needs to pass have DC 1: a d20 plus a bonus of 0 or more always meets it.
- The dart trap's DC 13 is met by Brannoc's passive Perception (13) and not by Mira's (9).
- Truly random results (Hit Point Dice, Second Wind, the fall, the trap's save and damage) are checked against the
  logged roll: the state must match what the log says, never a particular number.

## The steps

| Step | What                                                                                                                                                                                                                                                                                             |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0    | Campaign, two characters through `create-character`, two groups; Brannoc reaches level 2 (Action Surge) through `award_xp` and `apply-level-up`.                                                                                                                                                 |
| 1    | Brannoc asks for Regenerate; the DM approves a variant with four shown steps and a hidden one. The player's `get_my_paths` and Paths tab show only the four.                                                                                                                                     |
| 2    | An NPC line, an item, a linked downtime activity (10-day period, 5 gp, DC 1 check) and a DC 1 step check complete the steps. The hidden step waits until revealed.                                                                                                                               |
| 3    | "Lost left arm": the greatsword locks and Athletics shows "Disadvantage: Lost left arm". The DM completes the path (spell granted, audit row), then confirms the cure offer.                                                                                                                     |
| 4    | Short rest (1 hour, one Hit Point Die), long rests (8 hours each; hit points, dice, slots and Exhaustion back), prepared spells changed after the long rest, a second long rest refused (16 hours, SRD 5.2.1), a rest refused during a combat, the warning when another group has the spotlight. |
| 5    | Second Wind and Action Surge, spent before step 4, came back on the right rests.                                                                                                                                                                                                                 |
| 6    | The downtime period, the charge in the ledger and the stored check.                                                                                                                                                                                                                              |
| 7    | A calibrated map, a three-day route, three travel days: clock, weather and encounter rolls.                                                                                                                                                                                                      |
| 8    | A dark map: an attack shows "You cannot see the target in darkness"; a 30-foot fall matches its logged 3d6.                                                                                                                                                                                      |
| 9    | The dart trap: found by the Vanguard, missed by the Lanterns, set off and applied (half damage on a made save). A second trap is disarmed with a DC 1 check.                                                                                                                                     |
| 10   | Security, through direct API calls with player tokens (below), then a scan of every response for the hidden strings.                                                                                                                                                                             |

## Step 10: what a player must be refused

- **Reading:** hidden path steps, `path_secrets`, `injury_secrets`, hidden cures, the trap tables (traps, secrets,
  log, prompts), another player's character's downtime and injuries, the DM's path list.
- **Doing:** approving their own path request or rest, starting a rest, completing or revealing a step or a path,
  applying or curing an injury, advancing the clock, opening a downtime period, triggering, resetting, checking or
  writing a trap.
- **Leaks:** no response either player received (browser or API) contains any of the canary strings.

Shown to fail when a policy is weakened: with `create policy ... on trap_secrets for select to authenticated using
(true)` added, step 10 fails on `trap_secrets?select=trap_id` with the leaked rows.

## CI

`.github/workflows/ci.yml`: a fifth e2e part, `phase6`, runs `--grep @phase6-e2e`; the three shards now leave out
both `@phase5-e2e` and `@phase6-e2e`. Locally the test took 2.4 minutes; it fails if it takes 12.
