# P5-10: the downed flow, the end of a combat, XP and the sheets

A character at 0 hit points makes death saves from the combat screen, can be stabilised or healed, and dies at three
failures. The DM ends the combat with a summary, awards the XP to the Party, and gives loot. Past combats are listed
for the DM and for the players who fought in them.

## The SRD rules used (SRD 5.2.1, pp. 16–17)

- **Falling Unconscious:** at 0 hit points without dying outright, a character has the Unconscious condition until it
  regains any hit points, and makes death saves.
- **Death Saving Throws:** at the start of each turn at 0 hit points, roll a d20: 10 or higher succeeds. Three successes:
  Stable. Three failures: dead. Both counts reset when the creature regains any hit points or becomes Stable.
- **Rolling a 1 or 20:** a 1 is two failures; a 20 regains 1 hit point.
- **Damage at 0 Hit Points:** one failure (two from a Critical Hit); damage equal to or over the hit point maximum kills.
- **Instant Death:** a monster dies at 0 hit points; massive damage kills a character.
- **Stabilizing a Character:** the Help action and a DC 10 Wisdom (Medicine) check. A Stable creature makes no death
  saves but stays Unconscious until healed; damage makes it start again.

The engine already had these rules (P5-2: `death.ts`, `health.ts`).

## Combat function

| Action        | Who                                           | What                                                                                                                                                                                                                                                                                                                             |
| ------------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `death_save`  | the dying character's player, on its turn     | Rolls through `roll_d20`. The public log says only that a save was made, or how it ended (stable, dead, back up). The successes and failures go to a DM-only `death_save_detail` entry.                                                                                                                                          |
| `stabilise`   | the current combatant's controller, or the DM | `method: 'medicine'`: the Help action and a DC 10 Wisdom (Medicine) check, within 5 feet. `method: 'effect'`: the DM makes the creature Stable with no roll (a spell or feature).                                                                                                                                                |
| `end_summary` | DM, read-only                                 | Defeated monsters and their XP (the stat block's `xp`), the total, the Party's size, each member's share and the remainder, and each combatant's damage dealt and taken.                                                                                                                                                         |
| `end_combat`  | DM                                            | Also takes `awardXp`. Timed conditions (the marks) and Concentration end, with the conditions of Concentration spells. Every character goes into the last commit so the sheets keep the final numbers. With `awardXp`, `public.award_xp` gives the XP to the Party as the DM (source `encounter`, the note naming the monsters). |

- **Damage tally:** each hit is counted on its target as it lands (`resources.tally`: the total, and how much came
  from whom). Damage from the DM's controls has no source and is shown apart. The tally counts the damage as it
  applied after resistances, including what went past 0 hit points.
- **The XP split** is `award_xp`'s: each member gets the whole-number share, and the remainder is recorded in the
  ledger as left over. A total with no Party members is refused before anything changes.
- **If `award_xp` fails** after the combat has ended, the combat stays ended, and the result says why the XP was not
  awarded, so the DM can award it from the Party page.
- **Spell slots** were already spent on the sheet as they were cast (P5-9, `public.cast_spell`).

## Database (`0042_combat_end.sql`)

- **`combat_commit`** mirrors characters onto their sheets on the `end_combat` commit too: hit points, temporary hit
  points, conditions and death saves. Later commits leave the sheets alone.
- **`get_combat_view`** gives a character's `deathSaves` only to its player; the DM reads them in `get_combat_dm`. A
  past combat can be read only by the DM and by players who had a (visible) character in it.
- **`list_combats(p_campaign)`:** the DM's list of every combat, or a player's list of the combats they fought in,
  newest first.
- **Tests:** `rls.test.sql` T105 covers the pips, the sheet sync at the end and not after, and the history for a
  player who fought, one who did not, the DM and a stranger. T41 already shows players cannot call `award_xp`, and
  T102 that they cannot change combats directly.

## Screen

- **The dying** (`DeathSavePanel.tsx`): the pips for the character's player and the DM. On the character's turn, the
  odds (55% to succeed; a 20, 5%, brings it back; a 1, 5%, is two failures) and Roll, once a turn. The combatant whose
  turn it is can give first aid to a dying creature beside it. The DM can make a creature Stable.
- **End the combat** (DM toolbar, `dm/EndCombatDialog.tsx`): the summary, the award checkbox, and End. Then **Add
  loot**: an item for the Party (`create_item`) or coins into the Party pool (`award_coins`, source `encounter`).
- **Past combats** (`/campaigns/:id/combats`, linked from the Party tab): opens each combat's screen, read-only once
  ended.
- The log reads `stabilised`, the new `death_save` outcomes and the XP in `combat_ended`.

## Not covered

- **The roll feed:** a death save is still a roll in the campaign's roll feed, which shows its total to everyone. The
  combat screen and its log show only the pips' owner and the DM the successes and failures.
- **Stable creatures regaining 1 hit point after 1d4 hours** is not tracked in combat.

## Tests

- **Engine:** `summary.test.ts` (the split with a remainder, tallies, the summary, the ledger note).
- **Function** (`handler.test.ts`): each death state path (a 1, three failures, a 20, healing, massive damage), the
  public and DM entries, both ways of stabilising and their refusals, the end summary (DM only, the split and the
  tallies), the end with the award (the call to `award_xp`, timed conditions and Concentration cleared, the sheet sync
  commit), and the end without an award, with a failing award, and with no members.
- **Web:** `DeathSavePanel.test.tsx`, `dm/EndCombatDialog.test.tsx` (summary, award, loot), `CombatHistoryPage.test.tsx`,
  `endText.test.ts`, `useCombatEnd.test.tsx`, `combatLogText.test.ts`.
- **e2e** (`e2e/tests/downed.spec.ts`): Aldric goes down and rolls a death save on his turn from the screen. Damage at
  0 adds a failure, and the DM heals him. The DM ends the combat from the screen with 100 XP; the ledger, the XP and
  Aldric's sheet are checked, and the DM gives coins. Both players find the combat in their history, and player B never
  received Aldric's pips.

## Deploying

Run `db:push` for migration `0042_combat_end.sql`, then redeploy the `combat` function.
