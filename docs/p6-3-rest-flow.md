# P6-3: The rest flow

Players ask for a rest, the DM approves it, and resting moves the game clock (1 hour for a short rest, 8 for a long
one). This replaces P2-11's "Simple long rest" button.

## How a rest goes

| Step                         | Who                                          | Action (rest Edge Function) | Status afterwards                           |
| ---------------------------- | -------------------------------------------- | --------------------------- | ------------------------------------------- |
| Ask                          | a player (their group), or the DM            | `request_rest`              | `pending`                                   |
| Cancel                       | whoever asked, or the DM                     | `cancel_request`            | `cancelled`                                 |
| Decline                      | DM                                           | `decline_rest`              | `declined`                                  |
| Approve                      | DM (`moveClock`, `minutes`)                  | `approve_rest`              | short: `awaiting_choices`; long: `approved` |
| Start a rest with no request | DM                                           | `approve_rest` + `startNow` | as above                                    |
| Choose Hit Point Dice        | each player for their character (short rest) | `submit_hit_dice_choices`   | the last choice ends the rest               |
| End                          | DM, or a resting player once `due_at` passed | `complete_rest`             | `completed`                                 |
| Interrupt                    | DM (hours rested, optional encounter roll)   | `interrupt_rest`            | `interrupted`                               |

- **Who rests (app rule).** A party group rests together. A character who is in no group rests alone, so a campaign
  without groups can still rest. The members are fixed when the rest starts.
- **Short rests without approval.** With the campaign setting `playersMayShortRestFreely` on (default off), a player's
  short rest starts at once. If another group has the spotlight or a combat is under way, it waits for the DM.
- **Ending by itself.** A short rest ends once everyone at 1 or more Hit Points has chosen, or when its time is up
  (default 10 minutes, an app default). A long rest ends when the DM ends it, or after the minutes the DM set. The
  DM's screen and the resting players' screens end it when the time passes. The server allows a player to end it only
  then, and ends it only once.

## Rules (SRD 5.2.1, through the rules engine)

- The **short rest** uses `shortRest`. Each Hit Point Die heals its roll plus the Constitution modifier, at least 1.
  The server rolls the dice. Pact Magic slots, short-rest feature uses and effects that last until a short rest come
  back.
- The **long rest** uses `longRest`. It gives back all hit points and all Hit Point Dice, removes Temporary Hit
  Points, lowers Exhaustion by 1, gives back every slot and feature use, ends Concentration, and ends rest-length
  effects. It also lets the character change prepared spells until they next save their list (`prepare_open`).
- **Long rest spacing.** Another long rest needs 16 hours after the last one finished. That is the SRD's rule and your
  P6-1 decision, so the ticket's "24 hours" is not used. The refusal names the character and the time left, for
  example "Bo: After a Long Rest, you must wait at least 16 hours … (6 h 0 min left)." The last long rest is read from
  `rest_log`.
- **At least 1 Hit Point.** A character below 1 Hit Point rests with the group but gains nothing, and the log says
  why.
- **Interruptions** use `isRestInterrupted`.
  - An interrupted short rest gives nothing.
  - An interrupted long rest of at least 1 hour gives a short rest's benefits. No Hit Point Dice are spent, because
    there was no time to choose them (app rule).
  - The clock moves by the hours rested.
- **The preview.** `hitDiceHealing` (new in the engine) shows the dice dialog's average, lowest and highest healing.

## Guards

- **Combat.** A rest is refused while a member is in a combat in setup or active, both when asking and when
  approving.
- **Other groups.** Approving a rest that moves the clock while another group has the spotlight, or a combat without
  these characters is under way, returns the warnings (409, `needsAcknowledgement`). The DM can move the clock anyway
  or rest without moving it.
- **Clock arithmetic.** The clock moves to `started + rest length` through `move_clock`, which `advance_clock` now uses
  too. The reason given is "Short rest", "Long rest" or "… (interrupted)". If the clock already stands past the end of
  the rest, it does not move again.
- **One open request** per group, and per lone character.

## Storage (migration 0044)

