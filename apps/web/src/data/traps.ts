// P6-11: traps on a map (0052_traps.sql). The DM reads and writes traps and their secrets directly (row-level security
// lets nobody else); players see only the traps their groups have found, through get_traps_for_player, which never
// returns an effect, a DC or the DM's notes. Setting a trap off and applying it, and the passive check after a group
// moves, go through the roll Edge Function, which rolls the saves and damage on the server.
import {
  trapProblems,
  type TrapDetect,
  type TrapDisarm,
  type TrapDraft,
  type TrapEffect,
  type TrapShape,
  type TrapState,
  type TrapTrigger,
} from '@dnd-manager/rules-engine/traps';
import { supabase } from '../lib/supabase';
import type { Json } from '../types/database';
import { DataError, toDataError } from './errors';
import { functionError } from './rolls';

export interface MapTrap extends TrapDraft {
  id: string;
  mapId: string;
  state: TrapState;
}

/** A trap as a player sees it once their group has found it. */
export interface FoundTrap {
  id: string;
  name: string;
  shape: TrapShape;
  x: number;
  y: number;
  radius: number;
  points: { x: number; y: number }[];
  /** The check that disarms it (a skill or ability key), or null when only the DM can deal with it. */
  disarmCheck: string | null;
  disarmTool: string | null;
}

export interface TrapPrompt {
  id: string;
  trapId: string;
  trapName: string;
  kind: 'trigger' | 'disarm_failed';
  groupId: string | null;
  characterIds: string[];
  reason: string;
  createdAt: string;
}

export interface TrapLogEntry {
  id: number;
  trapName: string;
  event: string;
  characterId: string | null;
  details: Record<string, unknown>;
  at: string;
}

const NO_EFFECT: TrapEffect = { save: null, damage: [], conditions: [], text: '' };

interface TrapRow {
  id: string;
  map_id: string;
  name: string;
  shape: string;
  x: number;
  y: number;
  radius: number;
  points: unknown;
  detect: unknown;
  trigger: string;
  state: string;
  disarm: unknown;
  trap_secrets: { effect: unknown; notes: string } | { effect: unknown; notes: string }[] | null;
}

const COLUMNS =
  'id, map_id, name, shape, x, y, radius, points, detect, trigger, state, disarm, trap_secrets(effect, notes)';

const points = (p: unknown) =>
  Array.isArray(p)
    ? p.flatMap(q => {
        const { x, y } = (q ?? {}) as { x?: unknown; y?: unknown };
        return typeof x === 'number' && typeof y === 'number' ? [{ x, y }] : [];
      })
    : [];

function toTrap(r: TrapRow): MapTrap {
  const secret = Array.isArray(r.trap_secrets) ? r.trap_secrets[0] : r.trap_secrets;
  return {
    id: r.id,
    mapId: r.map_id,
    name: r.name,
    shape: r.shape as TrapShape,
    x: Number(r.x),
    y: Number(r.y),
    radius: Number(r.radius),
    points: points(r.points),
    detect: r.detect as TrapDetect,
    trigger: r.trigger as TrapTrigger,
    state: r.state as TrapState,
    disarm: (r.disarm ?? null) as TrapDisarm | null,
    effect: (secret?.effect ?? NO_EFFECT) as TrapEffect,
    notes: secret?.notes ?? '',
  };
}

const refusal = (error: { code?: string; message: string }) =>
  error.code === '23514' || error.code === '22023' || error.code === '23503'
    ? new DataError('validation', error.message)
    : toDataError(error);

function checked(d: TrapDraft) {
  const problems = trapProblems(d);
  if (problems.length > 0) throw new DataError('validation', problems.join(' '));
}

const trapColumns = (d: TrapDraft) => ({
  name: d.name.trim(),
  shape: d.shape,
  x: Math.max(0, Math.round(d.x)),
  y: Math.max(0, Math.round(d.y)),
  radius: d.radius,
  points: d.points.map(p => ({ x: Math.round(p.x), y: Math.round(p.y) })) as unknown as Json,
  detect: d.detect as unknown as Json,
  trigger: d.trigger,
  disarm: d.disarm as unknown as Json,
});

