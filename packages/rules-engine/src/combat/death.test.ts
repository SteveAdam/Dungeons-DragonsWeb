import { describe, expect, it } from 'vitest';
import { concentrationAfterConditions, concentrationAfterSave, concentrationCheck } from './concentration';
import { resolveDeathSave, stabilise, stabiliseWithMedicine, STABILIZE_DC } from './death';
import { heal, type DeathState, type Health } from './health';
import { startConcentration, type SpellDef } from '../spellcasting';

const dying = (successes = 0, failures = 0): DeathState => ({ status: 'dying', successes, failures });

/** Rolls a list of d20s in turn and returns each outcome and the final state. */
function saves(rolls: number[], from = dying()) {
  let state = from;
  const outcomes = rolls.map(d20 => {
    const r = resolveDeathSave(state, d20);
    state = r.state;
    return r.outcome;
  });
  return { state, outcomes };
}

describe('resolveDeathSave', () => {
  it('succeeds on 10 or higher and fails below', () => {
    expect(resolveDeathSave(dying(), 10)).toMatchObject({ outcome: 'success', state: dying(1, 0) });
    expect(resolveDeathSave(dying(), 9)).toMatchObject({ outcome: 'failure', state: dying(0, 1) });
  });

  it('makes the creature Stable on the third success, and resets both counts', () => {
    const { state, outcomes } = saves([12, 4, 15, 19]);
    expect(outcomes).toEqual(['success', 'failure', 'success', 'stable']);
    expect(state).toEqual({ status: 'stable', successes: 0, failures: 0 });
  });

  it('kills on the third failure, which need not be in a row', () => {
    const { state, outcomes } = saves([3, 11, 8, 14, 2]);
    expect(outcomes).toEqual(['failure', 'success', 'failure', 'success', 'dead']);
    expect(state.status).toBe('dead');
  });

  it('counts a natural 1 as two failures', () => {
    expect(resolveDeathSave(dying(), 1)).toMatchObject({ outcome: 'two_failures', state: dying(0, 2) });
  });

  it('kills with a natural 1 on one failure already', () => {
    expect(resolveDeathSave(dying(1, 1), 1)).toMatchObject({ outcome: 'dead', state: { status: 'dead', failures: 3 } });
  });

  it('gives back 1 hit point on a natural 20, and healing that point wakes the creature', () => {
    const r = resolveDeathSave(dying(1, 2), 20);
    expect(r).toMatchObject({ outcome: 'regains_1_hp', regainHp: 1 });
    const body: Health = { hp: 0, max: 20, temp: 0, resistances: [], vulnerabilities: [], immunities: [] };
    const woken = heal(body, r.regainHp, r.state);
    expect(woken.health.hp).toBe(1);
    expect(woken.death.status).toBe('up');
    expect(woken.events).toContainEqual({ kind: 'condition_removed', condition: 'unconscious' });
  });

  it('judges 1 and 20 by the face shown even with a bonus to the total', () => {
    expect(resolveDeathSave(dying(), 21, 20).outcome).toBe('regains_1_hp');
    expect(resolveDeathSave(dying(), 12, 10).outcome).toBe('success');
  });

  it('refuses a save from a creature that is not dying, and a die that cannot exist', () => {
    expect(() => resolveDeathSave({ status: 'stable', successes: 0, failures: 0 }, 12)).toThrow(/dying/);
    expect(() => resolveDeathSave(dying(), 0)).toThrow(RangeError);
  });
});

describe('stabilising', () => {
  it('needs DC 10 on the Wisdom (Medicine) check', () => {
    expect(STABILIZE_DC).toBe(10);
    expect(stabiliseWithMedicine(dying(1, 2), 9)).toEqual({ state: dying(1, 2), ok: false });
    expect(stabiliseWithMedicine(dying(1, 2), 10)).toEqual({
      state: { status: 'stable', successes: 0, failures: 0 },
      ok: true,
    });
  });

  it('by a spell or feature leaves anyone not dying as they are', () => {
    const up: DeathState = { status: 'up', successes: 0, failures: 0 };
    expect(stabilise(up)).toBe(up);
    expect(stabilise(dying(0, 2)).status).toBe('stable');
  });
});

describe('Concentration', () => {
  it.each([
    [5, 10],
    [20, 10],
    [21, 10],
    [22, 11],
    [62, 30],
  ])('after %i damage the save is DC %i', (damage, dc) => {
    expect(concentrationCheck(damage)).toEqual({ ability: 'con', dc });
  });

  it('ends when the caster is Incapacitated, Unconscious or dead, and not otherwise', () => {
    const on = { spellId: 'bless' };
    expect(concentrationAfterConditions(on, { conditions: ['incapacitated'] })).toEqual({
      state: { spellId: null },
      ended: 'bless',
    });
    expect(concentrationAfterConditions(on, { conditions: ['unconscious'] }).ended).toBe('bless');
    expect(concentrationAfterConditions(on, { dead: true }).ended).toBe('bless');
    expect(concentrationAfterConditions(on, { conditions: ['prone', 'poisoned'] })).toEqual({ state: on, ended: null });
  });

  it('ends on a failed save only', () => {
    expect(concentrationAfterSave({ spellId: 'haste' }, true).ended).toBeNull();
    expect(concentrationAfterSave({ spellId: 'haste' }, false).ended).toBe('haste');
  });

  it('ends the old spell when a new Concentration spell starts (P2-5)', () => {
    const web = { id: 'web', concentration: true } as SpellDef;
    expect(startConcentration({ spellId: 'bless' }, web)).toEqual({ state: { spellId: 'web' }, ended: 'bless' });
  });
});
