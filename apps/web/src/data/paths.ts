// P6-5: ability paths. Players never read the path tables: their paths come from get_my_paths, with the revealed
// steps only and no secrets. The DM reads everything through get_paths_dm and the path log. Every change goes through
// the database functions in 0046, which check the rules again and write the log.
import type {
  PathGoal,
  PathMode,
  PathRequirement,
  PathRequirementResult,
  PathReward,
  PathStatus,
  PathStepKind,
  PathStepState,
} from '@dnd-manager/rules-engine';
import { supabase } from '../lib/supabase';
import type { Json } from '../types/database';
import { DataError, toDataError } from './errors';

export interface PlayerPathStep {
  id: string;
  order: number;
  kind: PathStepKind;
  title: string;
  params: Record<string, unknown>;
  state: PathStepState;
  optional: boolean;
  dependsOn: string[];
  result: StepResult | null;
}

export interface StepResult {
  note: string;
  check?: { requestId: string; rollId: string; total: number; dc: number; success: boolean };
  override?: boolean;
  /** P6-7: completed by a play event, not by the DM. */
  auto?: boolean;
  event?: { id: number; kind: string; text: string; at: string };
}

/** What completing a path did. */
export interface RewardResult {
  kind: PathReward['kind'];
  note: string;
  spell?: string;
  source?: 'srd' | 'custom';
  featureName?: string;
  effectId?: string;
  effectName?: string;
  itemId?: string;
  itemName?: string;
  injury?: string;
  text?: string;
}

/** A path as its player sees it. */
export interface PlayerPath {
  id: string;
  characterId: string;
  name: string;
  goal: PathGoal;
  mode: PathMode;
  status: PathStatus;
  reward: PathReward;
  rewardResult: RewardResult | null;
  requirements: PathRequirementResult[];
  steps: PlayerPathStep[];
  createdAt: string;
  completedAt: string | null;
}

export interface DmPathStep extends PlayerPathStep {
  checkRequestId: string | null;
  doneAt: string | null;
}

/** A path as the DM sees it: every step, and the secrets. */
export interface DmPath extends Omit<PlayerPath, 'steps'> {
  requestId: string | null;
  dmNotes: string;
  hiddenDetails: Record<string, unknown>;
  steps: DmPathStep[];
}

export type PathRequestStatus = 'pending' | 'approved' | 'declined';

export interface PathRequest {
  id: string;
  campaignId: string;
  characterId: string;
  goal: PathGoal;
  reason: string;
  status: PathRequestStatus;
  decisionNote: string;
  decidedAt: string | null;
  pathId: string | null;
  createdAt: string;
}

export type PathAuditAction =
  | 'requested'
  | 'approved'
  | 'declined'
  | 'created'
  | 'updated'
  | 'step_revealed'
  | 'step_hidden'
  | 'step_check'
  | 'step_completed'
  | 'step_undone'
  | 'opened'
  | 'completed'
  | 'cancelled';

export interface PathAuditEntry {
  id: number;
  pathId: string | null;
  requestId: string | null;
  characterId: string;
  actor: string | null;
  action: PathAuditAction;
  details: Record<string, unknown>;
  at: string;
}

/** A step as the DM writes it. dependsOn names steps by id, or new ones by their place in the list ("#0"). */
export interface StepDraft {
  id?: string;
  kind: PathStepKind;
  title?: string;
  params?: Record<string, unknown>;
  state?: PathStepState;
  dependsOn?: string[];
  optional?: boolean;
}

/** A path as the DM writes it; anything left out keeps its value (or the default, for a new path). */
export interface PathDraft {
  name?: string;
  goal?: PathGoal;
  mode?: PathMode;
  requirements?: PathRequirement[];
  reward?: PathReward;
  steps?: StepDraft[];
  dmNotes?: string;
  hiddenDetails?: Record<string, unknown>;
}

interface RequestRow {
  id: string;
  campaign_id: string;
  character_id: string;
  goal: Json;
  reason: string;
  status: string;
  decision_note: string;
  decided_at: string | null;
  path_id: string | null;
  created_at: string;
}

export function toRequest(r: RequestRow): PathRequest {
  return {
    id: r.id,
    campaignId: r.campaign_id,
    characterId: r.character_id,
    goal: r.goal as unknown as PathGoal,
    reason: r.reason,
    status: r.status as PathRequestStatus,
    decisionNote: r.decision_note,
    decidedAt: r.decided_at,
    pathId: r.path_id,
    createdAt: r.created_at,
  };
}

interface AuditRow {
  id: number;
  path_id: string | null;
  request_id: string | null;
  character_id: string;
  actor: string | null;
  action: string;
  details: Json;
  at: string;
}

const toAudit = (r: AuditRow): PathAuditEntry => ({
  id: r.id,
  pathId: r.path_id,
  requestId: r.request_id,
  characterId: r.character_id,
  actor: r.actor,
  action: r.action as PathAuditAction,
  details: (r.details ?? {}) as Record<string, unknown>,
  at: r.at,
});

