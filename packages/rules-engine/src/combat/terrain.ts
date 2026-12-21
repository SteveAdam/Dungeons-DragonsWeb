// P5-8: terrain, obstacles and other creatures on the battle grid: what a move costs, where a creature can get to,
// and the cover obstacles and creatures give.
//
// This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast
// LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons
// Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
//
// The rules used (SRD 5.2.1, "Combat", pp. 14-15, and "Rules Glossary"):
// - "Every foot of movement in Difficult Terrain costs 1 extra foot, even if multiple things in a space count as
//   Difficult Terrain."
// - Moving around other creatures: you can pass through the space of an ally, an Incapacitated creature, a Tiny
//   creature, or a creature two sizes larger or smaller than you. Another creature's space is Difficult Terrain for
//   you unless that creature is Tiny or your ally. You can't willingly end a move in an occupied space.
// - Cover: walls, trees, creatures and other obstacles give cover; only the most protective degree applies.
import {
  coverBetween,
  lineCrossesPolygon,
  pointInPolygon,
  strongerCover,
  type CoverLevel,
  type Obstacle,
} from './cover';
import { footprint, spaceCentre, type DiagonalRule, type GridSpec, type Point } from './grid';
import { SPACE_SQUARES } from './opportunity';
import type { CreatureSize, Side, Square } from './types';

/** A feature drawn on the battle map, in image pixels. Terrain is a polygon; an obstacle a polygon or a line. */
export interface BattleFeature {
  kind: 'difficult_terrain' | 'obstacle';
  points: readonly Point[];
  /** Obstacles only. */
  cover?: CoverLevel | null;
}

/** A creature on the grid, as movement and cover see it. */
export interface GridCreature {
  id: string;
  position: Square;
  size: CreatureSize;
  side: Side;
  /** Incapacitated, or a condition that includes it (Paralyzed, Petrified, Stunned, Unconscious). */
  incapacitated?: boolean;
}

export interface TerrainContext {
  grid: GridSpec;
  rule: DiagonalRule;
  features: readonly BattleFeature[];
  /** The one moving. */
  mover: Omit<GridCreature, 'position'>;
  /** Everyone else on the grid. */
  others: readonly GridCreature[];
  /** The board's size in squares, when it has edges. */
  board?: { cols: number; rows: number };
}

const SIZE_RANK: Record<CreatureSize, number> = { tiny: 0, small: 1, medium: 2, large: 3, huge: 4, gargantuan: 5 };
const key = (s: Square) => `${s.x},${s.y}`;
const centre = (s: Square, grid: GridSpec): Point => ({
  x: (s.x + 0.5) * grid.pxPerSquare,
  y: (s.y + 0.5) * grid.pxPerSquare,
});

/** Whether the mover may pass through another creature's space (SRD 5.2.1, "Moving around Other Creatures"). */
export function canPassThrough(mover: Omit<GridCreature, 'position'>, other: GridCreature): boolean {
  if (other.side === mover.side) return true;
  if (other.incapacitated || other.size === 'tiny') return true;
  return Math.abs(SIZE_RANK[other.size] - SIZE_RANK[mover.size]) >= 2;
}

/** Whether another creature's space is Difficult Terrain for the mover: unless it is Tiny or an ally. */
export const creatureIsDifficult = (mover: Omit<GridCreature, 'position'>, other: GridCreature) =>
  other.side !== mover.side && other.size !== 'tiny';

/** The squares whose centre lies inside any of the polygons. */
function cellsInside(polygons: readonly (readonly Point[])[], grid: GridSpec): Set<string> {
  const out = new Set<string>();
  for (const poly of polygons) {
    if (poly.length < 3) continue;
    const xs = poly.map(p => p.x);
    const ys = poly.map(p => p.y);
    const [x0, x1] = [Math.floor(Math.min(...xs) / grid.pxPerSquare), Math.floor(Math.max(...xs) / grid.pxPerSquare)];
    const [y0, y1] = [Math.floor(Math.min(...ys) / grid.pxPerSquare), Math.floor(Math.max(...ys) / grid.pxPerSquare)];
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) if (pointInPolygon(centre({ x, y }, grid), poly)) out.add(key({ x, y }));
  }
  return out;
}

/** The squares of Difficult Terrain: those whose centre is inside a terrain polygon. */
export function difficultTerrainCells(features: readonly BattleFeature[], grid: GridSpec): Set<string> {
  return cellsInside(
    features.filter(f => f.kind === 'difficult_terrain').map(f => f.points),
    grid,
  );
}

/**
 * The squares an obstacle fills: those whose centre is inside an obstacle polygon. DECISION: every obstacle blocks
 * movement, whatever cover it gives (a low wall is drawn as Difficult Terrain beside it if it can be climbed).
 */
