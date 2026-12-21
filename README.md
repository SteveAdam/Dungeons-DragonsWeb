# DM Manager

A campaign manager for D&D 5e: DMs run campaigns with maps, pins and notes, and players see only what the DM reveals.

## Layout

```
apps/web/                 React + TypeScript + Vite app
  src/components/ui       parchment UI kit (P0-3); every component has a CSS Module and a test
  src/styles/tokens.css   the only file with colour values (pnpm check:tokens)
  src/auth                Supabase sign-in: Discord and email (P0-4)
  src/data                the only code that queries Supabase (enforced by ESLint)
  src/lib/storage         the only code that touches map images (P0-9; enforced by ESLint)
  src/hooks               TanStack Query hooks over src/data
  src/types/database.ts   generated from the schema (pnpm db:types)
packages/rules-engine/    D&D 2024 rules (P1): core odds, bonus dice, effects, item requirements, terrain;
                          armour class, weapon profiles and coins (P2-3); class progression, hit points,
                          background ability scores (P2-4)
packages/srd-data/        SRD 5.2.1 data as zod-checked JSON, made from the SRD text: equipment (P2-3), classes,
                          species and backgrounds to level 3 (P2-4)
supabase/
  migrations/             0000 extensions, 0001 profiles, 0002 core schema and row level security, 0003 regions, 0004 rolls, 0005 characters, 0006 map tools, 0007 entities, 0008 roll security, 0009 SRD equipment, 0010 SRD classes, species, backgrounds, 0011 SRD spells
  tests/database/         pgTAP suite for every policy
scripts/                  mutation check (RLS suite) and token check (CSS)
docs/                     design notes, including the P0-5 schema review
```

## Setup

Needs Node 24, pnpm 12 and Docker Desktop (running, for the local database).

```bash
pnpm install
pnpm db:start                           # local Supabase; prints the API URL and anon key
cp apps/web/.env.example apps/web/.env  # paste the URL and key in
pnpm dev                                # http://localhost:5173
```

## Scripts (run from the repo root)

| Command                                      | What it does                                                       |
| -------------------------------------------- | ------------------------------------------------------------------ |
| `pnpm dev`                                   | Starts the web app                                                 |
| `pnpm lint` / `typecheck` / `test` / `build` | Runs in every package                                              |
| `pnpm format` / `format:check`               | Prettier for the whole repo                                        |
| `pnpm check:tokens`                          | Fails if a CSS file other than `tokens.css` contains a hex colour  |
| `pnpm db:start` / `db:stop`                  | Starts or stops the local Supabase stack                           |
| `pnpm db:reset`                              | Rebuilds the local database from `migrations/` and `seed.sql`      |
| `pnpm db:test`                               | pgTAP row level security suite (253 assertions)                    |
| `pnpm db:test:mutations`                     | Removes each protection in turn; all 37 must be caught             |
| `pnpm db:seed:dev <email>`                   | Gives that local player account Brannoc (P1-7 golden fixture)      |
| `pnpm db:types`                              | Regenerates `apps/web/src/types/database.ts` from the local schema |
| `pnpm db:push`                               | Applies new migrations to the linked hosted project                |
| `pnpm functions:serve`                       | Runs the roll Edge Function on the local stack (needs Docker)      |
| `pnpm test:functions` / `functions:check`    | Deno tests, type check and lint for the Edge Functions             |
| `pnpm engine:sync` / `engine:check`          | Copies the rules engine into the Edge Functions / checks the copy  |
| `pnpm srd:import`                            | Loads the SRD data (equipment, classes, ...) into the local DB     |

## Hosted Supabase projects

We use two hosted projects: **development** (shared testing) and **production** (real players). Both are built only
from `supabase/migrations`. Never change tables in the dashboard: add a migration and push it.

1. **Create each project.** In the Supabase dashboard choose New project, name it `dm-manager-dev` or `dm-manager-prod`,
   pick a region near your players, and save the database password in your password manager.
2. **Find the URL and key.** Project Settings → API (or Connect): copy the Project URL and the anon key (newer projects
   call it the publishable key). Put them in `apps/web/.env` for local use, and in your hosting provider's environment
   settings for deployed builds. Never commit them.
3. **Link and push.** The CLI links one project at a time. The project ref is the part of the URL before
   `.supabase.co`.

   ```bash
   pnpm exec supabase login
   pnpm exec supabase link --project-ref <dev-project-ref>   # asks for that project's database password
   pnpm db:push                                             # applies any migrations the project does not have yet
   ```

   To work on production, run `supabase link` again with the production ref, push, then link back to development.
   Always push to development first.

4. **Set the auth URLs.** Authentication → URL Configuration: set the Site URL to the deployed app, and add
   `http://localhost:5173/**` to the redirect URLs on the development project.

Dashboard-only steps (cannot be done from the repo): creating the projects, saving their database passwords, the auth
URL settings above, the Discord provider below, and the email confirmation choice (Authentication → Sign In /
Providers → Email).

## Discord sign-in

We ask Discord for the `identify` scope (name, avatar) and `guilds` (server list), and never for message access.
Supabase also always adds `email`, which it needs to create the account.

1. Go to https://discord.com/developers/applications, choose New Application, and name it "DnD Manager".
2. Open OAuth2. Under Redirects add the Supabase auth callback URL:
   - hosted: `https://<project-ref>.supabase.co/auth/v1/callback` (one per hosted project)
   - local: `http://127.0.0.1:54321/auth/v1/callback`
3. Copy the Client ID, then reset and copy the Client Secret.
4. **Hosted:** Supabase dashboard → Authentication → Sign In / Providers → Discord: switch it on and paste the client
   ID and secret.
5. **Local:** copy `supabase/.env.example` to `supabase/.env`, fill in both values, set `enabled = true` under
   `[auth.external.discord]` in `supabase/config.toml`, then run `pnpm db:stop` and `pnpm db:start`.

## Theme

Parchment and ink on a dark desk. All colours are CSS variables in `apps/web/src/styles/tokens.css`. Fonts are
self-hosted through `@fontsource`, all OFL, one per role: UnifrakturCook (blackletter) for the app's name, Grenze for D&D
headings, Uncial Antiqua for links, tabs, buttons, tags, dates and labels, and IM Fell English for body text.
The D&D logo itself is a Wizards of the Coast trademark and is not used. In development, `/theme` shows
every component and both display settings ("Reduce texture" and "Plain font"). Both settings are also in the header's
Display menu, are saved in localStorage and are applied as `data-` attributes on `<html>`.

**Layout kit** (`components/ui/Layout`): pages sit on a 12-column grid (`PageGrid`, `Cell span`), 6 columns from 700
to 1099px and one column on phones, at most `--page-max` wide. The parts: `SectionTitle` (blackletter over a double
rule), `Band` (a red line of news across the grid), `StepCard` (a numbered, dashed-rule link card) and `Dice` (corner
decoration). The campaign hub is the first page on it: the chronicle spread and the DM controls beside the DM desk,
the band, then the tabs; the Maps tab is a gallery of tilted pictures. The character sheet is a book spread: who the
character is on the left page (name, facts, experience, ability scores, saves, effects, equipment), what they can do on
the right (armour, initiative, speed, proficiency, hit points, skills in two columns, attacks), with a shaded spine;
the pages stack below 1100px, and the DM's clock and long rest sit in a desk row above. The map view has a red band
across the top (the breadcrumb through the layers, Up one level, the DM switch), a tool rail on the left (DM tools,
then measuring, layers and pin search), and the map table with its pin or region ledger on the right; below 1100px the
rail becomes a row above the table, and on phones the ledger is a bottom sheet. One rule: ink text only sits on paper, so
anything on the brick desk is its own parchment surface (as the game clock now is) or gold and paper-coloured text.

Contrast (WCAG 2.1; body text needs 4.5:1):

| Pair                    | Ratio | Result                                      |
| ----------------------- | ----- | ------------------------------------------- |
| ink on paper            | 11.68 | pass                                        |
| ink-faded on paper      | 4.91  | pass                                        |
| paper on wax-red        | 6.22  | pass                                        |
| verdigris on paper      | 4.56  | pass after darkening `#3E6B5E` to `#3D6A5D` |
| ink-faded on paper-aged | 4.12  | fails: never used for text                  |
| gold-dark on paper      | 3.63  | borders only (non-text needs 3:1)           |

## Map images (P0-9)

Map images live in the private `maps` bucket at `<campaign id>/<file>`. Only `apps/web/src/lib/storage` reads or
writes them: use `mapImageStore` (`upload`, `getUrl`, `remove`). ESLint fails if any other file uses
`supabase.storage` or imports `@supabase/storage-js`, so moving images to another object store (for example
Cloudflare R2) means writing one new `MapImageStore` implementation.

