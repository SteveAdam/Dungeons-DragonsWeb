# P5-1: combat rules implemented, with their SRD 5.2.1 passages

Every rule in `packages/rules-engine/src/combat/` is listed with the SRD passage it follows and the function that
encodes it. Page numbers are those of the SRD 5.2.1 PDF. Rules marked **DECISION** are not in the SRD: they fill a
gap, and are for you to confirm or change.

This document includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC,
available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0
International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

## Where this differs from the ticket

1. **Ties.** The SRD has no Dexterity tie-break: the GM and the players decide (rule 3). As the ticket asks, and as
   confirmed on 2026-12-21, ties go to the higher Dexterity score first, then to the DM's manual order, which is how
   the DM applies the SRD rule.
2. **No "Cast a Spell" action.** The ticket lists it, but the 2024 actions are twelve, and casting a spell with a
   casting time of an action is the Magic action (rule 9). `STANDARD_ACTIONS` has the twelve SRD names.

## Initiative

**1. Surprise gives Disadvantage on the Initiative roll.** `initiativeMode(surprised, otherSources)`

> Surprise. If a combatant is surprised by combat starting, that combatant has Disadvantage on their Initiative roll.
> (p. 13, "Combat")

Other sources combine through `resolveRollMode`, so Advantage from being Invisible cancels it:

> Surprise. If you're Invisible when you roll Initiative, you have Advantage on the roll. (p. 184, "Invisible")

**2. Highest Initiative acts first, and the order stays the same every round.** `sortInitiative`, `startCombat`

> Initiative Order. A combatant's check total is called their Initiative count, or Initiative for short. The GM ranks
> the combatants, from highest to lowest Initiative. This is the order in which they act during each round. The
> Initiative order remains the same from round to round. (p. 13)

**3. Ties: decided by the table.** `sortInitiative(combatants, manualOrder)`: Dexterity score first (confirmed,
see above), then the DM's `manualOrder`, then the order given (stable).

> Ties. If a tie occurs, the GM decides the order among tied monsters, and the players decide the order among tied
> characters. The GM decides the order if the tie is between a monster and a player character. (p. 13)

## Turns and rounds

**4. Each combatant takes a turn in order; when all have, the round ends and the next begins.** `nextTurn` emits
`turn_end`, then `round_start` when the order wraps, then `turn_start`.

> 3: Take Turns. Each participant in the battle takes a turn in Initiative order. When everyone involved in the
> combat has had a turn, the round ends. Repeat this step until the fighting stops. (p. 13)

**5. Skipped: the dead and the removed. Not skipped: a dying character, whose turn starts with a Death Saving
Throw.** `takesTurns`, `TurnEvent.deathSave`

> Whenever you start your turn with 0 Hit Points, you must make a Death Saving Throw (p. 17, "Death Saving Throws")

> Monster Death. A monster dies the instant it drops to 0 Hit Points, although a Game Master can ignore this rule for
> an individual monster and treat it like a character. (p. 17)

So a monster at 0 Hit Points should be marked `defeated`; a character (or a monster the DM keeps alive) at 0 Hit
Points is marked `dying` and keeps its turns. Hit points themselves are P5-2.

## Action economy

**6. One action and a move each turn, in either order.** `startTurnResources`, `takeAction`, `spendMovement`

> On your turn, you can move a distance up to your Speed and take one action. You decide whether to move first or
> take your action first. (p. 13, "Your Turn")

**7. Movement can be split around actions.** `spendMovement` can be called any number of times.

> You can break up your move, using some of its movement before and after any action, Bonus Action, or Reaction you
> take on the same turn. (p. 14, "Breaking Up Your Move")

**8. One Bonus Action a turn, only when a feature grants one; one Reaction until the start of your next turn.**
`takeBonusAction`, `takeReaction`; the Reaction comes back only in `startTurnResources`.

> A Bonus Action is a special action that you can take on the same turn that you take an action. You can't take more
> than one Bonus Action on a turn, and you have a Bonus Action to take only if a rule explicitly says so. (p. 177)

> You can take a Reaction on another creature's turn, and if you take it on your turn, you can do so even if you also
> take an action, a Bonus Action, or both. Once you take a Reaction, you can't take another one until the start of
> your next turn. (p. 186, "Reaction")

**9. The twelve actions.** `STANDARD_ACTIONS`, `STANDARD_ACTION_INFO` (summaries in our own words)

> On your turn, you can take one action. Choose which action to take from those below or from the special actions
> provided by your features. ... Attack Dash Disengage Dodge Help Hide Influence Magic Ready Search Study Utilize
> (p. 176, "Action")

> When you take the Magic action, you cast a spell that has a casting time of an action or use a feature or magic
> item that requires a Magic action to be activated. (p. 185)

**10. Attack: one attack, more with Extra Attack; movement allowed between them.** `takeAction({ name: 'Attack' })`
gives `attacksPerAction` attacks; `spendAttack` uses one.

> When you take the Attack action, you can make one attack roll with a weapon or an Unarmed Strike. ... If you move on
> your turn and have a feature, such as Extra Attack, that gives you more than one attack as part of the Attack
> action, you can use some or all of that movement to move between those attacks. (p. 177)

**11. Dash adds the Speed after changes.** `takeAction({ name: 'Dash' })`

> When you take the Dash action, you gain extra movement for the current turn. The increase equals your Speed after
> applying any modifiers. ... If your Speed of 30 feet is reduced to 15 feet, you can move up to 30 feet this turn if
> you Dash. (p. 180)

