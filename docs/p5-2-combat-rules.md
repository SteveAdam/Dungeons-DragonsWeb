# P5-2: damage, death saves and concentration, with their SRD 5.2.1 passages

Every rule in `packages/rules-engine/src/combat/health.ts`, `death.ts` and `concentration.ts`, with the SRD passage
it follows and the function that encodes it. Page numbers are those of the SRD 5.2.1 PDF. Rules marked **DECISION**
fill a gap in the SRD and are for you to confirm or change.

This document includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC,
available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0
International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

## Where this differs from the ticket

1. **Temporary hit points.** The ticket says to take the higher. The SRD lets the creature choose (rule 9).
   `gainTempHp` keeps the higher by default and takes `'new'` or `'current'` when the player chooses otherwise.
2. **Natural 20 on a death save.** The SRD says only that the creature regains 1 hit point (rule 13). Regaining any
   hit points is what ends the dying (rule 11), so `resolveDeathSave` returns `regainHp: 1` and `heal` does the rest,
   as the ticket describes.

## Damage

**1. The thirteen damage types.** `DamageType`, reusing `DAMAGE_TYPES` from `customContent.ts`

> Each instance of damage has a type, like Fire or Slashing. (p. 16, "Damage Types")

**2. Hit points go from the maximum down to 0 and no lower; damage is never negative.** `applyDamage`

> Your current Hit Points can be any number from that maximum down to 0, which is the lowest Hit Points can go.
> (p. 16)

