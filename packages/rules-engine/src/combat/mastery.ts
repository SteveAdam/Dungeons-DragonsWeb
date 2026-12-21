// P5-3: the eight Weapon Mastery properties of the 2024 rules, as descriptions of what happens. The engine says
// what a mastery allows; the screen asks the player whether to use it ("you can push...") and P5-4 applies it.
//
// This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast
// LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons
// Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
import type { WeaponMastery } from '../equipment';
import type { DamagePart, DamageType } from './health';
import type { CreatureSize } from './types';

export const SIZE_ORDER: readonly CreatureSize[] = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'];
export const sizeRank = (size: CreatureSize) => SIZE_ORDER.indexOf(size);

/** When a mastery's effect ends: at the start or end of the attacker's turn, this one (0) or the next (1). */
export interface MasteryUntil {
  at: 'start_of_turn' | 'end_of_turn';
  combatantId: string;
  /**
   * Turn ends of the attacker to let pass first. Vex lasts "before the end of your next turn", so the end of the
   * current turn (0) does not end it: turnsFromNow is 1. "Until the start of your next turn" needs 0, since the next
   * start of the attacker's turn is that turn.
   */
  turnsFromNow: 0 | 1;
}

export type MasteryOutcome =
  | {
      kind: 'cleave';
      /** One more melee attack roll with the weapon, against a creature within 5 feet of the target and in reach. */
      extraAttack: { nearTargetId: string; withinFt: 5; damageModifier: number };
      oncePerTurn: true;
    }
  | { kind: 'graze'; damage: DamagePart | null }
  | { kind: 'nick'; extraLightAttackInAttackAction: true; oncePerTurn: true }
  | { kind: 'push'; targetId: string; upToFt: 10; straightAway: true }
  | { kind: 'sap'; targetId: string; disadvantageOnNextAttack: true; until: MasteryUntil }
  | { kind: 'slow'; targetId: string; speedReductionFt: 10; until: MasteryUntil }
  | { kind: 'topple'; targetId: string; save: { ability: 'con'; dc: number }; onFail: 'prone' }
  | { kind: 'vex'; targetId: string; advantageOnNextAttackAgainst: string; until: MasteryUntil };

export interface MasteryInput {
  mastery: WeaponMastery | null | undefined;
  /** The masteries the attacker has unlocked, from the sheet. None by default. */
  masteries?: readonly WeaponMastery[];
  attackerId: string;
  targetId: string;
  targetSize: CreatureSize;
  melee: boolean;
  hit: boolean;
  /** The hit dealt some damage (before the target's Resistance or Immunity, which the caller may check later). */
  dealtDamage: boolean;
  /** The ability modifier used for the attack roll. */
  abilityModifier: number;
  proficiencyBonus: number;
  damageType: DamageType;
}

/** Only a character with a feature that unlocks the weapon's mastery may use it. */
export const canUseMastery = (mastery: WeaponMastery | null | undefined, masteries: readonly WeaponMastery[] = []) =>
  !!mastery && masteries.includes(mastery);

/** What the weapon's mastery offers after this attack, or null when it offers nothing. */
export function masteryOutcome(input: MasteryInput): MasteryOutcome | null {
  const { mastery, attackerId, targetId, hit } = input;
  if (!mastery || !canUseMastery(mastery, input.masteries)) return null;
  switch (mastery) {
    case 'cleave':
      return hit && input.melee
        ? {
            kind: 'cleave',
            extraAttack: { nearTargetId: targetId, withinFt: 5, damageModifier: Math.min(0, input.abilityModifier) },
            oncePerTurn: true,
          }
        : null;
    case 'graze':
      if (hit) return null;
      return {
        kind: 'graze',
        damage: input.abilityModifier > 0 ? { amount: input.abilityModifier, type: input.damageType } : null,
      };
    case 'nick':
      return { kind: 'nick', extraLightAttackInAttackAction: true, oncePerTurn: true };
    case 'push':
      return hit && sizeRank(input.targetSize) <= sizeRank('large')
        ? { kind: 'push', targetId, upToFt: 10, straightAway: true }
        : null;
    case 'sap':
      return hit
        ? {
            kind: 'sap',
            targetId,
            disadvantageOnNextAttack: true,
            until: { at: 'start_of_turn', combatantId: attackerId, turnsFromNow: 0 },
          }
        : null;
    case 'slow':
      return hit && input.dealtDamage
        ? {
            kind: 'slow',
            targetId,
            speedReductionFt: 10,
            until: { at: 'start_of_turn', combatantId: attackerId, turnsFromNow: 0 },
          }
        : null;
    case 'topple':
      return hit
        ? {
            kind: 'topple',
            targetId,
            save: { ability: 'con', dc: 8 + input.abilityModifier + input.proficiencyBonus },
            onFail: 'prone',
          }
        : null;
    case 'vex':
      return hit && input.dealtDamage
        ? {
            kind: 'vex',
            targetId,
            advantageOnNextAttackAgainst: targetId,
            until: { at: 'end_of_turn', combatantId: attackerId, turnsFromNow: 1 },
          }
        : null;
  }
}

/**
 * Slow never takes more than 10 feet, however many Slow hits land: the total reduction from several of them.
 */
export const slowReductionFt = (slowHits: number) => (slowHits > 0 ? 10 : 0);
