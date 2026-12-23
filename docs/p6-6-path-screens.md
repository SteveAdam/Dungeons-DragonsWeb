# P6-6: Ability path screens, requests and approvals

The screens for P6-5's paths. The player follows their paths on a new **Paths** tab on the character page and asks
for new ones. The DM answers requests from the Party tab, writes paths in a wizard and runs them from the same tab.

## Deploy

1. `pnpm db:push` (migration 0047). There is no new Edge Function.
2. Nothing else: the realtime publication change is in the migration.

## What each person sees

| Where                     | Player (the character's own)                                                                        | DM                                                                                  |
| ------------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Character page, Paths tab | Their paths, the chain graph, details, "Ask the DM", path news, the request form and their requests | Every path with every step, this character's requests, "New path…", the path editor |
| Party tab                 | nothing                                                                                             | **Path requests**: "Create path from request…" and "Decline…"                       |
| Anywhere in the campaign  | A toast, with "Open paths", when the DM approves, opens, reveals, completes or undoes something     | nothing                                                                             |

Spectators and other players see "Only X's player and the DM see X's paths." The page asks the server for nothing.

## The detail panel

- **The chain graph** (SVG) shows:
  - each "knows a spell" requirement as a node, green with ✓ when learned, grey with 🔒 when locked;
  - one gold **Quest** node with "x of y steps";
  - the goal as a red diamond.
- **State in words.** Every node has its state written under it, so colour never carries it alone. A list version
  sits beside the graph for screen readers. On a phone the list replaces the graph.
- **Badges:**
  - the goal;
  - its kind;
  - the tier, for a spell from the library ("Tier 3 (levels 11 to 16)", plus "endgame" for level 7 and up);
  - the mode ("Standard 5e" or "DM variant"; players cannot change it);
  - the status.
- **Requirements** show met or not met, with the actual value ("You are level 5").
- **Steps** show their status and the DM's short note.
- **A check step** shows its odds through the server's roll preview. The percentage is left out when the DM turned
  "Show the player the odds" off.
- **"Ask the DM"** opens the message thread (P4-5).

## The DM's tools

- **The wizard** has five stages, and each stage can be reached from the stepper:
  1. **Start:** a template, the name, the goal, the mode.
  2. **Requirements.**
  3. **Steps:** a type picker with the params for each type; shown or hidden, optional, waits on the step before;
     Move up and Move down.
  4. **Reward:** in a DM variant, a spell reward is picked from the campaign's custom spells.
  5. **Reveal and save:** keep as a draft, DM notes, "Also save as a template named…".

  The same wizard edits a path, keeping step ids and the state of steps under way.

- **The path editor:**
  - reorder steps by dragging, or with Move up and Move down, then "Save the order";
  - "Shown to the player" toggles;
  - "Mark done…" with a note (and "Pass it without the roll" for a check step), "Undo", "Ask for the check";
  - "Open the draft to the player", "Edit path…", "End path…";
  - "Complete path…". It opens a confirmation listing the reward operations from the engine (`rewardOps`) and
    anything that stops it, with an optional note for the log. The server checks everything again.

## Migration 0047

| Addition          | What it does                                                                                                                                                                |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hide_step(step)` | DM: a revealed step that has not started goes back to hidden (logged `step_hidden`).                                                                                        |
| `undo_step(step)` | DM: a done step goes back to revealed; refused while a done step waits on it, or once the path is finished (logged `step_undone`).                                          |
| `path_templates`  | DM-only templates; `save_path_template` (replaces by name, ignoring case; strips DM notes and hidden details), `delete_path_template`.                                      |
| `path_notices`    | The player's path news, written by a trigger on `path_audit`. Only the character's player reads it; it is in the realtime publication. `mark_path_notices_seen(character)`. |

The trigger writes nothing for a draft. It names a step only when the step is revealed or done, when the player
can see it anyway. A hidden step is never named.

## Tests

- **Component tests:**
  - `PathsTab.test.tsx`: the list, graph states, odds, request form, news, another player, axe;
  - `PathDm.test.tsx`: the queue, the wizard end to end, refusals, the editor, reorder, completion confirmation, axe;
  - `pathText.test.ts` and `pathDraft.test.ts`;
  - the 0047 additions in `data/paths.test.ts`.
- **pgTAP T110** (plan 1511): hide and undo, templates, news only for the owner, no news for drafts, no hidden step
  named.
- **Mutations "(P6-6)"** (4): news readable by all, news naming hidden steps, a player undoing steps, players reading
  templates.
- **e2e** `paths.spec.ts`: request, approval from the request with a hidden step, the hidden step absent from the
  player's page and `get_my_paths` response, then revealed with a live toast.

## Not in this ticket

- Casting a granted spell from the Spells tab (the sheet keeps them in `spells.granted`).
- The mockup's "Spend downtime day" button: downtime is spent from the downtime box (P6-4).