> If there's a penalty to the damage, it's possible to deal 0 damage but not negative damage. (p. 16, "Damage
> Rolls")

**3. Resistance halves (rounded down), Vulnerability doubles, and neither stacks.** `applyDamage`; a defence can be
a type or `'all'`.

> If you have Resistance to a damage type, damage of that type is halved against you (round down). If you have
> Vulnerability to a damage type, damage of that type is doubled against you. (p. 17)

> Multiple instances of Resistance or Vulnerability that affect the same damage type count as only one instance.
> For example, if you have Resistance to Necrotic damage as well as Resistance to all damage, Necrotic damage is
> reduced by half against you. (p. 17, "No Stacking")

**4. The order: adjustments, then Resistance, then Vulnerability.** `DamagePart.adjust` holds the adjustments.

> Modifiers to damage are applied in the following order: adjustments such as bonuses, penalties, or multipliers
> are applied first; Resistance is applied second; and Vulnerability is applied third. For example, a creature has
> Resistance to all damage and Vulnerability to Fire damage, and it's within a magical aura that reduces all damage
> by 5. If it takes 28 Fire damage, the damage is first reduced by 5 (to 23), then halved for the creature's
> Resistance (and rounded down to 11), then doubled for its Vulnerability (to 22). (p. 17)

The test "follows the SRD's order" is this example.

**5. Immunity: no damage of that type.**

> Immunity to a damage type means you don't take damage of that type (p. 17, "Immunity")

**6. Temporary hit points go first; the rest carries over.**

> If you have Temporary Hit Points and take damage, those points are lost first, and any leftover damage carries
> over to your Hit Points. For example, if you have 5 Temporary Hit Points and take 7 damage, you lose those points
> and then lose 2 Hit Points. (p. 18)

## Dropping to 0 hit points

**7. A monster dies at 0; the DM can treat one like a character.** `DamageOptions.usesDeathSaves`: false for
monsters and plain NPCs, true for characters and the NPCs the DM picks.

> Monster Death. A monster dies the instant it drops to 0 Hit Points, although a Game Master can ignore this rule for
> an individual monster and treat it like a character. (p. 17)

**8. Massive damage.** Measured on what is left after temporary hit points and the hit points.

> Massive Damage. When damage reduces a character to 0 Hit Points and damage remains, the character dies if the
> remainder equals or exceeds their Hit Point maximum. For example, if your character has a Hit Point maximum of 12,
> currently has 6 Hit Points, and takes 18 damage, the character drops to 0 Hit Points, but 12 damage remains. The
> character then dies, since 12 equals their Hit Point maximum. (p. 17)

The boundary tests are this example (18 kills, 17 does not).

**9. Temporary hit points never add up.** `gainTempHp` (see "Where this differs")

> Temporary Hit Points can't be added together. If you have Temporary Hit Points and receive more of them, you
> decide whether to keep the ones you have or to gain the new ones. (p. 18)

> If you have 0 Hit Points, receiving Temporary Hit Points doesn't restore you to consciousness. (p. 18)

**10. Otherwise the character falls Unconscious and starts dying.** event
`{ kind: 'condition_added', condition: 'unconscious' }`, the P1-4 condition

> If you reach 0 Hit Points and don't die instantly, you have the Unconscious condition (see "Rules Glossary") until
> you regain any Hit Points, and you now face making Death Saving Throws (p. 17)

**11. Damage at 0 hit points.** One failure, two from a Critical Hit, death if it equals the maximum; it also ends
being Stable.

> If you take any damage while you have 0 Hit Points, you suffer a Death Saving Throw failure. If the damage is from
> a Critical Hit, you suffer two failures instead. If the damage equals or exceeds your Hit Point maximum, you die.
> (p. 18)

> If the creature takes damage, it stops being Stable and starts making Death Saving Throws again. (p. 18)

**DECISION:** damage that temporary hit points absorb completely is not counted as damage at 0 hit points.

## Death Saving Throws

**12. 10 or higher succeeds; three successes make the creature Stable; three failures kill; both counts reset.**
`resolveDeathSave`

> Roll 1d20. If the roll is 10 or higher, you succeed. Otherwise, you fail. ... On your third success, you become
> Stable ... On your third failure, you die. The successes and failures don't need to be consecutive ... The number of
> both is reset to zero when you regain any Hit Points or become Stable. (p. 17)

**13. A 1 counts as two failures; a 20 regains 1 hit point.**

> When you roll a 1 on the d20 for a Death Saving Throw, you suffer two failures. If you roll a 20 on the d20, you
> regain 1 Hit Point. (p. 18)

**14. Stabilising: DC 10 Wisdom (Medicine) with the Help action.** `STABILIZE_DC`, `stabiliseWithMedicine`;
`stabilise` is for spells and features that do it outright.

> You can take the Help action to try to stabilize a creature with 0 Hit Points, which requires a successful DC 10
> Wisdom (Medicine) check. A Stable creature doesn't make Death Saving Throws even though it has 0 Hit Points, but it
> still has the Unconscious condition. (p. 18)

## Healing

**15. Up to the maximum; any healing at 0 ends Unconscious, which leaves the creature Prone.** `heal`

> When you receive healing, add the restored Hit Points to your current Hit Points. Your Hit Points can't exceed your
> Hit Point maximum, so any Hit Points regained in excess of the maximum are lost. (p. 17)

> When this condition ends, you remain Prone. (p. 191, "Unconscious")

**16. The dead cannot be healed.**

> A dead creature has no Hit Points and can't regain them unless it is first revived by magic (p. 180, "Dead")

## Critical Hits

**17. Every damage die rolled twice, modifiers once.** `doubleDice`

> Roll the attack's damage dice twice, add them together, and add any relevant modifiers as normal. ... If the attack
> involves other damage dice, such as from the Rogue's Sneak Attack feature, you also roll those dice twice. (p. 16)

## Concentration

**18. The save after damage.** `concentrationCheck`, from P2-5's `concentrationSaveDc`. Damage that temporary hit
points absorb counts as damage taken.

> If you take damage, you must succeed on a Constitution saving throw to maintain Concentration. The DC equals 10 or
> half the damage taken (round down), whichever number is higher, up to a maximum DC of 30. (p. 179)

**19. It ends when Incapacitated or dead, or when another Concentration effect starts.**
`concentrationAfterConditions`, and P2-5's `startConcentration`

> Another Concentration Effect. You lose Concentration on an effect the moment you start casting a spell that
> requires Concentration ... Incapacitated or Dead. Your Concentration ends if you have the Incapacitated condition or
> you die. (p. 179)

## What players see of a monster

**20. Health bands, original to this app.** `healthBand`: unhurt at the maximum; wounded above half; bloodied above
a quarter up to half (26 to 50 percent); near death from 1 hit point up to a quarter; down at 0. The bloodied band
ends where the SRD's Bloodied does:

> A creature is Bloodied while it has half its Hit Points or fewer remaining. (p. 177)