/** DM only: every trap on a map, with its effect and notes. */
export async function listTraps(mapId: string): Promise<MapTrap[]> {
  const { data, error } = await supabase.from('traps').select(COLUMNS).eq('map_id', mapId).order('created_at');
  if (error) throw toDataError(error);
  return ((data ?? []) as unknown as TrapRow[]).map(toTrap);
}

/** DM only: places a trap (armed) with its effect. Returns its id. */
export async function addTrap(campaignId: string, mapId: string, d: TrapDraft): Promise<string> {
  checked(d);
  const { data, error } = await supabase
    .from('traps')
    .insert({ campaign_id: campaignId, map_id: mapId, ...trapColumns(d) })
    .select('id')
    .single();
  if (error) throw refusal(error);
  const id = (data as { id: string }).id;
  const secret = await supabase
    .from('trap_secrets')
    .insert({ trap_id: id, campaign_id: campaignId, effect: d.effect as unknown as Json, notes: d.notes.trim() });
  if (secret.error) {
    // nothing half-made is left behind
    await supabase.from('traps').delete().eq('id', id);
    throw refusal(secret.error);
  }
  return id;
}

/** DM only: changes a trap's place and fields, and its effect. Its state changes only through the actions below. */
export async function updateTrap(trapId: string, d: TrapDraft): Promise<void> {
  checked(d);
  const { data, error } = await supabase.from('traps').update(trapColumns(d)).eq('id', trapId).select('id');
  if (error) throw refusal(error);
  if (!data?.length) throw new DataError('forbidden', 'Only the DM can change traps.');
  const secret = await supabase
    .from('trap_secrets')
    .update({ effect: d.effect as unknown as Json, notes: d.notes.trim() })
    .eq('trap_id', trapId);
  if (secret.error) throw refusal(secret.error);
}

export async function removeTrap(trapId: string): Promise<void> {
  const { error } = await supabase.from('traps').delete().eq('id', trapId);
  if (error) throw toDataError(error);
}

/** DM only: a copy beside the original, armed. Returns the copy's id. */
export async function duplicateTrap(trapId: string): Promise<string> {
  const { data, error } = await supabase.rpc('duplicate_trap', { p_trap: trapId });
  if (error) throw refusal(error);
  return String(data);
}

/** DM only: armed again, and forgotten by every group. */
export async function resetTrap(trapId: string): Promise<void> {
  const { error } = await supabase.rpc('reset_trap', { p_trap: trapId });
  if (error) throw refusal(error);
}

/** DM only: sets a trap off by hand; it then waits in the prompts. */
export async function triggerTrap(trapId: string): Promise<void> {
  const { error } = await supabase.rpc('trigger_trap', { p_trap: trapId });
  if (error) throw refusal(error);
}

/** DM only: the traps waiting for a decision ("Trap triggered: apply?", or what a failed disarm does). */
export async function listTrapPrompts(campaignId: string): Promise<TrapPrompt[]> {
  const { data, error } = await supabase
    .from('trap_prompts')
    .select('id, trap_id, kind, group_id, character_ids, reason, created_at, traps(name)')
    .eq('campaign_id', campaignId)
    .eq('status', 'open')
    .order('created_at');
  if (error) throw toDataError(error);
  return ((data ?? []) as unknown as Record<string, unknown>[]).map(r => ({
    id: r.id as string,
    trapId: r.trap_id as string,
    trapName: (r.traps as { name?: string } | null)?.name ?? 'Trap',
    kind: r.kind as TrapPrompt['kind'],
    groupId: (r.group_id as string | null) ?? null,
    characterIds: (r.character_ids as string[] | null) ?? [],
    reason: r.reason as string,
    createdAt: r.created_at as string,
  }));
}

