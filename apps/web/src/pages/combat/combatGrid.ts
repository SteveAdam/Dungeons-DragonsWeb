// P5-6: the combat screen's grid, without React: how big the board is, which squares are taken, which the active
// combatant can reach with the movement it has left, and the path a move sends. The function checks every move again
// (P5-4); this is what the screen shades. Terrain comes with P5-8, so for now the budget is a straight line.
import { distanceFt, footprint, type DiagonalRule } from '@dnd-manager/rules-engine';
import type { CombatSide, CreatureSize, ViewCombatant } from '../../data/combat';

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

/** Whether a creature of this size can end its move with its corner on this square. */
export function canStand(
  at: Cell,
  size: CreatureSize,
  board: { cols: number; rows: number },
  taken: ReadonlySet<string>,
): boolean {
  return footprint(at, size).every(
    f => f.x >= 0 && f.y >= 0 && f.x < board.cols && f.y < board.rows && !taken.has(cellKey(f)),
  );
}

/** The feet a straight move from one square to another costs under the combat's diagonal rule. */
export const moveFeet = (from: Cell, to: Cell, rule: DiagonalRule, squareFt: number) =>
  distanceFt(from, to, rule, squareFt);

/** The squares the mover can end on with the feet it has left (not the one it is on). */
export function reachableCells(args: {
  from: Cell;
  size: CreatureSize;
  remainingFt: number;
  rule: DiagonalRule;
  squareFt: number;
  board: { cols: number; rows: number };
  taken: ReadonlySet<string>;
}): Set<string> {
  const { from, size, remainingFt, rule, squareFt, board, taken } = args;
  const out = new Set<string>();
  const reach = Math.floor(remainingFt / squareFt);
  for (let y = Math.max(0, from.y - reach); y <= Math.min(board.rows - 1, from.y + reach); y++) {
    for (let x = Math.max(0, from.x - reach); x <= Math.min(board.cols - 1, from.x + reach); x++) {
      const at = { x, y };
      if (x === from.x && y === from.y) continue;
      if (moveFeet(from, at, rule, squareFt) > remainingFt) continue;
      if (canStand(at, size, board, taken)) out.add(cellKey(at));
    }
  }
  return out;
}

/** The squares of a straight move, one neighbour at a time: diagonal steps first, then straight on. */
export function straightPath(from: Cell, to: Cell): Cell[] {
  const path: Cell[] = [];
  let at = { ...from };
  while (at.x !== to.x || at.y !== to.y) {
    at = { x: at.x + Math.sign(to.x - at.x), y: at.y + Math.sign(to.y - at.y) };
    path.push(at);
  }
  return path;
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