export function obstacleCells(features: readonly BattleFeature[], grid: GridSpec): Set<string> {
  return cellsInside(
    features.filter(f => f.kind === 'obstacle').map(f => f.points),
    grid,
  );
}

/** Everything a move needs, worked out once. */
interface Prepared {
  ctx: TerrainContext;
  difficult: Set<string>;
  blocked: Set<string>;
  /** Squares of creatures the mover cannot pass through. */
  impassable: Set<string>;
  /** Squares of creatures that are Difficult Terrain for the mover. */
  crowded: Set<string>;
  /** Every occupied square (no ending a move there). */
  occupied: Set<string>;
  obstacles: (readonly Point[])[];
}

function prepare(ctx: TerrainContext): Prepared {
  const impassable = new Set<string>();
  const crowded = new Set<string>();
  const occupied = new Set<string>();
  for (const o of ctx.others) {
    for (const s of footprint(o.position, o.size)) {
      const k = key(s);
      occupied.add(k);
      if (!canPassThrough(ctx.mover, o)) impassable.add(k);
      if (creatureIsDifficult(ctx.mover, o)) crowded.add(k);
    }
  }
  return {
    ctx,
    difficult: difficultTerrainCells(ctx.features, ctx.grid),
    blocked: obstacleCells(ctx.features, ctx.grid),
    impassable,
    crowded,
    occupied,
    obstacles: ctx.features.filter(f => f.kind === 'obstacle').map(f => f.points),
  };
}

type StepCheck = { ok: true; difficult: boolean } | { ok: false; error: string };

/** Whether one step (to a neighbouring square) can be taken, and whether it enters Difficult Terrain. */
function checkStep(p: Prepared, from: Square, to: Square): StepCheck {
  const { grid, board, mover } = p.ctx;
  const dx = Math.abs(to.x - from.x);
  const dy = Math.abs(to.y - from.y);
  if (dx > 1 || dy > 1 || (dx === 0 && dy === 0))
    return { ok: false, error: 'Each step must be to a neighbouring square' };
  const cells = footprint(to, mover.size);
  let difficult = false;
  for (const c of cells) {
    if (board && (c.x < 0 || c.y < 0 || c.x >= board.cols || c.y >= board.rows))
      return { ok: false, error: 'That is off the map' };
    const k = key(c);
    if (p.blocked.has(k)) return { ok: false, error: 'An obstacle is in the way' };
    if (p.impassable.has(k)) return { ok: false, error: 'A creature is in the way' };
    if (p.difficult.has(k) || p.crowded.has(k)) difficult = true;
  }
  // a wall drawn between squares: the line from centre to centre must not cross it
  const side = SPACE_SQUARES[mover.size];
  for (let i = 0; i < side; i++) {
    for (let j = 0; j < side; j++) {
      const a = centre({ x: from.x + i, y: from.y + j }, grid);
      const b = centre({ x: to.x + i, y: to.y + j }, grid);
      if (p.obstacles.some(o => crosses(a, b, o))) return { ok: false, error: 'An obstacle is in the way' };
    }
  }
  return { ok: true, difficult };
}

/** A line obstacle is crossed when the step meets it; a polygon when the step enters or crosses it. */
function crosses(a: Point, b: Point, obstacle: readonly Point[]): boolean {
  return lineCrossesPolygon(a, b, obstacle);
}

/** What one step costs before Difficult Terrain: the diagonal rule, with the count of diagonals so far. */
function baseStepFt(diagonal: boolean, diagonalsBefore: number, rule: DiagonalRule, squareFt: number): number {
  if (!diagonal) return squareFt;
  if (rule === 'alternating') return (diagonalsBefore + 1) % 2 === 0 ? 2 * squareFt : squareFt;
  if (rule === 'euclidean') return Math.SQRT2 * squareFt;
  return squareFt;
}

const roundFt = (ft: number, rule: DiagonalRule) => (rule === 'euclidean' ? Math.round(ft) : ft);

export type MoveCost = { ok: true; feet: number } | { ok: false; error: string };

/**
 * The feet a path costs: each step by the diagonal rule, doubled where the mover's space enters Difficult Terrain
 * (drawn terrain, or a creature's space that counts as it). Refuses a step through an obstacle or a creature the
 * mover cannot pass, and ending in an occupied square.
 */
export function movementCost(from: Square, path: readonly Square[], ctx: TerrainContext): MoveCost {
  if (path.length === 0) return { ok: true, feet: 0 };
  const p = prepare(ctx);
  let at = from;
  let feet = 0;
  let diagonals = 0;
  for (const step of path) {
    const check = checkStep(p, at, step);
    if (!check.ok) return check;
    const diagonal = step.x !== at.x && step.y !== at.y;
    const base = baseStepFt(diagonal, diagonals, ctx.rule, ctx.grid.squareFt);
    if (diagonal) diagonals += 1;
    feet += check.difficult ? base * 2 : base;
    at = step;
  }
  if (footprint(at, ctx.mover.size).some(s => p.occupied.has(key(s))))
    return { ok: false, error: 'You cannot end your move in another creature’s space' };
  return { ok: true, feet: roundFt(feet, ctx.rule) };
}

