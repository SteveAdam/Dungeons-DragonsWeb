// P5-3: the Unarmed Strike's three options (damage, grapple, shove) and the rules of grappling.
//
// This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast
// LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons
// Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
import type { AttackProfile } from './attack';
import { sizeRank } from './mastery';
import type { CreatureSize } from './types';

/** Damage: an attack roll with Strength and Proficiency; on a hit, 1 plus the Strength modifier, Bludgeoning. */
export function unarmedStrike(strengthModifier: number, proficiencyBonus: number): AttackProfile {
  return {
    name: 'Unarmed Strike',
    kind: 'melee',
    attackBonus: strengthModifier + proficiencyBonus,
    abilityModifier: strengthModifier,
    // a fixed 1, not a die: "1" doubles to "1" on a Critical Hit
    damage: [{ dice: '1', type: 'bludgeoning', modifier: strengthModifier }],
    reachFt: 5,
  };
}

/** The DC of the save against a grapple or shove, and of escaping the grapple: 8 + Strength modifier + Proficiency. */
export const unarmedSaveDc = (strengthModifier: number, proficiencyBonus: number) =>
  8 + strengthModifier + proficiencyBonus;

/** The target may be at most one size larger than the attacker. */
export const sizeAllows = (attacker: CreatureSize, target: CreatureSize) => sizeRank(target) - sizeRank(attacker) <= 1;

export interface UnarmedOptionInput {
  attackerSize: CreatureSize;
  targetSize: CreatureSize;
  /** Within 5 feet. */
  distanceFt: number;
  /** Grappling needs a free hand (or the body part a stat block names). */
  handFree?: boolean;
}

/** Whether a grapple can be tried, and why not. */
export function canGrapple(input: UnarmedOptionInput): { ok: boolean; reason: string | null } {
  if (input.distanceFt > 5) return { ok: false, reason: 'The target must be within 5 feet.' };
  if (!sizeAllows(input.attackerSize, input.targetSize))
    return { ok: false, reason: 'The target is more than one size larger.' };
  if (input.handFree === false) return { ok: false, reason: 'A free hand is needed to grapple.' };
  return { ok: true, reason: null };
}

/** Whether a shove can be tried, and why not. */
export function canShove(input: UnarmedOptionInput): { ok: boolean; reason: string | null } {
  if (input.distanceFt > 5) return { ok: false, reason: 'The target must be within 5 feet.' };
  if (!sizeAllows(input.attackerSize, input.targetSize))
    return { ok: false, reason: 'The target is more than one size larger.' };
  return { ok: true, reason: null };
}

/**
 * A grapple: the target makes a Strength or Dexterity save (its choice: pass the one it picked) against the DC. On a
 * failure it is Grappled, and the same DC is the one to escape.
 */
export function resolveGrapple(
  dc: number,
  targetSaveTotal: number,
): { grappled: boolean; condition: 'grappled' | null; escapeDc: number } {
  const grappled = targetSaveTotal < dc;
  return { grappled, condition: grappled ? 'grappled' : null, escapeDc: dc };
}

/** A shove: on a failed save the attacker pushes the target 5 feet away or knocks it Prone, as it chose. */
export function resolveShove(
  dc: number,
  targetSaveTotal: number,
  choice: 'push' | 'prone',
): { succeeded: boolean; pushFt: number; condition: 'prone' | null } {
  const succeeded = targetSaveTotal < dc;
  return {
    succeeded,
    pushFt: succeeded && choice === 'push' ? 5 : 0,
    condition: succeeded && choice === 'prone' ? 'prone' : null,
  };
}

/** Escaping: the Grappled creature's action, a Strength (Athletics) or Dexterity (Acrobatics) check against the DC. */
export const escapeGrapple = (escapeDc: number, checkTotal: number) => checkTotal >= escapeDc;

/**
 * Whether a grapple ends by itself: the grappler is Incapacitated, or the two are farther apart than the grapple's
 * range (5 feet for an Unarmed Strike). The grappler can also let go at any time.
 */
export function grappleEnds(input: { grapplerIncapacitated: boolean; distanceFt: number; rangeFt?: number }): boolean {
  return input.grapplerIncapacitated || input.distanceFt > (input.rangeFt ?? 5);
}

/**
 * Feet of movement each foot costs a grappler dragging or carrying the creature it grapples: 2, unless the creature
 * is Tiny or two or more sizes smaller.
 */
export function dragCostPerFoot(grappler: CreatureSize, grappled: CreatureSize): number {
  return grappled === 'tiny' || sizeRank(grappler) - sizeRank(grappled) >= 2 ? 1 : 2;
}
