# P6-1: Rest engine

`packages/rules-engine/src/rest.ts` (synced to `supabase/functions/_shared/rules-engine/rest.ts`). Pure functions: the
rest Edge Function in P6-3 applies their results to the stored characters and moves the campaign clock by
`clockAdvanceSeconds`.

## Where the ticket and the SRD 5.2.1 differ

The ticket carried three numbers from the 2014 rules. The SRD 5.2.1 text was checked and the SRD was followed (decided
2026-12-22):

| Ticket                                  | SRD 5.2.1 (implemented)                                                                      |
| --------------------------------------- | -------------------------------------------------------------------------------------------- |
| Long rest: half the Hit Point Dice back | "You regain all lost Hit Points and all spent Hit Point Dice."                               |
| No long rest within 24 hours            | "After you finish a Long Rest, you must wait at least 16 hours before starting another one." |
| A spent die heals at least 0            | "You regain Hit Points equal to the total (minimum of 1 Hit Point)."                         |

So the ticket's "5 total gives 2; 1 total gives 1" tests are replaced by tests that every spent die comes back (one pool,
a single die, and every pool of a multiclass character).

## Rules implemented, with their SRD 5.2.1 passages (Rules Glossary)

**Short Rest** — `shortRest(state, dice, conMod, hours = 1)`

- "A Short Rest is a 1-hour period of downtime" → `SHORT_REST_HOURS`, refused under an hour, `clockAdvanceSeconds` 3600.
- "To start a Short Rest, you must have at least 1 Hit Point." → refused at 0 HP.
- "For each Hit Point Die you spend in this way, roll the die and add your Constitution modifier to it. You regain Hit
  Points equal to the total (minimum of 1 Hit Point)." → `max(1, roll + conMod)` per die, capped at the maximum. Rolls
  come from the server; a roll the die cannot make, a die size the character lacks, or more dice than are left are
  refused and nothing changes.
- "Some features are recharged by a Short Rest." → short-rest effects end (`applyRest(..., 'short')`); resources with
  `restoresOn: 'short'` come back (P6-2 fills these in).
- Warlock Pact Magic: "You regain all expended Pact Magic spell slots when you finish a Short or Long Rest." → slots
  marked `pact` come back.

**Long Rest** — `longRest(state, { hoursResting, startedWithAtLeastOneHp, now, resumedInterruptions? })`

- "A Long Rest is a period of extended downtime--at least 8 hours" → refused under 8 hours.
- "To start a Long Rest, you must have at least 1 Hit Point." → refused when the character started at 0.
- "After you finish a Long Rest, you must wait at least 16 hours before starting another one." → `longRestBlocked`;
  `lastLongRestAt` records when the rest finished (start + hours). Refused at 15 h 59 min 59 s, allowed at 16 h; the
  message says how long is left.
- "Regain All HP. You regain all lost Hit Points and all spent Hit Point Dice. If your Hit Point maximum was reduced, it
  returns to normal." → `hp = maxHp + maxHpReduction`, every pool's `spent = 0`.
- "Exhaustion Reduced. If you have the Exhaustion condition, its level decreases by 1." and, under Exhaustion,
  "Finishing a Long Rest removes 1 of your Exhaustion levels." → `exhaustionAfterLongRest`, never below 0.
- Spell slots: each class's Spellcasting says "You regain all expended slots when you finish a Long Rest." → every slot.
- Temporary Hit Points "last until they're depleted or you finish a Long Rest" → `temp = 0`.
- Effects that last until a rest end (`applyRest(..., 'long')` from P1-2, unchanged); timed effects carry on.
- Concentration ends: "During sleep, you have the Unconscious condition", Unconscious includes Incapacitated, and "Your
  Concentration ends if you have the Incapacitated condition".
- "You can resume a Long Rest immediately after an interruption. If you do so, the rest requires 1 additional hour per
  interruption to finish." → `longRestHoursNeeded(n) = 8 + n`.
- "Ability Scores Restored" is not modelled here: reduced scores are effects, and those that last until a rest end.

**Interrupting the Rest** — `isRestInterrupted(kind, activities, hoursBeforeInterruption)`

- Both rests: "Rolling Initiative", "Casting a spell other than a cantrip", "Taking any damage".
- Long Rest also: "1 hour of walking or other physical exertion" (the minutes add up).
- "If you rested at least 1 hour before the interruption, you gain the benefits of a Short Rest." → `shortRestBenefits`.
- "An interrupted Short Rest confers no benefits."
- How long the rest lasted before the interruption is the DM's call; the function only says whether it was interrupted.

**Whether a group can rest** — `canRest({ combatActive, members })`

- A combat in progress blocks it (rolling Initiative interrupts any rest).
- App rule (not SRD): a dying member blocks the group's rest. A Stable member at 0 HP does not block it but is listed in
  `noBenefit`, since a rest needs at least 1 Hit Point to start.

## Compatibility

- `applyRest` in `effects.ts` is unchanged, so the Edge Functions and the sheet code keep working.
- P2-11's simple long rest is kept as `simpleLongRest` (the old `longRest` shape; it keeps Temporary Hit Points). The
  database's `simple_long_rest` still mirrors it until P6-3 replaces the button. Nothing outside the engine imported
  the old `longRest`.
- `RestState.resources` is a placeholder (`{ id, used, restoresOn }`) for P6-2's class resources.

## Tests

`rest.test.ts`: 39 tests, including two fast-check properties: a long rest never leaves HP above the maximum or Hit
Point Dice outside 0..total, and a short rest never heals above the maximum.
