// P5-3: making an attack: who may attack whom, the odds before the roll, and the result after it.
//
// This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast
// LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons
// Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
import { unseenAttackerReason, unseenTargetReason, type Sight } from '../senses';
import { conditionEffects, type Condition } from '../conditions';
import { critChance, rangeBand, resolveRollMode, type RangeBand, type ResolvedRollMode } from '../core';
import { successChanceWithDice, type BonusDie } from '../dice';
import type { WeaponDef, WeaponMastery, WeaponProfile } from '../equipment';
import { COVER_BONUS, type CoverLevel } from './cover';
import { doubleDice, type DamagePart, type DamageType } from './health';
import { masteryOutcome, type MasteryOutcome } from './mastery';
import type { CreatureSize } from './types';

export interface AttackProfile {
  name: string;
  kind: 'melee' | 'ranged';
  /** Everything added to the d20: ability modifier, Proficiency Bonus if proficient, magic. */
  attackBonus: number;
  /** The ability modifier used for the attack roll (Graze and Topple need it). */
  abilityModifier: number;
  /** Each damage part: its dice, its type, and the flat modifier added to it once (not doubled on a Critical Hit). */
  damage: readonly { dice: string; type: DamageType; modifier: number }[];
  /** Melee reach in feet. Default 5. */
  reachFt?: number;
  /** Normal and long range in feet, for ranged and thrown attacks. */
  range?: { normal: number; long: number } | null;
  mastery?: WeaponMastery | null;
  /** Reasons for Advantage or Disadvantage the attack brings itself (a Heavy weapon without the score for it). */
  advantage?: readonly string[];
  disadvantage?: readonly string[];
}

/**
 * An attack with a weapon, from its profile (equipment.ts). A thrown melee weapon is a ranged attack with the same
 * modifier. The extra attack of the Light property adds no ability modifier to its damage unless it is negative.
 */
export function weaponAttack(
  weapon: WeaponDef,
  profile: WeaponProfile,
  options: {
    proficient: boolean;
    proficiencyBonus: number;
    magicBonus?: number;
    thrown?: boolean;
    lightExtraAttack?: boolean;
  },
): AttackProfile {
  const ranged = weapon.kind === 'ranged' || !!options.thrown;
  return {
    name: weapon.name,
    kind: ranged ? 'ranged' : 'melee',
    attackBonus: profile.modifier + (options.proficient ? options.proficiencyBonus : 0) + (options.magicBonus ?? 0),
    abilityModifier: profile.modifier,
    damage: [
      {
        dice: profile.damageDice,
        type: profile.damageType as DamageType,
        modifier:
          (options.lightExtraAttack ? Math.min(0, profile.modifier) : profile.modifier) + (options.magicBonus ?? 0),
      },
    ],
    reachFt: profile.reachFt ?? undefined,
    range: ranged ? profile.range : null,
    mastery: profile.mastery,
    disadvantage: profile.disadvantage,
  };
}

export interface AttackerState {
  id: string;
  conditions?: readonly Condition[];
  exhaustion?: number;
  proficiencyBonus: number;
  /** Weapon masteries the attacker has unlocked (from the sheet; none until a class gives them). */
  masteries?: readonly WeaponMastery[];
  /** Hidden (the Hide action): the target cannot see it. Attacking ends the hiding, hit or miss. */
  hidden?: boolean;
  /** Can see Invisible creatures (Truesight, See Invisibility). */
  seesInvisible?: boolean;
  /** Who is grappling the attacker, if anyone. */
  grapplerId?: string | null;
  /** A Sap hit is on the attacker: Disadvantage on its next attack roll. */
  sapped?: boolean;
  /** Targets the attacker has Vex Advantage against. */
  vexing?: readonly string[];
}

