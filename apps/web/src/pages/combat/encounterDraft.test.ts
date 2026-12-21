import { describe, expect, it } from 'vitest';
import {
  addCharacters,
  addCreatures,
  autoPlace,
  boardFor,
  calibrate,
  canPlace,
  initials,
  place,
  removeCombatant,
  renumber,
  setHidden,
  sizeOf,
  toPlanned,
  type LibraryCreature,
} from './encounterDraft';

const WOLF: LibraryCreature = { ref: 'srd:wolf', name: 'Wolf', size: 'medium', xp: 50 };
const LURKER: LibraryCreature = {
  ref: 'custom:00000000-0000-4000-8000-000000000001',
  name: 'Bog Lurker',
  size: 'large',
  xp: 450,
};
const BOARD = { cols: 10, rows: 6 };

describe('adding and numbering', () => {
  it('numbers two or more of a kind, in the order added, and leaves one alone', () => {
    let list = addCreatures([], WOLF, 3);
    list = addCreatures(list, LURKER, 1);
    expect(list.map(c => c.name)).toEqual(['Wolf 1', 'Wolf 2', 'Wolf 3', 'Bog Lurker']);
    expect(list.every(c => c.side === 'enemy' && c.kind === 'monster')).toBe(true);
  });

  it('keeps counting when more of the same kind are added later', () => {
    let list = addCreatures([], WOLF, 1);
    expect(list[0].name).toBe('Wolf');
    list = addCreatures(list, WOLF, 2);
    expect(list.map(c => c.name)).toEqual(['Wolf 1', 'Wolf 2', 'Wolf 3']);
  });

  it('numbers again when one is taken out', () => {
    const list = addCreatures([], WOLF, 3);
    const after = removeCombatant(list, list[0].key);
    expect(after.map(c => c.name)).toEqual(['Wolf 1', 'Wolf 2']);
    expect(removeCombatant(after, after[0].key)[0].name).toBe('Wolf');
  });

  it('adds allies as fighting for the party, numbered on their own', () => {
    const list = addCreatures(addCreatures([], WOLF, 2, 'party'), WOLF, 1);
    expect(list.map(c => [c.name, c.side, c.kind])).toEqual([
      ['Wolf 1', 'party', 'npc'],
      ['Wolf 2', 'party', 'npc'],
      ['Wolf 3', 'enemy', 'monster'],
    ]);
  });

  it('adds each character once and never renames them', () => {
    let list = addCharacters(
      [],
      [
        { id: 'a', name: 'Brannoc' },
        { id: 'b', name: 'Sera' },
      ],
    );
    list = addCharacters(list, [{ id: 'a', name: 'Brannoc' }]);
    expect(list.map(c => c.name)).toEqual(['Brannoc', 'Sera']);
    expect(renumber([...list, ...list.map(c => ({ ...c, key: `${c.key}x` }))]).map(c => c.name)).toEqual([
      'Brannoc',
      'Sera',
      'Brannoc',
      'Sera',
    ]);
  });

  it('caps a count at 40 and ignores none', () => {
    expect(addCreatures([], WOLF, 0)).toEqual([]);
    expect(addCreatures([], WOLF, 99)).toHaveLength(40);
  });
});

describe('hidden', () => {
  it('toggles one combatant and sends it hidden', () => {
    const list = addCreatures(addCharacters([], [{ id: 'a', name: 'Brannoc' }]), WOLF, 2);
    const hidden = setHidden(list, list[2].key, true);
    expect(hidden.map(c => c.hidden)).toEqual([false, false, true]);
    expect(toPlanned(hidden)).toEqual([
      { x: null, y: null, hidden: false, characterId: 'a' },
      { x: null, y: null, hidden: false, monsterRef: 'srd:wolf', name: 'Wolf 1', side: 'enemy', kind: 'monster' },
      { x: null, y: null, hidden: true, monsterRef: 'srd:wolf', name: 'Wolf 2', side: 'enemy', kind: 'monster' },
    ]);
  });
});

describe('placement', () => {
  it('places on free cells only, with a Large creature filling 2 by 2', () => {
    let list = addCreatures(addCreatures([], LURKER, 1), WOLF, 1);
    const [lurker, wolf] = list;
    list = place(list, lurker.key, { x: 0, y: 0 }, BOARD);
    expect(canPlace(list, wolf.key, { x: 1, y: 1 }, BOARD)).toBe(false);
    expect(canPlace(list, wolf.key, { x: 2, y: 1 }, BOARD)).toBe(true);
    expect(place(list, wolf.key, { x: 1, y: 1 }, BOARD)[1].cell).toBeNull();
    expect(canPlace(list, lurker.key, { x: 9, y: 0 }, BOARD)).toBe(false);
    expect(canPlace(list, wolf.key, { x: -1, y: 0 }, BOARD)).toBe(false);
    expect(place(list, lurker.key, null, BOARD)[0].cell).toBeNull();
  });

  it('auto-places the party from the left and the enemy from the right, keeping who is placed', () => {
    let list = addCreatures(
      addCharacters(
        [],
        [
          { id: 'a', name: 'Brannoc' },
          { id: 'b', name: 'Sera' },
        ],
      ),
      WOLF,
      3,
    );
    list = place(list, list[0].key, { x: 4, y: 4 }, BOARD);
    const placed = autoPlace(list, BOARD);
    expect(placed.map(c => c.cell)).toEqual([
      { x: 4, y: 4 },
      { x: 0, y: 0 },
      { x: 9, y: 0 },
      { x: 9, y: 1 },
      { x: 9, y: 2 },
    ]);
  });

  it('leaves off whoever does not fit', () => {
    const list = autoPlace(addCreatures([], WOLF, 3), { cols: 1, rows: 2 });
    expect(list.map(c => c.cell === null)).toEqual([false, false, true]);
  });
});

describe('the grid', () => {
  it('counts squares and calibrates from a drag', () => {
    expect(boardFor(1400, 700, 70)).toEqual({ cols: 20, rows: 10 });
    expect(calibrate(350, 5)).toBe(70);
    expect(calibrate(10, 5)).toBe(8);
    expect(calibrate(0, 5)).toBeNull();
    expect(calibrate(100, 0)).toBeNull();
  });

  it('reads sizes and initials', () => {
    expect(sizeOf(['Large'])).toBe('large');
    expect(sizeOf(['Medium', 'Small'])).toBe('medium');
    expect(sizeOf(undefined)).toBe('medium');
    expect(initials('Wolf 2')).toBe('W2');
    expect(initials('Bog Lurker')).toBe('BL');
    expect(initials('Brannoc')).toBe('Br');
  });
});
