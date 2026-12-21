// P5-3: the battle grid: distances, cells, and the squares a creature fills.
//
// This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast
// LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons
// Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
import type { Point } from '../weather';
import { SPACE_SQUARES } from './opportunity';
import type { CreatureSize, Square } from './types';

export interface GridSpec {
  /** Feet per square: 5 on the SRD's grid. */
  squareFt: number;
  /** Pixels per square on the map image. */
  pxPerSquare: number;
}
/** Points on the map image are in pixels: the same Point as the weather zones use. */
export type { Point };

export const DEFAULT_GRID_SPEC: GridSpec = { squareFt: 5, pxPerSquare: 70 };

/**
 * How diagonal steps are counted.
 * - chebyshev: every step costs one square, diagonal or not (the SRD's grid rule, the default)
 * - alternating: diagonals cost 5 feet, then 10, then 5 and so on (a common variant)
 * - euclidean: the straight-line distance
 */
export type DiagonalRule = 'chebyshev' | 'alternating' | 'euclidean';

/** Distance in feet for a step of dx by dy squares. */
function feetFor(dx: number, dy: number, rule: DiagonalRule, squareFt: number): number {
  const [x, y] = [Math.abs(dx), Math.abs(dy)];
  const diagonal = Math.min(x, y);
  const straight = Math.max(x, y) - diagonal;
  switch (rule) {
    case 'chebyshev':
      return Math.max(x, y) * squareFt;
    case 'alternating':
      return (straight + diagonal + Math.floor(diagonal / 2)) * squareFt;
    case 'euclidean':
      return Math.hypot(x, y) * squareFt;
  }
}

/** The distance in feet between two squares. */
export function distanceFt(a: Square, b: Square, rule: DiagonalRule = 'chebyshev', squareFt = 5): number {
  return feetFor(b.x - a.x, b.y - a.y, rule, squareFt);
}

/**
 * The distance in feet between two creatures, from the nearest squares of their spaces: creatures side by side are
 * 5 feet apart, whatever their size.
 */
export function distanceBetween(
  a: Square,
  aSize: CreatureSize,
  b: Square,
  bSize: CreatureSize,
  rule: DiagonalRule = 'chebyshev',
  squareFt = 5,
): number {
  const gap = (aStart: number, aLen: number, bStart: number, bLen: number) =>
    Math.max(0, bStart - (aStart + aLen - 1), aStart - (bStart + bLen - 1));
  const [as, bs] = [SPACE_SQUARES[aSize], SPACE_SQUARES[bSize]];
  return feetFor(gap(a.x, as, b.x, bs), gap(a.y, as, b.y, bs), rule, squareFt);
}

/** The square a point on the map falls in. */
export function cellFromPoint(point: Point, grid: GridSpec = DEFAULT_GRID_SPEC): Square {
  return { x: Math.floor(point.x / grid.pxPerSquare), y: Math.floor(point.y / grid.pxPerSquare) };
}

/** The centre of a square, in pixels. */
export function cellCentre(cell: Square, grid: GridSpec = DEFAULT_GRID_SPEC): Point {
  return { x: (cell.x + 0.5) * grid.pxPerSquare, y: (cell.y + 0.5) * grid.pxPerSquare };
}

/** The centre of a creature's space, in pixels (a Large creature's is the corner its four squares share). */
export function spaceCentre(position: Square, size: CreatureSize, grid: GridSpec = DEFAULT_GRID_SPEC): Point {
  const side = SPACE_SQUARES[size];
  return { x: (position.x + side / 2) * grid.pxPerSquare, y: (position.y + side / 2) * grid.pxPerSquare };
}

/** The squares a creature fills: 1 for Tiny to Medium, 2 by 2 for Large, 3 by 3 Huge, 4 by 4 Gargantuan. */
export function footprint(position: Square, size: CreatureSize): Square[] {
  const side = SPACE_SQUARES[size];
  const cells: Square[] = [];
  for (let dy = 0; dy < side; dy++)
    for (let dx = 0; dx < side; dx++) cells.push({ x: position.x + dx, y: position.y + dy });
  return cells;
}

/** Every square within ft feet of origin (origin included), nearest rows first. */
export function cellsWithin(origin: Square, ft: number, rule: DiagonalRule = 'chebyshev', squareFt = 5): Square[] {
  const reach = Math.floor(ft / squareFt);
  const cells: Square[] = [];
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      if (feetFor(dx, dy, rule, squareFt) <= ft) cells.push({ x: origin.x + dx, y: origin.y + dy });
    }
  }
  return cells;
}