export interface TargetState {
  id: string;
  ac: number;
  size: CreatureSize;
  conditions?: readonly Condition[];
  /** Dodging (P5-1 isDodging): attackers it can see roll with Disadvantage. */
  dodging?: boolean;
  /** An ally's Help action distracts this target for this attack. */
  helped?: boolean;
  /** Whether the target can see the attacker. Default true. */
  canSeeAttacker?: boolean;
  /** Whether the attacker can see the target. Default true. */
  seenByAttacker?: boolean;
  seesInvisible?: boolean;
}

export interface AttackInput {
  attacker: AttackerState;
  target: TargetState;
  attack: AttackProfile;
  /** Between the two creatures' spaces (grid.ts distanceBetween). */
  distanceFt: number;
  /** For a ranged attack: an enemy within 5 feet of the attacker sees it and is not Incapacitated. */
  hostileWithin5ft?: boolean;
  cover?: CoverLevel;
  /** Bless, Bane and the like. */
  bonusDice?: readonly BonusDie[];
  /**
   * P6-10: what light and senses allow (vision.ts canSee). An unseen target gives Disadvantage and an attacker the
   * target cannot see gives Advantage, each with the reason in words.
   */
  vision?: { attackerSees: Sight; targetSees: Sight };
}

export interface AttackSetup {
  allowed: boolean;
  /** Why the attack cannot be made. */
  refusal: string | null;
  mode: ResolvedRollMode;
  /** What is added to the d20: the attack bonus with Exhaustion's penalty. */
  bonus: number;
  /** Armour class with cover. */
  targetAc: number;
  cover: CoverLevel;
  coverBonus: number;
  band: RangeBand['band'] | 'reach';
  /** Any hit is a Critical Hit (a Paralyzed or Unconscious target within 5 feet). */
  critOnHit: boolean;
  notes: string[];
}

/** Everything about an attack that is known before the dice: whether it may be made, and its roll mode. */
export function attackSetup(input: AttackInput): AttackSetup {
  const { attacker, target, attack, distanceFt } = input;
  const cover = input.cover ?? 'none';
  const within5 = distanceFt <= 5;
  const advantage: string[] = [...(attack.advantage ?? [])];
  const disadvantage: string[] = [...(attack.disadvantage ?? [])];
  const notes: string[] = [];
  let refusal: string | null = null;
  let band: AttackSetup['band'] = 'reach';

  const self = conditionEffects(
    { conditions: attacker.conditions ?? [], exhaustion: attacker.exhaustion ?? 0 },
    {
      role: 'self',
      kind: 'attack',
      targetIsGrappler: attacker.grapplerId ? attacker.grapplerId === target.id : undefined,
      targetCanSeeYou: !!target.seesInvisible,
    },
  );
  const against = conditionEffects(
    { conditions: target.conditions ?? [], exhaustion: 0 },
    { role: 'against', kind: 'attack', attackerWithin5ft: within5, attackerCanSeeYou: !!attacker.seesInvisible },
  );
  advantage.push(...self.advantage, ...against.advantage);
  disadvantage.push(...self.disadvantage, ...against.disadvantage);
  notes.push(...self.notes);
  if (self.cannotAct) refusal = 'The attacker cannot take actions.';

  if (attack.kind === 'ranged') {
    if (!attack.range) refusal ??= `${attack.name} has no range.`;
    else {
      const r = rangeBand({
        distanceFt,
        normalFt: attack.range.normal,
        longFt: attack.range.long,
        hostileWithin5ft: !!input.hostileWithin5ft,
      });
      band = r.band;
      if (r.band === 'out') refusal ??= `Out of range: ${distanceFt} ft is beyond ${attack.range.long} ft.`;
      disadvantage.push(...r.disadvantageReasons);
    }
  } else if (distanceFt > (attack.reachFt ?? 5)) {
    refusal ??= `Out of reach: ${distanceFt} ft is beyond ${attack.reachFt ?? 5} ft.`;
  }

  if (cover === 'total') refusal ??= 'The target has Total Cover and cannot be targeted.';

  if (attacker.hidden) {
    advantage.push('Hidden: the target cannot see the attacker');
    notes.push('Attacking gives away the attacker’s position, hit or miss.');
  } else if (input.vision && !input.vision.targetSees.sees)
    advantage.push(unseenAttackerReason(input.vision.targetSees));
  else if (target.canSeeAttacker === false) advantage.push('Unseen attacker');
  if (input.vision && !input.vision.attackerSees.sees) disadvantage.push(unseenTargetReason(input.vision.attackerSees));
  else if (target.seenByAttacker === false) disadvantage.push('Unseen target');
  const targetSeesAttacker = target.canSeeAttacker !== false && input.vision?.targetSees.sees !== false;
  if (target.dodging && targetSeesAttacker && !attacker.hidden) disadvantage.push('Dodging target');
  if (target.helped) advantage.push('Help: an ally distracts the target');
  if (attacker.vexing?.includes(target.id)) advantage.push('Vex: advantage on this attack');
  if (attacker.sapped) disadvantage.push('Sap: disadvantage on the next attack');

  const coverBonus = cover === 'total' ? 0 : COVER_BONUS[cover];
  return {
    allowed: refusal === null,
    refusal,
    mode: resolveRollMode({ advantage, disadvantage }),
    bonus: attack.attackBonus + self.d20Penalty,
    targetAc: target.ac + coverBonus,
    cover,
    coverBonus,
    band,
    critOnHit: against.critOnHit,
    notes,
  };
}

