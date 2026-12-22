import { describe, expect, it } from 'vitest';
import { addDamage, combatSummary, NO_SOURCE, splitXp, xpNote } from './summary';

describe('splitXp', () => {
  it('shares whole numbers and leaves the remainder, as award_xp does', () => {
    expect(splitXp(450, 4)).toEqual({ each: 112, remainder: 2 });
    expect(splitXp(300, 3)).toEqual({ each: 100, remainder: 0 });
    expect(splitXp(5, 0)).toEqual({ each: 0, remainder: 5 });
    expect(() => splitXp(-1, 2)).toThrow(RangeError);
  });
});

describe('addDamage', () => {
  it('adds to the total and to the source', () => {
    const a = addDamage(null, 'x', 7);
    const b = addDamage(a, 'x', 3);
    const c = addDamage(b, null, 4);
    expect(c).toEqual({ taken: 14, from: { x: 10, [NO_SOURCE]: 4 } });
    expect(addDamage(c, 'x', 0)).toBe(c);
  });
});

describe('combatSummary', () => {
  // made-up creatures
  const list = [
    {
      id: 'a',
      name: 'Aldric',
      kind: 'character' as const,
      side: 'party',
      defeated: false,
      tally: addDamage(null, 'g1', 5),
    },
    { id: 'b', name: 'Brin', kind: 'character' as const, side: 'party', defeated: false },
    {
      id: 'g1',
      name: 'Gloomrat 1',
      kind: 'monster' as const,
      side: 'enemy',
      defeated: true,
      xp: 25,
      tally: addDamage(addDamage(null, 'a', 9), 'b', 4),
    },
    {
      id: 'g2',
      name: 'Gloomrat 2',
      kind: 'monster' as const,
      side: 'enemy',
      defeated: true,
      xp: 25,
      tally: addDamage(null, null, 12),
    },
    { id: 'h', name: 'Hulk', kind: 'monster' as const, side: 'enemy', defeated: false, xp: 200 },
    { id: 'r', name: 'Ghost', kind: 'monster' as const, side: 'enemy', defeated: true, removed: true, xp: 100 },
  ];

  it('lists the defeated monsters and their XP, the split, and damage dealt and taken', () => {
    const s = combatSummary(list, 3);
    expect(s.monsters).toEqual([
      { id: 'g1', name: 'Gloomrat 1', xp: 25 },
      { id: 'g2', name: 'Gloomrat 2', xp: 25 },
    ]);
    expect(s).toMatchObject({ totalXp: 50, members: 3, each: 16, remainder: 2, unsourced: 12 });
    expect(s.combatants.find(c => c.id === 'a')).toEqual({
      id: 'a',
      name: 'Aldric',
      side: 'party',
      dealt: 9,
      taken: 5,
    });
    expect(s.combatants.find(c => c.id === 'g1')).toMatchObject({ dealt: 5, taken: 13 });
    expect(s.combatants.map(c => c.id)).not.toContain('r');
  });

  it('names the monsters in the ledger note', () => {
    expect(xpNote('Barrow', [{ name: 'Wolf' }, { name: 'Wolf 2' }, { name: 'Skeleton' }])).toBe(
      'Barrow: Wolf ×2, Skeleton',
    );
    expect(xpNote('Barrow', [])).toBe('Barrow: no monsters defeated');
  });
});
