# P6-2: Class resources and limited-use features

Builds on what P4 already had (`limitedFeatures` in the engine, `character_feature_uses`, `use_feature` and the DM's
`simple_short_rest` in migration 0035, the chips on the sheet). P6-2 moves the definitions into SRD data, logs every
use, adds the DM's `adjust_resource`, and runs four features' mechanics on the server.

## The 16 resources (levels 1 to 3, SRD 5.2.1)

| Class     | Feature              | Max at 1 / 2 / 3       | Recharge                       | Server runs  |
| --------- | -------------------- | ---------------------- | ------------------------------ | ------------ |
| Barbarian | Rage                 | 2 / 2 / 3              | short: one back; long: all     |              |
| Bard      | Bardic Inspiration   | Cha mod (at least 1)   | long                           |              |
| Cleric    | Channel Divinity     | – / 2 / 2              | short: one back; long: all     |              |
| Druid     | Wild Shape           | – / 2 / 2              | short: one back; long: all     |              |
| Fighter   | Second Wind          | 2 / 2 / 2              | short: one back; long: all     | heal         |
| Fighter   | Action Surge         | – / 1 / 1              | short or long                  |              |
| Monk      | Monk’s Focus (pool)  | – / 2 / 3              | short or long                  |              |
| Monk      | Uncanny Metabolism   | – / 1 / 1              | long                           | Focus + heal |
| Paladin   | Lay On Hands (pool)  | 5 / 10 / 15 hit points | long                           |              |
| Paladin   | Paladin’s Smite      | – / 1 / 1              | long                           |              |
| Paladin   | Channel Divinity     | – / – / 2              | short: one back; long: all     |              |
| Ranger    | Favored Enemy        | 2 / 2 / 2              | long                           |              |
| Sorcerer  | Innate Sorcery       | 2 / 2 / 2              | long                           |              |
| Sorcerer  | Font of Magic (pool) | – / 2 / 3              | long                           |              |
| Warlock   | Magical Cunning      | – / 1 / 1              | long                           | Pact slots   |
| Wizard    | Arcane Recovery      | 1 / 1 / 1              | long (used after a short rest) | slots        |

Features that spend another feature's uses (Tactical Mind, Cutting Words, Wild Companion, Land’s Aid, Preserve Life)
are listed in `spentBy` on the resource they spend; using one means using that resource. No feature at these levels
recharges at dawn or each turn; the schema has both values for later.

## Where things live

- **Data:** `packages/srd-data/src/resourceSources.ts` (hand-written from each feature's SRD text, which is quoted in a
  comment) → `pnpm -C packages/srd-data convert` → `data/resources.json`, validated by `resourceSchema` (zod). Each
  record carries the feature's SRD text as its `description`; `convertResources` refuses a feature the class does not
  have. `pnpm srd:import` loads it into **`srd_resources`**.
- **Engine:** `featureUses.ts` keeps its own copy, because it runs in the Edge Functions without the SRD data.
  `resources.test.ts` in srd-data checks that the engine and the data agree for every class, level 1 to 3 and a range
  of Charisma scores. New functions: `resourcesFor`, `spendResource`, `restoreResources`, `secondWindHealing`,
  `uncannyMetabolism`, `arcaneRecoveryBudget`, `arcaneRecovery`, `magicalCunning`.
- **Database (0043):**
  - `feature_uses_max` reads `srd_resources` (it has the same signature, so 0035's callers are unchanged).
  - `feature_use_log` is append-only. The owner and the DM can read it; nobody can write it directly.
  - `use_resource(character, feature, amount, options)` (owner or DM).
  - `use_feature` now goes through `use_resource`; the DM's negative amounts still work and are logged.
  - `adjust_resource(character, feature, used, note)` is DM only.
- **Sheet:** the same chips. **Use** shows what happened ("Second Wind: rolled 3 on the d10 + 3 = 6 hit points
  regained."). Arcane Recovery has a slot picker with the budget. The DM's **Give back one** goes through
  `adjust_resource`. A **Recent uses** list sits underneath.

**Storage choice (approved):** the existing `character_feature_uses` table, spent uses by feature name. Players
cannot update it; only the functions write to it.

## Mechanics the server runs (SRD 5.2.1)

- **Second Wind:** "regain Hit Points equal to 1d10 plus your Fighter level". `roll_die(10)` plus `level_applied`,
  capped at the maximum.
- **Uncanny Metabolism:** "regain all expended Focus Points ... roll your Martial Arts die, and regain a number of Hit
  Points equal to your Monk level plus the number rolled". The die comes from the class table's Martial Arts column.
  The "when you roll Initiative" timing is the player's to keep.
- **Magical Cunning:** "you regain expended Pact Magic spell slots but no more than a number equal to half your maximum
  (round up)". With no Pact Magic slot expended, the use still counts and gives back nothing; the sheet says so.
- **Arcane Recovery:** "When you finish a Short Rest, you can choose expended spell slots to recover. The spell slots
  can have a combined level equal to no more than half your Wizard level (round up), and none of the slots can be
  level 6 or higher." "Once you use this feature, you can't do so again until you finish a Long Rest" is its one use,
  which only a Long Rest gives back. "When you finish a Short Rest" is checked as: the character's latest rest
  (`rest_events`) is a short one (`finished_short_rest_last`). P6-3's rest flow must keep writing `rest_events`, or
  change that one function.
- **Healing during a combat:** while the character is in a combat that is in setup or active, the roll is made and
  logged but the sheet is not healed ("In combat: apply the healing on the combat screen"). The combat's hit points
  are written back to the sheet when it ends (P5-10), which would otherwise overwrite the healing.

Every other feature's use is logged ("Logged: apply the effect by hand"). `docs/features-pending.md` now has a Status
column showing which features have their uses tracked and which have their effect run by the server.

## Tests

- **Engine** (`featureUses.test.ts`): maxima by level, each recharge, Arcane Recovery budget, over-budget, not expended,
  level 6+, once per Long Rest; Magical Cunning rounding; Second Wind and Uncanny Metabolism.
- **srd-data** (`resources.test.ts`): data against engine at every level, SRD text, the schema's rest rule.
- **pgTAP T106** (39 tests):
  - Acceptance 1: a level 3 Fighter uses Second Wind (the healing matches the logged roll) and Action Surge, and a
    short rest gives back one Second Wind and the Action Surge.
  - Acceptance 2: a level 3 Wizard's Arcane Recovery stays within 2 slot levels, needs a short rest first, works once,
    and comes back on a long rest.
  - Also: Uncanny Metabolism, Magical Cunning, and no healing during a combat.
  - Refusals: over-use; players cannot adjust or write the log; another player reads nothing; the log is append-only.
- **T97:** its fixture now loads the resource rows, because `db:test` in CI runs without `srd:import`.
- **Mutations** (`MUTATION_ONLY="(P6-2)"`): log readable by everyone, append-only trigger dropped, log writable by
  players. All three are caught.
- **Web:** `FeatureUses.test.tsx` (use, logged use, pool, Arcane Recovery picker with axe, recent uses, DM give back),
  `featureUseText.test.ts`, and `features.test.ts` for the new data calls.

## Deploying

Run `pnpm db:push` (0043) and then **`pnpm srd:import` against the hosted project straight after**. Until
`srd_resources` is loaded, `feature_uses_max` finds no features, and the sheet's feature uses disappear.