(Choosing a special speed such as Fly for the Dash is left to the screen: only one speed is tracked here.)

**12. Disengage, for the rest of the turn.** flag `disengaged`, cleared by `endTurnResources`

> If you take the Disengage action, your movement doesn't provoke Opportunity Attacks for the rest of the current
> turn. (p. 181)

**13. Dodge, until the start of your next turn; lost while Incapacitated or at Speed 0.** flag `dodging`,
`isDodging`

> If you take the Dodge action, you gain the following benefits: until the start of your next turn, any attack roll
> made against you has Disadvantage if you can see the attacker, and you make Dexterity saving throws with Advantage.
> You lose these benefits if you have the Incapacitated condition or if your Speed is 0. (p. 181)

**14. Help: a check or an attack, until the start of your next turn.** flag `helping`

> That ally has Advantage on the next ability check they make with the chosen skill or tool. This benefit expires if
> the ally doesn't use it before the start of your next turn. ... Assist an Attack Roll. You momentarily distract an
> enemy within 5 feet of you, giving Advantage to the next attack roll by one of your allies against that enemy. This
> benefit expires at the start of your next turn. (p. 182)

**15. Ready: uses the action now, the Reaction when it fires, and ends at the start of your next turn.**
`takeAction({ name: 'Ready', ready })`, `fireReadied`

> To do so, you take this action on your turn, which lets you act by taking a Reaction before the start of your next
> turn. First, you decide what perceivable circumstance will trigger your Reaction. Then, you choose the action you
> will take in response to that trigger, or you choose to move up to your Speed in response to it. (p. 186)

**16. Hide, Influence, Search, Study: the checks they call for.** `STANDARD_ACTION_INFO[...].checks` and `dc`

> To do so, you must succeed on a DC 15 Dexterity (Stealth) check while you're Heavily Obscured or behind
> Three-Quarters Cover or Total Cover, and you must be out of any enemy's line of sight (p. 183, "Hide")

> Influence: Make a Charisma (Deception, Intimidation, Performance, or Persuasion) or Wisdom (Animal Handling) check
> ... Search: Make a Wisdom (Insight, Medicine, Perception, or Survival) check. Study: Make an Intelligence (Arcana,
> History, Investigation, Nature, or Religion) check. (p. 10, the Actions table)

**17. One free object interaction a turn; a second needs Utilize.** `useObjectInteraction`

> You can interact with one object or feature of the environment for free, during either your move or action. ... If
> you want to interact with a second object, you need to take the Utilize action. (p. 13)

**18. Incapacitated: no action, Bonus Action or Reaction.** `startTurnResources` gives none (via
`conditionEffects(...).cannotAct`, so Paralyzed, Petrified, Stunned and Unconscious count too).

> Inactive. You can't take any action, Bonus Action, or Reaction. (p. 184, "Incapacitated")

**19. Movement equals the Speed after effects and Exhaustion; a condition that sets Speed to 0 leaves none.**
`startTurnResources` takes the sheet's Speed and applies Speed 0 conditions.

> Speed Reduced. Your Speed is reduced by a number of feet equal to 5 times your Exhaustion level. (p. 181)

## Opportunity Attacks

**20. Leaving the reach of a creature that can see you provokes; it costs that creature its Reaction.**
`provokesOpportunityAttacks`, checked per step of a move.

> You can make an Opportunity Attack when a creature that you can see leaves your reach using its action, its Bonus
> Action, its Reaction, or one of its speeds. To make the Opportunity Attack, take a Reaction to make one melee
> attack with a weapon or an Unarmed Strike against the provoking creature. (p. 185)

**21. No Opportunity Attack after Disengage, on a teleport, or when moved without using your own movement.**
`MoveContext.disengaged`, `how: 'teleport' | 'forced'`

> You can avoid provoking an Opportunity Attack by taking the Disengage action. You also don't provoke an Opportunity
> Attack when you Teleport or when you are moved without using your movement, action, Bonus Action, or Reaction.
> (p. 15)

**22. Reach is 5 feet unless the creature's description says more.** `reachFt`, default 5

> A creature has a 5-foot reach and can thus attack targets within 5 feet when making a melee attack. Certain
> creatures have melee attacks with a reach greater than 5 feet (p. 15)

**23. Distance on the grid: squares counted the shortest way, diagonals included; spaces by size.**
`squaresBetween`, `SPACE_SQUARES`

> It costs 1 square of movement to enter an unoccupied square that's adjacent to your space (orthogonally or
> diagonally adjacent). ... count squares from a square adjacent to one of them and stop counting in the space of the
> other one. Count by the shortest route. (p. 13, "Playing on a Grid")

**DECISION:** only combatants on another side than the mover are listed. The SRD allows any creature; allies
attacking each other is left to the DM.

## Effects at turn boundaries

**24. Effects that end at the start or end of a named combatant's turn, and saves repeated at those moments.**
`Effect.endsOn`, `Effect.ongoingSave`, `tickTurnEvents`; `nextTurn` puts them in each event's `expire` and `saves`.
An effect that ends at the same moment asks for no save.

> At the end of each of its turns, the target repeats the save, ending the spell on itself on a success. (p. 141,
> "Hold Person", the common wording for ongoing saves)

> A condition is a temporary game state. The definition of a condition says how it affects its recipient, and various
> rules define how to end a condition. (p. 179, "Condition")

**DECISION:** an effect tied to a combatant who is removed or defeated ends at the next `round_start`, since that
combatant's turn never comes again. The SRD does not cover this.
