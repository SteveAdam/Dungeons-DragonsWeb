// P5-2: keeping or losing Concentration in combat. Builds on the Concentration helpers of P2-5 (spellcasting.ts).
//
// This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast
// LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons
// Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
import type { Condition } from '../conditions';
import { concentrationSaveDc, loseConcentration, type ConcentrationState } from '../spellcasting';
import { cannotAct } from './economy';

/** The Constitution save after taking damage: DC 10 or half the damage (rounded down), whichever is higher, at most 30. */
export function concentrationCheck(damageDealt: number): { ability: 'con'; dc: number } {
  return { ability: 'con', dc: concentrationSaveDc(damageDealt) };
}

/**
 * Concentration ends when the creature is Incapacitated (or has a condition that includes it, such as Unconscious)
 * or dies. Returns the state unchanged, and ended null, when nothing ends.
 */
export function concentrationAfterConditions(
  state: ConcentrationState,
  creature: { conditions?: readonly Condition[]; dead?: boolean },
): { state: ConcentrationState; ended: string | null } {
  if (state.spellId === null) return { state, ended: null };
  if (creature.dead || cannotAct(creature.conditions)) return loseConcentration(state);
  return { state, ended: null };
}

/** A failed Concentration save ends the spell. */
export function concentrationAfterSave(
  state: ConcentrationState,
  saved: boolean,
): { state: ConcentrationState; ended: string | null } {
  return saved || state.spellId === null ? { state, ended: null } : loseConcentration(state);
}
