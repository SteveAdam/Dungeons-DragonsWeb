// P6-9: travel days. A route is a line of points on a map (image pixels); the map's scale turns it into miles.
// The SRD "Travel Pace" table gives miles per day at each pace, and the SRD "Travel Terrain" table gives each terrain's
// maximum pace (the SRD limits the pace in hard terrain instead of halving it; effectivePace applies that limit).
// Extended travel (SRD "Gameplay Toolbox"): each hour past 8 calls for a Constitution save, DC 10 + 1 per hour past 8,
// or 1 Exhaustion level.
// App rules (not from the SRD): a travel day of other than 8 hours covers the day's miles in proportion; a stretch over
// water moves at the wanted pace (the vessel decides in play); a point belongs to the smallest region drawn around it.
import { effectivePace, TRAVEL_PACE, type Pace, type Terrain } from './environment';

export interface TravelPoint {
  x: number;
  y: number;
}

/** A region on the map, as the route sees it: a circle with a terrain. */
export interface TravelRegion {
  id: string;
  name: string;
  cx: number;
  cy: number;
  radius: number;
  terrain: Terrain;
}

/** One stretch of the route inside one region (or outside every region). Miles count from the route's start. */
export interface RouteSegment {
  regionId: string | null;
  regionName: string | null;
  terrain: Terrain | null;
  fromMile: number;
  toMile: number;
  miles: number;
}

export const SRD_TRAVEL_HOURS = 8;
export const MAX_TRAVEL_HOURS = 24;

const distance = (a: TravelPoint, b: TravelPoint) => Math.hypot(b.x - a.x, b.y - a.y);

/** How long a route is, in miles, at the map's scale. */
export function routeLength(points: readonly TravelPoint[], milesPerPx: number): number {
  let px = 0;
  for (let i = 1; i < points.length; i++) px += distance(points[i - 1], points[i]);
  return px * milesPerPx;
}

/** The region a point is in: the smallest one drawn around it, or null. */
export function regionAt(point: TravelPoint, regions: readonly TravelRegion[]): TravelRegion | null {
  let best: TravelRegion | null = null;
  for (const r of regions) {
    if (Math.hypot(point.x - r.cx, point.y - r.cy) <= r.radius && (!best || r.radius < best.radius)) best = r;
  }
  return best;
}

/**
 * Splits a route into pieces by the regions it passes through, in order. Each line is sampled every 2 pixels, so a
 * route that cuts across a region is split where it enters and where it leaves.
 */
export function segmentRoute(
  points: readonly TravelPoint[],
  regions: readonly TravelRegion[],
  milesPerPx: number,
): RouteSegment[] {
  const out: RouteSegment[] = [];
  let mile = 0;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const length = distance(a, b);
    const steps = Math.max(1, Math.ceil(length / 2));
    for (let s = 0; s < steps; s++) {
      const t = (s + 0.5) / steps;
      const region = regionAt({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, regions);
      const miles = (length / steps) * milesPerPx;
      const last = out[out.length - 1];
      if (last && last.regionId === (region?.id ?? null)) {
        last.miles += miles;
        last.toMile += miles;
      } else {
        out.push({
          regionId: region?.id ?? null,
          regionName: region?.name ?? null,
          terrain: region?.terrain ?? null,
          fromMile: mile,
          toMile: mile + miles,
          miles,
        });
      }
      mile += miles;
    }
  }
  return out;
}