- Uploads accept PNG, JPG, WebP and SVG up to 25 MB, and the dimensions are read in the browser.
- For raster images wider than 4000 px, `downscaleOffer` returns the message and target size to show the user;
  `downscaleImage` does the shrinking. SVGs are never offered a downscale, since they are drawn at any size.
- Signed URLs last one hour and are reused until five minutes before they expire.
- DMs can read every file in their campaign's folder. Players can read an image only when they can read the map
  that uses it.
- `createFakeMapImageStore()` is an in-memory version for tests.

## Map view (P0-8)

`/campaigns/<id>/maps/<map id>`: a Leaflet map (`react-leaflet`, CRS.Simple) with the image from a signed URL.

- Pins are stored in image pixels with y from the top. `src/lib/mapCoordinates.ts` is the only place that converts
  to Leaflet coordinates.
- Pins are wax seals with an icon per type (location, character, faction, lore). Hidden pins are dashed and faded,
  and only reach the browser in DM mode. Markers can be focused with Tab and opened with Enter or Space.
- DMs upload maps on the hub's Maps tab, add pins ("Add pin", then click the map; new pins start hidden), and edit
  them in the side panel (a bottom sheet on phones). DM notes are read and written only through `pin_secrets`, and
  only in DM mode.
- With DM mode off, a DM's requests are the same as a player's: no hidden map, no hidden pin, no DM notes.
- The map fills its frame edge to edge: the frame spans the full width, and the image covers it (anything
  taller than the screen is a pan away; panning stops at the map's edges). It refills when the panel opens or the
  window resizes, unless you have zoomed or dragged the map yourself. Zooming out stops at the whole map.
- **Layered maps (P3-1).** A detail map hangs beneath a location pin or a region, never both. In DM mode the
  panel offers "Link detail map": pick an existing map of the campaign or upload a new one; "Unlink" makes it a
  top-level map again. Linked pins and regions carry a layers badge; their panel shows "Enter ‹map›", and a
  double-click enters directly. The breadcrumb links every map above (campaign › Sword Coast › Mourning Wood ›
  Hermit's hut), from `map_ancestors` in the database; "Up one level" (or Alt+Up) goes to the parent, and DM mode
  carries over. A map can never end up beneath itself (a trigger refuses it). Hiding a pin or region hides
  everything beneath it at any depth, images included (row level security), and a player's breadcrumb never
  names a hidden map. Deleting the parent keeps the detail map as a top-level map, hidden if its parent was;
  moving a map players could not see keeps it hidden.
- **Moving pins.** In DM mode, drag a pin, or type its X and Y in the panel. The move shows at once and is
  rolled back if saving fails.
- **Regions (terrain and weather).** "Add region", then click the centre and the edge: a circle with its own
  terrain (17 kinds, each with a hand-drawn fill from `index.html`) and its own weather today, so the desert can bake
  while the boreal forest gets snow. Drag the weather token in the middle to move it, and the gold handle on the
  edge to resize it. The panel shows the travel distance per day and the weather's game effects (from
  `packages/rules-engine/src/environment.ts`, paraphrasing the SRD 5.2), and "Roll weather" picks weather the terrain
  usually sees. New regions start hidden; players see revealed regions on maps they can see (table `regions`,
  `0003_regions.sql`, tests T18). Everyone can hide the layer with "Show regions and weather". Circles are the first
  shape; `shape` leaves room for the polygons of MAP-4.

Licences: `react-leaflet` uses the Hippocratic License 2.1 (an ethical-use licence, not OSI open source); Leaflet is
BSD-2-Clause; icons are lucide (ISC).

- **Map tools.** The DM sets each map's scale (its width in miles or feet), which way is north and an optional
  grid in Map settings (`0006_map_tools.sql`). Anyone can measure a route: the distance, and for maps in miles the
  travel time at a Slow, Normal or Fast pace, where each zone the route crosses caps the pace at its SRD terrain's
  maximum (forest Normal, swamp and mountain Slow; open sea is left to the vessel). Layers switch pins, zones, grid
  and the compass rose on and off, with a legend of the terrains and weather on show; Find a pin jumps to a pin.

## Dice and the roll log (P1-5)

Every d20 is rolled on the server by `roll_d20` (`0004_rolls.sql`), with pgcrypto's `gen_random_bytes` and rejection
sampling, never `random()`. Since P2-2 the bonus is worked out on the server too (see below); the target comes from
the roller and is stored with the roll. The log is append-only: there are no write policies, and a trigger refuses any update, delete
or truncate, even by the database owner (deleting a whole campaign still removes its rolls). Hidden rolls are for
the DM only, each person can roll at most 30 times a minute (the API answers 429), and new rolls arrive live
through Supabase realtime. The client side is `apps/web/src/data/rolls.ts` (`previewRoll`, `rollForCharacter`,
`listRecentRolls`, `subscribeToRolls`).

## Server-computed roll bonus (P2-2)

A player can no longer roll with a bonus of their own choosing. Every roll goes through the Edge Function
`supabase/functions/roll` (`0008_roll_security.sql` closes the rest):

- `preview` and `roll` take `{ campaignId, characterId, kind, key, target }`. The function checks the caller's token,
  loads the character, its effects, its conditions and exhaustion, and the campaign's game clock, and computes the
  bonus, its breakdown, the roll mode and the odds with `computeSheet`. A `bonus` or `advantage` in the request is
  never read. Only a DM may set the mode (or make a hidden roll). The owner or a DM may roll; anyone else gets 403.
- `roll_d20` is executable by the service role only; the function calls it naming the roller (`p_actor`), and it
  refuses a bonus that does not add up to its breakdown, which is stored with the roll (`rolls.bonus_breakdown`).
- Only a DM (or a server function) changes a character's sheet, conditions or exhaustion, and players no longer insert
  characters directly (the creation wizard, P2-9, gets its own function). Otherwise a player could set Strength 30
  and the server would honestly compute +10.
- `campaigns.game_seconds` is the game clock effects are measured against, on the server and on the sheet (the clock
  UI is P2-8). It starts at 0; Phase 1 effects timed in real time were converted to it.
- The odds popup shows the server's preview, so what the player sees is what the server rolls with.
- **One engine, two runtimes.** Deno needs `.ts` on relative imports and deploys only what is inside
  `supabase/functions`, so `scripts/sync-engine.mjs` copies `packages/rules-engine/src` (tests left out) into
  `supabase/functions/_shared/rules-engine`, adding the extensions. Run `pnpm engine:sync` after changing the engine;
  CI fails (`pnpm engine:check`) if the copy is stale. Deno itself is a pinned dev dependency (`deno` on npm).
- Locally: `pnpm db:start`, then `pnpm functions:serve` (the app calls `/functions/v1/roll`). Tests:
  `pnpm test:functions`. Deploy to the hosted project: `pnpm exec supabase functions deploy roll` (after
  `pnpm db:push`).

## Odds popup (P1-6)

`apps/web/src/components/odds/OddsPopup.tsx` shows the chance to succeed for a check, save or attack: the reasons for
advantage and disadvantage (cancelled ones struck through), bonus dice such as Bless, the critical hit chance for
attacks, and the server roll with the kept die highlighted. Every number comes from the rules engine. It is a card next
to the button on wide screens and a bottom sheet under 600 px; Escape closes it and focus returns where it was. The
server rolls only the d20, so with bonus dice the result may say "roll Bless and add it". In development, `/dev/odds`
tries it with a pretend roll in memory (real rolls come only from a character's sheet since P2-2).

## Characters and the Sheet tab (P1-7)

`/campaigns/<id>/characters/<character id>` (or the hub's Characters tab) shows the read-only Sheet tab. Every
number comes from `computeSheet` in the rules engine; a test (`apps/web/src/noRulesMaths.test.ts`) fails if a component
or page computes a modifier, proficiency bonus or odds itself. Tapping a save, skill or attack opens the odds popup
with the DC or armour class typed above the lists ("Ask your DM"; empty means DC 15 or AC 13), shows the server's
preview, and rolls through the roll function for that character.

- Players read only their own characters and effects; the DM reads all. Only the DM changes the sheet and XP (P2-2),
  so level-ups are the DM's call. Effects are applied by the DM, and `effect_secrets` (hidden details)
  never reach players.
- The sheet is stored as JSON and validated with zod in `apps/web/src/data/characterSchema.ts` (the rules engine stays
  free of dependencies).
- Effects are timed on the campaign's game clock (`game_seconds`, P2-2), which stands still until the DM moves it.
- Development: `pnpm db:seed:dev <player email>` gives a local player Brannoc; a DM in DM mode can switch the Potion of
  Hill Giant Strength on from the sheet to watch Strength become 21 and the greatsword unlock.

## The Codex: entities, folders and relationships (P2-1)

The hub's Codex tab (`/campaigns/<id>/entities`) is the registry of every named thing: NPCs, locations, items,
factions, lore, player characters, the party and sessions (`0007_entities.sql`).

- The DM files entities in folders (any mix of types, nested freely) by dragging them, or with the keyboard-friendly
  "Move to…" lists. Deleting a folder moves its contents up one level; no entity is deleted with it.
- Names are unique in a campaign, ignoring case, so a wiki link such as `[[Port Vellum]]` always means one entity.
- A relationship has a label for each side ("owns" / "is owned by") and reads correctly from both ends. The same
  relationship cannot be stored twice, even the other way round; two entities can have several different ones.
- New entities start hidden. Players see a flat, searchable list of revealed entities, and a relationship only when
  it is not hidden and both ends are revealed. Every write goes through DM-only database functions.
- A manual two-account test is in `docs/p2-1-manual-test.md`.

## SRD equipment: weapons, armour and coins (P2-3)

Only SRD 5.2.1 content (CC-BY-4.0) is bundled, and none of it is typed in from memory:

- `packages/srd-data/source` holds the SRD's own table text (the Weapons, Armor and Coin Values tables and the
  attribution statement), copied from the official PDF. `src/convert.ts` turns it into `data/*.json`;
  `pnpm -C packages/srd-data build` (part of `pnpm build`) fails if a record is invalid under the zod schemas in
  `src/schemas.ts` or differs from what the source text gives. Every record has `id`, `name` and
  `source: 'srd-5.2'`; the Properties and Armor Class columns are kept as printed, for checking by eye.
- `0009_srd_equipment.sql` adds `srd_weapons` and `srd_armor`: readable by any signed-in user, writable by no one
  but the service role. `pnpm srd:import` loads them (local stack by default; for a hosted project set
  `SRD_IMPORT_URL` and `SRD_IMPORT_SERVICE_KEY`). Running it again updates the rows in place.
- The rules engine adds `armorClass` (light armour adds Dexterity, medium up to +2, heavy none, a shield +2 with
  training; a Strength score below the armour's costs 10 feet of speed through the P1-3 requirement rules; stealth
  disadvantage as a note), `weaponProfile` (Finesse takes the better of Strength and Dexterity, other ranged weapons
  Dexterity, other melee weapons Strength even when thrown; versatile two-handed damage, reach, range, mastery, and
  disadvantage for a Heavy weapon below 13) and coins (`totalInCopper`, `canAfford`, `makeChange`, `pay`,
  `formatPurse`; electrum is in the SRD, so it is in, but change is given without it unless asked).
- `/dev/srd` (development only) lists every record in the SRD's own layout with its source tag.
- The attribution statement is in `ATTRIBUTION.md` and in the footer of every page (`App.test.tsx` checks each route).

## SRD classes, species and backgrounds, levels 1 to 3 (P2-4)

Classes were added one at a time, each checked against the SRD before the next. All twelve are done: **Barbarian**, **Bard**, **Cleric**, **Druid**, **Fighter**, **Monk**, **Paladin**, **Ranger**, **Rogue**, **Sorcerer**, **Warlock**, **Wizard**. The nine species and the four backgrounds are done too, which completes P2-4.

- Each class's SRD pages are kept in `packages/srd-data/source/classes` twice: `<id>.flow.txt` (`pdftotext`, which
  keeps paragraphs whole) for the Core Traits table and the feature text, and `<id>.raw.txt` (`pdftotext -raw`, one
  row per line) for the class table. `src/convertClass.ts` turns them into `data/classes.json`: hit die, primary
  abilities, saves, skill choices, weapon and armour training, starting equipment, the level 1 to 3 rows of the class
  table with their extra columns, every feature's text in the SRD's words, and the subclass to level 3. The build
  fails if a feature in the table has no text, or a described feature is missing from the table.
- Species come from `source/species.*.txt` (`src/convertSpecies.ts`): creature type, size and speed, and every trait
  in the SRD's words, with the Draconic Ancestors, Elven Lineages and Fiendish Legacies tables read as rows.
  `src/speciesSources.ts` names each species' traits (so trait lines are not confused with option lines such as
  "Forest Gnome.") and decides their mechanics.
