import { describe, expect, it } from 'vitest';
import type { ViewCombatant } from '../../data/combat';
import type { BattleFeatureRow } from '../../data/battleFeatures';
import {
  boardSize,
  clampZoom,
  describeFeature,
  moveOptions,
  occupiedCells,
  tokenLabel,
  ZOOM_STEPS,
} from './combatGrid';

const who = (over: Partial<ViewCombatant>): ViewCombatant => ({
  id: 'a',
  kind: 'character',
  name: 'Aldric',
  side: 'party',
  size: 'medium',
  x: 0,
  y: 0,
  initiative: 10,
  conditions: [],
  defeated: false,
  characterId: null,
  mine: false,
  ...over,
});

describe('the board', () => {
  it('takes the map’s squares, and grows to fit everyone with a square to spare', () => {
    expect(boardSize([], null)).toEqual({ cols: 20, rows: 12 });
    expect(boardSize([], { width: 700, height: 350, pxPerSquare: 70 })).toEqual({ cols: 10, rows: 5 });
    expect(boardSize([who({ x: 12, y: 6, size: 'large' })], { width: 700, height: 350, pxPerSquare: 70 })).toEqual({
      cols: 15,
      rows: 9,
    });
  });

  it('knows which squares are taken, by size, leaving out the mover and anyone off the map', () => {
    const taken = occupiedCells(
      [who({ id: 'a' }), who({ id: 'b', x: 4, y: 4, size: 'large' }), who({ id: 'c', x: null, y: null })],
      'a',
    );
    expect([...taken].sort()).toEqual(['4,4', '4,5', '5,4', '5,5']);
  });
});

describe('movement (P5-8: from the engine’s search)', () => {
  const board = { cols: 20, rows: 20 };
  const grid = { squareFt: 5, pxPerSquare: 70 };
  const base = { remainingFt: 10, rule: 'chebyshev' as const, grid, board, features: [] as BattleFeatureRow[] };
  const me = who({ id: 'me', x: 5, y: 5 });

  it('shades the squares within the feet left, not the mover’s own or a taken one, with a path to each', () => {
    const ally = who({ id: 'b', x: 6, y: 5 });
    const cells = moveOptions({ ...base, mover: me, combatants: [me, ally] });
    expect(cells.size).toBe(25 - 2);
    expect(cells.has('6,5')).toBe(false);
    // through the ally to the square beyond
    expect(cells.get('7,5')).toEqual({ feet: 10, path: expect.any(Array) });
    expect(cells.has('8,5')).toBe(false);
  });

  it('the area shrinks across Difficult Terrain', () => {
    const bog: BattleFeatureRow = {
      id: 'f',
      mapId: 'm',
      kind: 'difficult_terrain',
      cover: null,
      label: 'Bog',
      points: [
        { x: 420, y: 0 },
        { x: 1400, y: 0 },
        { x: 1400, y: 1400 },
        { x: 420, y: 1400 },
      ],
    };
    const open = moveOptions({ ...base, remainingFt: 30, mover: me, combatants: [me] });
    const boggy = moveOptions({ ...base, remainingFt: 30, mover: me, combatants: [me], features: [bog] });
    expect(open.has('11,5')).toBe(true);
    expect(boggy.has('11,5')).toBe(false);
    expect(boggy.get('7,5')?.feet).toBe(20); // both squares are bog
    expect(boggy.size).toBeLessThan(open.size);
  });

  it('follows the diagonal rule, and no feet left reaches nowhere', () => {
    const alt = moveOptions({ ...base, rule: 'alternating', mover: me, combatants: [me] });
    expect(alt.has('7,7')).toBe(false);
    expect(alt.has('7,6')).toBe(true);
    expect(moveOptions({ ...base, remainingFt: 0, mover: me, combatants: [me] }).size).toBe(0);
  });

  it('an enemy blocks the way', () => {
    const wall = [
      who({ id: 'e1', side: 'enemy', x: 6, y: 4 }),
      who({ id: 'e2', side: 'enemy', x: 6, y: 5 }),
      who({ id: 'e3', side: 'enemy', x: 6, y: 6 }),
    ];
    const cells = moveOptions({ ...base, remainingFt: 10, mover: me, combatants: [me, ...wall] });
    expect(cells.has('7,5')).toBe(false);
  });
});

describe('describeFeature', () => {
  it('says what a feature is and the squares it spans', () => {
    const bog: BattleFeatureRow = {
      id: 'f',
      mapId: 'm',
      kind: 'difficult_terrain',
      cover: null,
      label: 'Bog',
      points: [
        { x: 140, y: 70 },
        { x: 350, y: 70 },
        { x: 350, y: 210 },
        { x: 140, y: 210 },
      ],
    };
    expect(describeFeature(bog, 70)).toBe('Difficult terrain “Bog”: columns 3 to 5, rows 2 to 3 (6 squares).');
    const wall: BattleFeatureRow = {
      ...bog,
      kind: 'obstacle',
      cover: 'half',
      label: '',
      points: [
        { x: 140, y: 0 },
        { x: 140, y: 280 },
      ],
    };
    expect(describeFeature(wall, 70)).toBe('Obstacle, half cover: a line from column 3, row 1 to column 3, row 5.');
  });
});

describe('tokens and zoom', () => {
  it('names the side, the square and a defeat in words', () => {
    expect(tokenLabel(who({ side: 'enemy', name: 'Wolf 1', x: 3, y: 0, defeated: true }))).toBe(
      'Wolf 1, enemy, at column 4, row 1, defeated',
    );
    expect(tokenLabel(who({ x: null, y: null }))).toBe('Aldric, party, not on the map');
  });

  it('never zooms out past a 44 pixel square', () => {
    expect(ZOOM_STEPS[clampZoom(-3)]).toBe(44);
    expect(ZOOM_STEPS[clampZoom(99)]).toBe(ZOOM_STEPS[ZOOM_STEPS.length - 1]);
  });
});