// the server's own words are kept: they say what to fix ("Finish the steps this one waits on first")
async function call<T>(fn: () => PromiseLike<{ data: T; error: { code?: string; message: string } | null }>) {
  const { data, error } = await fn();
  if (!error) return data;
  if (error.code === '42501') throw new DataError('forbidden', error.message);
  if (['22023', '23505', '23514', 'P0002'].includes(error.code ?? '')) {
    throw new DataError('validation', error.message);
  }
  throw toDataError(error);
}

const json = (v: unknown) => v as Json;

/** A character's paths as their player sees them (drafts left out). */
export async function listMyPaths(characterId: string): Promise<PlayerPath[]> {
  const data = await call(() => supabase.rpc('get_my_paths', { p_character: characterId }));
  return (data ?? []) as unknown as PlayerPath[];
}

/** DM only: every path of the campaign, or of one character. */
export async function listPathsDm(campaignId: string, characterId?: string): Promise<DmPath[]> {
  const data = await call(() =>
    supabase.rpc('get_paths_dm', { p_campaign: campaignId, ...(characterId ? { p_character: characterId } : {}) }),
  );
  return (data ?? []) as unknown as DmPath[];
}

/** The requests the reader may see (a player's own characters', or all for the DM), newest first. */
export async function listPathRequests(campaignId: string): Promise<PathRequest[]> {
  const rows = await call(() =>
    supabase
      .from('path_requests')
      .select('id, campaign_id, character_id, goal, reason, status, decision_note, decided_at, path_id, created_at')
      .eq('campaign_id', campaignId)
      .order('created_at', { ascending: false })
      .limit(100),
  );
  return (rows as RequestRow[]).map(toRequest);
}

/** DM only: the path log, newest first, for the campaign or one path. */
export async function listPathAudit(campaignId: string, pathId?: string): Promise<PathAuditEntry[]> {
  const rows = await call(() => {
    let q = supabase
      .from('path_audit')
      .select('id, path_id, request_id, character_id, actor, action, details, at')
      .eq('campaign_id', campaignId);
    if (pathId) q = q.eq('path_id', pathId);
    return q.order('at', { ascending: false }).limit(200);
  });
  return (rows as AuditRow[]).map(toAudit);
}

/** A player asks for a path for their own character. */
export async function requestPath(characterId: string, goal: PathGoal, reason = ''): Promise<PathRequest> {
  const row = await call(() =>
    supabase.rpc('request_path', { p_character: characterId, p_goal: json(goal), p_reason: reason }),
  );
  return toRequest(row as RequestRow);
}

/** DM only: approves a request, writing its path; a draft stays hidden from the player. */
export async function approveRequest(requestId: string, path: PathDraft = {}, draft = false): Promise<string> {
  const row = await call(() =>
    supabase.rpc('approve_request', { p_request: requestId, p_path: json(path), p_draft: draft }),
  );
  return (row as { id: string }).id;
}

/** DM only: turns a request down, with a note for the player. */
export async function declineRequest(requestId: string, note = ''): Promise<void> {
  await call(() => supabase.rpc('decline_request', { p_request: requestId, p_note: note }));
}

/** DM only: writes a path straight away. */
export async function createPath(
  characterId: string,
  goal: PathGoal,
  path: PathDraft = {},
  draft = false,
): Promise<string> {
  const row = await call(() =>
    supabase.rpc('create_path', { p_character: characterId, p_goal: json(goal), p_path: json(path), p_draft: draft }),
  );
  return (row as { id: string }).id;
}

/** DM only: changes a path; `open` makes a draft active. */
export async function updatePath(pathId: string, changes: PathDraft & { open?: boolean }): Promise<void> {
  await call(() => supabase.rpc('update_path', { p_path: pathId, p_changes: json(changes) }));
}

/** DM only: shows a hidden step to the player. */
export async function revealStep(stepId: string): Promise<void> {
  await call(() => supabase.rpc('reveal_step', { p_step: stepId }));
}

/** DM only: asks the player for a check step's check; returns the check request's id. */
export async function requestStepCheck(stepId: string): Promise<string> {
  return (await call(() => supabase.rpc('request_step_check', { p_step: stepId }))) as string;
}

/** DM only: ticks a step off; `override` passes a check step without (or despite) its roll. */
export async function completeStep(stepId: string, note = '', override = false): Promise<void> {
  await call(() => supabase.rpc('complete_step', { p_step: stepId, p_note: note, p_override: override }));
}

/** DM only: completes the path and applies its reward. */
export async function completePath(pathId: string, note = ''): Promise<RewardResult> {
  const row = await call(() => supabase.rpc('complete_path', { p_path: pathId, p_note: note }));
  return (row as { reward_result: Json }).reward_result as unknown as RewardResult;
}

/** DM only: abandons a path. */
export async function cancelPath(pathId: string, note = ''): Promise<void> {
  await call(() => supabase.rpc('cancel_path', { p_path: pathId, p_note: note }));
}

/** DM only: hides a revealed step again. */
export async function hideStep(stepId: string): Promise<void> {
  await call(() => supabase.rpc('hide_step', { p_step: stepId }));
}

