# P5-6: the combat screen, core

Route: `/campaigns/:id/combat/:combatId` (it replaces P5-5's placeholder). The layout follows the combat screen mockup:
the initiative strip across the top, the battle grid, the turn and action panel at the side, and the log.

## What it is made of

- **Data:**
  - [data/combat.ts](../apps/web/src/data/combat.ts) has `getCombatView` (the masked view), `combatAction` and `previewAttack`.
  - `combatAction` sends the version on screen and a fresh key. The function answers a stale version with 409 and its
    own version; that becomes `CombatConflict`. Any other 409 is the rules refusing, with the reason.
- **Hooks:** [hooks/useCombat.ts](../apps/web/src/hooks/useCombat.ts).
  - `useCombatView` refetches on every `combat_updated` broadcast newer than the version on screen, and after every
    action.
  - On a conflict, `useCombatAction` refetches and says "The table moved on; try again".
  - `useAttackPreview` asks `preview_attack`; the version is in its key, so a move or a condition refreshes the odds.
  - `useCharacterWeapons` lists the character's usable weapons from their sheet, then Unarmed Strike.
- **Screen:** [pages/combat/](../apps/web/src/pages/combat):
  - `CombatPage`
  - `InitiativeStrip`
  - `CombatBoard`
  - `ActionPanel`
  - `AttackTooltip`
  - `CombatLog`
  - `CombatantList`
  - `combatGrid.ts` and `combatLogText.ts`, which are pure
- **Sound hook:** [state/combatCues.ts](../apps/web/src/state/combatCues.ts). The screen raises `your_turn` once each
  time a turn of yours begins; the audio ticket will listen there.

## Server changes

- **Engine:** `attackPreview` also returns the attack `bonus`.
- **Function:**
  - `preview_attack` adds `weapon` and `bonus`. Both are shown even when the DM hides monsters' odds (the chances are
    then null).
  - A hidden combatant's rolls no longer carry its name in their label ("Someone: …"), and the DM's rolls for a hidden
    character are hidden rolls. Before, a hidden character's name could reach the players' roll feed.
- **Migration 0040:** `get_combat_view` adds each public log entry's roll: the d20s, the kept die, the bonus, the total
  and the mode.
  - Never the roll's label, since it may name a hidden combatant.
  - Nothing from a hidden roll.
  - Three new checks in `rls.test.sql`, T102.

## Decisions

- **Who acts:**
  - The current combatant's player, or the DM; everyone else sees whose turn it is.
  - The function refuses anyone else (403 or 409), whatever the screen shows.
  - While a character is hidden, it does not exist for its player (as in P5-4): the DM runs it.
- **The DM in P5-6** can take the standard actions and end any turn. Monster attacks and moves come with the DM's
  controls in P5-7, so a monster's panel says so, and only a combatant whose economy the viewer knows can be moved here.
- **Movement:**
  - The shaded squares are those within the feet left in a straight line, using the combat's diagonal rule. A square
    must fit the mover's size, and nobody may already stand there. Terrain comes in P5-8.
  - The move sends a straight path, diagonals first, and the function checks it again.
  - Drag the token, click a shaded square, or focus your token and use the arrow keys. Enter (or "Confirm the move")
    sends it; Escape drops it.
  - If the move gives an enemy an Opportunity Attack, the panel says so. The DM confirms it in P5-7.
- **Targeting:** click or Tab to a token and press Enter. The tooltip shows the weapon, the bonus, the hit and critical
  chances, the range band, cover, and the reasons for Advantage or Disadvantage. With monster odds hidden it shows only
  the bonus and the reasons.
- **Sides** differ by shape as well as colour: the party is a circle, enemies a diamond, neutrals a square. Each token
  has initials and a name like "Wolf, enemy, at column 5, row 3, defeated".
- **The log** shows the d20s, the bonus and the total. It adds "against AC n" only when the target is the viewer's own
  character, the one armour class a player sees.
- **Pan and zoom:**
  - Pan by dragging the map or scrolling it.
  - Zoom with the buttons, Ctrl and the mouse wheel, or a two-finger pinch.
  - The smallest square is 44 pixels.
- **Phone** (below 600 px):
  - One column, with the turn panel as a bar fixed along the bottom and its actions scrolling sideways.
  - Every button is at least 44 pixels tall.
  - "Show as a list" replaces the grid with a text list of the combatants, with a Target button for each.
- **Use an item** and **Cast a spell** are there but disabled until their tickets (P5-9 for spells).

## Tests

- **Component tests:**
  - the strip: "now", "down", aria-current and shapes
  - the tooltip, with and without monster odds, and refused
  - the action panel's states: read only, waiting, the action spent, attacks left, a pending move, Ready
  - the page: keyboard movement (a taken square is refused, Enter confirms, Escape cancels), targeting and attacking,
    the "Your turn" banner and its cue, a conflict, the list view, someone else's turn
  - axe checks on each
- **Pure modules:** `combatGrid.test.ts`, `combatLogText.test.ts`, `combatCues.test.ts`, and `useCombat.test.tsx` (the
  realtime refetch, conflicts and weapons).
- **Function:** the preview's weapon and bonus, masked or not; the rolls of a hidden character.
- **e2e:** [combat.spec.ts](../e2e/tests/combat.spec.ts).
  - Aldric's player moves and attacks on the desktop; the DM's screen and Brin's show it within one second.
  - Aldric takes the next turn on a 360 by 740 phone.
  - Brin cannot act, on the screen or through the function.
  - No hidden name or monster hit points appear in the players' pages or their responses.

## Manual test script

1. Start a combat from the encounter builder with two players' characters, a monster, and a hidden monster.
2. As the player whose turn it is:
   - The red "Your turn" banner shows.
   - Focus your token, press the right arrow and then Enter. The movement left goes down.
3. Click a monster.
   - The tooltip shows the odds.
   - In the campaign settings, turn monster odds off: only the bonus and the reasons remain.
4. Attack. The other player's screen and the DM's show it in the log within a second, with the dice.
5. As the other player, check that every button is gone and the panel says whose turn it is.
6. Narrow the window below 600 px. The actions sit in a bar along the bottom; "Show as a list" lists everyone.
7. With the browser's network panel open as a player, look through the responses: the hidden monster's name and the
   monsters' hit points are not in them.