export async function dismissTrapPrompt(promptId: string): Promise<void> {
  const { error } = await supabase.rpc('dismiss_trap_prompt', { p_prompt: promptId });
  if (error) throw refusal(error);
}

/** DM only: after a failed disarm, set the trap off on the character who tried, or leave it armed. */
export async function resolveDisarmFailure(promptId: string, setOff: boolean): Promise<void> {
  const { error } = await supabase.rpc('resolve_disarm_failure', { p_prompt: promptId, p_trigger: setOff });
  if (error) throw refusal(error);
}

export interface TrapResult {
  characterId: string;
  name: string;
  damage: number;
  hpBefore: number;
  hpAfter: number;
  conditionsAdded: string[];
  save: { total: number; dc: number; success: boolean; autoFail?: string | null } | null;
  dead: boolean;
}

export interface TrapResolution {
  trap: string;
  rolled: { type: string; expression: string; rolls: number[]; total: number }[];
  results: TrapResult[];
}

/**
 * DM only: applies a triggered trap. The server rolls each character's save and the damage, then applies them with the
 * engine's rules and logs the result. `characterIds` narrows who was in the area (default: everyone the prompt names).
 */
export async function resolveTrap(
  campaignId: string,
  promptId: string,
  characterIds: string[] | null,
): Promise<TrapResolution> {
  const { data, error } = await supabase.functions.invoke('roll', {
    body: { action: 'trap-resolve', campaignId, promptId, characterIds },
  });
  if (error) throw await functionError(error);
  return data as TrapResolution;
}

/** DM only: the latest of the append-only trap log. */
export async function listTrapLog(campaignId: string, limit = 50): Promise<TrapLogEntry[]> {
  const { data, error } = await supabase
    .from('trap_log')
    .select('id, trap_name, event, character_id, details, at')
    .eq('campaign_id', campaignId)
    .order('id', { ascending: false })
    .limit(limit);
  if (error) throw toDataError(error);
  return (data ?? []).map(r => ({
    id: Number(r.id),
    trapName: r.trap_name,
    event: r.event,
    characterId: r.character_id,
    details: (r.details ?? {}) as Record<string, unknown>,
    at: r.at,
  }));
}

/** Players: the traps on a map that one of their groups has found and that are still waiting. */
export async function listFoundTraps(mapId: string): Promise<FoundTrap[]> {
  const { data, error } = await supabase.rpc('get_traps_for_player', { p_map: mapId });
  if (error) throw toDataError(error);
  return (data ?? []).map(r => ({
    id: r.id,
    name: r.name,
    shape: r.shape as TrapShape,
    x: Number(r.x),
    y: Number(r.y),
    radius: Number(r.radius),
    points: points(r.points),
    disarmCheck: r.disarm_check,
    disarmTool: r.disarm_tool,
  }));
}

/** Players: try to disarm a found trap. The check arrives as a request (P4-6) to roll; returns its id. */
export async function requestDisarm(trapId: string, characterId: string): Promise<string> {
  const { data, error } = await supabase.rpc('request_disarm', { p_trap: trapId, p_character: characterId });
  if (error) throw error.code === '23505' ? new DataError('validation', error.message) : refusal(error);
  return String(data);
}

/**
 * DM only, after a group's token is placed: the roll function's passive check finds the traps near it its best
 * passive scores notice, and asks the DM about any it is standing in. Returns their names.
 */
export async function checkTraps(
  campaignId: string,
  groupId: string,
): Promise<{ found: string[]; triggered: string[] }> {
  const { data, error } = await supabase.functions.invoke('roll', {
    body: { action: 'trap-check', campaignId, groupId },
  });
  if (error) throw await functionError(error);
  const names = (list: unknown) => (Array.isArray(list) ? list.map(t => String((t as { name?: unknown }).name)) : []);
  const r = (data ?? {}) as { detected?: unknown; triggered?: unknown };
  return { found: names(r.detected), triggered: names(r.triggered) };
}
