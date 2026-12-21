import { describe, expect, it } from 'vitest';
import { conditionEffects } from '../conditions';
import { initiativeMode, sortInitiative, SURPRISED } from './initiative';
import type { Combatant } from './types';

const fighter = (id: string, initiative: number, dexScore = 10, extra: Partial<Combatant> = {}): Combatant => ({
  id,
  name: id,
  side: 'party',
  kind: 'character',
  initiative,
  dexScore,
  speed: 30,
  size: 'medium',
  defeated: false,
  removed: false,
  ...extra,
});

const ids = (list: Combatant[]) => list.map(c => c.id);

describe('initiativeMode', () => {
  it('gives a surprised combatant Disadvantage', () => {
    const r = initiativeMode(true);
    expect(r.mode).toBe('disadvantage');
    expect(r.reasons).toEqual([{ text: SURPRISED, kind: 'disadvantage', cancelled: false }]);
  });

  it('is a normal roll when nobody is surprised', () => {
    expect(initiativeMode(false).mode).toBe('normal');
  });

  it('lets Advantage from being Invisible cancel the surprise', () => {
    const invisible = conditionEffects(
      { conditions: ['invisible'], exhaustion: 0 },
      { role: 'self', kind: 'check', initiative: true },
    );
    const r = initiativeMode(true, invisible);
    expect(r.mode).toBe('normal');
    expect(r.reasons.every(x => x.cancelled)).toBe(true);
  });

  it('does not stack two sources of Disadvantage (surprised and Incapacitated)', () => {
    const r = initiativeMode(true, { advantage: [], disadvantage: ['Incapacitated'] });
    expect(r.mode).toBe('disadvantage');
    expect(r.reasons).toHaveLength(2);
  });
});

describe('sortInitiative', () => {
  it('ranks from highest to lowest Initiative', () => {
    expect(ids(sortInitiative([fighter('a', 8), fighter('b', 19), fighter('c', 12)]))).toEqual(['b', 'c', 'a']);
  });

  it('breaks a tie by the higher Dexterity score', () => {
    expect(ids(sortInitiative([fighter('slow', 15, 10), fighter('quick', 15, 16)]))).toEqual(['quick', 'slow']);
  });

  it('follows the DM’s order when Initiative and Dexterity are both tied', () => {
    const tied = [fighter('a', 12, 14), fighter('b', 12, 14), fighter('c', 12, 14)];
    expect(ids(sortInitiative(tied, ['c', 'a', 'b']))).toEqual(['c', 'a', 'b']);
  });

  it('puts combatants the DM listed before tied ones left out', () => {
    const tied = [fighter('a', 12), fighter('b', 12), fighter('c', 12)];
    expect(ids(sortInitiative(tied, ['b']))).toEqual(['b', 'a', 'c']);
  });

  it('never lets the manual order beat a higher Initiative', () => {
    expect(ids(sortInitiative([fighter('a', 10), fighter('b', 20)], ['a', 'b']))).toEqual(['b', 'a']);
  });

  it('is stable: an unbroken tie keeps the given order, and sorting twice changes nothing', () => {
    const list = [fighter('x', 9), fighter('y', 9), fighter('z', 9)];
    const once = sortInitiative(list);
    expect(ids(once)).toEqual(['x', 'y', 'z']);
    expect(ids(sortInitiative(once))).toEqual(ids(once));
  });

  it('does not change the array it is given', () => {
    const list = [fighter('a', 1), fighter('b', 2)];
    sortInitiative(list);
    expect(ids(list)).toEqual(['a', 'b']);
  });
});
