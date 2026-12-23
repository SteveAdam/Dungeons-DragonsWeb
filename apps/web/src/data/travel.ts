// P6-9: travel routes and travel days (0050_travel.sql). The DM writes routes only through the database functions;
// a player reads a route only when it is their group's and the DM shares it. A travel day goes through the roll Edge
// Function, which plans it with the rules engine and returns what happened.
import type { Pace, TravelPoint } from '@dnd-manager/rules-engine';
import { supabase } from '../lib/supabase';
import type { Json } from '../types/database';
import { DataError, toDataError } from './errors';
import { functionError } from './rolls';
import type { HereWeather } from './weather';

export type RouteStatus = 'planned' | 'active' | 'finished';
/** How far a travel day moves the game clock: a whole day, the hours on the move, or not at all. */
export type JourneyClock = 'day' | 'travel' | 'none';

export interface TravelRoute {
  id: string;
  campaignId: string;
  mapId: string;
  groupId: string | null;
  name: string;
  points: TravelPoint[];
  pace: Pace;
  hoursPerDay: number;
  status: RouteStatus;
  /** Travel days done so far. */
  dayIndex: number;
  /** Whether the group's players see the route and their progress. */
  shared: boolean;
}

export interface RouteDraft {
  name: string;
  points: TravelPoint[];
  pace: Pace;
  hoursPerDay: number;
  groupId: string | null;
}

export interface EncounterResult {
  contentId: string;
  name: string;
  monsterRef: string | null;
  count: number;
}

export interface TravelDayEncounter {
  regionId: string;
  regionName: string;
  isDay: boolean;
  results: EncounterResult[];
}

/** What one travel day did: the regions passed through, their encounter rolls and what the group noticed. */
export interface TravelDayResults {
  regions: { id: string; name: string }[];
  encounters: TravelDayEncounter[];
  revealed: string[];
}

export interface TravelDayOutcome extends TravelDayResults {
  dayIndex: number;
  arrived: boolean;
  /** The game clock afterwards, in seconds. */
  clock: number;
  day: { index: number; of: number; fromMile: number; toMile: number; hours: number };
  forcedMarchDcs: number[];
  weather: HereWeather | null;
}

export interface TravelDayRecord extends TravelDayResults {
  id: string;
  dayIndex: number;
  fromMile: number;
  toMile: number;
  clockFrom: number;
  clockTo: number;
}

const ROUTE_COLUMNS =
  'id, campaign_id, map_id, group_id, name, points, pace, hours_per_day, status, day_index, share_route';

interface RouteRow {
  id: string;
  campaign_id: string;
  map_id: string;
  group_id: string | null;
  name: string;
  points: Json;
  pace: string;
  hours_per_day: number;
  status: string;
  day_index: number;
  share_route: boolean;
}

const toRoute = (r: RouteRow): TravelRoute => ({
  id: r.id,
  campaignId: r.campaign_id,
  mapId: r.map_id,
  groupId: r.group_id,
  name: r.name,
  points: Array.isArray(r.points) ? (r.points as unknown as TravelPoint[]) : [],
  pace: r.pace as Pace,
  hoursPerDay: r.hours_per_day,
  status: r.status as RouteStatus,
  dayIndex: r.day_index,
  shared: r.share_route,
});

const results = (value: unknown): TravelDayResults => {
  const v = (value ?? {}) as Partial<TravelDayResults>;
  return {
    regions: Array.isArray(v.regions) ? v.regions : [],
    encounters: Array.isArray(v.encounters) ? v.encounters : [],
    revealed: Array.isArray(v.revealed) ? v.revealed.map(String) : [],
  };
};

/** The database's own words for a refusal the DM can act on (a full journey, a missing scale, a bad route). */
const refusal = (error: unknown): DataError => {
  const e = (error ?? {}) as { code?: string; message?: string };
  if (['22023', '23514'].includes(e.code ?? '') && e.message) return new DataError('validation', e.message);
  return toDataError(error);
};

/** The routes on a map that the viewer may read, oldest first. */
export async function listRoutes(mapId: string): Promise<TravelRoute[]> {
  const { data, error } = await supabase
    .from('travel_routes')
    .select(ROUTE_COLUMNS)
    .eq('map_id', mapId)
    .order('created_at', { ascending: true });
  if (error) throw toDataError(error);
  return ((data ?? []) as RouteRow[]).map(toRoute);
}

