import { describe, expect, it } from 'vitest';
import {
  canPassThrough,
  difficultTerrainCells,
  gridCover,
  movementCost,
  obstacleCells,
  reachableCells,
  type BattleFeature,
  type GridCreature,
  type TerrainContext,
} from './terrain';

const grid = { squareFt: 5, pxPerSquare: 10 };
const square = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0 * 10, y: y0 * 10 },
  { x: x1 * 10, y: y0 * 10 },
  { x: x1 * 10, y: y1 * 10 },
  { x: x0 * 10, y: y1 * 10 },
];
/** Difficult terrain over columns 3 to 5 (every row). */
const BOG: BattleFeature = { kind: 'difficult_terrain', points: square(3, 0, 6, 20) };
const mover = { id: 'me', size: 'medium' as const, side: 'party' as const };
const ctx = (over: Partial<TerrainContext> = {}): TerrainContext => ({
  grid,
  rule: 'chebyshev',
  features: [],
  mover,
  others: [],
  board: { cols: 20, rows: 20 },
  ...over,
});
const foe = (x: number, y: number, over: Partial<GridCreature> = {}): GridCreature => ({
  id: `foe-${x}-${y}`,
  position: { x, y },
  size: 'medium',
  side: 'enemy',
  ...over,
});
const line = (n: number, y = 0, from = 0) => Array.from({ length: n }, (_, i) => ({ x: from + i + 1, y }));

describe('terrain cells', () => {
  it('a square is Difficult Terrain or blocked when its centre is inside the polygon', () => {
    const cells = difficultTerrainCells([BOG], grid);
    expect(cells.has('3,0')).toBe(true);
    expect(cells.has('5,19')).toBe(true);
    expect(cells.has('6,0')).toBe(false);
    expect(cells.has('2,0')).toBe(false);
    expect(obstacleCells([BOG], grid).size).toBe(0);
  });
});

describe('movementCost (SRD 5.2.1: every foot in Difficult Terrain costs 1 extra foot)', () => {
  it('costs double for the squares of Difficult Terrain only', () => {
    expect(movementCost({ x: 0, y: 0 }, line(2), ctx({ features: [BOG] }))).toEqual({ ok: true, feet: 10 });
    // 1 and 2 are clear, 3 4 5 are bog, 6 is clear: 5 + 5 + 10 + 10 + 10 + 5
    expect(movementCost({ x: 0, y: 0 }, line(6), ctx({ features: [BOG] }))).toEqual({ ok: true, feet: 45 });
  });

  it('several features over one square still cost only 1 extra foot', () => {
    expect(movementCost({ x: 2, y: 0 }, [{ x: 3, y: 0 }], ctx({ features: [BOG, BOG] }))).toEqual({
      ok: true,
      feet: 10,
    });
  });

  it('an enemy’s space is Difficult Terrain; an ally’s is not; no ending in either', () => {
    const tinyFoe = foe(1, 0, { size: 'tiny' });
    expect(movementCost({ x: 0, y: 0 }, line(2), ctx({ others: [tinyFoe] }))).toEqual({ ok: true, feet: 10 });
    const ally = foe(1, 0, { side: 'party' });
    expect(movementCost({ x: 0, y: 0 }, line(2), ctx({ others: [ally] }))).toEqual({ ok: true, feet: 10 });
    expect(movementCost({ x: 0, y: 0 }, line(1), ctx({ others: [ally] }))).toEqual({
      ok: false,
      error: 'You cannot end your move in another creature’s space',
    });
    // an enemy two sizes larger may be passed through, at double cost
    const ogre = foe(1, 0, { size: 'huge', position: { x: 1, y: 0 } });
    expect(movementCost({ x: 0, y: 0 }, line(4), ctx({ others: [ogre] }))).toEqual({ ok: true, feet: 35 });
  });

  it('refuses a path through an enemy of about the same size, unless it is Incapacitated', () => {
    expect(movementCost({ x: 0, y: 0 }, line(2), ctx({ others: [foe(1, 0)] }))).toEqual({
      ok: false,
      error: 'A creature is in the way',
    });
    expect(movementCost({ x: 0, y: 0 }, line(2), ctx({ others: [foe(1, 0, { incapacitated: true })] }))).toEqual({
      ok: true,
      feet: 15,
    });
  });

  it('refuses a path into an obstacle, or across a wall drawn as a line', () => {
    const pillar: BattleFeature = { kind: 'obstacle', points: square(1, 0, 2, 1), cover: 'total' };
    expect(movementCost({ x: 0, y: 0 }, line(2), ctx({ features: [pillar] }))).toEqual({
      ok: false,
      error: 'An obstacle is in the way',
    });
    const wall: BattleFeature = {
      kind: 'obstacle',
      points: [
        { x: 20, y: 0 },
        { x: 20, y: 50 },
      ],
      cover: 'half',
    };
    expect(movementCost({ x: 0, y: 0 }, line(3), ctx({ features: [wall] }))).toEqual({
      ok: false,
      error: 'An obstacle is in the way',
    });
  });

  it('keeps the alternating diagonal rule, doubled in Difficult Terrain', () => {
    const diag = [
      { x: 1, y: 1 },
      { x: 2, y: 2 },
      { x: 3, y: 3 },
    ];
    expect(movementCost({ x: 0, y: 0 }, diag, ctx({ rule: 'alternating' }))).toEqual({ ok: true, feet: 20 });
    expect(movementCost({ x: 0, y: 0 }, diag, ctx({ rule: 'alternating', features: [BOG] }))).toEqual({
      ok: true,
      feet: 25,
    });
  });

  it('refuses a step that is not to a neighbouring square, or off the map', () => {
    expect(movementCost({ x: 0, y: 0 }, [{ x: 2, y: 0 }], ctx()).ok).toBe(false);
    expect(movementCost({ x: 0, y: 0 }, [{ x: -1, y: 0 }], ctx())).toEqual({ ok: false, error: 'That is off the map' });
  });
});