export interface AttackPreview {
  allowed: boolean;
  refusal: string | null;
  /** The chance to hit, 0 when the attack cannot be made. */
  chance: number;
  /** The chance of a Critical Hit. */
  critChance: number;
  /** The number the d20 must show (before bonus dice). */
  needed: number;
  /** The attack bonus the roll will add (P5-6: the screen shows it even when the odds are hidden). */
  bonus: number;
  mode: ResolvedRollMode;
  band: AttackSetup['band'];
  cover: CoverLevel;
  coverBonus: number;
  notes: string[];
}

/** The odds of an attack, without rolling: for the screen before the player commits. */
export function attackPreview(input: AttackInput): AttackPreview {
  const s = attackSetup(input);
  const chance = s.allowed
    ? successChanceWithDice({
        kind: 'attack',
        bonus: s.bonus,
        target: s.targetAc,
        mode: s.mode.mode,
        bonusDice: input.bonusDice ?? [],
      }).final
    : 0;
  return {
    allowed: s.allowed,
    refusal: s.refusal,
    chance,
    critChance: !s.allowed ? 0 : s.critOnHit ? chance : critChance(s.mode.mode),
    needed: s.targetAc - s.bonus,
    bonus: s.bonus,
    mode: s.mode,
    band: s.band,
    cover: s.cover,
    coverBonus: s.coverBonus,
    notes: s.notes,
  };
}

/** The damage dice to roll for each part: doubled on a Critical Hit. */
export const damageDice = (attack: AttackProfile, critical: boolean): string[] =>
  attack.damage.map(p => (critical ? doubleDice(p.dice) : p.dice));

export interface AttackRolls {
  /** One d20, or two when the roll has Advantage or Disadvantage. */
  d20: readonly number[];
  /** The total of the bonus dice (Bless), if any. */
  bonusDice?: number;
  /** For each damage part, the total its dice showed (from damageDice). Needed when the attack hits. */
  damage?: readonly number[];
}

export interface AttackResult {
  allowed: boolean;
  refusal: string | null;
  hit: boolean;
  critical: boolean;
  /** A natural 1: a miss whatever the total. */
  fumble: boolean;
  /** The d20 kept. */
  natural: number;
  total: number;
  /** The armour class to reach, with cover. */
  needed: number;
  mode: ResolvedRollMode;
  /** Ready for applyDamage; empty on a miss (Graze damage is in mastery). */
  damageParts: DamagePart[];
  mastery: MasteryOutcome | null;
  notes: string[];
}

