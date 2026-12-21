# P5-4: combat database and Edge Function

What the combat tables, the `combat` Edge Function and the masked views decide, where the ticket left room, and how to
test them by hand.

## Who reads what

- `combats`, `combatants`, `combatant_secrets`, `combat_log` and `combat_actions` are read directly by the campaign's
  DMs only. Players and spectators have no policy on any of them.
- Players read through `get_combat_view(combat_id)`. A spectator calls it too and sees what a player who owns no
  character in the fight would see.
  - Combatants that are hidden or removed are left out, and so is the current turn when it is theirs
    (`currentCombatantId` is null).
  - Characters show hit points, maximum and temporary hit points, and death saves to the whole party. The owner alone
    also sees armour class, speed, concentration and resources.
  - Monsters show a `healthBand` only (the engine's bands; `health_band()` in SQL matches it). Never hit points, armour
    class, stat blocks or notes.
  - With `showMonsterOdds` on, a player learns their chance to hit through `preview_attack`, never the armour class.
    Off, the preview says only that the odds are hidden.
  - The log shows `public` entries, the last 200.
- `get_combat_dm(combat_id)` returns everything to a DM, the last 500 log entries and whether undo is possible.

## Writing

- Only the Edge Function writes, through `combat_commit`, which only the service role may call. One call is one
  transaction. It:
  - checks the idempotency key (a stored key returns `duplicate`) and the version (`conflict`)
  - applies the combat patch and counts the version up by one
  - upserts and deletes combatants (only within that combat) and secrets
  - appends log entries with the next `seq`
  - stores the action with the snapshot to undo it
  - mirrors character combatants to their sheets while the combat is `active`: `sheet.hp.current`, `sheet.hp.temp`,
    `sheet.deathSaves` and `conditions` (only the 14 conditions the characters table allows)
  - broadcasts `combat_updated` with `{ combatId, version }` on `campaign:<id>`, never anything else. The web app's
    event list has the event and refuses one carrying any other field.
- `combat_log` is append-only. A trigger refuses updates and deletes, even from the table owner, unless its combat is
  gone (so a campaign can still be purged), and `truncate` is refused too.
- The function answers 409 with the current version when the request's version is stale. A repeated key gets the
  first answer with `replayed: true` and nothing rolls again.

## Extra columns the ticket did not name

- `combats.turn_order uuid[]`: the order fixed when the combat starts, so `turn_index` points at a combatant.
- `combats.marks jsonb`: the mastery marks of P5-3 (Sap, Slow, Vex) and when each runs out.
- `combatants.init_bonus` and `combatants.dex_score`: for initiative ties without reloading the sheet.

## Rolls

- Every d20 goes through `roll_d20`, so it is in the roll feed and counts toward the limit of 30 rolls a minute.
  - Monster rolls are made hidden by the DM and are not linked to a character.
  - Attack rolls send no target number, so a monster's armour class never reaches the feed.
- A roll stays in the feed even if its commit then loses to a newer version (409). Rolls are never taken back.
- A d20 for a monster forced by a player (Topple's saving throw, for one) is rolled by the function without the feed.
- The client sends intent only: attacker, target, weapon or spell, destination. A `bonus`, `dc`, `mode` or `damage` in
  the request is ignored. The tests send `bonus: 40` and check that it changed nothing.

## Rules decisions

- Hide (DC 15 Dexterity (Stealth), rolled on the server) is stored as `resources.hiding`, not as the Invisible
  condition. It ends when the hidden creature attacks.
- Concentration starts with `take_action` `other` and a `concentrationSpell`. When concentration ends, the spell's
  effects are not removed for you: the DM does that.
- A character's reach is 5 feet. There is no cover unless the DM sends it. A creature off the map counts as 5 feet away.
- A monster's attack drops extra damage that its text makes conditional ("... damage if ..."). The DM adds it with
  `apply_damage` when the condition holds.
- `undo_last` (DM only) undoes the last action only: it restores the snapshot taken before, deletes the combatants that
  action added, and writes a compensating log entry. An undo cannot be undone. The rolls stay in the feed.

## Tests

- `supabase/functions/combat/handler.test.ts`: 31 tests. Every action covers success, wrong actor, out of turn,
  economy refused, stale version (409), a repeated key, and a client-sent bonus being ignored. It also has the undo tests
  and the scripted combat.
- `supabase/tests/database/rls.test.sql` T102 (33 checks):
  - players cannot read the five tables directly
  - `get_combat_view` is scanned for planted strings and numbers: a hidden combatant, stat block text, notes,
    DM-only log entries, the monster's hit points (4321 of 8765) and its armour class (29), with the odds setting on
    and off
  - the log cannot be changed or deleted, not even by its owner
  - `combat_commit` is service-only and checks the version and the key
  - the character's sheet follows the combat
- `scripts/mutation-check.mjs` has four P5-4 mutations. Each one weakens a safeguard and T102 catches it:
  - a player read policy on `combatants`
  - the DM-only log policy opened to members
  - the append-only trigger dropped
  - `combat_commit` granted to `authenticated`

  Run them with `MUTATION_ONLY="(P5-4)" pnpm db:test:mutations`. Each change is rolled back, so nothing needs to be
  restored.

- `scripts/combat-smoke.mjs`: acceptance 1, a scripted combat through the function only (below).

## Manual test script

Local stack only. Nothing here touches the hosted project.

1. Start the stack and serve the functions (the second command keeps running in its own terminal):

   ```powershell
   pnpm db:start
   ```

   ```powershell
   pnpm functions:serve
   ```

2. If 0039 is not applied yet:

   ```powershell
   pnpm exec supabase migration up --local
   ```

3. Run the scripted combat:

   ```powershell
   node scripts/combat-smoke.mjs
   ```

   It makes three throwaway accounts with random passwords that are never printed, a campaign, and Brannoc and Sera
   with their gear. Then it:
   - creates a combat, adds both characters, a Goblin Warrior and a Bandit, rolls initiative and starts
   - checks a stale version gets 409 and a repeated key damages only once
   - plays three rounds of attacks (sending `bonus: 40` and `damage: 99`, which are ignored)
   - undoes the first hit and checks the hit points come back
   - checks after every turn that the players' view shows monsters as health bands with no stat blocks
   - checks Brannoc's sheet follows his hit points, that a player cannot end the combat and that the DM can
   - deletes everything it made, and ends with `All checks passed`

4. Watch the broadcast. Sign in to the app as a DM, open a campaign you run, and in the browser console call the
   function with the session's access token (from `localStorage`, the `sb-127-auth-token` key):
   - `fetch('http://127.0.0.1:54321/functions/v1/combat', …)` with
     `{ action: 'create_combat', campaignId, combatId: crypto.randomUUID(), version: 0, idempotencyKey: crypto.randomUUID(), name: 'Test' }`.
   - In the Network tab's websocket frames, a `combat_updated` event arrives with only `combatId` and `version`.

5. Check the masking as a player. In the app's SQL editor (Studio, `http://127.0.0.1:54323`), run
   `select get_combat_view('<combat id>')` as the player:

   ```sql
   set local role authenticated;
   select set_config('request.jwt.claim.sub', '<player user id>', true);
   select get_combat_view('<combat id>');
   ```

   The monsters have `healthBand` and no `hp` or `ac`. Hidden combatants are missing.

6. Run the leak tests and their mutations:

   ```powershell
   pnpm db:test
   ```

   ```powershell
   $env:MUTATION_ONLY = "(P5-4)"; pnpm db:test:mutations; Remove-Item Env:MUTATION_ONLY
   ```

   All four mutations should be `CAUGHT`. Do not run the app or `db:test` while the mutations run.

7. Stop `pnpm functions:serve` with Ctrl+C.