- **`rest_requests`.** Holds members, hit dice choices, move_clock, the start time on the game clock, and `due_at`.
  - Players read their group's requests and their own characters' requests. The DM reads them all.
  - Nobody writes directly; the function writes with the service role.
  - Changes are published on the private realtime topic `rests:<campaign>`, which `realtime_can_read` now allows.
- **`rest_log`** is append-only. It records the game times, whether and how far the clock moved, whether the rest was
  interrupted, the character ids, each character's results and any encounter roll. Players read the rows that include
  their characters; the DM reads everything.
- **`rest_finish`** (service role only) does every write in one transaction:
  - the clock;
  - hit points, Hit Point Dice and Exhaustion, checked against the sheet;
  - slots, Concentration and `prepare_open`;
  - feature uses (`feature_uses_after_short_rest`);
  - effects;
  - `rest_events`, which Arcane Recovery's "short rest last" check reads;
  - the log and the request's status.

## Screens

- **Sheet: the "Rest" box.**
  - A player asks for a short or long rest, with an optional note to the DM.
  - The box shows the request's status and lets the player cancel it.
  - During a short rest, "Choose Hit Point Dice" opens a dialog that previews the healing.
  - The last rest's result card follows.
  - The DM gets "Start a … now" instead of the request buttons.
- **Map, Here panel (the group view):** the same box, for a character in a group.
- **Party tab (DM): "Rests".**
  - The queue: approve (clock checkbox and minutes), decline, end now, and interrupt (hours rested and an encounter
    roll for the group's region).
  - Who has chosen their dice.
  - "Start rest now" for any group or lone character.
  - The rest log.
  - The warning dialog when another group is busy.
- **Settings:** "Short rests without approval".
- **Removed:**
  - the DM's "Simple long rest" buttons, both on the sheet and for the party;
  - the web functions behind them (`simpleLongRest`, `useSimpleLongRest`).

  The database functions `simple_long_rest(_party)` stay, because the pgTAP tests of P2-11 and P6-2 use them. The
  "Simple short rest" buttons stay, because this ticket does not remove them.

## Tests

- **Engine:** `hitDiceHealing`, including a property test checking it against `shortRest` for every die and
  Constitution modifier.
- **Function** (`supabase/functions/rest/handler.test.ts`, 25 tests): each action and guard.
  - A player cannot approve, decline, interrupt, or end a rest early.
  - Asking for a rest during a combat is refused.
  - The clock moves 1 or 8 hours, stays put with `moveClock: false`, and moves partially when a rest is interrupted.
  - A second long rest within 16 hours is refused with the time left.
  - The warnings, free short rests, lone characters, 0 Hit Points and the encounter roll.
- **pgTAP T107** (58 tests):
  - row-level security on both tables and the realtime topic;
  - `rest_finish` is the service role's only, and moves the clock and writes everything for a short rest and a long
    rest;
  - a long rest with no clock move, and an interrupted rest;
  - the log is append-only;
  - one open request per group, and the campaign check.
- **Mutations** (`MUTATION_ONLY="(P6-3)"`): requests readable by all, `rest_finish` executable by players, and the log
  losing its append-only trigger. All 3 are caught.
- **Web:**
  - `RestPanel.test.tsx` (ask, cancel, the dice dialog with axe, the result card, the DM's warning flow, errors);
  - `RestQueue.test.tsx` (approve, warning, decline, choices progress, interrupt with an encounter, start now, log);
  - `data/rest.test.ts`, `restText.test.ts`, and the settings tests.
- **e2e** (`e2e/tests/rest.spec.ts`):
  1. The player asks from the sheet.
  2. The DM approves in the Party tab.
  3. The player's screen updates live.
  4. The player spends a die.
  5. Checks: the sheet is healed, one die is spent, the clock has moved an hour, and the DM's log shows the rest.

## Untested hotspots

- `supabase/functions/rest/index.ts`, the database queries such as `busyElsewhere` and `lastLongRests`, runs only in
  the e2e test and against the real stack. The handler is tested with a stand-in.
- `useEndWhenDue`, the timer that ends a rest, has no unit test of its own.

## Deploying

1. `pnpm db:push` (0044).
2. `supabase functions deploy rest`.

There is no `srd:import` this time.
