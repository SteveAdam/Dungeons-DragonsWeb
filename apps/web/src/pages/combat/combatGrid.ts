// P5-6: the combat screen's grid, without React: how big the board is, which squares are taken, which the active
// combatant can reach with the movement it has left, and the path a move sends. The function checks every move again
// (P5-4); this is what the screen shades.
// P5-8: the squares and paths come from the engine's search (rules-engine combat/terrain.ts), the same one the
// function prices moves with: Difficult Terrain, obstacles, and who may be passed through.
import {
  cannotAct,
  difficultTerrainCells,
  footprint,
  obstacleCells,
  reachableCells,
  type Condition,
  type DiagonalRule,
  type Reachable,
} from '@dnd-manager/rules-engine';
import type { BattleFeatureRow } from '../../data/battleFeatures';
import type { CombatSide, ViewCombatant } from '../../data/combat';

export interface Cell {
  x: number;
  y: number;
}

export const cellKey = (c: Cell) => `${c.x},${c.y}`;

/** A board without a map, or a map too small for everyone, still has room around the combatants. */
export const MIN_BOARD = { cols: 20, rows: 12 } as const;

/** The board: the map's own squares, made big enough for everyone on it plus a square of room. */
export function boardSize(
  combatants: readonly Pick<ViewCombatant, 'x' | 'y' | 'size'>[],
  map: { width: number; height: number; pxPerSquare: number } | null,
): { cols: number; rows: number } {
  let cols = map ? Math.ceil(map.width / map.pxPerSquare) : MIN_BOARD.cols;
  let rows = map ? Math.ceil(map.height / map.pxPerSquare) : MIN_BOARD.rows;
  for (const c of combatants) {
    if (c.x === null || c.y === null) continue;
    for (const f of footprint({ x: c.x, y: c.y }, c.size)) {
      cols = Math.max(cols, f.x + 2);
      rows = Math.max(rows, f.y + 2);
    }
  }
  return { cols, rows };
}

/** Every square someone stands on, except the one moving. Defeated creatures still take up their space. */
export function occupiedCells(combatants: readonly ViewCombatant[], exceptId?: string): Set<string> {
  const out = new Set<string>();
  for (const c of combatants) {
    if (c.id === exceptId || c.x === null || c.y === null) continue;
    for (const f of footprint({ x: c.x, y: c.y }, c.size)) out.add(cellKey(f));
  }
  return out;
}

/**
 * Where the mover can end its move with the feet it has left, and the path to send for each square: around obstacles,
 * through allies, at double cost over Difficult Terrain and through enemies' spaces it may pass.
 */
export function moveOptions(args: {
  mover: ViewCombatant;
  combatants: readonly ViewCombatant[];
  features: readonly BattleFeatureRow[];
  remainingFt: number;
  rule: DiagonalRule;
  grid: { squareFt: number; pxPerSquare: number };
  board: { cols: number; rows: number };
}): Map<string, Reachable> {
  const { mover, combatants } = args;
  if (mover.x === null || mover.y === null || args.remainingFt <= 0) return new Map();
  return reachableCells({ x: mover.x, y: mover.y }, args.remainingFt, {
    grid: args.grid,
    rule: args.rule,
    board: args.board,
    features: args.features.map(f => ({ kind: f.kind, points: f.points, cover: f.cover })),
    mover: { id: mover.id, size: mover.size, side: mover.side },
    others: combatants
      .filter(c => c.id !== mover.id && c.x !== null && c.y !== null)
      .map(c => ({
        id: c.id,
        position: { x: c.x!, y: c.y! },
        size: c.size,
        side: c.side,
        incapacitated: c.defeated || cannotAct(c.conditions as Condition[]),
      })),
  });
}

const COVER_WORDS = { half: 'half cover', three_quarters: 'three-quarters cover', total: 'total cover' } as const;

/** A feature in words, for the list beside the grid: what it is and the squares it spans. */
export function describeFeature(f: BattleFeatureRow, pxPerSquare: number): string {
  const grid = { squareFt: 5, pxPerSquare };
  const name = f.label ? ` “${f.label}”` : '';
  const what =
    f.kind === 'difficult_terrain'
      ? `Difficult terrain${name}`
      : `Obstacle${name}, ${f.cover ? COVER_WORDS[f.cover] : 'no cover'}`;
  const cells = [...(f.kind === 'difficult_terrain' ? difficultTerrainCells([f], grid) : obstacleCells([f], grid))].map(
    k => k.split(',').map(Number) as [number, number],
  );
  if (cells.length === 0) {
    // a line, or a shape too thin to fill a square: say where its ends are
    const sq = (p: { x: number; y: number }) =>
      `column ${Math.floor(p.x / pxPerSquare) + 1}, row ${Math.floor(p.y / pxPerSquare) + 1}`;
    return `${what}: a line from ${sq(f.points[0])} to ${sq(f.points[f.points.length - 1])}.`;
  }
  const xs = cells.map(c => c[0] + 1);
  const ys = cells.map(c => c[1] + 1);
  const span = (lo: number, hi: number) => (lo === hi ? `${lo}` : `${lo} to ${hi}`);
  return `${what}: columns ${span(Math.min(...xs), Math.max(...xs))}, rows ${span(Math.min(...ys), Math.max(...ys))} (${cells.length} square${cells.length === 1 ? '' : 's'}).`;
}

/** Sides differ by shape as well as colour. */
export const TOKEN_SHAPE: Record<CombatSide, 'circle' | 'diamond' | 'square'> = {
  party: 'circle',
  enemy: 'diamond',
  neutral: 'square',
};

export const SIDE_LABEL: Record<CombatSide, string> = { party: 'party', enemy: 'enemy', neutral: 'neutral' };

/** What a token says to a screen reader: who, which side, where, and whether it is down. */
export function tokenLabel(c: ViewCombatant): string {
  const where = c.x === null || c.y === null ? 'not on the map' : `at column ${c.x + 1}, row ${c.y + 1}`;
  return `${c.name}, ${SIDE_LABEL[c.side]}, ${where}${c.defeated ? ', defeated' : ''}${c.hidden ? ', hidden' : ''}`;
}

/** The board's cell size in CSS pixels at each zoom step: the smallest still leaves a 44 pixel target. */
export const ZOOM_STEPS = [44, 52, 64, 80, 96] as const;
export const DEFAULT_ZOOM = 2;

export const clampZoom = (i: number) => Math.max(0, Math.min(ZOOM_STEPS.length - 1, Math.round(i)));
