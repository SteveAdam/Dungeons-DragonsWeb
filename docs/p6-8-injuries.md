# P6-8: injuries and cures

The DM applies an injury. It has a name, a body part, consequences picked from the engine's list and the cures players may pursue. No published injury table is used.

## Engine (`packages/rules-engine/src/injuries.ts`)

- **Consequences:**
  - `lock_items { tags }`, where the tags are `two_handed`, `shield` or `heavy_armour`;
  - `disadvantage { on, ability?, skill? }`;
  - `speed_penalty { ft }`;
  - `ability_penalty { stat, amount }`;
  - `note { text }`.
- **Cures:** `spell`, `path`, `item` or `custom`, each `visible`, `hint` or `hidden`.
- **Item tags:** `itemTags(definition)` derives them. The SRD says a Two-Handed weapon "requires two hands", so it gets `two_handed`. A Versatile weapon can be used with one hand, so it does not. A shield and heavy armour get their tags from the armour category. Item definitions also accept an optional `tags` field.
- **The sheet:** `computeSheet(..., items, injuries)` handles the rest:
  - A locked weapon becomes an unusable attack, with the injury's name as the lock reason.
  - A locked shield or heavy armour counts as not worn (an app rule), so it adds no armour class and no effects.
  - Speed and ability penalties become permanent effects named after the injury.
  - `lockedItems` lists the carried items that are locked.
- **Roll reasons:** `injuryRollReasons()` gives the disadvantage reasons. The roll and combat Edge Functions add them to `resolveRollMode`, so they show in the odds popup.
- **Matching cures:** `cureMatches(injury, event)` checks a spell cast, a completed path or an item used.

## Database (`0049_injuries.sql`)

- **Who reads what:**
  - Players never select the tables directly.
  - `get_my_injuries` returns visible cures in full, with the path's name, owner and progress for a visible path cure. Hinted cures come back as their hint only. Hidden cures (kept in `injury_secrets`) and the DM's notes are never returned.
  - `get_path_injuries` tells a path's player which injuries the path would mend.
- **DM functions:** `apply_injury`, `cure_injury` (also takes a prompt), `undo_injury` and `dismiss_cure_offer`. `injury_log` is append-only.
- **Cure prompts:** triggers raise them in `injury_cure_offers`.
  - Any cast of a matching spell in the campaign raises one. This is an app rule, because `cast_spell` has no target; the DM confirms.
  - A completed path raises one when an injury's path cure names it (anyone's path), or when the path's `cure_injury` reward names the injury.

## Screens

- **Apply an injury:** opens from the sheet in DM mode, and from the combat DM panel ("Apply injury", or "Apply an injury instead" in the damage dialog). The consequences are previewed in the player's words.
- **Injuries card on the sheet:** shows the consequences, the locked items and the ways to mend the injury. It has a "View path" link for the character's own path. In DM mode it also shows every cure, the prompts and the mend and undo buttons.
- **Pack:** marks locked items "Locked while this lasts".
- **Party tab:** "Injuries to mend" holds the prompts. The DM also gets a toast for each new prompt, and the player gets a toast for each change.
- **Paths:** a path that would mend an injury says so ("Linked: …").
