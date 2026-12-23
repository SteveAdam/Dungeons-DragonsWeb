# Path triggers from play events (P6-7)

Path steps complete by themselves when play does what they ask: an item handed over, the group entering a region,
the DM speaking as an NPC, a level applied, a spell learned, a linked downtime activity finished, a check passed.

## Deploy

1. `pnpm db:push` (migration 0048). No Edge Function changes: the roll function's check and group moves already write
   the rows the triggers watch.

## The mechanism: database triggers

Every event below already ends in a row being written. Some of those writes come from SQL functions, others from Edge
Functions (the roll function's `move_group` and `roll_for_request`, `apply-level-up`). A trigger on the row:

- catches every way the row is written, including writers added later;
- runs in the same transaction, so a step never completes for an item that was then refused;
- needs no change to the Edge Functions.

Explicit calls inside each server function would have meant about ten edits, and any new writer could forget the
call.

## The rules

- **`path_events` is append-only.** It records what happened to a character while they have an open path (drafts
  included). Players cannot read or write it; the DM reads it.
- **An event is recorded once** per character, kind, source and source id. Entering the same region again, or getting
  the same item back, records nothing new and changes nothing.
- **An event completes a step once.** `path_event_matches` keeps which event completed which step. After the DM
  undoes that step (logged as `step_undone`), the same event never completes it again; a new event can.
- **Steps complete in dependency order.** A step completes only once the steps it waits on are done. If its event
  came first, it completes as soon as they are.
- **Only events since the path was written count** (app rule).
- **A hidden step waits** (app rule). It completes the moment the DM reveals it, if its event has already happened.
  An event never completes, and so reveals, a step the DM is keeping hidden.
- **Each automatic completion is logged** as `step_completed` with `{ auto: true, event }`:
  - the DM's Party tab shows it under **Steps completed automatically**;
  - the player gets a path notice ("Step done on …") as a toast and in their path news;
  - the step shows "Done by itself: …" with the event.

## Events and where they are wired

| Step kind        | The event                                                                                   | Wired on                                   | Matches when                                                     |
| ---------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------------- |
| `meet_npc`       | The DM says a line as the NPC to the character's group (P4-6)                               | `dialogue_log` insert                      | the step's `npc` is the NPC's name (or `npcId` its id)           |
| `obtain_item`    | An item becomes the character's: made for them, given, a transfer accepted, loot handed out | `items` insert, or an owner change         | the step's `item` is the item's name or SRD id                   |
| `visit_place`    | The character's party group enters a region or map (`move_group`, P3-3)                     | `party_groups` region or map change        | the step's `place` is the region's or the map's name (or id)     |
| `downtime_days`  | A downtime activity linked to the step completes (P6-4)                                     | `downtime_activities` status → completed   | the activity is linked to this step and has at least `days` done |
| `pass_check`     | The step's check is rolled through the server and passes                                    | `check_answers` insert (the roll function) | the check request is this step's (the request is then closed)    |
| `reach_level`    | `level_applied` goes up (P2-10)                                                             | `characters.level_applied`                 | the new level is at least the step's `level`                     |
| `know_spell`     | A spell is added to the sheet: cantrips, prepared, spellbook or granted                     | `characters.sheet`                         | the step's `spell` is the new spell                              |
| `defeat_monster` | Manual: the DM ticks it off                                                                 | (pending)                                  |                                                                  |
| `complete_quest` | Manual: the DM ticks it off                                                                 | (pending)                                  |                                                                  |
| `dm_approval`    | Manual, by design                                                                           |                                            |                                                                  |

Names compare without case or outer spaces. The wizard shows under each step how it gets done.

**Linking downtime.** On the downtime box, an activity has "Counts toward a path step". The character's player can
pick a downtime step they can see; the DM can pick any (`link_activity_step`).

## Pending hooks

- **`defeat_monster`.** Combat ends through the combat Edge Function (P5-10). A hook there, recording a
  `defeat_monster` event for the characters in the combat when a monster of that name is defeated, is pending. Until
  then the DM ticks the step off. The step kind exists already, so paths written now will not need changing.
- **`complete_quest`.** There is no quest tracker yet, so the DM ticks it off.
- **`meet_npc`** is wired, because P4-6's dialogue tool exists. A meeting outside the tool (described at the table)
  is ticked off by the DM.

## Tests

- **pgTAP T111** (plan 1550):
  - one check per wired event;
  - two characters in a group;
  - a character on no path;
  - duplicates;
  - dependency order (the bloom before the wood);
  - a hidden step waiting for its reveal;
  - undo, and the same event not redoing the step;
  - players can neither read nor insert events.
- **T109's check step** now completes by itself when the check passes, so its assertion was updated.
- **Mutations "(P6-7)"** (5):
  - players write events;
  - duplicates recorded;
  - dependency order ignored;
  - undone steps redone;
  - hidden steps completed.
- **Unit and component tests:** `data/paths.test.ts` (the feed), `data/downtime.test.ts` (the link),
  `PathFeed.test.tsx`, `DowntimePanel.test.tsx` (the link select), `pathText.test.ts` (how each step kind gets done),
  `PathsTab.test.tsx` ("Done by itself").
- **e2e:** `paths.spec.ts` covers acceptance 1. The heartroot bloom arrives before the group enters the Mourning Wood;
  both steps complete in order with no DM action; a second visit adds nothing to the feed.
