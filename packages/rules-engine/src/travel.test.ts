import { describe, expect, it } from 'vitest';
import {
  forcedMarchDcs,
  planJourney,
  pointAtMile,
  regionAt,
  routeLength,
  segmentRoute,
  travelTime,
  type TravelRegion,
} from './travel';

// made-up map: 1 pixel = 0.1 mile, so a 100-pixel line is 10 miles
const MPP = 0.1;
const FIELDS: TravelRegion = {
  id: 'r-fields',
  name: 'Barley Fields',
  cx: 150,
  cy: 0,
  radius: 150,
  terrain: 'grassland',
};
const MARSH: TravelRegion = { id: 'r-marsh', name: 'Grey Marsh', cx: 550, cy: 0, radius: 150, terrain: 'swamp' };

describe('routeLength and pointAtMile (P6-9)', () => {
  it('measures a route at the map scale and finds a point along it', () => {
    const route = [
      { x: 0, y: 0 },
      { x: 300, y: 0 },
      { x: 300, y: 400 },
    ];
    expect(routeLength(route, MPP)).toBeCloseTo(70);
    expect(pointAtMile(route, 15, MPP)).toEqual({ x: 150, y: 0 });
    expect(pointAtMile(route, 40, MPP)).toEqual({ x: 300, y: 100 });
    expect(pointAtMile(route, 999, MPP)).toEqual({ x: 300, y: 400 });
  });
});

describe('travelTime (SRD Travel Pace)', () => {
  it('a known distance and pace give the right days: 72 miles at a normal pace is 3 travel days', () => {
    const t = travelTime(72, 'normal');
    expect(t.milesPerDay).toBe(24);
    expect(t.travelDays).toBe(3);
    expect(t.stops).toBe(2);
    expect(t.hours).toBeCloseTo(24);
    expect(travelTime(73, 'normal').travelDays).toBe(4);
    expect(travelTime(60, 'fast').travelDays).toBe(2);
    expect(travelTime(36, 'slow').travelDays).toBe(2);
  });

  it('difficult terrain: a swamp holds every pace to Slow, as the Travel Terrain table says', () => {
    const t = travelTime(36, 'fast', 'swamp');
    expect(t.pace).toBe('slow');
    expect(t.milesPerDay).toBe(18);
    expect(t.travelDays).toBe(2);
    expect(travelTime(36, 'fast', 'grassland').pace).toBe('fast');
  });

  it('longer travel days cover more ground and call for Constitution saves past 8 hours', () => {
    expect(travelTime(36, 'normal', null, 12).milesPerDay).toBe(36);
    expect(forcedMarchDcs(8)).toEqual([]);
    expect(forcedMarchDcs(10)).toEqual([11, 12]);
    expect(travelTime(10, 'normal', null, 9).forcedMarchDcs).toEqual([11]);
  });
});

describe('segmentRoute (P6-9)', () => {
  it('splits a route across two regions, with the gap between them', () => {
    const route = [
      { x: 0, y: 0 },
      { x: 700, y: 0 },
    ];
    const segments = segmentRoute(route, [FIELDS, MARSH], MPP);
    expect(segments.map(s => s.regionName)).toEqual(['Barley Fields', null, 'Grey Marsh']);
    expect(segments[0].miles).toBeCloseTo(30, 0);
    expect(segments[1].miles).toBeCloseTo(10, 0);
    expect(segments[2].miles).toBeCloseTo(30, 0);
    expect(segments[2].toMile).toBeCloseTo(70);
  });

  it('a point inside two regions belongs to the smaller one', () => {
    const pond: TravelRegion = { id: 'r-pond', name: 'Pond', cx: 150, cy: 0, radius: 20, terrain: 'swamp' };
    expect(regionAt({ x: 150, y: 5 }, [FIELDS, pond])?.id).toBe('r-pond');
    expect(regionAt({ x: 50, y: 5 }, [FIELDS, pond])?.id).toBe('r-fields');
    expect(regionAt({ x: 1000, y: 5 }, [FIELDS, pond])).toBeNull();
  });
});

describe('planJourney (P6-9)', () => {
  it('a 72-mile road with no regions takes three days, stopping every 24 miles', () => {
    const plan = planJourney(
      [
        { x: 0, y: 0 },
        { x: 720, y: 0 },
      ],
      [],
      MPP,
      'normal',
    );
    expect(plan.days).toHaveLength(3);
    expect(plan.days.map(d => Math.round(d.toMile))).toEqual([24, 48, 72]);
    expect(plan.days[0].stop.x).toBeCloseTo(240);
    expect(plan.days[2].arrives).toBe(true);
    expect(plan.hours).toBeCloseTo(24);
  });

  it('a route through two regions: the marsh slows a fast pace, and each day names the regions it crosses', () => {
    const plan = planJourney(
      [
        { x: 0, y: 0 },
        { x: 700, y: 0 },
      ],
      [FIELDS, MARSH],
      MPP,
      'fast',
    );
    expect(plan.slowedBy).toEqual(['swamp']);
    // day 1: 30 miles of fields at 30 a day; day 2: 10 open miles (2h40m), then marsh at 18 a day; day 3: the rest
    expect(plan.days).toHaveLength(3);
    expect(plan.days[0].regionNames).toEqual(['Barley Fields']);
    expect(plan.days[1].regionIds).toEqual(['r-marsh']);
    expect(plan.days[1].toMile).toBeCloseTo(52, 0);
    expect(plan.days[2].regionNames).toEqual(['Grey Marsh']);
    expect(plan.days[2].toMile).toBeCloseTo(70);
  });

  it('an empty route has no days', () => {
    expect(planJourney([{ x: 1, y: 1 }], [], MPP, 'normal').days).toEqual([]);
  });
});
