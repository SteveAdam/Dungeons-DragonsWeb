// P6-3: rests. Players ask for a rest, the DM approves it, players choose their Hit Point Dice for a short rest, and
// the DM ends it or interrupts it. Every change goes through the rest Edge Function, which works out what each
// character gets with the rules engine and moves the game clock; the app only reads rest_requests and rest_log
// (row-level security decides which rows).
import { supabase } from '../lib/supabase';
import { DataError, toDataError } from './errors';
import { functionError } from './rolls';

export type RestKind = 'short' | 'long';
export type RestStatus =
  'pending' | 'approved' | 'declined' | 'cancelled' | 'awaiting_choices' | 'completed' | 'interrupted';

/** Waiting for the DM, or under way. */
export const OPEN_STATUSES: readonly RestStatus[] = ['pending', 'approved', 'awaiting_choices'];
export const UNDER_WAY: readonly RestStatus[] = ['approved', 'awaiting_choices'];

export interface RestRequest {
  id: string;
  campaignId: string;
  groupId: string | null;
  /** A character who is in no group rests alone. */
  characterId: string | null;
  kind: RestKind;
  requestedBy: string;
  status: RestStatus;
  note: string;
  moveClock: boolean;
  members: string[];
  /** A short rest: how many Hit Point Dice each character spends. */
  hitDiceChoices: Record<string, number>;
  startedAtSeconds: number | null;
  /** When the rest ends by itself. */
  dueAt: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

/** What one character got from a rest (rest_log.results). */
export interface RestResult {
  name: string;
  benefit: 'short' | 'long' | 'none';
  reason?: string;
  hpBefore?: number;
  hp?: number;
  healed?: number;
  perDie?: { die: string; roll: number; healed: number }[];
  hitDiceSpent?: number;
  hitDiceUsed?: number;
  hitDiceRestored?: number;
  exhaustionBefore?: number;
  exhaustion?: number;
  tempLost?: number;
  slotsRestored?: number;
  resourcesRestored?: string[];
  effectsEnded?: number;
  concentrationEnded?: string | null;
}

export interface EncounterRoll {
  results: { name: string; count: number }[];
}

export interface RestLogEntry {
  id: string;
  requestId: string | null;
  groupName: string | null;
  kind: RestKind;
  startedAtSeconds: number;
  endedAtSeconds: number;
  clockMoved: boolean;
  clockAdvancedSeconds: number;
  interrupted: boolean;
  characterIds: string[];
  results: Record<string, RestResult>;
  encounter: EncounterRoll | null;
  createdAt: string;
}

/** The DM must acknowledge what moving the clock cuts across, or rest without moving it. */
export class RestWarning extends DataError {
  readonly warnings: string[];
  constructor(message: string, warnings: string[]) {
    super('validation', message);
    this.warnings = warnings;
  }
}

type RequestRow = {
  id: string;
  campaign_id: string;
  group_id: string | null;
  character_id: string | null;
  kind: string;
  requested_by: string;
  status: string;
  note: string;
  move_clock: boolean;
  members: string[] | null;
  hit_dice_choices: unknown;
  started_at_seconds: number | string | null;
  due_at: string | null;
  created_at: string;
  resolved_at: string | null;
};

export const toRestRequest = (r: RequestRow): RestRequest => ({
  id: r.id,
  campaignId: r.campaign_id,
  groupId: r.group_id,
  characterId: r.character_id,
  kind: r.kind as RestKind,
  requestedBy: r.requested_by,
  status: r.status as RestStatus,
  note: r.note ?? '',
  moveClock: r.move_clock,
  members: r.members ?? [],
  hitDiceChoices:
    r.hit_dice_choices && typeof r.hit_dice_choices === 'object' ? (r.hit_dice_choices as Record<string, number>) : {},
  startedAtSeconds: r.started_at_seconds === null ? null : Number(r.started_at_seconds),
  dueAt: r.due_at,
  createdAt: r.created_at,
  resolvedAt: r.resolved_at,
});

type LogRow = {
  id: string;
  request_id: string | null;
  group_name: string | null;
  kind: string;
  started_at_seconds: number | string;
  ended_at_seconds: number | string;
  clock_moved: boolean;
  clock_advanced_seconds: number | string;
  interrupted: boolean;
  character_ids: string[];
  results: unknown;
  encounter: unknown;
  created_at: string;
};

export const toRestLogEntry = (r: LogRow): RestLogEntry => ({
  id: r.id,
  requestId: r.request_id,
  groupName: r.group_name,
  kind: r.kind as RestKind,
  startedAtSeconds: Number(r.started_at_seconds),
  endedAtSeconds: Number(r.ended_at_seconds),
  clockMoved: r.clock_moved,
  clockAdvancedSeconds: Number(r.clock_advanced_seconds),
  interrupted: r.interrupted,
  characterIds: r.character_ids ?? [],
  results: r.results && typeof r.results === 'object' ? (r.results as Record<string, RestResult>) : {},
  encounter:
    r.encounter && typeof r.encounter === 'object' && Array.isArray((r.encounter as EncounterRoll).results)
      ? (r.encounter as EncounterRoll)
      : null,
  createdAt: r.created_at,
});

/** The campaign's recent rest requests, newest first: open ones and the last few that ended. */
export async function listRestRequests(campaignId: string, limit = 30): Promise<RestRequest[]> {
  const { data, error } = await supabase
    .from('rest_requests')
    .select('*')
    .eq('campaign_id', campaignId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw toDataError(error);
  return ((data ?? []) as RequestRow[]).map(toRestRequest);
}

/** The rests the viewer may read, newest first. */
export async function listRestLog(campaignId: string, limit = 10): Promise<RestLogEntry[]> {
  const { data, error } = await supabase
    .from('rest_log')
    .select('*')
    .eq('campaign_id', campaignId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw toDataError(error);
  return ((data ?? []) as LogRow[]).map(toRestLogEntry);
}

async function callRest<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('rest', { body });
  if (!error) return data as T;
  const e = error as { name?: string; context?: Response };
  if (e.name === 'FunctionsHttpError' && e.context?.status === 409) {
    const read = (await e.context
      .clone()
      .json()
      .catch(() => null)) as { error?: string; warnings?: unknown; needsAcknowledgement?: boolean } | null;
    if (read?.needsAcknowledgement && Array.isArray(read.warnings)) {
      throw new RestWarning(read.error ?? 'Another group is busy', read.warnings.map(String));
    }
  }
  throw await functionError(error);
}

type Who = { groupId: string } | { characterId: string };
type RequestReply = { request: RequestRow };
type FinishReply = { log?: LogRow | null; encounter?: unknown; request?: RequestRow; waitingFor?: string[] };

export const requestRest = (who: Who, kind: RestKind, note = '') =>
  callRest<RequestReply & { started?: boolean }>({ action: 'request_rest', kind, note, ...who }).then(r => ({
    request: toRestRequest(r.request),
    started: r.started === true,
  }));

export const cancelRestRequest = (requestId: string) =>
  callRest<RequestReply>({ action: 'cancel_request', requestId }).then(r => toRestRequest(r.request));

export const declineRest = (requestId: string, note = '') =>
  callRest<RequestReply>({ action: 'decline_rest', requestId, note }).then(r => toRestRequest(r.request));

export interface ApproveOptions {
  moveClock: boolean;
  acknowledgeWarnings?: boolean;
  /** When the rest ends by itself, in minutes; null: when the DM ends it. */
  minutes?: number | null;
}

/** DM: approves a request, or (startNow) starts a rest with no request. */
export const approveRest = (
  target: { requestId: string } | ({ startNow: true; kind: RestKind } & Who),
  options: ApproveOptions,
) => callRest<RequestReply>({ action: 'approve_rest', ...target, ...options }).then(r => toRestRequest(r.request));

const finished = (r: FinishReply) => ({
  log: r.log ? toRestLogEntry(r.log) : null,
  request: r.request ? toRestRequest(r.request) : null,
  waitingFor: r.waitingFor ?? [],
});

export const submitHitDice = (requestId: string, characterId: string, dice: number) =>
  callRest<FinishReply>({ action: 'submit_hit_dice_choices', requestId, characterId, dice }).then(finished);

export const completeRest = (requestId: string) =>
  callRest<FinishReply>({ action: 'complete_rest', requestId }).then(finished);

export const interruptRest = (requestId: string, hours: number, rollEncounter: boolean) =>
  callRest<FinishReply>({ action: 'interrupt_rest', requestId, hours, rollEncounter }).then(r => ({
    ...finished(r),
    encounter: r.log ? toRestLogEntry({ ...r.log, encounter: r.encounter }).encounter : null,
  }));

/** Calls back whenever a rest request the viewer may read changes. Returns the unsubscribe. */
export function subscribeToRests(campaignId: string, onChange: () => void): () => void {
  const channel = supabase
    .channel(`rests:${campaignId}`, { config: { private: true } })
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'rest_requests', filter: `campaign_id=eq.${campaignId}` },
      () => onChange(),
    )
    .subscribe();
  return () => {
    void supabase.removeChannel(channel);
  };
}
