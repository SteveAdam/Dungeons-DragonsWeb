import { describe, expect, it } from 'vitest';
import { describeLogEntry, describeUse, plural } from './featureUseText';

describe('describeUse and describeLogEntry', () => {
  it('counts in words', () => {
    expect(plural(1, 'hit point')).toBe('1 hit point');
    expect(plural(3, 'Focus Point')).toBe('3 Focus Points');
  });

  it('a healing feature outside combat says what it healed', () => {
    expect(describeUse('Second Wind', { roll: 7, die: 'd10', bonus: 3, healed: 10, applied: true })).toBe(
      'Second Wind: rolled 7 on the d10 + 3 = 10 hit points regained.',
    );
  });

  it('says what each kind of use did', () => {
    expect(
      describeUse('Uncanny Metabolism', { roll: 3, die: 'd6', bonus: 2, healed: 5, applied: true, focusPointsBack: 2 }),
    ).toBe('Uncanny Metabolism: 2 Focus Points back; rolled 3 on the d6 + 2 = 5 hit points regained.');
    expect(describeUse('Magical Cunning', { regained: 1 })).toBe('Magical Cunning: 1 Pact Magic slot back.');
    expect(describeUse('Magical Cunning', { regained: 0 })).toBe('Magical Cunning: no Pact Magic slot was expended.');
    expect(describeUse('Rage', {})).toBe('Rage used. Apply the effect by hand.');
    expect(
      describeLogEntry({
        id: 'x',
        feature: 'Rage',
        kind: 'give_back',
        amount: -1,
        usedAfter: 0,
        result: {},
        createdAt: '',
      }),
    ).toBe('Rage: the DM gave 1 back.');
    expect(
      describeLogEntry({
        id: 'x',
        feature: 'Lay On Hands',
        kind: 'use',
        amount: 4,
        usedAfter: 4,
        result: {},
        createdAt: '',
      }),
    ).toBe('Lay On Hands used. Apply the effect by hand. (4 spent)');
  });
});
