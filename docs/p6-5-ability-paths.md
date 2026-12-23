# P6-5: Ability paths (engine and database)

A path is a character's road to a goal: a spell, a feature, the use of an item, or something the DM makes up. It
has requirements, steps the DM reveals and ticks off, and a reward the server applies when the DM completes the path.
This ticket builds the rules, the tables, the functions and the data layer. The screens come with P6-6.

## How it goes

| Step                                   | Who                                | Function (migration 0046) |
| -------------------------------------- | ---------------------------------- | ------------------------- |
| Ask for a path                         | the character's player (or the DM) | `request_path`            |
| Approve, writing the path (or a draft) | DM                                 | `approve_request`         |
| Decline, with a note                   | DM                                 | `decline_request`         |
| Write a path directly                  | DM                                 | `create_path`             |
| Change a path, or open a draft         | DM                                 | `update_path`             |
| Show a hidden step                     | DM                                 | `reveal_step`             |
| Ask for a check step's check           | DM                                 | `request_step_check`      |
| Tick a step off                        | DM                                 | `complete_step`           |
| Complete the path and apply the reward | DM                                 | `complete_path`           |
| Abandon a path                         | DM                                 | `cancel_path`             |
| See your paths                         | the player (or the DM)             | `get_my_paths`            |
| See everything, with the secrets       | DM                                 | `get_paths_dm`            |

- **One pending request per goal.** The goal's kind plus its ref or text, ignoring case and spacing, can only be
  asked for once while a request is waiting.
- **What players see.** Players never read the path tables. `get_my_paths` returns their paths with:
  - the revealed steps only;
  - dependencies on hidden steps left out;
  - requirement results (met or not, with the actual value).

  It never returns the hidden steps, `path_secrets` (DM notes and hidden details), or drafts.

- **Steps.**
  - A step can wait on other steps (`depends_on`).
  - Steps are required unless marked optional (app rule).
  - A path turns `ready` once every required step is done.
  - Check steps (`pass_check`, with `{ skill, dc, showOdds }`) reuse P4-6's check requests, as downtime does. No
    `path_checks` table was needed. The step needs its check rolled and passed, unless the DM overrides.
- **Completion.** Only the DM can complete a path, and only when it is open, every required step is done and the
  requirements are met. These are checked again on the server. The reward is then applied, all or nothing:

  | Reward          | What happens                                                                                                                                                                                                                                                                                                                                                                              |
  | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `add_spell`     | The spell goes on the sheet's `spells.granted` list. **Standard mode:** an SRD spell on the class's list, and the character's level must be at least the level at which the class first has a slot of the spell's level (from `srd_classes.firstSlotAt`; a Cleric learns a 7th-level spell at 13). **Variant mode:** a custom spell of the campaign (P3-6), with no class or level rules. |
  | `grant_feature` | A note on the sheet (`pathFeatures`).                                                                                                                                                                                                                                                                                                                                                     |
  | `apply_effect`  | A permanent effect, through `apply_effect`.                                                                                                                                                                                                                                                                                                                                               |
  | `unlock_item`   | Clears the item's requirements. The old ones are kept in the result.                                                                                                                                                                                                                                                                                                                      |
  | `cure_injury`   | Recorded only; P6-7 (injuries) acts on it.                                                                                                                                                                                                                                                                                                                                                |
  | `custom`        | Recorded only.                                                                                                                                                                                                                                                                                                                                                                            |

- **The log.** Every change is written to `path_audit`:
  - requested, approved, declined, created, updated, opened, step_revealed, step_check, step_completed, completed,
    cancelled.
  - Nobody can change it. Writes are revoked, and a trigger refuses updates, deletes and truncates even from the
    database owner. The only exception is when the campaign itself is deleted.

## App rules (not in the SRD)

- **Granted spells** are always prepared and sit outside the prepared limit. Casting them from the sheet comes with
  P6-6.
- **Level-up** now keeps the `granted` list, which it would otherwise have dropped.
- **Drafts** (status `requested`) are the DM's alone until opened. Until then, the player sees their request as
  approved.
- **A path without steps** is ready at once.

## The engine (`packages/rules-engine/src/paths.ts`)

- **Types:** `Path`, goals, requirements, steps, rewards and statuses, as the ticket gives them. Steps also have an
  optional `title` and an `optional` flag.
- **`evaluateRequirements`:** each requirement, with met or not and the actual value.
- **`standardUnlockLevel(spell, className, classes)`:** uses `spellFirstLevel` from P3-5's tiers. It returns null
  when the spell isn't on the class's list.
- **Steps:**
  - `stepProgress` counts required steps only;
  - `stepBlockedBy` lists the dependencies not yet done;
  - `canComplete` gives the reasons when the answer is no.
- **`rewardOps`:** checks the reward and returns the operations to apply, without applying them. It refuses a spell
  the class cannot learn, one learned too early, and one the character already has.
- **`knownSpellsOf` and `goalKey`:** the same rules the server uses.
- **Sheet changes:** the sheet type and its zod schema gained `spells.granted` and `pathFeatures`.

## Tests

- **Engine:** `paths.test.ts` (14 tests, including a property test). In srd-data, `paths.test.ts` checks the real
  class tables: a Cleric learns Regenerate at 13, a Paladin learns Revivify at 9, and a Wizard can't learn
  Regenerate. `levelup.test.ts` checks that level-up keeps granted spells.
- **pgTAP T109 (62 tests):**
  - the acceptance flow: a request for a path to a custom spell, approved as a variant;
  - the player sees only revealed steps, and no secrets or notes;
  - the player cannot read the tables, approve their own request, or complete a step or a path;
  - another player sees nothing;
  - dependencies, the check step through `roll_for_request`, and `ready`;
  - completing adds the spell to the sheet and writes the log, once only;
  - the log cannot be changed, even by the database owner;
  - standard mode: the level from the class table, the class list, unmet requirements;
  - declining with a note, and drafts hidden from the player.
- **Mutations (`MUTATION_ONLY="(P6-5)"`), all 4 caught:**
  - hidden steps shown to players;
  - secrets readable by players;
  - a player acting as the DM on their own paths;
  - the log trigger dropped.
- **Web:** `data/paths.test.ts`.

## Untested hotspots

- `subscribeToPaths` is only tested with mocks. Players only get live updates for their requests: row level
  security hides the other tables from them, so P6-6 refetches `get_my_paths` when a request changes.
- `path_save_steps`, the step editor in `update_path`, is only exercised through `approve_request` and
  `create_path`, not by editing an existing path's steps.

## Deploying

Run `pnpm db:push` for migration 0046. The Edge Functions don't need redeploying for paths. The shared engine copy
changed (paths, plus level-up keeping granted spells), so redeploy `apply-level-up` when convenient.