describe('canPassThrough', () => {
  it('an ally, an Incapacitated or Tiny creature, or one two sizes apart', () => {
    expect(canPassThrough(mover, foe(0, 0, { side: 'party' }))).toBe(true);
    expect(canPassThrough(mover, foe(0, 0, { size: 'large' }))).toBe(false);
    expect(canPassThrough(mover, foe(0, 0, { size: 'huge' }))).toBe(true);
    expect(canPassThrough(mover, foe(0, 0, { size: 'tiny' }))).toBe(true);
    expect(canPassThrough({ ...mover, size: 'large' }, foe(0, 0, { size: 'small' }))).toBe(true);
    expect(canPassThrough({ ...mover, size: 'large' }, foe(0, 0))).toBe(false);
  });
});

describe('reachableCells', () => {
  it('the area shrinks across Difficult Terrain', () => {
    const open = reachableCells({ x: 0, y: 5 }, 30, ctx());
    const boggy = reachableCells({ x: 0, y: 5 }, 30, ctx({ features: [BOG] }));
    expect(open.has('6,5')).toBe(true);
    expect(boggy.has('6,5')).toBe(false);
    // 2 clear squares then 2 squares of bog: 10 + 20
    expect(boggy.get('4,5')).toEqual(expect.objectContaining({ feet: 30 }));
    expect(boggy.size).toBeLessThan(open.size);
  });

  it('goes around an obstacle, with the path to send', () => {
    const wall: BattleFeature = { kind: 'obstacle', points: square(1, 0, 2, 3), cover: 'total' };
    // down column 0, under the wall's corner (no squeezing past it diagonally) and back up: 8 squares
    expect(reachableCells({ x: 0, y: 0 }, 35, ctx({ features: [wall] })).has('2,0')).toBe(false);
    const reach = reachableCells({ x: 0, y: 0 }, 40, ctx({ features: [wall] }));
    expect(reach.has('1,1')).toBe(false);
    const there = reach.get('2,0')!;
    expect(there.feet).toBe(40);
    expect(movementCost({ x: 0, y: 0 }, there.path, ctx({ features: [wall] }))).toEqual({ ok: true, feet: 40 });
  });

  it('passes allies but never ends on them; blocked by an enemy', () => {
    const reach = reachableCells(
      { x: 0, y: 0 },
      10,
      ctx({ others: [foe(1, 0, { side: 'party' })], board: { cols: 3, rows: 1 } }),
    );
    expect([...reach.keys()]).toEqual(['2,0']);
    const blocked = reachableCells({ x: 0, y: 0 }, 10, ctx({ others: [foe(1, 0)], board: { cols: 3, rows: 1 } }));
    expect(blocked.size).toBe(0);
  });

  it('a Large creature needs room for its whole space', () => {
    const reach = reachableCells(
      { x: 0, y: 0 },
      5,
      ctx({ mover: { ...mover, size: 'large' }, board: { cols: 3, rows: 3 } }),
    );
    expect([...reach.keys()].sort()).toEqual(['0,1', '1,0', '1,1']);
  });
});

describe('gridCover', () => {
  const at = (x: number, y: number, id: string) => ({ position: { x, y }, size: 'medium' as const, id });
  it('an obstacle in the way gives its cover; two obstacles give the higher, never more', () => {
    const low: BattleFeature = {
      kind: 'obstacle',
      points: [
        { x: 25, y: 0 },
        { x: 25, y: 30 },
      ],
      cover: 'half',
    };
    const tree: BattleFeature = { kind: 'obstacle', points: square(3, 0, 4, 2), cover: 'three_quarters' };
    expect(gridCover(at(0, 0, 'a'), at(5, 0, 't'), [low], [], grid)).toBe('half');
    expect(gridCover(at(0, 0, 'a'), at(5, 0, 't'), [low, tree], [], grid)).toBe('three_quarters');
    expect(gridCover(at(0, 5, 'a'), at(5, 5, 't'), [low, tree], [], grid)).toBe('none');
  });

  it('a creature in the way gives Half Cover; the attacker and target do not', () => {
    const between = foe(2, 0);
    expect(gridCover(at(0, 0, 'a'), at(4, 0, 't'), [], [between], grid)).toBe('half');
    expect(gridCover(at(0, 0, 'a'), at(4, 0, 't'), [], [foe(2, 3)], grid)).toBe('none');
    expect(gridCover(at(0, 0, 'a'), at(4, 0, 't'), [], [{ ...foe(4, 0), id: 't' }], grid)).toBe('none');
  });

  it('terrain gives no cover', () => {
    expect(gridCover(at(0, 0, 'a'), at(8, 0, 't'), [BOG], [], grid)).toBe('none');
  });
});