/** DM only: undoes a step ticked off by mistake. */
export async function undoStep(stepId: string): Promise<void> {
  await call(() => supabase.rpc('undo_step', { p_step: stepId }));
}

/** A path's shape, saved to start the next one from: no secrets, no step states beyond "revealed". */
export interface PathTemplate {
  id: string;
  name: string;
  definition: PathDraft;
}

/** DM only: the campaign's path templates, by name. */
export async function listPathTemplates(campaignId: string): Promise<PathTemplate[]> {
  const rows = await call(() =>
    supabase.from('path_templates').select('id, name, definition').eq('campaign_id', campaignId).order('name'),
  );
  return (rows as { id: string; name: string; definition: Json }[]).map(r => ({
    id: r.id,
    name: r.name,
    definition: (r.definition ?? {}) as PathDraft,
  }));
}

/** DM only: saves a template, replacing one of the same name. */
export async function savePathTemplate(campaignId: string, name: string, definition: PathDraft): Promise<void> {
  await call(() =>
    supabase.rpc('save_path_template', { p_campaign: campaignId, p_name: name, p_definition: json(definition) }),
  );
}

/** DM only. */
export async function deletePathTemplate(id: string): Promise<void> {
  await call(() => supabase.rpc('delete_path_template', { p_template: id }));
}

export type PathNoticeKind =
  'approved' | 'declined' | 'opened' | 'step_revealed' | 'step_completed' | 'step_undone' | 'completed' | 'cancelled';

/** What a player is told about their paths (written from the log; a hidden step is never named). */
export interface PathNotice {
  id: string;
  characterId: string;
  pathId: string | null;
  kind: PathNoticeKind;
  message: string;
  createdAt: string;
  seen: boolean;
}

/** A character's notices, newest first (their player only). */
export async function listPathNotices(characterId: string): Promise<PathNotice[]> {
  const rows = await call(() =>
    supabase
      .from('path_notices')
      .select('id, character_id, path_id, kind, message, created_at, seen_at')
      .eq('character_id', characterId)
      .order('created_at', { ascending: false })
      .limit(30),
  );
  return (
    rows as {
      id: string;
      character_id: string;
      path_id: string | null;
      kind: string;
      message: string;
      created_at: string;
      seen_at: string | null;
    }[]
  ).map(r => ({
    id: r.id,
    characterId: r.character_id,
    pathId: r.path_id,
    kind: r.kind as PathNoticeKind,
    message: r.message,
    createdAt: r.created_at,
    seen: r.seen_at !== null,
  }));
}

/** P6-7, DM only: a step completed automatically by a play event. */
export interface PathFeedEntry {
  id: number;
  characterId: string;
  characterName: string;
  pathId: string;
  pathName: string;
  stepTitle: string;
  eventText: string;
  at: string;
}

/** P6-7, DM only: the latest automatic completions, newest first, from the path log. */
export async function listPathFeed(campaignId: string): Promise<PathFeedEntry[]> {
  const rows = (await call(() =>
    supabase
      .from('path_audit')
      .select('id, character_id, path_id, details, at')
      .eq('campaign_id', campaignId)
      .eq('action', 'step_completed')
      .filter('details->>auto', 'eq', 'true')
      .order('at', { ascending: false })
      .order('id', { ascending: false })
      .limit(20),
  )) as { id: number; character_id: string; path_id: string | null; details: Json; at: string }[];
  return rows.map(r => {
    const d = (r.details ?? {}) as Record<string, unknown>;
    const event = (d.event ?? {}) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === 'string' ? v : '');
    return {
      id: r.id,
      characterId: r.character_id,
      characterName: str(d.characterName),
      pathId: r.path_id ?? '',
      pathName: str(d.pathName),
      stepTitle: str(d.title),
      eventText: str(event.text),
      at: r.at,
    };
  });
}

/** The player marks their character's notices seen. */
export async function markPathNoticesSeen(characterId: string): Promise<void> {
  await call(() => supabase.rpc('mark_path_notices_seen', { p_character: characterId }));
}

/** A notice as it arrives live, for the toast. */
export interface LiveNotice {
  characterId: string;
  message: string;
}

/**
 * Calls back on any change to the campaign's paths the reader may see. Row level security decides what arrives: the
 * DM gets every table; a player gets their requests and their notices (never the path tables, so never a hidden step).
 */
export function subscribeToPaths(
  campaignId: string,
  onChange: () => void,
  onNotice?: (notice: LiveNotice) => void,
): () => void {
  const filter = `campaign_id=eq.${campaignId}`;
  const channel = supabase
    .channel(`paths:${campaignId}`, { config: { private: true } })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'path_requests', filter }, () => onChange())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'paths', filter }, () => onChange())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'path_steps', filter }, () => onChange())
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'path_notices', filter }, payload => {
      onChange();
      const row = (payload as { new?: { character_id?: string; message?: string } }).new;
      if (row?.character_id && row.message) onNotice?.({ characterId: row.character_id, message: row.message });
    })
    .subscribe();
  return () => {
    void supabase.removeChannel(channel);
  };
}
