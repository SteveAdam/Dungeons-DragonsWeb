import { describe, expect, it } from 'vitest';
import type { MapTools } from '../../../data/maps';
import type { Region } from '../../../data/regions';
import {
  calibratedWidth,
  dayLine,
  encounterLine,
  milesPerPx,
  planFor,
  planNotes,
  planSummary,
  regionsCrossed,
  statusText,
} from './travelText';

const SIZE = { width: 1000, height: 500 };
const TOOLS: MapTools = { scaleWidth: 100, scaleUnit: 'mi', northDegrees: 0, gridSize: null };
const region = (id: string, name: string, cx: number, terrain: Region['terrain']) =>
  ({ id, mapId: 'm', name, cx, cy: 100, radius: 150, terrain }) as Region;
const REGIONS = [region('f', 'Barley Fields', 150, 'grassland'), region('m', 'Grey Marsh', 550, 'swamp')];
const ROUTE = [
  { x: 0, y: 100 },
  { x: 700, y: 100 },
];

describe('travel planner text (P6-9)', () => {
  it('works out the scale per pixel, and from two calibrated points', () => {
    expect(milesPerPx(SIZE, TOOLS)).toBe(0.1);
    expect(milesPerPx(SIZE, { ...TOOLS, scaleWidth: 5280, scaleUnit: 'ft' })).toBeCloseTo(0.001);
    expect(milesPerPx(SIZE, { ...TOOLS, scaleWidth: null })).toBeNull();
    // 200 pixels are 20 miles: the 1000-pixel map is 100 miles across
    expect(calibratedWidth({ x: 0, y: 0 }, { x: 120, y: 160 }, 20, 1000)).toBe(100);
    expect(calibratedWidth({ x: 0, y: 0 }, { x: 0, y: 0 }, 20, 1000)).toBeNull();
  });

  it('plans a three-day route through two regions and says so', () => {
    const plan = planFor(ROUTE, REGIONS, SIZE, TOOLS, 'fast', 8)!;
    expect(planSummary(plan)).toBe('70 miles · 3 travel days, 24 hours on the move');
    expect(regionsCrossed(plan)).toEqual(['Barley Fields', 'Grey Marsh']);
    expect(dayLine(plan.days[0], REGIONS)).toBe('Day 1: miles 0 to 30, through Barley Fields. Stops in Barley Fields.');
    expect(dayLine(plan.days[1], REGIONS)).toBe('Day 2: miles 30 to 52, through Grey Marsh. Stops in Grey Marsh.');
    expect(dayLine(plan.days[2], REGIONS)).toBe('Day 3: miles 52 to 70, through Grey Marsh. Arrives.');
    expect(planNotes(plan)).toEqual(['Slowed by swamp: the terrain allows no faster pace.']);
    expect(planNotes(planFor(ROUTE, [], SIZE, TOOLS, 'normal', 10)!)).toEqual([
      'Past 8 hours a day, each extra hour calls for a Constitution save (DC 11, 12) or 1 Exhaustion level.',
    ]);
  });

  it('describes encounter rolls and a journey’s progress', () => {
    expect(encounterLine({ regionId: 'm', regionName: 'Grey Marsh', isDay: true, results: [] })).toBe(
      'Grey Marsh: no encounter',
    );
    expect(
      encounterLine({
        regionId: 'm',
        regionName: 'Grey Marsh',
        isDay: true,
        results: [
          { contentId: 'a', name: 'Bog hag', monsterRef: null, count: 2 },
          { contentId: 'b', name: 'Wolf', monsterRef: null, count: 1 },
        ],
      }),
    ).toBe('Grey Marsh: Bog hag ×2, Wolf');
    expect(statusText('planned', 0, 3)).toBe('Planned');
    expect(statusText('active', 1, 3)).toBe('1 of 3 days travelled');
    expect(statusText('finished', 3, 3)).toBe('Arrived');
    expect(statusText('finished', 1, 3)).toBe('Ended');
  });
});
