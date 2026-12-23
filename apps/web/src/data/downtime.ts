// P6-4: downtime periods and activities. Reads go to the tables (row level security limits players to their own
// characters' activities); every change goes through the database functions in 0045, which keep the day budget,
// charge the cost through the ledger and offer the check as a P4-6 check request.
import type { ItemDefinition, ItemKind } from '@dnd-manager/rules-engine';
import { supabase } from '../lib/supabase';
import type { Json } from '../types/database';
import { DataError, toDataError } from './errors';

export type DowntimeKind = 'training' | 'crafting' | 'research' | 'work' | 'custom';
export const DOWNTIME_KINDS: readonly DowntimeKind[] = ['training', 'crafting', 'research', 'work', 'custom'];
export type ActivityStatus = 'proposed' | 'approved' | 'in_progress' | 'completed' | 'cancelled';
export type Coin = 'cp' | 'sp' | 'gp' | 'pp';
export const COINS: readonly Coin[] = ['pp', 'gp', 'sp', 'cp'];
export type Coins = Partial<Record<Coin, number>>;

export interface DowntimePeriod {
  id: string;
  campaignId: string;
  name: string;
  days: number;
  openedAtSeconds: number;
  clockMoved: boolean;
  status: 'open' | 'closed';
  createdAt: string;
  closedAt: string | null;
}

export interface SkillCheck {
  skill: string;
  dc: number;
  showOdds: boolean;
}

export interface ActivityOutcome {
  note: string;
  check?: { requestId: string; rollId: string; skill: string; dc: number; total: number; success: boolean };
  itemId?: string;
  itemName?: string;
  effectId?: string;
  effectName?: string;
}

export interface DowntimeActivity {
  id: string;
  campaignId: string;
  periodId: string;
  characterId: string;
  kind: DowntimeKind;
  title: string;
  description: string;
  daysRequired: number;
  daysDone: number;
  cost: Coins;
  status: ActivityStatus;
  check: SkillCheck | null;
  outcome: ActivityOutcome | null;
  linkedItemRef: string | null;
  checkRequestId: string | null;
  /** P6-7: the path step (downtime_days) this activity counts toward. */
  pathStepId: string | null;
  createdAt: string;
}

type PeriodRow = {
  id: string;
  campaign_id: string;
  name: string;
  days: number;
  opened_at_seconds: number | string;
  clock_moved: boolean;
  status: string;
  created_at: string;
  closed_at: string | null;
};