- Backgrounds come from the Background Descriptions (`src/convertBackgrounds.ts`): the three abilities, the Origin
  feat with its text from "Feats", two skills, the tool, and the equipment choice. `applyBackground` in the engine
  takes a background record as it is.
- `src/classSources.ts` says which pages hold a class, names its table's extra columns, and decides for every level
  1 to 3 feature whether it has game mechanics (it can also name the tables inside a feature, such as Life
  Domain Spells or Wild Shape's Beast Shapes, which are then read as rows from the raw text and removed from the
  feature's text) and the sidebar boxes that land inside a feature's text, which are moved to the class's
  `sidebars`) the app does not run yet (`mechanics: 'later'`). Those are listed in
  `docs/features-pending.md`, generated with the data.
- `0010_srd_characters.sql` adds `srd_species`, `srd_classes` and `srd_backgrounds` (read-only, like 0009);
  `pnpm srd:import` loads them.
- The engine adds `classProgression(class, level, subclass?)`, `hitPointsAtLevel1` (die maximum plus Constitution),
  `hitPointsGain` (half the die plus 1, or a roll, plus Constitution; at least 1) and `applyBackground` (+2 and +1,
  or +1 to all three of the background's abilities; none above 20).
- `/dev/classes` (development only) reads the imported classes, species and backgrounds from the database, a tab
  for each class and one each for species and backgrounds.

## Spells and spellcasting (P2-5)

Spells were imported in batches by level, each checked against the SRD before the next. All are in: the 27 cantrips,
the 57 level 1, 57 level 2 and 42 level 3 spells, and Greater Restoration and Regenerate for the library mockups (185
in all; Cure Wounds, Lesser Restoration and Revivify came with their levels).

- `packages/srd-data/source/spells.*.txt` is the whole Spell Descriptions chapter; `src/convertSpells.ts` reads all
  339 spells (level, school, class list, casting time, range, components with any cost and whether it is consumed,
  duration, Concentration, Ritual, the text and the higher-level or Cantrip Upgrade text), and
  `src/spellSources.ts` says which batches ship. Mechanics (a spell attack, one saving throw, one kind of damage or
  healing, how they grow with slot level or character level) are recorded only where the text states them plainly;
  otherwise the spell is text only. Raw text prints a few things away from their spell: stat blocks (Otherworldly
  Steed and others) are attached to the spell that says it uses them, and a line printed at the top of an earlier
  page goes back to the spell whose text stops mid-sentence.
- `0011_srd_spells.sql` adds `srd_spells`, read-only like the other SRD tables; `pnpm srd:import` loads it.
- The rules engine adds `spellSaveDc` and `spellAttackBonus`, `slotsFor` (from the class table, Pact Magic
  included), `castSpell` (needs a free slot of the spell's level or higher; upcast dice), `cantripDamageDice`
  (levels 5, 11 and 17), Concentration (`startConcentration`, `loseConcentration`, `concentrationSaveDc`: 10 or
  half the damage, at most 30, as the SRD says), `preparedLimit` and `canPrepare`, `castAsRitual` (Ritual tag
  only; 10 minutes longer; no slot) and `spellbookCopy` (2 hours and 50 GP per level; 1 hour and 10 GP to copy your
  own).
- `/dev/classes` has a Spells tab listing the imported spells by level, with the mechanics read from each.

## The Party, XP and coins (P2-6)

Levels are automatic: a character's level is `levelFromXp(xp)`. `characters.level_applied` is the level the sheet
has been built to; when XP has gone past it, level-ups are pending. The sheet's numbers (and the roll function's
bonuses) stay at the applied level, and the Sheet tab shows a _Level up available_ badge (the level-up flow is
P2-10).

- `0012_party_ledger.sql` adds `parties` (every campaign gets one official Party, an entity of type `party`, made
  with the campaign), `party_members` (new characters join the official Party unless
  `campaigns.settings.autoJoinParty` is false), `wallets` (copper, silver, gold and platinum; never negative) and
  `ledger`, which is append-only for every role. The ledger is written by triggers on `characters.xp` and on
  wallets, so every change is in it, whichever way it was made, and the totals always equal its sum.
- DM-only functions: `award_xp` (to the Party it is shared evenly among the members, and a note row records the
  remainder, which nobody gets), `award_coins`, `split_party_gold` (coin by coin; what does not divide stays in the
  pool) and `withdraw_from_party`. Players call `deposit_to_party` from their own character's wallet.
- Players read their own wallets, the party pool and the ledger rows about their characters and the Party; DMs
  read everything. Nobody writes wallets, the ledger or XP directly except the DM (XP set directly is recorded as
  _XP set directly_).
- Existing data is carried over: each campaign gets its Party, each character a wallet, a place in the Party, an
  applied level matching its XP, and an opening _XP before the ledger_ entry.
- The hub's **Party** tab: the DM sees members with level and XP progress, the pool and every purse, the award
  forms, the split button and the ledger with filters; a player sees their own characters and purses, the pool
  (read-only) and a deposit form. `pnpm db:seed:dev <email> <name>` seeds a second, level 1 character for testing.
- Manual test with two players: [docs/p2-6-manual-test.md](docs/p2-6-manual-test.md).

## Items, the pack and transfers (P2-7)

- `0013_items.sql` adds `items` (each an entity of type `item`, so the Codex lists it with folders and
  relationships), `item_secrets` (DM only: notes and a hidden effect, which is a note until the DM writes it into
  the item's rules) and `item_transfers` (offers and the history, with names kept as they were).
- A trigger keeps the rules: attuned only when the item needs attunement, at most three attuned items, one body
  armour and one shield equipped per character, only weapons, armour, shields and magic items equipped. Owners
  change only inside the functions, so every move is recorded; a moved item is no longer worn.
- Functions: `create_item` (DM: an SRD clone or from scratch, placed with a character, the Party or the world),
  `offer_transfer` / `accept_transfer` / `decline_transfer` / `cancel_transfer` (ownership moves only on accept;
  bound items cannot be offered; giving part of a stack splits it, the new stack named "Arrows (2)" because entity
  names are unique), `force_move_item` (DM, at once), `equip_item`, `unequip_item`, `attune_item`,
  `unattune_item`, and `party_roster` (the Party's ability scores and effects, for the Give dialog's "who can use
  it").
- Players read their characters' items and the Party's; transfers are read by the two sides and the DM.
- The rules engine's `computeSheet` takes the character's items: the equipped armour and shield make the armour
  class, the equipped weapons the attacks (with requirement locks), and items that are working (equipped, and
  attuned when they need it) add their effects as permanent effects named after the item. `carriedWeight` is for
  display. The roll function loads the items too, so server bonuses match the sheet. A sheet may record
  `weaponProficiencies`; without it (Phase 1 sheets), item weapons count as proficient.
- Existing characters' Phase 1 armour, shield and weapons become equipped items, matched to the SRD records by name.
- The character's **Pack** tab (`/campaigns/<id>/characters/<id>/pack`): carried items with locks, equip and attune
  switches, the Give dialog, the inbox of offers, the party inventory and the transfer history; in DM mode, creating
  items and editing their rules, secrets and owner. `pnpm db:seed:dev` gives new characters Brannoc's gear.
- Manual test with two players: [docs/p2-7-manual-test.md](docs/p2-7-manual-test.md).

## The game clock and the DM effects tool (P2-8)

- `0014_clock_effects.sql`: the DM moves `campaigns.game_seconds` only with `advance_clock(campaign, seconds,
reason)`, which writes to `game_clock_events` (append-only for every role). A direct change to the clock is
  refused, so the log is complete. `campaigns` is in the realtime publication, so open screens hear the new time.
  (The local stack runs without the realtime container, so locally only the DM's own screen updates at once;
  others catch up on their next fetch.)
- `apply_effect` puts an effect on a character in one step: "for N seconds" is counted from the clock as the server
  sees it, and a hidden detail goes to `effect_secrets`, which only DMs read. Ending an effect early deletes it.
- The DM's **Game clock** (hub and character page, DM mode) shows "Day N, hh:mm" (day = game_seconds / 86400 + 1;
  the calendar is Phase 3) with +10 minutes, +1 hour, +8 hours, +1 day, and a custom amount with a reason.
- The Sheet tab's **Apply an effect** form (DM mode) takes name, source, stat, add / set / set at least, value,
  duration (minutes or hours from now, rounds, until a short or long rest, permanent), concentration and the hidden
  detail, with presets for the Potion of Hill Giant Strength and "+2 armour class for 10 minutes". It replaces the
  development-only potion switch. Effects show as chips with the time left; when the clock passes an effect's end
  it disappears, worked out from `game_seconds` by the rules engine, not by a timer. Rounds-based effects wait for
  combat (a later phase); advancing the clock does not count them down.

## Character creation wizard (P2-9)

- **Rules in one place.** `packages/rules-engine/src/creation.ts` holds the level 1 creation rules from the SRD's
  "Character Creation": the standard array, point buy (27 points, scores 8 to 15, costs 0 to 9), rolling (4d6 drop
  the lowest, six times), background increases (+2/+1 or +1 to each of its three abilities, none above 20), skills
  from the class list (not the background's), equipment options A/B/C read from the SRD text, cantrips and level 1
  spells within the class table's counts (a Wizard's spellbook of six, prepared from it), and alignment. The wizard
  checks each step with it, and the server checks everything again. It is plain TypeScript, not a zod schema, so
  the engine stays free of dependencies (the earlier decision); `readCreationChoices` does the shape check a schema
  would. The real-data tests are in `packages/srd-data/src/creation.test.ts`.
- **The Edge Function `create-character`** (`supabase/functions/create-character`) reads the payload's shape, checks
  every choice against the SRD rows in the database, checks rolled scores against the player's own unused ability
  roll, builds the sheet and starting kit itself (hit points: the Hit Point Die's maximum plus the Constitution
  modifier), works it out with `computeSheet`, and calls `create_character_from_wizard`. Any numbers the client
  sends are ignored. Deploy it with the roll function (`supabase functions deploy create-character`).
- `0015_character_creation.sql`: `roll_ability_scores` (server dice, logged in the roll log as `ability_roll`, rate
  limited; refused while an earlier ability roll in the campaign is unused, so a refresh cannot re-roll), the
  generic `roll_die` and `roll_pool(count, sides)`, `character_drafts` (one per player per campaign, owner only),
  and `create_character_from_wizard` (service role only): the character at level 1, its `player` entity, starting
  items (equipped armour, shield and the weapons the class is trained with), starting gold in the ledger, the
  ability roll marked used and the draft cleared, in one transaction; 0012's triggers add the wallet and the Party
  place.
- **The wizard** (`/campaigns/<id>/characters/new`, linked from the Characters tab): name and species, class,
  background, ability scores, skills, equipment, spells, details, review. One step per screen with a progress
  ribbon; you cannot move on with choices that break the rules; the draft is saved at every step and right after a
  roll. The review shows the sheet `computeSheet` makes of what the server will build.
- Species traits with their own choices (Human Skillful, Elf lineages, Dragonborn ancestry and so on) are recorded
  as text only for now, as listed in `docs/features-pending.md`; the size choice is kept.

## Levelling up (P2-10)

- **Rules in one place.** `packages/rules-engine/src/levelup.ts`: `levelUpPlan` (what the next level brings: the
  class features, a subclass choice where the class table has a "… Subclass" feature, an Ability Score Improvement
  where it has one, new cantrips and prepared spells from the table's columns, a Wizard's two spellbook spells, and
  the spell slots), `levelUpProblems` (no pending level, choices for the wrong level, a missing subclass, a roll
  outside the die, a score above 20, feats while the campaign does not allow them, spells off the list or above the
  slot levels) and `applyLevelUp`. Hit points: the average (half the die plus 1) or the server's roll, plus the
  Constitution modifier, at least 1; a higher Constitution modifier raises the earlier levels too. Real-data tests
  for a Fighter, a Wizard and a Cleric from 1 to 3 are in `packages/srd-data/src/levelup.test.ts`.
- **Content stops at level 3** (the SRD class data in the app covers levels 1 to 3): for level 4 and up the flow
  says "Content for this level is not available yet" and offers no way to apply it.
- **The Edge Function `apply-level-up`** checks that a level is pending and the choices are for it, uses its own
  record of the Hit Point Die roll (once a level is rolled for, that roll is the gain), builds the new sheet and
  works it out with `computeSheet`, then calls `apply_level_up_from_function`. Deploy it with the other functions
  (`supabase functions deploy apply-level-up`).
- `0016_level_up.sql`: `roll_hit_die` (the owner's or the DM's server roll of the Hit Point Die, logged as `hit_die`,
  once per character and level), `level_up_events` (the audit log, append-only for every role, read by the owner
  and the DM) and `apply_level_up_from_function` (service role only), which writes the sheet, `level_applied` and
  the audit row together and refuses a level that has been applied meanwhile. `campaigns.settings.optionalFeats`
  is the optional feat rule (off unless set); the DM switches it in the hub. The SRD feat list comes later.
- **The flow** (`/campaigns/<id>/characters/<id>/level-up`, from the sheet's _Level up_ link): hit points, new
  features and subclass, ability scores, spells, review and apply. Several pending levels are applied one at a time,
  in order. Maximum hit points and the proficiency bonus change only when a level is applied.
- The web app's sheet schema now keeps the creation and level-up fields (spells, subclass, weapon training, size,
  origin feat, tool, details); before this, reading a sheet dropped them, so the sheet page treated every weapon as
  proficient.

## Spells, details and the simple long rest (P2-11)

- **Spells tab** (casters only; a Fighter has none). The header's spellcasting ability, save DC and spell attack
  come from `computeSheet` (new `spellcasting` on the computed sheet; casters record `spellcastingAbility`, set at
  creation and filled in for existing characters by 0017). Slots are dots (filled = spent) from the class table and
  the stored spell state. Cantrips and prepared spells are listed by level with their casting time, range,
  duration, save DC, damage or healing (upcast and cantrip scaling from the engine). **Cast** spends the chosen slot
  (an upcast chooser appears when a higher slot is free), **As a ritual** spends none, and spell attacks open the
  odds popup: the roll function now takes `spell:<name>` attack keys and uses the spell attack bonus. A
  concentration banner shows the spell, **Break concentration**, and the save DC for a given amount of damage.
  Preparing: toggles within the class limit (a Wizard's from the spellbook), with a message at the limit.
- **Details tab**: age, height, weight, eyes, skin, hair, appearance, backstory, allies and organisations,
  treasure, personality traits, ideals, bonds, flaws, alignment, languages and a symbol from built-in icons; each
  field has a limit, text stays plain text, and changes save themselves a moment after typing stops.
- **Simple long rest** (DM mode: on the character page for one character, on the Party tab for the whole Party), a
  stand-in until Phase 6. It follows SRD 5.2.1's Long Rest: all hit points and **all** spent Hit Point Dice back
  (the ticket said half; that was the 2014 rule, and 5.2.1 says "all spent Hit Point Dice"), Exhaustion down by 1,
  every spell slot back, concentration ends, and effects lasting until a rest end. The engine's `longRest` is the
  reference for it.
- `0017_spells_details_rest.sql`: `character_spell_state` (spent slots, concentration, whether the prepared list
  may change; no direct writes), `spell_casts` and `rest_events` (append-only logs), `character_details` (owner and
  DM write; limits checked by `details_ok`; seeded from the creation wizard's sheet), and the functions
  `cast_spell`, `break_concentration`, `set_prepared_spells`, `simple_long_rest`, `simple_long_rest_party`. The
  campaign setting `prepareAfterRestOnly` (on unless set false; the DM switches it in the hub) lets prepared spells
  change only between a long rest and the next spell cast with a slot. The character guard now lets these functions
  write a player's sheet (the `app.sheet_write` flag) while direct writes stay the DM's.
- The web app's sheet schema has a compile-time check that it lists every field of the stored sheet; zod drops
  unlisted fields, which is how P2-9's fields and then `spellcastingAbility` went missing on reading.

## Region content, spawn pins and random encounters (P3-2)

- **In this region** (region panel, DM mode only): tabs Creatures, Folk, Finds (with interactables) and Shops. Each
  entry shows its discovery state (HIDDEN, HINTED, NOTICED, FOUND), its discovery DC and skill, and its spawn rule
  in plain words ("35% chance, at night, 1 to 3", from `spawnRuleSummary` in the rules engine).
- An entry has a name, an optional NPC or item from the registry, a monster reference (free text until the
  monster library), a description, the hint players get before they find it, a spawn rule, shop stock in copper
  pieces, and DM notes kept in their own table (`region_content_secrets`).
- **Roll random encounter** (Creatures tab) runs `roll_random_encounter` on the server. Creature entries whose
  time of day matches the game-clock hour (`(game_seconds / 3600) mod 24` against the campaign's daylight hours,
  6 to 18 unless changed under the button) turn up: `always` and `time` entries every time, `chance` entries
  on a d100 at or below the chance. The dice are pgcrypto bytes with rejection sampling, never `random()`. Each
  roll goes into the append-only `encounter_rolls` log, and the panel offers the log line to copy.
- **Spawn pins** ("Add spawn pin" in the DM tools): dashed markers for creatures, finds, interactables and
  traps, which can be dragged and linked to a region entry. They are drawn and requested only in DM mode.
- Everything above is DM only in row level security (pgTAP T70 to T73). Players get masked rows in P3-3.

## Party groups, discovery and the Here tab (P3-3)

- **Party groups** (hub › Party, DM mode): location groups, not the official Party. Create groups, drag characters
  into them (or use each card's menu), pick a map and region and **Move group here**. A character is in at most one
  group per campaign. Each group lists what it has discovered.
- **Moving a group** goes through the roll Edge Function (`move-group`), which works out each member's passive
  scores (10 + the skill bonus, from the sheet on the server) and calls `move_group`. Entering a region reveals its
  noticed and found entries, and every hidden or hinted entry whose DC is at or below the group's best passive in
  that entry's skill.
- **The Here tab** (character page; a ribbon on the right edge, a bottom sheet on phones) lists, from `get_here`,
  what the character's group knows: discovered entries with their public fields and actions (Talk, Act and Buy are
  placeholders, Examine shows the description) and hints as kind plus hint text. Hidden entries, DM notes, DCs,
  spawn rules and other groups' data never leave the database; players cannot read `region_content`,
  `content_discoveries` or the secrets.
- **Search** opens the odds popup with the odds hidden ("The DM has not shown the difficulty"). The roll function
  (`search`) rolls one d20 with the character's Perception bonus, logged like any roll, and compares it plus the
  character's bonus in each entry's own skill with that entry's DC. Only what was found comes back. One search per
  character per region every 10 minutes (`campaigns.settings.searchCooldownMinutes`).
- **Notices**: each discovery writes a line to `discovery_notices` (readable only by the group's members), sent over
  realtime as a notice ("You notice Mossy shrine") and a refresh of the Here list.
- pgTAP T74 to T78; manual script in `docs/p3-3-manual-test.md`.

## SRD monsters (P3-4)

- `0021_srd_monsters.sql` adds `srd_monsters`, read-only like the other SRD tables; `pnpm srd:import` loads all 330
  stat blocks from SRD 5.2.1 (pages 258 to 364). All 339 spells ship now too.
- `pnpm -C packages/srd-data convert` rebuilds `data/monsters.json` from the text extracts in `source/`, and writes
  the Challenge Rating benchmarks to `generated/crBenchmarks.json`. `pnpm -C packages/srd-data build` fails if either
  has been edited by hand.
- `damagePerRound` and the XP and dice functions live in the rules engine (`monsters.ts`).
- `/dev/monsters` (development only) shows each stat block as imported, to compare it with the SRD.
- The tests pin what the SRD prints against its own rules: Archmage's XP 8,000 (its table says 8,400), and the
  initiative scores of Gray Ooze and Invisible Stalker. The converter corrects three typing slips, each noted there
  (Young White Dragon's Int save, Adult White Dragon's Con, Gold Dragon Wyrmling's XP).

## The library (P3-5)

- `/campaigns/:campaignId/library`, DMs in DM mode only (others go back to the hub); the hub shows it as a ribbon.
- Shelves: Spells, Monsters, Weapons, and Items (armour for now). Filters are in `pages/library/libraryFilters.ts`;
  source Campaign stays empty until custom content (P3-6).
- A spell's tier of play is `spellTier` in the rules engine: the tier of the lowest level at which any of its classes
  first gains a slot of its level, from `firstSlotAt` in the class data. A class with a table but no slot of that level
  is passed over (a Warlock's 6th-level spells come from Mystic Arcanum). A missing table shows "tier unknown" and
  is listed in a console warning.
- Place in a region opens the region entry form with the monster filled in, as `srd:<id>` in its monster reference.
- `0022_move_group_order.sql` makes a group's move list its finds in the DM's order; it was unordered before.

## Custom content (P3-6)

- `0023_custom_content.sql` adds `custom_content`, DMs only. Deleting goes through `delete_custom_content`, which refuses
  an entry still used by a region (`region_content.monster_ref`) or an item (`items.srd_ref`), both as `custom:<id>`.
- The rules are in the engine (`customContent.ts`): the effect vocabulary, `validateCustomDefinition`,
  `diffDefinitions`, `balanceReport`, `customToItem`. An effect outside the vocabulary saves, labelled text only. A wrong
  or unknown field is an error, so core rules such as what a weapon category means cannot be changed.
- The balance guide only ever warns. It compares with SRD data in the app: `generated/crBenchmarks.json` for monsters,
  the SRD spells of the same level, and the SRD weapons of the same category.
- In the library, Clone and modify opens the form for that kind, described as data in
  `pages/library/editor/customForms.ts`. Monster attack numbers feed the balance guide, but do not rewrite the action
  text.

## Calendar (P3-7)

- Everything dated stores an absolute day: `floor(game_seconds / 86400) + 1`. A calendar only says how a day is written
  (`calendar.ts` in the rules engine). Without one, days show as "Day N".
- `0024_calendar.sql` adds `calendars` (members read, DMs write), `world_events` (hidden ones are DM only),
  `pages.ingame_day`, and `set_game_date`. The old `pages.ingame_date` text is read-only.
- `set_game_date` has no 365-day limit, unlike `advance_clock`. Moving the clock back needs `p_confirm_rewind`, and is
  written to `game_clock_events` as a rewind.
- The hub's Calendar tab holds the month, the timeline, and for DMs the date controls, world events and calendar
  settings. The Notes tab is a plain list of notes and session logs, enough to date them.

## Weather (P3-8)

- A zone's weather is worked out, not stored (`weather.ts` in the rules engine): the same zone on the same day always
  gives the same result. Each zone has a moisture level that drifts between random values four days apart, and the day's
  condition is where that level falls on a ladder from driest to wettest, so clouds build into rain over several days.
  The climate tables (`weatherData.ts`, original to this app) stay the long-run odds.
- `0025_weather.sql` adds `weather_zones` and `weather_days`. A row in `weather_days` is a DM's override or the history
  of what players were shown, and wins over the generated weather. Players read only what is on maps they can see.
- A map with no zones takes the weather of the place above it (`weatherForMap`).
- The `roll` Edge Function's `weather-here` action finds where a group is, on the server, and writes the history. Deploy
  it after changing this: `pnpm exec supabase functions deploy roll`.
- This layer is separate from the manual weather on a region, which still shows on that region.

## Table mode and group tokens (P4-2)

On a map, the DM switches between **Prep** (the editing tools) and **Table** (running the game). The choice is remembered per campaign in the browser. Table mode shows each party group as a shield token with its member count, the split-party tracker (hit points, where each group is, jump to its map, spotlight) and a strip of group cards under the map. A pin or region with a map beneath it shows "N inside". Players see only their own group's token unless the DM turns on **Players see where other groups are** (`campaigns.settings.shareGroupPositions`).

## Fog of war (P4-3)

> **Fog is cosmetic.** It hides parts of the map on screen, but a determined player could still open the map image itself (the browser has to download it to draw the map). Do not treat fog as a way to keep secrets: keep real secrets off the map, or on a map the players cannot see at all.

- Fog is off on a map until the DM turns it on (Map settings, or **Fog of war** in the map tools). Then players start with the whole map hidden.
- The DM paints with a reveal brush and a hide brush (R and H; [ and ] change the size, which is in map pixels so it scales with zoom), reveals or hides everything, and undoes the last 20 strokes (Ctrl+Z), which draws the opposite stroke.
- **Shared** fog is one fog for the whole party; **per group** gives each party group its own fog. Switching keeps the other mode's strokes.
- Strokes are saved in `fog_strokes` in drawing order. "Reveal all" and "Hide all" write one marker row instead of deleting history. Players see a stroke grow while the DM draws it, then the saved stroke replaces it.
- A fog with more than 2,000 strokes offers **Simplify fog**: the fog is rendered at one-pixel detail and rebuilt as "hide everything" followed by a few long reveal strokes that sweep each revealed area row by row (see `simplifyFog` in `apps/web/src/lib/fog.ts`). The revealed area stays the same within one pixel, which the tests check.
- Screen readers are told how much is revealed ("Fog: about 35 percent revealed"). The fog never covers pins or takes keyboard focus.

## Pings and handouts (P4-4)

**Pings** are live events only; nothing is stored.

- Anyone at the table can ping a spot on the map they are viewing: pick **Ping** and click, or press and hold still anywhere on the map. Everyone viewing that map sees a ripple in the sender's colour with their name for three seconds. Nobody on another map or screen sees it.
- One ping every two seconds per person. The sender's app holds back faster pings, and every receiver drops a person's pings that arrive faster than that.
- Colours come from a palette of eight (`--ping-1` to `--ping-8` in `tokens.css`), given out in the order people joined the campaign. A receiver works out the sender's name and colour from the member list. It never trusts what the payload claims.
- **Player pings** is a rule in the campaign settings (on by default; the DM can always ping). In the map's **Pings** menu the DM can mute one player for the session: 12 hours, or until unmuted (`ping_mutes`). The database refuses a muted player's pings, and pings while player pings are off (`can_ping`, checked in `send_realtime_event`).
- Screen readers hear "Ana pinged near Port Vellum" through a polite live region. The nearest pin on screen is named if one is within a tenth of the map's longer side. With reduced motion the ripple stands still, and the same words are written over the map.

**Handouts** are images or texts the DM shows to players.

- The DM's library is the **Handouts** tab of the campaign hub, in DM mode. A handout is either an image (PNG, JPG or WebP, at most 10 MB, with an optional caption) or a text of up to 8,000 characters.
- **Show to…** offers everyone, one party group, or chosen players. `show_handout` writes one share row per player and tells each of them on their own channel. Showing a handout again marks it new again, and the DM can take it back from one player.
- The player gets a parchment note wherever they are in the campaign. It arrives live, and the player's screen also checks on load and every 20 seconds, so a handout shown while they were away, or whose live event was lost, still appears. "Later" is remembered in that browser until the handout is shown again.
- **Read it** opens the handout, with zoom for images. **Later** keeps it in **Handouts** on their own character's Pack tab, marked new until opened.
- Text is plain text with its line breaks kept. It is never rendered as HTML.
- A player reads a handout only while a share row for them exists, and its image the same way. Images live in the private `handouts` bucket, which itself refuses other file types and files over 10 MB. `src/lib/storage/handoutImages.ts` is the only code that touches it.
- The DM's list shows who has each handout and whether they opened it. It is not live: it updates when the list is next read.

## Private messages, whispers and the pause button (P4-5)

**Messages** run only between the DM and one player. Each player has one thread with the DM, and nothing goes player to player.

- Players have **Message the DM** in the header, with a dot when something is unread. The DM's **Messages** opens an inbox: every player, their last message and how many are unread. Opening a thread marks it read.
- A message is plain text of up to 2,000 characters, shown with its line breaks and never as HTML. Ctrl+Enter sends.
- Messages are never edited or deleted (triggers refuse both, even to the database owner). Each person can send at most 20 a minute.
- A **whisper** is a DM's message set apart in italic, with a dashed rule, and labelled "A whisper:". The DM can also keep it in the player's **private notes** (`player_notes`). They show on that player's Notes tab, and only that player ever reads them, not even the DM who saved them.
- Each new message is announced on the player's own channel and the DMs' channel. The announcement carries no text: the thread is read again. A toast says something arrived unless that thread is already open.

**Pause and X-card**

- Every player has **Pause** and **Anonymous X-card** in the header. One press asks for a pause, with no confirmation step. Each person can ask at most once every five minutes.
- The DM sees "Pause requested by Ana", or "Pause requested: an anonymous X-card", with a **Resume** button. Everyone else sees "The table is paused". A pause blocks nothing: it is a signal and a banner.
- An anonymous request is stored with no user. Its live event has no sender (the nil id), and only the DMs' channel ever carries a name, and only for an open request. The five-minute rate table (`safety_rate`) has no read access for anyone, the DM included.

## The NPC dialogue tool (P4-6)

In DM mode, an NPC in the Codex has **Talk as <name>**, which opens the dialogue tool at `/campaigns/:id/dialogue/:npcId`. The DM's working page is on the left, and on the right is what the players see.

**The DM's page**

- **Who is listening:** one or more party groups.
- **Prepared lines:** each has a tag, an optional condition and response options. A line is marked **eligible** when its condition suits the first listening group. The conditions are someone carries an item, the group is in a region, someone has reached a level, or a character is in the group; `evaluateCondition` in `packages/rules-engine` checks them against what the database holds.
- **Say something new:** the line can also be kept among the NPC's saved lines. "Save what is said to the session log" decides whether it is logged.
- **Offer a check:** a skill or ability, a check or a save, the DC, normal, advantage or disadvantage (with the reason), whether players see the DC and their odds, and who rolls: everyone listening, or chosen characters.
- **Open checks** list each character's result as it lands, or "waiting", and can be closed. **Their answers** shows what players chose to say.

**What players get**

- When the DM speaks to their group, a speech scroll appears: the NPC, its disposition, the line (plain text) and the options.
- A "say" option tells the DM what they chose.
- A check option, or a check offered on its own, opens the odds popup with the server's own preview for that request. With the odds hidden, the percentage and the DC are not shown, but the bonus is.
- Each NPC's page in the Codex lists what it said to their group.

**What the database keeps** (migration 0032)

- **Prepared lines and NPC profiles are the DM's alone.** A line the DM never says is never written anywhere a player can reach.
- **The log can't be changed or deleted.** A player reads only the lines their group heard.
- **Players never read check requests directly.** `my_check_requests` gives them their own, without a DC the DM hid. The options stored in the log and sent live leave out a hidden DC too.
- **The roll function answers a check from the stored request.** Given a `requestId`, it takes the skill, DC, mode and reason from the request and ignores anything the client sends for them. It allows one answer per character (`roll_for_request`, service role only).
- **`say_line` and `offer_check` tell exactly the targeted players,** each on their own channel. A player's choice reaches the DMs as a `dialogue_choice` event.

## Notes, wiki links and session logs (P4-7)

The **Notes** tab is an open book with three ribbons: **Pages** (notes, quests, handouts), **Sessions** (the session logs, newest first) and **Timeline** (world events and dated sessions in in-game order; shown only when the campaign has a calendar). The open page is in the address (`/campaigns/:id/notes?page=…`), so links and backlinks land on it.

**Writing (DM)**

- **The editor** is a plain text area with a live preview. Supported markup: `#` headings, `**bold**`, `*italic*`, `-` and `1.` lists, `>` quotes, `---` rules, `[text](https://…)` links and `[[wiki links]]`.
- **Typing `[[`** opens a list of what a link can find: pages, entities and pins. Arrow keys move through it; Enter or Tab completes the link.
- **Autosave:** changes save 1.5 seconds after the last keystroke. A save only goes through if nobody saved the page since it was opened (`updated_at` is compared). Otherwise saving stops, and the DM chooses **Load their version** or **Keep mine over it**.
- **The DM-only box** at the foot of a page, and **the seal** (Players may read / DM only).
- **Session logs** have a number, the real date played, the in-game date (the calendar's picker, or a day number) and who was there.
- **Add to session log** on a dialogue line (the dialogue tool) or an XP entry (the party ledger) appends a quoted block to the newest session log.
- **Entities have pages too:** in the Codex, **Write about <name>** gives an NPC, location, item, faction or lore entry its own description and DM-only box.

**Links**

- **`[[Name]]` or `[[Name|shown text]]`** finds a page title, else an entity name, ignoring case and surrounding spaces. Failing both, it finds a pin with that title, as long as no other pin shares it. A pin link opens its map with the pin selected (`?pin=`), and an entity link opens the Codex at it (`?entity=`).
- **Page titles and entity names are unique together within a campaign,** so a name finds one thing. A clash is refused with a message naming what has the name.
- **A link that finds nothing** is red and dotted for the DM. For a player it is plain text, so a link to something hidden looks the same as one to nothing.
- **Each page shows "Linked from"** (its backlinks), and a session log shows its **Linked entities**.

**Safety**

- **The renderer builds React elements and never sets HTML,** so a `<script>` or `<img onerror=…>` typed into a note shows as text.
- **Only `http` and `https` addresses become links.** There are no images.

**What the database keeps** (migration 0033)

- **DM-only text sits in its own tables:** `page_secrets` and `entity_page_secrets`. Players cannot read those tables, rather than the text being a hidden field of a row they can read.
- **Entity descriptions** are in `entity_pages`. Players read them for visible entities only.
- **Links are parsed by the database when a body is saved,** into `content_links`. Each link keeps the name it was written with, so creating or renaming a page, entity or pin re-resolves the links that name it.
- **A member reads a link only when they can read both its ends.** Backlinks from a hidden page never reach players.
- **`link_targets(campaign)`** lists the names the caller can link to. Players get only what they can read.
- **`append_to_session(page, text)`** adds a quoted block to a session log in one step, DM only.
- **Existing data is kept:** old page kinds (npc, location, item) became notes, and any page whose title clashed got a number added, e.g. "Port Vellum (2)".

## The relationship web (P4-8)

`/campaigns/:id/graph` (the hub's **Web** tab links there) draws the codex as a web, using [Cytoscape](https://js.cytoscape.org) 3.34.4 with the [fcose](https://github.com/iVis-at-Bilkent/cytoscape.js-fcose) layout (`cytoscape-fcose` 2.2.0, types from `@types/cytoscape-fcose` 2.2.5; Cytoscape ships its own types). The graph code loads only when the web is opened.

**What it shows**

- **Each type has its own shape** (an NPC a circle, a location a rounded square, a faction a hexagon, and so on). Colour only adds to the shape, and a legend lists them.
- **A relationship reads both ways along its edge** ("owns / is owned by"), and its arrow points the way the first label reads.
- **Players see visible entities only,** and only relationships that are not hidden and join two visible entities. Row level security decides this, so a player's data holds no hidden name. The DM sees everything, with hidden things dashed.

**Using it**

- **Filters:** by type, by folder (the DM), by tag, by a name search, and "neighbours of the selected" to one or two steps. Tags are set in the Codex.
- **The side panel:** the entity's summary and **Open page**, and its relationships read from its own side. The DM can also tie a new thread (both labels, hidden or not), cut one, and reveal.
- **Reveal:** revealing a hidden entity or relationship (`reveal_in_web`) shows it to players and announces it on the campaign channel, so connected players see it fade in (no animation with reduced motion).
- **Positions:** a node the DM drags stays where it was dropped, pinned, and everyone's first layout uses the pinned positions; fcose lays out the rest. **Pin every node where it is** pins the whole web, which then opens without any layout.
- **Table view:** every relationship as a table (from, relationship, to), keyboard navigable, under the same filters. The canvas has a text description.

**Performance** (500 nodes and 1,000 edges)

Measured at `/dev/web` (a development-only bench page) on this 8-core, 8 GB laptop, with Docker running and under 1 GB free, in the development build:

- **The first layout** (fcose): 3 to 7 s on its own, measured headless in Node.
- **Opening a web that is all pinned:** about 0.5 s of work, with no layout.
- **A filter change:** 20 to 120 ms. Hidden nodes keep their places and come back to them, so filtering never reshuffles the web.
- **Panning and zooming:** a median frame of 16.7 ms (60 fps), 95th percentile 17 to 33 ms. Edges and labels are skipped while the view moves, and labels too small to read are not drawn.

A campaign-sized web (around 60 nodes) lays out in 30 to 150 ms.

**What the database keeps** (migration 0034): `entities.tags`; `graph_positions` (DM writes; players read the positions of visible entities only); `reveal_in_web(kind, id)`, DM only.

## Music, scenes and task sounds (P4-9)

The player in the bottom-left corner sits in the app shell, so it carries on while screens change. It adds nothing to the database.

**The music stays on the DM's device**

- **Files are read from disk and played in the browser.** Nothing uploads them and players never receive them: players hear music through Discord or the DM's screen share. The DM is responsible for having the right to use the tracks (the sound settings say so).
- **Adding music:** pick a folder, and each folder inside it with audio files becomes a playlist. Browsers with the File System Access API (Chrome, Edge) remember the folder, and may ask for permission again after a reload. Other browsers use a file input, so the folder has to be picked again after a reload.
- **What is kept:** names, durations, scenes and folder handles in this browser's IndexedDB; volumes and switches in local storage, separately for each person.
- **Share now playing** puts the track's title (nothing else) in the DM's presence entry, so it also reaches people who join later and goes away when the DM leaves.

**Playing**

- **Two decks cross into each other** with equal-power curves (`lib/audio/crossfade.ts`), over 0 to 12 seconds and never more than half of a track. Each deck runs through a music or ambience volume, then the master volume.
- **Scenes** are starred playlists. One can be linked to a map or a region; when a group enters that place in table mode, a toast offers **Play scene**. It never plays by itself.

**Task sounds** (dice, critical hit, reveal, turn start, level up, pause, handout, message)

- All eight are made from tones and noise in `lib/audio/taskSounds.ts`; there are no recordings.
- They are on for a DM and off for a player until they choose. Each can be switched off, and the volume and mute cover them all.
- A roll sounds for the person who rolled. **Turn start** stays silent until turns exist (Phase 5).

## Campaign settings and members (P4-10)

`/campaigns/:id/settings` is the DM's page (**Campaign settings** on the campaign page, in DM mode): Members, Rules, Discord, Export and Danger zone. Migration `0036_campaign_settings.sql`.

**Members**

- **Spectator** is a third role. A spectator reads what a player reads and writes nothing: every non-DM write policy and function asks `can_play`, the Edge Functions refuse them, and the app switches the controls off. That includes the pause button.
- **Removing a member** ends their access at once. Their characters stay with no owner, and the DM can give each one to another player. The app also leaves the campaign on the removed person's screen, through the live event `access`, which only the database sends.
- **Invite link:** `/campaigns?join=CODE` fills in the code; joining still takes a press. A new code ends the old code and link.
- **Last seen** is written when someone opens the campaign and every five minutes while it stays open. "Here now" comes from presence.

**Rules**

- `lib/campaignSettings.ts` is the typed list of settings with defaults. The database checks the same keys and values (`campaign_setting_ok`), and a test compares the two lists. A stored value that is not valid reads as its default.
- Every change goes to `settings_log` (who, key, old, new), which is append-only and read by DMs.
- **Milestone levelling, flanking and encumbrance** are stored but nothing uses them yet. The page says so beside each one.

**Danger zone** (owner only)

- **Transfer** makes another member the owner and a DM. The old owner stays a DM.
- **Delete** asks for the campaign's name. Nobody can read the campaign from then on, and for 24 hours any of its DMs can restore it from the campaign list. An expired campaign is deleted for good the next time a DM's campaign list is read, so there is no scheduled job. Its map and handout image files stay in storage, where nobody can reach them.

## Tablet and phone layouts (P4-11)

Breakpoints live in `apps/web/src/styles/breakpoints.ts` and nowhere else. CSS asks for them by name, `@media (--phone)`; components ask with `useMedia('phone')`. `pnpm check:tokens` fails on a width typed into a media query.

**The DM's live table** (map page, Table)

- 768 px and wider, held sideways: party groups, map and tools (Dialogue, Combat, Notes) side by side. Upright, the groups and tools go under the map; below 768 px everything is one column.
- The action bar along the bottom has Reveal, Roll for party, Award XP, Inspiration, Start combat, Undo and Pause table. Combat and undo wait for later work: they can be focused and say why.
- Inspiration is set by `set_inspiration` (migration `0037_live_session_actions.sql`, DM only), and the player is told with a toast. The same migration lets a DM pause as often as they like.

**The player's phone** (under 600 px, for a player with a character)

- Bottom navigation: Here, Sheet, Pack, Notes. Here is the map with the Here sheet over it; pressing it again folds the sheet. The dice popup fills the screen.
- The header is one row of icons. The clock, display settings, campaigns and signing out are in its menu.

**Both**

- A press on a campaign in the list opens the tab you left. A plain address opens what it says.
- "Keep screen on" uses the Screen Wake Lock while a campaign is live. It is hidden where the browser cannot do it.
- The app can be installed (`apps/web/public/manifest.webmanifest`, placeholder icons). There is no service worker, so nothing private is stored for offline use.
- `--bottom-bar` and `--here-sheet` (`tokens.css`) are the heights of what is fixed to the bottom. Anything else placed there must be offset by them.

## Presence, batching and the connection budget (P4-12)

**Presence.** The list of people (the avatars in the header) is by party group, with a legend. "In scene" sets itself: the player's group has the spotlight, or is on another map than every DM who has a map open. The DM's map travels in presence only when players may see it.

**Batching.** `realtime.sendBatched(target, type, key, payload)` sends at most one message in 100 ms about each key, and always the last (`lib/realtime/batch.ts`). Fog strokes and group tokens use it; use it for anything that changes many times a second. Hit points have no live event yet, so nothing sends them. Presence is held to four updates in 32 seconds: Supabase allows five in 30, and the sixth drops the person's presence for good.

**Connection budget.** Every open tab is one connection. A DM sees "7 of 25" in the list of people, a toast at four fifths of the budget and a banner when it is reached. Nobody is turned away. The budget is a campaign setting (5 to 200, default 25; migration `0038_connection_budget.sql`).

**Diagnostics** (development builds only): connection, channels and messages a second, in the header or the phone menu.

**Load simulation.** `pnpm load:sim [clients]` joins 25 clients to one campaign on the local stack, with accounts called `load-sim-<n>@example.test` that it deletes afterwards. It prints p50, p95 and max for pings, reveals and dialogue lines, and fails when an event is lost or a reveal's p95 is not under a second. On GitHub it is the manual workflow "Load simulation". The default pace is 60 messages a second, because the Free plan allows 100 for the whole project and one ping to a table of 25 counts for every person who gets it.

## Feature uses and the simple short rest

Level 1 to 3 class features with limited uses are tracked on the sheet's **Feature uses** box: Rage, Bardic
Inspiration, Channel Divinity (Cleric and Paladin), Wild Shape, Second Wind, Action Surge, Monk's Focus, Uncanny
Metabolism, Lay On Hands, Paladin's Smite, Favored Enemy, Innate Sorcery, Font of Magic, Magical Cunning and Arcane
Recovery. What each feature does is still the SRD text; only its uses are counted.

- **Counts** come from the SRD 5.2.1 class tables and feature texts: `limitedFeatures` in the rules engine for the
  sheet, and `feature_uses_max` in the database (migration 0035) for the server. A test in `packages/srd-data` checks
  the engine against the class tables.
- **Spending** (`use_feature`): the owner or the DM, one use at a time, or several points from a pool (Lay On Hands,
  Focus Points, Sorcery Points). In DM mode the box also gives a use back, to undo a mistake.
- **Simple short rest** (DM mode, beside the long rest, for one character or the whole Party): one use back for Rage,
  Second Wind, Channel Divinity and Wild Shape; all of Action Surge and Focus Points; a Warlock's Pact Magic slots; and
  effects lasting until a short rest end. Spending Hit Point Dice comes with the full rest rules.
- **Simple long rest** now also gives back every feature use.

## End-to-end tests (P2-12, P3-9)

`e2e/` is a Playwright test of the whole of Phase 2 with three browser contexts, a DM and two players, against
the local stack. It runs as one test with named steps:

1. the DM creates a campaign and both players join with the invite code;
2. player A makes a level 1 Fighter and player B a level 1 Wizard through the creation wizard;
3. the DM awards XP to the Party and both characters show "Level up available";
4. both players complete both level-ups (hit points 31 and 20, the Wizard's slots 4 and 2);
5. the Greatsword of the Drowned is locked, unlocked by the Potion of Hill Giant Strength, and locked again
   61 minutes later on the game clock;
6. a scroll offered by A moves to B only when B accepts;
7. an Athletics roll through the odds popup stores the server's bonus, and a forged bonus is ignored;
8. direct API calls with each player's token cannot read the other's character, wallet or ledger, item or
   effect secrets, or hidden entities, and cannot change XP, the applied level, wallets or rolls;
9. the DM links entities and files one in a folder; players see only visible entities and links.

Run it with the local stack up, the SRD imported (the test imports it) and the Edge Functions served:

```bash
pnpm db:start
```

```bash
pnpm functions:serve
```

```bash
pnpm test:e2e
```

The first run needs the browser: `pnpm -C e2e exec playwright install chromium`. Each run makes fresh accounts
(`e2e-…@example.test`) in the local database, starts its own dev server on port 5174 pointed at the local stack,
and refuses to run against anything that is not local. It takes about three minutes. Weakening a policy fails
step 8 (shown with item secrets made readable to members: "A reads item secrets"). `pnpm format` touches every
file, and `functions:serve` restarts when files change, so wait for it to come back before running the test.
`e2e/tests/phase3.spec.ts` (P3-9) adds layered maps, region content, the library, groups, discovery, the calendar and weather, and takes under two minutes. A policy weakened on a table it checks fails its step 8. Fixed content goes in through the API as the DM; the search outcome is made certain by a very high Wisdom effect, so the game has no test switch in it. CI runs both in the `e2e` job on a fresh stack and keeps the report and trace when it fails.

`e2e/tests/phase4.spec.ts` (P4-13) is one evening of Phase 4: two groups and the "1 inside" badge, per-group fog, an NPC line and a check with hidden odds (the roll's bonus is the server's), a handout for one player, a ping, an anonymous X-card, a shared session log with a DM box and a script tag, a revealed relationship, and music across five screens. Step 10 adds six simulated players (`scripts/load-sim-client.mjs`, the same clients as `pnpm load:sim`) who ping twice a second, and times 15 reveals and 15 NPC lines from the DM's click to player A's screen; p95 must be under a second. The numbers are printed and saved to `e2e/latency/phase4-latency.json`, which CI keeps as the `phase4-latency` artifact on every run. Step 11 uses the players' own tokens: they cannot join `dm:` or each other's `user:` channels, nor read the other group's fog or dialogue, another's handout or messages, or a page's DM box; each check is soft, so one leak does not hide another. Loosening those six rules at once fails all eleven checks. It takes about three minutes; the limit is ten. The local Realtime server restarts itself about every ten minutes ("rebalancing" in its log), and an event sent in that moment is lost, so a single failed live step there is worth one rerun.

## Rules content licence

This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC,
available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0
International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

The conditions in `packages/rules-engine/src/conditions.ts` follow the SRD 5.2.1 Rules Glossary; their
descriptions are our own wording.
