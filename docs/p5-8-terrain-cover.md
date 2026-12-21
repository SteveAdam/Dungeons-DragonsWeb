# P5-8: terrain, obstacles and cover

The DM draws Difficult Terrain and obstacles on a combat map. Everyone who can see the map sees them, drawn on the grid
and listed in words. Movement and cover follow them, and the combat function enforces both.

## The SRD rules used (SRD 5.2.1)

- **Difficult Terrain (p. 14):** "Every foot of movement in Difficult Terrain costs 1 extra foot, even if multiple things in a
  space count as Difficult Terrain." A 5 ft square costs 10 ft. Overlapping features do not stack.
- **Moving through creatures (p. 14):**
  - You can move through the space of an ally, an Incapacitated creature, a Tiny creature, or a creature two sizes
    larger or smaller than you.
  - Another creature's space is Difficult Terrain for you, unless that creature is Tiny or your ally.
  - You can't willingly end a move in an occupied space.
- **Cover (p. 15 and the glossary):** walls, trees, creatures and other obstacles give cover. Only the most protective
  degree applies.
  - Half cover: +2 to AC and to Dexterity saving throws.
  - Three-quarters cover: +5.
  - Total cover: the target can't be targeted directly.

## Data

Migration `0041_battle_features.sql` adds the `battle_features` table.

- **Columns:** `id`, `map_id`, `kind` (`difficult_terrain` | `obstacle`), `points` (a polygon or line in the map image's
  pixels), `cover_level` (obstacles only: `half` | `three_quarters` | `total`), `label`, `created_at`.
- **Checks:**
  - Terrain needs 3 to 200 points; an obstacle needs 2 to 200 (2 points make a line).
  - Every point must lie inside the map.
  - A cover level is required for an obstacle and forbidden for terrain.
- **Row-level security:**
  - The DM can read and write.
  - A member can read the features of maps revealed to them.
- **Realtime:** any change broadcasts `features_updated {mapId}`. Screens refetch the features and the combat.
- **Tests:** `rls.test.sql` block T104 (17 checks).

## Engine (`packages/rules-engine/src/combat/terrain.ts`)

- **`movementCost(from, path, ctx)`:** prices a path step by step.
  - Doubles the cost on Difficult Terrain and in a non-ally's space that you are allowed to pass.
  - Refuses an obstacle, an impassable creature, a step that isn't to a neighbouring square, a square off the map, and
    ending the move in an occupied space.
  - The alternating diagonal rule keeps its count across the path.
- **`reachableCells(origin, remainingFt, ctx)`:** a cheapest-path search over squares (and diagonal parity). It returns
  each reachable square with its cost and path. The screen shades these squares and sends the path.
- **`gridCover(attacker, target, features, others, grid)`:** cover from the obstacles, plus half cover from a creature in
  the way. The most protective degree wins.
- **Decisions:**
  - Every obstacle blocks movement.
  - A forced move (shove, push) is not priced.
  - A defeated creature still fills its square but can be passed (it is Incapacitated).

## Combat function

- **`move`:** prices a voluntary move with `movementCost`. A refused move returns 409 with the reason.
- **Attacks and previews:** use the stronger of the map's cover and any cover the DM set by hand. The tooltip's reasons
  and hit chance include it (for example "half cover (+2 AC)").
- **`save_action`:** adds the cover bonus to Dexterity saves. A target behind total cover is left out.

## Screen

- **The board:**
  - Terrain is hatched with a dashed edge.
  - Obstacles are outlined (a thick stroke for a wall line), with a badge for their cover (½, ¾, full).
- **Movement:** the shaded squares and the confirmed path come from `reachableCells`, so the area shrinks across
  Difficult Terrain and routes around obstacles and enemies.
- **"Terrain and obstacles" panel:** lists every feature in words (kind, label, cover, columns and rows), for screen
  readers and anyone else.
- **DM draw tools** (under the DM controls, only when the combat has a map):
  - Draw difficult terrain, an obstacle shape or a wall line by clicking the map. Points can also be added by column and
    row from the keyboard.
  - Choose the cover, add a label, undo the last point, then Finish or Cancel.
  - Each feature can be edited (label and cover) or deleted.

## Tests

- Engine: `terrain.test.ts` (16 tests).
- Function: 6 new tests in `combat/handler.test.ts`.
- Web:
  - `battleFeatures.test.ts`, `FeatureTools.test.tsx`, `FeatureLayer.test.tsx`.
  - `combatGrid.test.ts` (moveOptions, describeFeature).
  - `CombatPage.test.tsx` (the area shrinks in a bog; the DM draws by clicking the map).
- e2e: `e2e/tests/terrain.spec.ts` covers acceptance 1 and 2.