type ActivityRow = {
  id: string;
  campaign_id: string;
  period_id: string;
  character_id: string;
  kind: string;
  title: string;
  description: string;
  days_required: number;
  days_done: number;
  cost: Json;
  status: string;
  skill_check: Json | null;
  outcome: Json | null;
  linked_item_ref: string | null;
  check_request_id: string | null;
  path_step_id?: string | null;
  created_at: string;
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function toPeriod(r: PeriodRow): DowntimePeriod {
  return {
    id: r.id,
    campaignId: r.campaign_id,
    name: r.name,
    days: r.days,
    openedAtSeconds: Number(r.opened_at_seconds),
    clockMoved: r.clock_moved,
    status: r.status === 'closed' ? 'closed' : 'open',
    createdAt: r.created_at,
    closedAt: r.closed_at,
  };
}

function toCoins(v: unknown): Coins {
  if (!isObject(v)) return {};
  const out: Coins = {};
  for (const c of COINS) {
    const n = v[c];
    if (typeof n === 'number' && Number.isInteger(n) && n > 0) out[c] = n;
  }
  return out;
}

function toCheck(v: unknown): SkillCheck | null {
  if (!isObject(v) || typeof v.skill !== 'string' || typeof v.dc !== 'number') return null;
  return { skill: v.skill, dc: v.dc, showOdds: v.showOdds !== false };
}

function toOutcome(v: unknown): ActivityOutcome | null {
  if (!isObject(v)) return null;
  const c = v.check;
  return {
    note: typeof v.note === 'string' ? v.note : '',
    ...(isObject(c) && typeof c.total === 'number'
      ? {
          check: {
            requestId: String(c.requestId ?? ''),
            rollId: String(c.rollId ?? ''),
            skill: String(c.skill ?? ''),
            dc: Number(c.dc ?? 0),
            total: c.total,
            success: c.success === true,
          },
        }
      : {}),
    ...(typeof v.itemId === 'string' ? { itemId: v.itemId, itemName: String(v.itemName ?? '') } : {}),
    ...(typeof v.effectId === 'string' ? { effectId: v.effectId, effectName: String(v.effectName ?? '') } : {}),
  };
}

export function toActivity(r: ActivityRow): DowntimeActivity {
  return {
    id: r.id,
    campaignId: r.campaign_id,
    periodId: r.period_id,
    characterId: r.character_id,
    kind: (DOWNTIME_KINDS as readonly string[]).includes(r.kind) ? (r.kind as DowntimeKind) : 'custom',
    title: r.title,
    description: r.description ?? '',
    daysRequired: r.days_required,
    daysDone: r.days_done,
    cost: toCoins(r.cost),
    status: r.status as ActivityStatus,
    check: toCheck(r.skill_check),
    outcome: toOutcome(r.outcome),
    linkedItemRef: r.linked_item_ref,
    checkRequestId: r.check_request_id,
    pathStepId: r.path_step_id ?? null,
    createdAt: r.created_at,
  };
}

/** The functions' own messages are written for people: keep them. */
async function call<T>(fn: () => PromiseLike<{ data: T; error: { code?: string; message: string } | null }>) {
  const { data, error } = await fn();
  if (!error) return data;
  if (error.code === '42501') throw new DataError('forbidden', error.message);
  if (['22023', '23505', '23514', 'P0002', '55000'].includes(error.code ?? '')) {
    throw new DataError('validation', error.message);
  }
  throw toDataError(error);
}

/** The campaign's periods, newest first. */
export async function listPeriods(campaignId: string): Promise<DowntimePeriod[]> {
  const rows = await call(() =>
    supabase
      .from('downtime_periods')
      .select('*')
      .eq('campaign_id', campaignId)
      .order('created_at', { ascending: false })
      .limit(20),
  );
  return (rows as PeriodRow[]).map(toPeriod);
}

/** A period's activities that the reader may see, oldest first. */
export async function listActivities(periodId: string): Promise<DowntimeActivity[]> {
  const rows = await call(() =>
    supabase.from('downtime_activities').select('*').eq('period_id', periodId).order('created_at', { ascending: true }),
  );
  return (rows as ActivityRow[]).map(toActivity);
}

/** Days a character has spent in a period, across all their activities. */
export const daysSpent = (activities: readonly DowntimeActivity[], characterId: string): number =>
  activities.filter(a => a.characterId === characterId).reduce((sum, a) => sum + a.daysDone, 0);

/** DM: what moving the clock would cut across right now. */
export async function clockWarnings(campaignId: string): Promise<string[]> {
  const data = await call(() => supabase.rpc('downtime_clock_warnings', { p_campaign: campaignId }));
  return (data as string[] | null) ?? [];
}

export interface OpenPeriodInput {
  campaignId: string;
  name: string;
  days: number;
  moveClock: boolean;
  acknowledge?: boolean;
}

export async function openPeriod(i: OpenPeriodInput): Promise<DowntimePeriod> {
  const data = await call(() =>
    supabase.rpc('open_period', {
      p_campaign: i.campaignId,
      p_name: i.name,
      p_days: i.days,
      p_move_clock: i.moveClock,
      p_acknowledge: i.acknowledge ?? false,
    }),
  );
  return toPeriod(data as PeriodRow);
}

export async function closePeriod(periodId: string): Promise<DowntimePeriod> {
  return toPeriod((await call(() => supabase.rpc('close_period', { p_period: periodId }))) as PeriodRow);
}

export interface Proposal {
  periodId: string;
  characterId: string;
  kind: DowntimeKind;
  title: string;
  description: string;
  days: number;
  linkedItemRef?: string | null;
}

export async function proposeActivity(p: Proposal): Promise<DowntimeActivity> {
  const data = await call(() =>
    supabase.rpc('propose_activity', {
      p_period: p.periodId,
      p_character: p.characterId,
      p_kind: p.kind,
      p_title: p.title,
      p_description: p.description,
      p_days: p.days,
      ...(p.linkedItemRef ? { p_linked_item_ref: p.linkedItemRef } : {}),
    }),
  );
  return toActivity(data as ActivityRow);
}

export interface ActivityTerms {
  title: string;
  description: string;
  days: number;
  check: SkillCheck | null;
}

/** DM: sets the terms and charges the cost (once; the wallet must hold those coins). */
export async function approveActivity(
  activityId: string,
  terms: ActivityTerms,
  cost: Coins,
): Promise<DowntimeActivity> {
  const data = await call(() =>
    supabase.rpc('approve_activity', {
      p_activity: activityId,
      p_days: terms.days,
      p_cost: cost as Json,
      p_check: terms.check as unknown as Json,
      p_title: terms.title,
      p_description: terms.description,
    }),
  );
  return toActivity(data as ActivityRow);
}

/** DM: changes an unfinished activity (not its cost). */
export async function editActivity(activityId: string, terms: ActivityTerms): Promise<DowntimeActivity> {
  const data = await call(() =>
    supabase.rpc('edit_activity', {
      p_activity: activityId,
      p_title: terms.title,
      p_description: terms.description,
      p_days: terms.days,
      p_check: terms.check as unknown as Json,
    }),
  );
  return toActivity(data as ActivityRow);
}

export async function spendDays(activityId: string, days: number): Promise<DowntimeActivity> {
  return toActivity(
    (await call(() => supabase.rpc('spend_days', { p_activity: activityId, p_days: days }))) as ActivityRow,
  );
}

/** DM: offers the activity's check to the character's owner. Returns the check request's id. */
export async function requestActivityCheck(activityId: string): Promise<string> {
  return (await call(() => supabase.rpc('request_activity_check', { p_activity: activityId }))) as string;
}

export interface OutcomeItem {
  name: string;
  kind: ItemKind;
  definition: ItemDefinition;
  quantity: number;
  weight: number | null;
  valueCp: number;
  srdRef: string | null;
}

export interface OutcomeEffect {
  name: string;
  stat: 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha' | 'speed' | 'ac';
  value: number;
}

export interface Completion {
  note: string;
  item?: OutcomeItem | null;
  effect?: OutcomeEffect | null;
}

/** DM: finishes an activity whose days are done (and whose check, if any, was rolled). */
export async function completeActivity(activityId: string, c: Completion): Promise<DowntimeActivity> {
  const data = await call(() =>
    supabase.rpc('complete_activity', {
      p_activity: activityId,
      p_note: c.note,
      ...(c.item ? { p_item: c.item as unknown as Json } : {}),
      ...(c.effect
        ? { p_effect: { ...c.effect, mode: 'add', duration: { kind: 'permanent' } } as unknown as Json }
        : {}),
    }),
  );
  return toActivity(data as ActivityRow);
}

export async function cancelActivity(activityId: string): Promise<DowntimeActivity> {
  return toActivity((await call(() => supabase.rpc('cancel_activity', { p_activity: activityId }))) as ActivityRow);
}

/** P6-7: the activity counts toward a downtime step on one of the character's paths (null unlinks it). */
export async function linkActivityStep(activityId: string, stepId: string | null): Promise<DowntimeActivity> {
  return toActivity(
    (await call(() =>
      supabase.rpc('link_activity_step', { p_activity: activityId, p_step: stepId as string }),
    )) as ActivityRow,
  );
}

/** Any change to the campaign's periods or (readable) activities. */
export function subscribeToDowntime(campaignId: string, onChange: () => void): () => void {
  const filter = `campaign_id=eq.${campaignId}`;
  const channel = supabase
    .channel(`downtime:${campaignId}`, { config: { private: true } })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'downtime_periods', filter }, () => onChange())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'downtime_activities', filter }, () => onChange())
    .subscribe();
  return () => {
    void supabase.removeChannel(channel);
  };
}
