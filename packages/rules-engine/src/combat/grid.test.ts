import { describe, expect, it } from 'vitest';
import { coverBetween, lineCrossesPolygon, segmentsIntersect, strongerCover, type Obstacle } from './cover';
import { cellFromPoint, cellsWithin, distanceBetween, distanceFt, footprint, spaceCentre } from './grid';

describe('distanceFt', () => {
  it('counts every diagonal step as one square by default', () => {
    expect(distanceFt({ x: 0, y: 0 }, { x: 3, y: 3 })).toBe(15);
    expect(distanceFt({ x: 0, y: 0 }, { x: 4, y: 1 })).toBe(20);
  });

  it('alternates 5 and 10 feet for diagonals in the 5-10-5 variant', () => {
    expect(distanceFt({ x: 0, y: 0 }, { x: 1, y: 1 }, 'alternating')).toBe(5);
    expect(distanceFt({ x: 0, y: 0 }, { x: 2, y: 2 }, 'alternating')).toBe(15);
    expect(distanceFt({ x: 0, y: 0 }, { x: 3, y: 3 }, 'alternating')).toBe(20);
    expect(distanceFt({ x: 0, y: 0 }, { x: 4, y: 1 }, 'alternating')).toBe(20);
  });

  it('measures a straight line in the Euclidean mode', () => {
    expect(distanceFt({ x: 0, y: 0 }, { x: 3, y: 4 }, 'euclidean')).toBe(25);
  });

  it('uses the grid’s square size', () => {
    expect(distanceFt({ x: 0, y: 0 }, { x: 2, y: 0 }, 'chebyshev', 10)).toBe(20);
  });
});

describe('footprints and the distance between creatures', () => {
  it('gives a Medium creature 1 square, a Large 2 by 2 and a Gargantuan 4 by 4', () => {
    expect(footprint({ x: 3, y: 3 }, 'medium')).toEqual([{ x: 3, y: 3 }]);
    expect(footprint({ x: 0, y: 0 }, 'large')).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 0, y: 1 },
      { x: 1, y: 1 },
    ]);
    expect(footprint({ x: 0, y: 0 }, 'huge')).toHaveLength(9);
    expect(footprint({ x: 0, y: 0 }, 'gargantuan')).toHaveLength(16);
    expect(footprint({ x: 0, y: 0 }, 'tiny')).toHaveLength(1);
  });

  it('measures from the nearest squares, so neighbours are 5 feet apart whatever their size', () => {
    expect(distanceBetween({ x: 0, y: 0 }, 'large', { x: 2, y: 1 }, 'medium')).toBe(5);
    expect(distanceBetween({ x: 0, y: 0 }, 'huge', { x: 5, y: 0 }, 'medium')).toBe(15);
  });

  it('finds the square a point falls in, and the centre of a space', () => {
    expect(cellFromPoint({ x: 149, y: 70 }, { squareFt: 5, pxPerSquare: 70 })).toEqual({ x: 2, y: 1 });
    expect(spaceCentre({ x: 1, y: 1 }, 'large', { squareFt: 5, pxPerSquare: 70 })).toEqual({ x: 140, y: 140 });
  });

  it('lists the squares within a distance, by the chosen diagonal rule', () => {
    expect(cellsWithin({ x: 0, y: 0 }, 5)).toHaveLength(9);
    expect(cellsWithin({ x: 0, y: 0 }, 10)).toHaveLength(25);
    // the corners at 2 diagonal steps cost 15 feet in the 5-10-5 variant
    expect(cellsWithin({ x: 0, y: 0 }, 10, 'alternating')).toHaveLength(21);
  });
});

describe('cover', () => {
  const wall = (x1: number, x2: number, cover: Obstacle['cover']): Obstacle => ({
    points: [
      { x: x1, y: -50 },
      { x: x2, y: -50 },
      { x: x2, y: 50 },
      { x: x1, y: 50 },
    ],
    cover,
  });
  const a = { x: 0, y: 0 };
  const t = { x: 100, y: 0 };

  it('finds where two segments cross, and when they only touch', () => {
    expect(segmentsIntersect({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 10, y: 0 })).toBe(true);
    expect(segmentsIntersect({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 })).toBe(true);
    expect(segmentsIntersect({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 1 }, { x: 10, y: 1 })).toBe(false);
  });

  it('gives Half Cover from a low wall across the line', () => {
    expect(coverBetween(a, t, [wall(40, 50, 'half')])).toBe('half');
  });

  it('gives Three-Quarters and Total Cover, and the best of several, never added together', () => {
    expect(coverBetween(a, t, [wall(40, 50, 'three_quarters')])).toBe('three_quarters');
    expect(coverBetween(a, t, [wall(20, 30, 'half'), wall(60, 70, 'three_quarters')])).toBe('three_quarters');
    expect(coverBetween(a, t, [wall(20, 30, 'total'), wall(60, 70, 'half')])).toBe('total');
    expect(strongerCover('half', 'none')).toBe('half');
  });

  it('gives no cover when the line misses the obstacle', () => {
    const offToTheSide: Obstacle = {
      points: [
        { x: 40, y: 20 },
        { x: 60, y: 20 },
        { x: 60, y: 40 },
        { x: 40, y: 40 },
      ],
      cover: 'total',
    };
    expect(coverBetween(a, t, [offToTheSide])).toBe('none');
    expect(lineCrossesPolygon(a, t, offToTheSide.points)).toBe(false);
  });

  it('covers a target standing inside the obstacle, but not from an attacker standing inside it', () => {
    const hedge = wall(80, 120, 'half');
    expect(coverBetween(a, t, [hedge])).toBe('half');
    expect(coverBetween(t, a, [hedge])).toBe('none');
  });

  it('works with a slanted, many-sided obstacle', () => {
    const rock: Obstacle = {
      points: [
        { x: 45, y: -10 },
        { x: 60, y: 5 },
        { x: 50, y: 20 },
        { x: 35, y: 5 },
      ],
      cover: 'three_quarters',
    };
    expect(coverBetween(a, t, [rock])).toBe('three_quarters');
    expect(coverBetween(a, { x: 100, y: 100 }, [rock])).toBe('none');
  });
});
