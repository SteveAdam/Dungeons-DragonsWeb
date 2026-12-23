import { describe, expect, it } from 'vitest';
import { consequenceLines, cureStatus, cureTitle, type CureContext } from './injuryText';

// made-up library rows in the SRD's shape
const CTX: CureContext = {
  spells: [{ name: 'Test Regrowth', level: 7, classes: ['Cleric'] }],
  classes: [{ name: 'Cleric', firstSlotAt: { '7': 13 } }],
  knownSpells: [],
  paths: [{ id: 'p1', name: 'The Art of Mending', status: 'active', done: 2, total: 5 }],
  items: ['Smith prosthetic'],
};

describe('injury words (P6-8)', () => {
  it('a spell cure names its level, the caster level it needs, and whether the character has it', () => {
    const c = { id: 'c', kind: 'spell' as const, ref: 'test regrowth', visibility: 'visible' as const };
    expect(cureStatus(c, CTX)).toBe('A level 7 spell. Needs a caster of level 13. Not yet available.');
    expect(cureStatus(c, { ...CTX, knownSpells: ['Test Regrowth'] })).toBe(
      'A level 7 spell. Needs a caster of level 13. You can cast it.',
    );
    expect(cureStatus({ ...c, ref: 'Limb Mending' }, CTX)).toBe('A spell. Not yet available.');
  });

  it('a path cure gives the progress: from the server for another character’s path, else from the own paths', () => {
    const c = { id: 'c', kind: 'path' as const, pathId: 'p1', visibility: 'visible' as const };
    expect(cureStatus(c, CTX)).toBe('On the path: 2 of 5 steps done.');
    expect(cureStatus({ ...c, pathId: 'p2' }, CTX)).toBe('Not started.');
    expect(cureStatus({ ...c, pathName: 'X', pathCharacterName: 'Tolin', stepsDone: 1, stepsTotal: 3 }, CTX)).toBe(
      'On Tolin’s path: 1 of 3 steps done.',
    );
    expect(cureStatus({ ...c, pathName: 'X', pathStatus: 'completed' }, CTX)).toBe('The path is complete.');
  });

  it('an item cure says whether it is carried; a hint has no status', () => {
    const c = { id: 'c', kind: 'item' as const, itemRef: 'smith PROSTHETIC', visibility: 'visible' as const };
    expect(cureStatus(c, CTX)).toBe('You carry it.');
    expect(cureStatus({ ...c, itemRef: 'Hook' }, CTX)).toBe('Not found yet.');
    expect(cureStatus({ id: 'h', visibility: 'hint', hintText: 'Ask around' }, CTX)).toBe('');
  });

  it('titles a cure by its label, else by what it is', () => {
    expect(cureTitle({ id: 'c', kind: 'path', pathId: 'p1', visibility: 'visible' }, 'The Art of Mending')).toBe(
      'The Art of Mending',
    );
    expect(cureTitle({ id: 'c', kind: 'path', pathId: 'p1', visibility: 'visible' })).toBe('An ability path');
    expect(cureTitle({ id: 'c', kind: 'spell', ref: 'Regenerate', visibility: 'visible', label: 'Regrow it' })).toBe(
      'Regrow it',
    );
    expect(consequenceLines([{ kind: 'speed_penalty', ft: 10 }])).toEqual(['Speed reduced by 10 ft']);
  });
});