/** Checks a draft as the database would, so the DM hears why before anything is sent. */
export function validateRouteDraft(draft: RouteDraft): string | null {
  const name = draft.name.trim();
  if (name.length < 1 || name.length > 80) return 'Give the route a name of up to 80 characters.';
  if (draft.points.length < 2) return 'Click the map at least twice to draw the route.';
  if (draft.points.length > 200) return 'A route has at most 200 points.';
  if (!Number.isInteger(draft.hoursPerDay) || draft.hoursPerDay < 1 || draft.hoursPerDay > 24) {
    return 'Travel hours a day are a whole number from 1 to 24.';
  }
  return null;
}

/** DM only: saves a new route (no routeId) or a planned one's changes. Returns its id. */
export async function saveRoute(mapId: string, draft: RouteDraft, routeId: string | null = null): Promise<string> {
  const problem = validateRouteDraft(draft);
  if (problem) throw new DataError('validation', problem);
  const points = draft.points.map(p => ({ x: Math.max(0, Math.round(p.x)), y: Math.max(0, Math.round(p.y)) }));
  const { data, error } = await supabase.rpc('save_route', {
    p_route: routeId,
    p_map: mapId,
    p_name: draft.name.trim(),
    p_points: points,
    p_pace: draft.pace,
    p_hours: draft.hoursPerDay,
    p_group: draft.groupId,
  });
  if (error) throw refusal(error);
  return String(data ?? '');
}

const rpcVoid = async (call: PromiseLike<{ error: unknown }>) => {
  const { error } = await call;
  if (error) throw refusal(error);
};

/** DM only. */
export const deleteRoute = (routeId: string) => rpcVoid(supabase.rpc('delete_route', { p_route: routeId }));
/** DM only: whether the group's players see the route. */
export const setRouteShared = (routeId: string, shared: boolean) =>
  rpcVoid(supabase.rpc('set_route_shared', { p_route: routeId, p_shared: shared }));
/** DM only: the group sets out from the route's start. */
export const startJourney = (routeId: string, groupId: string) =>
  rpcVoid(supabase.rpc('start_journey', { p_route: routeId, p_group: groupId }));
/** DM only: the journey ends where the group is. */
export const endJourney = (routeId: string) => rpcVoid(supabase.rpc('end_journey', { p_route: routeId }));

const serverError = (error: unknown) => {
  const e = (error ?? {}) as { name?: string; context?: Response };
  return e.name === 'FunctionsHttpError' && !!e.context && e.context.status >= 500;
};

/** DM only: one travel day. Returns what happened (encounters, finds, the weather where the group stops). */
export async function advanceTravelDay(
  campaignId: string,
  routeId: string,
  clock: JourneyClock,
): Promise<TravelDayOutcome> {
  const invoke = () =>
    supabase.functions.invoke('roll', { body: { action: 'travel-day', campaignId, routeId, clock } });
  let { data, error } = await invoke();
  // a server error (a worker being restarted) is tried once more: the database refuses a day already travelled
  if (error && serverError(error)) ({ data, error } = await invoke());
  if (error) throw await functionError(error);
  const d = (data ?? {}) as Partial<TravelDayOutcome>;
  return {
    ...results(d),
    dayIndex: Number(d.dayIndex ?? 0),
    arrived: d.arrived === true,
    clock: Number(d.clock ?? 0),
    day: d.day ?? { index: 0, of: 0, fromMile: 0, toMile: 0, hours: 0 },
    forcedMarchDcs: Array.isArray(d.forcedMarchDcs) ? d.forcedMarchDcs : [],
    weather: d.weather ?? null,
  };
}

/** DM only: the travel days of a route, first day first. */
export async function listTravelDays(routeId: string): Promise<TravelDayRecord[]> {
  const { data, error } = await supabase
    .from('travel_route_days')
    .select('id, day_index, from_mile, to_mile, clock_from, clock_to, results')
    .eq('route_id', routeId)
    .order('day_index', { ascending: true });
  if (error) throw toDataError(error);
  return (data ?? []).map(r => ({
    ...results(r.results),
    id: r.id,
    dayIndex: r.day_index,
    fromMile: Number(r.from_mile),
    toMile: Number(r.to_mile),
    clockFrom: Number(r.clock_from),
    clockTo: Number(r.clock_to),
  }));
}
