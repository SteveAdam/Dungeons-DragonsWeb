# P5-3: attacks, grid, cover and Weapon Mastery: rules to verify

Each rule names the code that implements it and the SRD 5.2.1 passage it follows, quoted or summarised from the PDF
(page numbers are the PDF's own).

## Attack rolls (`combat/attack.ts`)

| Rule                                                                                                                                                                                       | Code                                                           | SRD                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| A hit needs the total to equal or exceed the AC.                                                                                                                                           | `resolveAttack`                                                | p. 7 Attack Rolls: "hits if the roll equals or exceeds the target's Armor Class."                                                               |
| A natural 20 always hits and is a Critical Hit; a natural 1 always misses.                                                                                                                 | `resolveAttack` (`critical`, `fumble`)                         | p. 6 "Rolling 20 or 1".                                                                                                                         |
| Critical Hit: roll the damage dice twice, add modifiers once.                                                                                                                              | `damageDice` (doubled dice), modifier added once               | p. 17 Critical Hits.                                                                                                                            |
| A Paralyzed or Unconscious target within 5 ft: any hit is a Critical Hit.                                                                                                                  | `conditionEffects(...).critOnHit`                              | Glossary, Paralyzed / Unconscious.                                                                                                              |
| Conditions on both sides (Blinded, Poisoned, Prone, Restrained, Grappled against non-grappler, Invisible; attacked-with-advantage conditions; Prone target near or far; Invisible target). | `attackSetup` calls `conditionEffects` as `self` and `against` | Glossary conditions pp. 177–190.                                                                                                                |
| Prone target: Advantage within 5 ft, otherwise Disadvantage.                                                                                                                               | via `conditionEffects`                                         | p. 186 Prone: "An attack roll against you has Advantage if the attacker is within 5 feet of you. Otherwise, that attack roll has Disadvantage." |
| Range: Disadvantage beyond normal range, impossible beyond long range; a ranged attack with an enemy within 5 ft has Disadvantage.                                                         | `rangeBand` (P1-1)                                             | p. 89 Range property; p. 15 Ranged Attacks in Close Combat.                                                                                     |
| Melee needs the target within reach (5 ft, +5 with Reach).                                                                                                                                 | `attackSetup` refusal                                          | p. 15 Reach; p. 89 Reach property.                                                                                                              |
| Unseen attacker: Advantage; unseen target: Disadvantage. A hidden attacker stops hiding when it attacks.                                                                                   | `hidden`, `canSeeAttacker`, `seenByAttacker`                   | p. 15 Unseen Attackers and Targets; p. 183 Hide ("you make an attack roll").                                                                    |
| Dodge: attacks against you have Disadvantage if you can see the attacker.                                                                                                                  | `dodging`                                                      | p. 181 Dodge.                                                                                                                                   |
| Help (Assist an Attack Roll): Advantage on the next attack by an ally against that enemy.                                                                                                  | `helped`                                                       | p. 182 Help.                                                                                                                                    |
| Advantage and Disadvantage cancel; several of one kind count once.                                                                                                                         | `resolveRollMode` (P1)                                         | p. 7 Advantage/Disadvantage.                                                                                                                    |
| Exhaustion: −2 per level on every D20 Test.                                                                                                                                                | `self.d20Penalty`                                              | Glossary Exhaustion.                                                                                                                            |
| Cover: Half +2 AC, Three-Quarters +5, Total can't be targeted; only the most protective applies.                                                                                           | `COVER_BONUS`, `strongerCover`, refusal                        | p. 15 Cover; p. 179.                                                                                                                            |
| A creature that is Incapacitated cannot attack.                                                                                                                                            | `cannotAct` refusal                                            | Glossary Incapacitated: "You can't take any action".                                                                                            |

`attackPreview` gives the chance (exact, through `successChanceWithDice` for Bless or Bane), the Critical Hit chance (all
hits when `critOnHit`), the range band, cover, and whether the attack is allowed. A property test checks it against
40,000 resolved attacks per case, within 0.6 points.

## Light and two-weapon fighting (`lightExtraAttack`, `weaponAttack`)

p. 89 Light: "When you take the Attack action on your turn and attack with a Light weapon, you can make one extra
attack as a Bonus Action later on the same turn. That extra attack must be made with a different Light weapon, and you
don't add your ability modifier to the extra attack's damage unless that modifier is negative."

- `weaponAttack(..., { lightExtraAttack: true })` sets the damage modifier to `min(0, modifier)`.
- `lightExtraAttack` needs the Attack action with a Light weapon, a different Light weapon, and a Bonus Action; with
  Nick it is part of the Attack action instead, once a turn.

## Weapon Mastery (`combat/mastery.ts`, p. 90)

A mastery applies only if the attacker's sheet lists it (`masteries`, default none).

| Property | Engine outcome                                                                                                                      |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Cleave   | Melee hit: one more attack against a creature within 5 ft of the first and in reach; no positive modifier to damage; once per turn. |
| Graze    | Miss: damage equal to the ability modifier, of the weapon's type (nothing if the modifier is 0 or less).                            |
| Nick     | The Light extra attack is part of the Attack action, once per turn.                                                                 |
| Push     | Hit: push up to 10 ft straight away, only a Large or smaller target.                                                                |
| Sap      | Hit: Disadvantage on the target's next attack roll before the start of your next turn.                                              |
| Slow     | Hit that deals damage: Speed −10 ft until the start of your next turn; several hits still total 10 (`slowReductionFt`).             |
| Topple   | Hit: Constitution save, DC 8 + the attack's ability modifier + Proficiency Bonus, or Prone.                                         |
| Vex      | Hit that deals damage: Advantage on your next attack against that creature before the end of your next turn.                        |

The engine returns these as descriptions; P5-4 applies them (turn-bound effects use the P5-1 timing).

## Unarmed Strike, grapple and shove (`combat/unarmed.ts`, p. 190 and p. 182)

- Damage: attack bonus Strength modifier + Proficiency Bonus; on a hit, 1 + Strength modifier Bludgeoning.
- Grapple and Shove: the target makes a Strength or Dexterity save (its choice) against DC 8 + Strength modifier +
  Proficiency Bonus. The target can be at most one size larger; a grapple needs a free hand. A shove pushes 5 ft or
  knocks Prone, as the attacker chooses.
- Escape: the Grappled creature's action, a Strength (Athletics) or Dexterity (Acrobatics) check against the same DC.
- The grapple ends if the grappler is Incapacitated or the distance exceeds the grapple's range, or the grappler lets go.
- Dragging: each foot costs 1 extra foot unless the grappled creature is Tiny or two or more sizes smaller.

The ticket's formula (8 + Strength modifier + proficiency) matches the SRD text.

## Grid and cover geometry (`combat/grid.ts`, `combat/cover.ts`)

- `distanceFt` with `chebyshev` (default, p. 15: a diagonal counts as one square), `alternating` (5-10-5) and
  `euclidean`. `distanceBetween` measures from the nearest squares of two spaces.
- Footprints: Tiny to Medium 1 square, Large 2×2, Huge 3×3, Gargantuan 4×4 (P5-1 `SPACE_SQUARES`).
- `coverBetween` draws the line from centre to centre and takes the highest cover of the obstacles it crosses.

## Decisions to check

1. **Tiny creatures** take one square here, as in P5-1. The SRD gives Tiny a 2½-foot space; four of them can share a
   square, which the map can show later.
2. **An obstacle the attacker stands inside gives no cover**, because the SRD gives cover only against attacks from the
   far side. A target standing inside one gets its cover.
3. **Graze damage** is a description, not added to `damageParts`, since a miss deals no damage otherwise.
4. **Sap, Slow and Vex end times** are given as turn boundaries of the attacker for P5-4 to turn into effects.
5. **Grapple and shove save choice**: the target picks Strength or Dexterity, so the caller passes the total of the
   save it chose.
