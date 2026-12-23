// P6-9: the travel planner's words and sums. Plans come from the rules engine (planJourney), at the map's scale.
import {
  planJourney,
  regionAt,
  TERRAIN_INFO,
  TRAVEL_PACE,
  type JourneyPlan,
  type Pace,
  type TravelDay,
  type TravelPoint,
  type TravelRegion,
} from '@dnd-manager/rules-engine';
import type { MapTools } from '../../../data/maps';
import type { Region } from '../../../data/regions';
import type { JourneyClock, TravelDayEncounter } from '../../../data/travel';
import type { ImageSize } from '../../../lib/mapCoordinates';
import { FEET_PER_MILE, formatDistance, unitsPerPixel } from '../../../lib/mapGeometry';

/** Miles per image pixel at the map's scale, or null while it has none. */
export function milesPerPx(size: ImageSize, tools: MapTools): number | null {
  const upp = unitsPerPixel(size, tools);
  if (!upp) return null;
  return tools.scaleUnit === 'mi' ? upp : upp / FEET_PER_MILE;
}

export const travelRegions = (regions: readonly Region[]): TravelRegion[] =>
  regions.map(r => ({ id: r.id, name: r.name, cx: r.cx, cy: r.cy, radius: r.radius, terrain: r.terrain }));

/** The plan of a route at the map's scale, or null without a scale or with fewer than two points. */
export function planFor(
  points: readonly TravelPoint[],
  regions: readonly Region[],
  size: ImageSize,
  tools: MapTools,
  pace: Pace,
  hoursPerDay: number,
): JourneyPlan | null {
  const mpp = milesPerPx(size, tools);
  if (!mpp || points.length < 2) return null;
  return planJourney(points, travelRegions(regions), mpp, pace, hoursPerDay);
}

/** The scale a calibration gives: how far the map's whole width spans, from two points a known distance apart. */
export function calibratedWidth(a: TravelPoint, b: TravelPoint, distance: number, imageWidth: number): number | null {
  const px = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(px > 0) || !(distance > 0)) return null;
  return Math.round(((distance * imageWidth) / px) * 100) / 100;
}

const hoursText = (h: number) => {
  const r = Math.round(h * 10) / 10;
  return `${r} ${r === 1 ? 'hour' : 'hours'}`;
};

/** "70 miles · 3 travel days, 24 hours on the move". */
export function planSummary(plan: JourneyPlan): string {
  const days = plan.days.length;
  return `${formatDistance(plan.miles, 'mi')} · ${days} travel ${days === 1 ? 'day' : 'days'}, ${hoursText(plan.hours)} on the move`;
}

/** "miles 30 to 52". */
export const milesSpan = (from: number, to: number) => `miles ${Math.round(from)} to ${Math.round(to)}`;

/** "Day 2: miles 30 to 52, through Grey Marsh. Stops in Grey Marsh." */
export function dayLine(day: TravelDay, regions: readonly Region[]): string {
  const through = day.regionNames.length > 0 ? `, through ${day.regionNames.join(', ')}` : ', in open country';
  const at = regionAt(day.stop, travelRegions(regions));
  const end = day.arrives ? 'Arrives.' : `Stops ${at ? `in ${at.name}` : 'in open country'}.`;
  return `Day ${day.index + 1}: ${milesSpan(day.fromMile, day.toMile)}${through}. ${end}`;
}

/** Every region the route passes through, in order, each once. */
export function regionsCrossed(plan: JourneyPlan): string[] {
  const out: string[] = [];
  for (const s of plan.segments) if (s.regionName && !out.includes(s.regionName)) out.push(s.regionName);
  return out;
}

/** Why the pace is lower in places, and the stretch over water, in words. */
export function planNotes(plan: JourneyPlan): string[] {
  const notes: string[] = [];
  if (plan.slowedBy.length > 0) {
    notes.push(
      `Slowed by ${plan.slowedBy.map(t => TERRAIN_INFO[t].label.toLowerCase()).join(', ')}: the terrain allows no faster pace.`,
    );
  }
  if (plan.waterborneMiles > 0) {
    notes.push(
      `${formatDistance(plan.waterborneMiles, 'mi')} over water, counted at the chosen pace (the vessel decides).`,
    );
  }
  if (plan.forcedMarchDcs.length > 0) {
    notes.push(forcedMarchText(plan.forcedMarchDcs));
  }
  return notes;
}

/** SRD Extended Travel, in words. */
export const forcedMarchText = (dcs: readonly number[]) =>
  `Past 8 hours a day, each extra hour calls for a Constitution save (DC ${dcs.join(', ')}) or 1 Exhaustion level.`;

export const paceOption = (p: Pace) => `${TRAVEL_PACE[p].label} (${TRAVEL_PACE[p].milesPerDay} miles a day)`;

export const CLOCK_CHOICES = (hoursPerDay: number): { value: JourneyClock; label: string }[] => [
  { value: 'day', label: '24 hours' },
  { value: 'travel', label: `The ${hoursPerDay} travel ${hoursPerDay === 1 ? 'hour' : 'hours'}` },
  { value: 'none', label: 'Not at all' },
];

/** "Grey Marsh: Bog hag ×2, Wolf" or "Grey Marsh: no encounter". */
export function encounterLine(e: TravelDayEncounter): string {
  if (e.results.length === 0) return `${e.regionName}: no encounter`;
  return `${e.regionName}: ${e.results.map(r => (r.count > 1 ? `${r.name} ×${r.count}` : r.name)).join(', ')}`;
}

/** "Day 2 of 3", "Arrived", "Planned", "Ended". */
export function statusText(status: 'planned' | 'active' | 'finished', dayIndex: number, days: number): string {
  if (status === 'planned') return 'Planned';
  if (status === 'finished') return dayIndex >= days ? 'Arrived' : 'Ended';
  return dayIndex >= days ? 'Arrived' : `${dayIndex} of ${days} days travelled`;
}
