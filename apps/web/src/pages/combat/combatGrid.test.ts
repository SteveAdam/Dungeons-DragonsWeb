import { describe, expect, it } from 'vitest';
import type { ViewCombatant } from '../../data/combat';
import {
  boardSize,
  canStand,
  cellKey,
  clampZoom,
  moveFeet,
  occupiedCells,
  reachableCells,
  straightPath,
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
    expect(canStand({ x: 3, y: 3 }, 'large', { cols: 10, rows: 10 }, taken)).toBe(false);
    expect(canStand({ x: 2, y: 2 }, 'large', { cols: 10, rows: 10 }, taken)).toBe(true);
    expect(canStand({ x: 9, y: 9 }, 'large', { cols: 10, rows: 10 }, taken)).toBe(false);
  });
});

describe('movement', () => {
  const board = { cols: 20, rows: 20 };

  it('shades the squares within the feet left, not the mover’s own or a taken one', () => {
    const cells = reachableCells({
      from: { x: 5, y: 5 },
      size: 'medium',
      remainingFt: 10,
      rule: 'chebyshev',
      squareFt: 5,
      board,
      taken: new Set([cellKey({ x: 6, y: 5 })]),
    });
    // a 5 by 5 block around the mover, less the mover and the taken square
    expect(cells.size).toBe(25 - 2);
    expect(cells.has('7,7')).toBe(true);
    expect(cells.has('8,5')).toBe(false);
    expect(cells.has('6,5')).toBe(false);
  });

  it('follows the diagonal rule: alternating makes the second diagonal cost double', () => {
    expect(moveFeet({ x: 0, y: 0 }, { x: 2, y: 2 }, 'chebyshev', 5)).toBe(10);
    expect(moveFeet({ x: 0, y: 0 }, { x: 2, y: 2 }, 'alternating', 5)).toBe(15);
    const cells = reachableCells({
      from: { x: 5, y: 5 },
      size: 'medium',
      remainingFt: 10,
      rule: 'alternating',
      squareFt: 5,
      board,
      taken: new Set(),
    });
    expect(cells.has('7,7')).toBe(false);
    expect(cells.has('7,6')).toBe(true);
  });

  it('no feet left reaches nowhere', () => {
    const none = reachableCells({
      from: { x: 1, y: 1 },
      size: 'medium',
      remainingFt: 0,
      rule: 'chebyshev',
      squareFt: 5,
      board,
      taken: new Set(),
    });
    expect(none.size).toBe(0);
  });

  it('sends a path of neighbouring squares, diagonals first', () => {
    expect(straightPath({ x: 0, y: 0 }, { x: 3, y: 1 })).toEqual([
      { x: 1, y: 1 },
      { x: 2, y: 1 },
      { x: 3, y: 1 },
    ]);
    expect(straightPath({ x: 2, y: 2 }, { x: 2, y: 2 })).toEqual([]);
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