/** The point a given number of miles along the route (its start before 0, its end past the end). */
export function pointAtMile(points: readonly TravelPoint[], mile: number, milesPerPx: number): TravelPoint {
  if (points.length === 0) return { x: 0, y: 0 };
  let left = Math.max(0, mile) / milesPerPx;
  for (let i = 1; i < points.length; i++) {
    const length = distance(points[i - 1], points[i]);
    if (left <= length) {
      const t = length === 0 ? 0 : left / length;
      const [a, b] = [points[i - 1], points[i]];
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    left -= length;
  }
  return { ...points[points.length - 1] };
}

/** The DCs of the Constitution saves a travel day of this many hours calls for (none up to 8 hours). */
export function forcedMarchDcs(hoursPerDay: number): number[] {
  const out: number[] = [];
  for (let h = 1; h <= Math.floor(hoursPerDay) - SRD_TRAVEL_HOURS; h++) out.push(10 + h);
  return out;
}

/** Miles a travel day of this many hours covers at a pace (the SRD's per-day figure for 8 hours). */
export function milesPerTravelDay(pace: Pace, hoursPerDay = SRD_TRAVEL_HOURS): number {
  return (TRAVEL_PACE[pace].milesPerDay * hoursPerDay) / SRD_TRAVEL_HOURS;
}

export interface TravelTime {
  /** The pace actually used: the wanted one, limited by the terrain. */
  pace: Pace;
  milesPerDay: number;
  /** Hours on the move. */
  hours: number;
  /** Travel days, as a fraction, and whole travel days (each with its stop for the night). */
  days: number;
  travelDays: number;
  /** Overnight stops on the way: one fewer than the travel days. */
  stops: number;
  /** The DCs of the Constitution saves each day past 8 hours calls for. */
  forcedMarchDcs: number[];
}

/** How long a distance takes at a pace in one terrain (null for none), with this many travel hours a day. */
export function travelTime(
  distanceMiles: number,
  pace: Pace,
  terrain: Terrain | null = null,
  hoursPerDay = SRD_TRAVEL_HOURS,
): TravelTime {
  const actual = effectivePace(terrain, pace) ?? pace;
  const perDay = milesPerTravelDay(actual, hoursPerDay);
  const days = distanceMiles / perDay;
  const travelDays = distanceMiles > 0 ? Math.ceil(days - 1e-9) : 0;
  return {
    pace: actual,
    milesPerDay: perDay,
    hours: days * hoursPerDay,
    days,
    travelDays,
    stops: Math.max(0, travelDays - 1),
    forcedMarchDcs: forcedMarchDcs(hoursPerDay),
  };
}

/** One travel day of a journey: where it starts and stops, and the regions it passes through. */
export interface TravelDay {
  /** 0 for the first day. */
  index: number;
  fromMile: number;
  toMile: number;
  hours: number;
  /** Where the group stops for the night (or arrives). */
  stop: TravelPoint;
  /** The regions passed through that day, in order (the one the day starts in first). */
  regionIds: string[];
  regionNames: string[];
  /** The last day: the group arrives. */
  arrives: boolean;
}

export interface JourneyPlan {
  miles: number;
  hours: number;
  days: TravelDay[];
  segments: RouteSegment[];
  /** Terrains that kept the group slower than the wanted pace. */
  slowedBy: Terrain[];
  /** Miles over water (moved at the wanted pace, an app rule). */
  waterborneMiles: number;
  forcedMarchDcs: number[];
}

const EPSILON = 1e-6;

/** Plans a journey day by day: each day travels its hours, each stretch at the pace its terrain allows. */
export function planJourney(
  points: readonly TravelPoint[],
  regions: readonly TravelRegion[],
  milesPerPx: number,
  pace: Pace,
  hoursPerDay = SRD_TRAVEL_HOURS,
): JourneyPlan {
  const hoursADay = Math.min(MAX_TRAVEL_HOURS, Math.max(1, hoursPerDay));
  const segments = segmentRoute(points, regions, milesPerPx);
  const plan: JourneyPlan = {
    miles: segments.reduce((sum, s) => sum + s.miles, 0),
    hours: 0,
    days: [],
    segments,
    slowedBy: [],
    waterborneMiles: 0,
    forcedMarchDcs: forcedMarchDcs(hoursADay),
  };
  for (const s of segments) {
    const actual = effectivePace(s.terrain, pace);
    if (!actual) plan.waterborneMiles += s.miles;
    else if (s.terrain && actual !== pace && !plan.slowedBy.includes(s.terrain)) plan.slowedBy.push(s.terrain);
  }
  if (plan.miles <= EPSILON) return plan;

  let seg = 0;
  let mile = 0;
  while (mile < plan.miles - EPSILON && plan.days.length < 1000) {
    const day: TravelDay = {
      index: plan.days.length,
      fromMile: mile,
      toMile: mile,
      hours: 0,
      stop: pointAtMile(points, mile, milesPerPx),
      regionIds: [],
      regionNames: [],
      arrives: false,
    };
    const visit = (s: RouteSegment) => {
      if (s.regionId && !day.regionIds.includes(s.regionId)) {
        day.regionIds.push(s.regionId);
        day.regionNames.push(s.regionName ?? '');
      }
    };
    let hoursLeft = hoursADay;
    while (hoursLeft > EPSILON && seg < segments.length) {
      const s = segments[seg];
      visit(s);
      // miles per hour for this stretch: the day's miles at the pace this terrain allows, spread over 8 hours
      const mph = TRAVEL_PACE[effectivePace(s.terrain, pace) ?? pace].milesPerDay / SRD_TRAVEL_HOURS;
      const left = s.toMile - mile;
      const go = Math.min(left, hoursLeft * mph);
      mile += go;
      hoursLeft -= go / mph;
      day.hours += go / mph;
      if (s.toMile - mile <= EPSILON) seg++;
    }
    day.toMile = Math.min(mile, plan.miles);
    day.stop = pointAtMile(points, day.toMile, milesPerPx);
    plan.hours += day.hours;
    plan.days.push(day);
  }
  const last = plan.days[plan.days.length - 1];
  if (last) last.arrives = true;
  return plan;
}
