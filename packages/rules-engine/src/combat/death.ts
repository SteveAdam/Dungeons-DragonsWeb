// P5-2: Death Saving Throws and stabilising a creature at 0 hit points.
//
// This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast
// LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons
// Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
import type { DeathState } from './health';

/** The DC of the Wisdom (Medicine) check, made with the Help action, that stabilises a creature at 0 hit points. */
export const STABILIZE_DC = 10;

export type DeathSaveOutcome = 'success' | 'failure' | 'two_failures' | 'stable' | 'dead' | 'regains_1_hp';

export interface DeathSaveResult {
  state: DeathState;
  outcome: DeathSaveOutcome;
  /** 1 on a natural 20: heal the creature by this much (heal() then wakes it and resets the saves). */
  regainHp: number;
}

/**
 * One Death Saving Throw, from the d20 as rolled (no modifiers unless a feature adds them: pass the total then,
 * and natural tells which face showed). 10 or higher succeeds; three successes make the creature Stable; three
 * failures kill it; a 1 counts as two failures; a 20 makes it regain 1 hit point. Throws if it is not dying.
 */
export function resolveDeathSave(state: DeathState, d20: number, natural: number = d20): DeathSaveResult {
  if (state.status !== 'dying') throw new Error('Only a dying creature makes Death Saving Throws.');
  if (!Number.isInteger(natural) || natural < 1 || natural > 20) throw new RangeError(`A d20 cannot show ${natural}`);
  if (natural === 20) {
    return { state: { status: 'dying', successes: 0, failures: 0 }, outcome: 'regains_1_hp', regainHp: 1 };
  }
  if (natural === 1 || d20 < 10) {
    const count = natural === 1 ? 2 : 1;
    const failures = Math.min(3, state.failures + count);
    if (failures >= 3) return { state: { ...state, status: 'dead', failures }, outcome: 'dead', regainHp: 0 };
    return { state: { ...state, failures }, outcome: count === 2 ? 'two_failures' : 'failure', regainHp: 0 };
  }
  const successes = state.successes + 1;
  // becoming Stable resets both counts
  if (successes >= 3) return { state: { status: 'stable', successes: 0, failures: 0 }, outcome: 'stable', regainHp: 0 };
  return { state: { ...state, successes }, outcome: 'success', regainHp: 0 };
}

/** Makes a dying creature Stable (a spell or feature that stabilises). Anything else is returned unchanged. */
export function stabilise(state: DeathState): DeathState {
  return state.status === 'dying' ? { status: 'stable', successes: 0, failures: 0 } : state;
}

/** The Help action's Wisdom (Medicine) check: a total of at least STABILIZE_DC makes the creature Stable. */
export function stabiliseWithMedicine(state: DeathState, checkTotal: number): { state: DeathState; ok: boolean } {
  const ok = state.status === 'dying' && checkTotal >= STABILIZE_DC;
  return { state: ok ? stabilise(state) : state, ok };
}