/**
 * Resolves an attack from the dice rolled. A natural 20 always hits and is a Critical Hit; a natural 1 always
 * misses; otherwise the total must reach the armour class plus cover. Throws when the dice do not fit the roll
 * (two d20s for Advantage or Disadvantage, one damage total per part on a hit).
 */
export function resolveAttack(input: AttackInput, rolls: AttackRolls): AttackResult {
  const s = attackSetup(input);
  const base = { allowed: s.allowed, refusal: s.refusal, needed: s.targetAc, mode: s.mode, notes: s.notes };
  if (!s.allowed) {
    return {
      ...base,
      hit: false,
      critical: false,
      fumble: false,
      natural: 0,
      total: 0,
      damageParts: [],
      mastery: null,
    };
  }
  const want = s.mode.mode === 'normal' ? 1 : 2;
  if (rolls.d20.length < want) throw new Error(`This attack rolls ${want} d20s.`);
  for (const d of rolls.d20)
    if (!Number.isInteger(d) || d < 1 || d > 20) throw new RangeError(`A d20 cannot show ${d}`);
  const natural =
    s.mode.mode === 'advantage'
      ? Math.max(...rolls.d20.slice(0, 2))
      : s.mode.mode === 'disadvantage'
        ? Math.min(...rolls.d20.slice(0, 2))
        : rolls.d20[0];
  const total = natural + s.bonus + (rolls.bonusDice ?? 0);
  const fumble = natural === 1;
  const hit = natural === 20 || (!fumble && total >= s.targetAc);
  const critical = hit && (natural === 20 || s.critOnHit);

  let damageParts: DamagePart[] = [];
  if (hit) {
    const dice = rolls.damage ?? [];
    if (dice.length < input.attack.damage.length) throw new Error('Roll the damage of every part of the attack.');
    damageParts = input.attack.damage.map((p, i) => ({ amount: Math.max(0, dice[i] + p.modifier), type: p.type }));
  }
  const mastery = masteryOutcome({
    mastery: input.attack.mastery,
    masteries: input.attacker.masteries,
    attackerId: input.attacker.id,
    targetId: input.target.id,
    targetSize: input.target.size,
    melee: input.attack.kind === 'melee',
    hit,
    dealtDamage: damageParts.some(p => p.amount > 0),
    abilityModifier: input.attack.abilityModifier,
    proficiencyBonus: input.attacker.proficiencyBonus,
    damageType: input.attack.damage[0]?.type ?? 'bludgeoning',
  });
  return { ...base, hit, critical, fumble, natural, total, damageParts, mastery };
}

/**
 * The extra attack of the Light property: after taking the Attack action and attacking with a Light weapon, one
 * attack with a different Light weapon, as a Bonus Action, or as part of the Attack action once a turn with Nick.
 */
export function lightExtraAttack(input: {
  tookAttackAction: boolean;
  attackedWithLight: boolean;
  otherWeaponLight: boolean;
  sameWeapon: boolean;
  /** The Nick mastery applies (and the attacker has unlocked it). */
  nick: boolean;
  nickUsedThisTurn: boolean;
  bonusActionLeft: boolean;
}): { allowed: boolean; cost: 'attack_action' | 'bonus_action' | null; reason: string | null } {
  const refuse = (reason: string) => ({ allowed: false, cost: null, reason });
  if (!input.tookAttackAction || !input.attackedWithLight)
    return refuse('Attack with a Light weapon using the Attack action first.');
  if (!input.otherWeaponLight || input.sameWeapon) return refuse('The extra attack needs a different Light weapon.');
  if (input.nick && !input.nickUsedThisTurn) return { allowed: true, cost: 'attack_action', reason: null };
  if (!input.bonusActionLeft) return refuse('No Bonus Action left this turn.');
  return { allowed: true, cost: 'bonus_action', reason: null };
}
