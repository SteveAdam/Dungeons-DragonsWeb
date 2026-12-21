import { describe, expect, it } from 'vitest';
import type { CombatMark } from '../../../data/combat';
import { dmView, HOUND, TAMSIN } from '../../../test/dmCombat';
import { dmPrompts, moveItem, timerText } from './dmText';

const names = { t: 'Tamsin', h1: 'Mirehound' };
const mark = (over: Partial<CombatMark>): CombatMark => ({
  id: 'm1',
  kind: 'condition',
  sourceId: 'h1',
  targetId: 't',
  at: 'start_of_turn',
  combatantId: 'h1',
  turnsFromNow: 0,
  condition: 'frightened',
  ...over,
});

describe('timerText', () => {
  it('says how long a timed condition lasts, and its save', () => {
    expect(timerText(mark({ turnsFromNow: 2 }), names)).toBe('for 3 more rounds');
    expect(timerText(mark({}), names)).toBe('for 1 more round');
    expect(timerText(mark({ at: 'end_of_turn', combatantId: 't' }), names)).toBe('until the end of Tamsin’s turn');
    expect(timerText(mark({ endless: true, save: { ability: 'wis', dc: 14 } }), names)).toBe(
      'save DC 14 WIS at the end of each turn',
    );
  });
});

describe('moveItem', () => {
  it('moves one item and leaves a move out of range alone', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(moveItem(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(['a', 'b'], 0, 5)).toEqual(['a', 'b']);
  });
});

describe('dmPrompts', () => {
  const due = {
    seq: 5,
    kind: 'save_due',
    payload: { markId: 'm1', name: 'Tamsin', condition: 'frightened', ability: 'wis', dc: 14 },
    createdAt: '',
    roll: null,
    visibility: 'dm' as const,
  };
  const turn = (seq: number) => ({
    seq,
    kind: 'turn',
    payload: {},
    createdAt: '',
    roll: null,
    visibility: 'public' as const,
  });

  it('a save due from the turn that just ended, while its timer lasts and until it is rolled', () => {
    const v = dmView({ log: [turn(4), due] }, { marks: [mark({ endless: true, save: { ability: 'wis', dc: 14 } })] });
    expect(dmPrompts(v)).toEqual([expect.objectContaining({ kind: 'save', markId: 'm1', dc: 14 })]);
    // rolled already
    const rolled = { ...due, seq: 7, kind: 'condition_save', payload: { markId: 'm1' } };
    expect(dmPrompts({ ...v, log: [turn(4), due, rolled] })).toEqual([]);
    // the timer is gone
    expect(dmPrompts({ ...v, combat: { ...v.combat, marks: [] } })).toEqual([]);
    // an older turn's save is not due now
    expect(dmPrompts({ ...v, log: [turn(4), due, turn(8)] })).toEqual([]);
  });

  it('Concentration saves waiting, and what ended at this turn', () => {
    const conc = { ...TAMSIN, concentration: { spellId: 'bless', pendingDc: 10 } };
    const ended = {
      seq: 4,
      kind: 'condition_ended',
      payload: { name: 'Tamsin', condition: 'prone' },
      createdAt: '',
      roll: null,
      visibility: 'public' as const,
    };
    const v = dmView({ combatants: [conc, HOUND], log: [turn(3), ended] });
    expect(dmPrompts(v).map(p => p.kind)).toEqual(['concentration', 'ended']);
  });

  it('an Opportunity Attack only while the attacker still has its reaction', () => {
    const oa = {
      seq: 4,
      kind: 'opportunity',
      payload: { moverId: 't', mover: 'Tamsin', attackers: [{ combatantId: 'h1', name: 'Mirehound' }] },
      createdAt: '',
      roll: null,
      visibility: 'dm' as const,
    };
    expect(dmPrompts(dmView({ log: [turn(3), oa] }))).toEqual([
      expect.objectContaining({ kind: 'opportunity', attackerId: 'h1', moverId: 't' }),
    ]);
    const spent = { ...HOUND, resources: { ...HOUND.resources, reactions: 0 } };
    expect(dmPrompts(dmView({ combatants: [TAMSIN, spent], log: [turn(3), oa] }))).toEqual([]);
  });
});
