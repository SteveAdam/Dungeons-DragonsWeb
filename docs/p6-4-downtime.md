# P6-4: Downtime periods and activities

The DM opens a downtime period of a number of days. Players propose what their characters do with those days, the
DM approves (setting the days, a cost and an optional check), players spend days, and the DM completes each activity.

## How it goes

| Step                    | Who                                              | Function (migration 0045) |
| ----------------------- | ------------------------------------------------ | ------------------------- |
| Check what's in the way | DM                                               | `downtime_clock_warnings` |
| Open a period           | DM                                               | `open_period`             |
| Propose                 | a player for their own character, or the DM      | `propose_activity`        |
| Approve and charge      | DM                                               | `approve_activity`        |
| Edit                    | DM (not the cost, nor a check already asked for) | `edit_activity`           |
| Spend days              | the owner, or the DM                             | `spend_days`              |
| Ask for the check       | DM, once the days are done                       | `request_activity_check`  |
| Complete                | DM                                               | `complete_activity`       |
| Withdraw or cancel      | the owner while proposed; the DM until finished  | `cancel_activity`         |
| Close the period        | DM                                               | `close_period`            |

- **The clock.** Opening a period moves the game clock by its days through `move_clock` ("Downtime: name"), as
  rests do. If another group has the spotlight or a combat is under way, the DM sees the P6-3 warning dialog and
  either moves the clock anyway or opens the period without moving it. The server refuses to move the clock without
  that acknowledgement (error 55000).
- **The day budget.** A character never spends more days in a period than it has, across all their activities.
  Spends are serialised on the period row, so two at once cannot both fit. An activity takes no more days than it
  needs, and is never set to more days than the period has.
- **The cost.** Approving charges the character's wallet once, through `move_coins`. The ledger records it as
  "Downtime: title". If the wallet holds less, the approval is refused and the activity stays proposed. Only a
  proposed activity can be approved, so the charge can't happen twice.
- **The check.** Once the days are done, the DM asks for the check. That creates a P4-6 check request ("Downtime:
  title") for the character's owner, with the activity's skill, DC and odds setting. The player rolls it from the
  usual check popup, through the roll Edge Function. `complete_activity` refuses until the roll exists, then stores
  its total, DC and success in the outcome and closes the request.
- **The outcome.** The DM writes a note, and can optionally:
  - give an item, through `create_item`; for crafting with an SRD item, the item is that SRD weapon or armour;
  - put a lasting effect on the character, through `apply_effect`.

  Advancing an ability path is P6-5's.

## SRD numbers (SRD 5.2.1, "Crafting Nonmagical Items")

The SRD gives downtime numbers only for crafting. They live in `craftingPlan` in the rules engine:

- **Time:** the purchase cost in GP divided by 10, with a fraction rounded up to a day. Characters working together
  divide the time.
- **Raw materials:** half the purchase cost, rounded down (here, to the copper piece).
- **Rounding:** the engine rounds up once, after dividing among the crafters. This is an app reading of the two rules
  together.
- **Checks:** `craftingPlan` is tested against the SRD's own examples: Plate Armor needs 750 GP of materials, and a
  Heavy Crossbow takes 5 days.

On the sheet, choosing an SRD item to craft shows these numbers and offers to ask for that many days. The DM still
sets the days and the cost when approving.

Training, research and work have no numbers in the SRD, so the DM sets their days and cost freely (app default).

## App rules (not in the SRD)

- The cost is taken in the coins asked for, like the DM's "take coins". No change is made from other coins.
- Cancelling an approved activity gives no refund. The DM can give coins back through the wallet.
- Closing a period cancels the proposals still waiting. Activities under way can still be completed afterwards, but
  no more days can be spent on them.
- The column the ticket calls `check` is `skill_check`, because `check` is an SQL keyword.

## Storage and access

- **Who reads what:** players read their campaign's periods and their own characters' activities. DMs read
  everything.
- **Writes:** nobody writes the tables directly. A spectator writes nothing, because the functions check
  `plays_character` and `can_play`, which T98 enforces.
- **Live updates:** both tables are on the private realtime topic `downtime:<campaign>`, which `realtime_can_read`
  now allows.

## Screens

- **Sheet, "Downtime" box:**
  - the open period and the days left;
  - each activity, with its status, cost, check and a progress bar;
  - "Spend" (days) and "Withdraw" (a proposal);
  - the outcome of finished activities;
  - the proposal form, including the SRD crafting helper.
- **Party tab (DM), "Downtime":**
  - open a period: name, days, and whether to move the clock;
  - proposed activities, with "Approve…": title, description, days, cost in coins, and an optional check with skill,
    DC and whether to show the odds;
  - activities under way, with "Edit…", "Ask for the … check" and "Complete…";
  - finished activities;
  - "Close the period…".
- **Lazy loading:** the rest and downtime boxes, on the sheet, in the Party tab and in the map's Here panel, now load
  on their own. P6-3 had pushed the main bundle 2 KB over its budget, and downtime would have added another 9 KB.
  It's now back under the limit.
- **Shared item helper:** `lib/srdItem.ts` turns an SRD weapon or armour into item fields. The DM's item tools
  (P2-7) and completed crafting both use it.

## Tests

- **Engine:** `craftingPlan` follows the SRD examples, including rounding and crafters, with a property test.
- **pgTAP T108 (61 tests):**
  - access rules and the realtime topic;
  - opening needs the acknowledgement, and moves the clock 10 days with its reason;
  - one open period at a time;
  - a player cannot propose for someone else's character, cannot approve, ask for the check or complete, and cannot
    write the tables;
  - a wallet that is too poor is refused;
  - 50 gp is charged once, with one ledger entry;
  - the day budget: 7 days spent of 10 means 4 more don't fit;
  - the check is offered, rolled through `roll_for_request`, and its total stored;
  - the lute goes to Dara;
  - closing cancels waiting proposals and stops spending;
  - cancelling gives no refund.
- **Mutations (`MUTATION_ONLY="(P6-4)"`), all 3 caught:**
  - activities readable by every player;
  - a player acting as the DM on their own activities;
  - players writing activities directly.
- **Web tests:** `DowntimePanel.test.tsx`, `DowntimeDesk.test.tsx` (both with axe checks on the dialogs),
  `data/downtime.test.ts`, `downtimeText.test.ts` and `lib/srdItem.test.ts`.
- **No new e2e spec.** The ticket asks for none, and the acceptance flow is covered end to end in T108.

## Untested hotspots

- `useDowntimeLive`, the live refresh, is only exercised through mocks.
- The DM's own Downtime box on the sheet (spending days for a player) shares its code with the player's view and has
  no test of its own.

## Deploying

Run `pnpm db:push` for migration 0045. There is no Edge Function and no SRD import this time.