export interface Reachable {
  feet: number;
  /** The squares to step through, ending here (not including the start). */
  path: Square[];
}

/**
 * Every square the mover can end its move on with the feet it has left, with the cheapest path there (a search over
 * the grid: around obstacles, through allies, over Difficult Terrain at double cost). The start is not included.
 */
export function reachableCells(origin: Square, remainingFt: number, ctx: TerrainContext): Map<string, Reachable> {
  const p = prepare(ctx);
  const { rule, grid } = ctx;
  // the state is the square, and under the alternating rule whether the next diagonal is the cheap one
  const stateKey = (s: Square, parity: number) => `${s.x},${s.y},${rule === 'alternating' ? parity : 0}`;
  interface Node {
    at: Square;
    feet: number;
    diagonals: number;
    prev: string | null;
  }
  const best = new Map<string, Node>();
  const startKey = stateKey(origin, 0);
  best.set(startKey, { at: origin, feet: 0, diagonals: 0, prev: null });
  const open: string[] = [startKey];
  const done = new Set<string>();
  const limit = remainingFt + 1e-9 + (rule === 'euclidean' ? 0.5 : 0);
  while (open.length) {
    // the cheapest open node (the grids are small: a scan is fast enough)
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (best.get(open[i])!.feet < best.get(open[bi])!.feet) bi = i;
    const k = open.splice(bi, 1)[0];
    if (done.has(k)) continue;
    done.add(k);
    const node = best.get(k)!;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const to = { x: node.at.x + dx, y: node.at.y + dy };
        const check = checkStep(p, node.at, to);
        if (!check.ok) continue;
        const diagonal = dx !== 0 && dy !== 0;
        const base = baseStepFt(diagonal, node.diagonals, rule, grid.squareFt);
        const feet = node.feet + (check.difficult ? base * 2 : base);
        if (feet > limit) continue;
        const diagonals = node.diagonals + (diagonal ? 1 : 0);
        const nk = stateKey(to, diagonals % 2);
        const seen = best.get(nk);
        if (!seen || feet < seen.feet - 1e-9) {
          best.set(nk, { at: to, feet, diagonals, prev: k });
          open.push(nk);
        }
      }
    }
  }
  const out = new Map<string, Reachable>();
  for (const [k, node] of best) {
    if (k === startKey) continue;
    if (node.at.x === origin.x && node.at.y === origin.y) continue;
    if (footprint(node.at, ctx.mover.size).some(s => p.occupied.has(key(s)))) continue;
    const feet = roundFt(node.feet, rule);
    if (feet > remainingFt) continue;
    const cell = key(node.at);
    const known = out.get(cell);
    if (known && known.feet <= feet) continue;
    const path: Square[] = [];
    for (let at: string | null = k; at && at !== startKey; at = best.get(at)!.prev) path.unshift(best.get(at)!.at);
    out.set(cell, { feet, path });
  }
  return out;
}

/**
 * The cover a target has from an attacker on the map: the obstacles with cover, and every other creature in the way
 * (Half Cover). Lines are drawn centre to centre; the most protective degree counts.
 */
export function gridCover(
  attacker: { position: Square; size: CreatureSize; id: string },
  target: { position: Square; size: CreatureSize; id: string },
  features: readonly BattleFeature[],
  others: readonly GridCreature[],
  grid: GridSpec,
): CoverLevel {
  const from = spaceCentre(attacker.position, attacker.size, grid);
  const to = spaceCentre(target.position, target.size, grid);
  const obstacles: Obstacle[] = features
    .filter(f => f.kind === 'obstacle' && f.cover)
    .map(f => ({ points: f.points, cover: f.cover as CoverLevel }));
  let cover = coverBetween(from, to, obstacles);
  for (const o of others) {
    if (o.id === attacker.id || o.id === target.id) continue;
    const side = SPACE_SQUARES[o.size];
    const x0 = o.position.x * grid.pxPerSquare;
    const y0 = o.position.y * grid.pxPerSquare;
    const x1 = x0 + side * grid.pxPerSquare;
    const y1 = y0 + side * grid.pxPerSquare;
    // the creature's space, shrunk a little so a line along its edge does not count
    const inset = grid.pxPerSquare * 0.1;
    const box = [
      { x: x0 + inset, y: y0 + inset },
      { x: x1 - inset, y: y0 + inset },
      { x: x1 - inset, y: y1 - inset },
      { x: x0 + inset, y: y1 - inset },
    ];
    if (lineCrossesPolygon(from, to, box) && !pointInPolygon(to, box)) cover = strongerCover(cover, 'half');
  }
  return cover;
}
