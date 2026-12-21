// P5-3: cover from obstacles on the map.
//
// This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast
// LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons
// Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
import type { Point } from './grid';

export type CoverLevel = 'none' | 'half' | 'three_quarters' | 'total';
const RANK: Record<CoverLevel, number> = { none: 0, half: 1, three_quarters: 2, total: 3 };

/** What cover adds to armour class and Dexterity saving throws. Total cover means the target cannot be targeted. */
export const COVER_BONUS: Record<Exclude<CoverLevel, 'total'>, number> = { none: 0, half: 2, three_quarters: 5 };

/** The better of two degrees of cover: they never add together. */
export const strongerCover = (a: CoverLevel, b: CoverLevel): CoverLevel => (RANK[b] > RANK[a] ? b : a);

/** An obstacle drawn on the map: a polygon in pixels, and the cover it gives. */
export interface Obstacle {
  points: readonly Point[];
  cover: CoverLevel;
}

const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
const onSegment = (p: Point, a: Point, b: Point) =>
  Math.min(a.x, b.x) <= p.x && p.x <= Math.max(a.x, b.x) && Math.min(a.y, b.y) <= p.y && p.y <= Math.max(a.y, b.y);

/** Whether segment ab meets segment cd, touching included. */
export function segmentsIntersect(a: Point, b: Point, c: Point, d: Point): boolean {
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  return (
    (d1 === 0 && onSegment(a, c, d)) ||
    (d2 === 0 && onSegment(b, c, d)) ||
    (d3 === 0 && onSegment(c, a, b)) ||
    (d4 === 0 && onSegment(d, a, b))
  );
}

/** Whether a point is inside a polygon (ray casting; a point on the edge may go either way). */
export function pointInPolygon(p: Point, polygon: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [a, b] = [polygon[i], polygon[j]];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Whether the line from one point to another passes through the polygon. */
export function lineCrossesPolygon(from: Point, to: Point, polygon: readonly Point[]): boolean {
  if (polygon.length < 2) return false;
  if (pointInPolygon(to, polygon)) return true;
  for (let i = 0; i < polygon.length; i++) {
    if (segmentsIntersect(from, to, polygon[i], polygon[(i + 1) % polygon.length])) return true;
  }
  return false;
}

/**
 * The cover a target has from an attacker: the line from the attacker's centre to the target's centre is drawn, and
 * the most protective obstacle it crosses counts (degrees of cover never add up). A target standing inside an
 * obstacle (in a hedge) has its cover.
 *
 * DECISION: an obstacle the attacker stands inside gives no cover, since the attack does not come from its far side.
 * Creatures in the way also give Half Cover: pass them as obstacles (P5-8 does this for tokens).
 */
export function coverBetween(attacker: Point, target: Point, obstacles: readonly Obstacle[]): CoverLevel {
  let best: CoverLevel = 'none';
  for (const o of obstacles) {
    if (o.cover === 'none' || pointInPolygon(attacker, o.points)) continue;
    if (lineCrossesPolygon(attacker, target, o.points)) best = strongerCover(best, o.cover);
  }
  return best;
}
