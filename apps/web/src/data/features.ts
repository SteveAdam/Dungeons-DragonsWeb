// Class features with limited uses (Rage, Second Wind, Channel Divinity…) and the DM's simple short rest. Every
// change goes through a database function (use_resource, adjust_resource, simple_short_rest), which knows each
// feature's uses from srd_resources; the sheet shows the same numbers from the rules engine's limitedFeatures.
// P6-2: use_resource also runs the mechanics of Second Wind, Uncanny Metabolism, Magical Cunning and Arcane
// Recovery, and every use goes in feature_use_log.
import type { FeatureUsesSpent } from '@dnd-manager/rules-engine';
import { supabase } from '../lib/supabase';
import { DataError, toDataError } from './errors';

/** Keeps only whole, positive counts: the column is free-form JSON. */
const toSpent = (used: unknown): FeatureUsesSpent => {
  const out: FeatureUsesSpent = {};
  if (used && typeof used === 'object' && !Array.isArray(used)) {
    for (const [name, n] of Object.entries(used)) if (typeof n === 'number' && n > 0) out[name] = n;
  }
  return out;
};

/** The uses the character has spent; before the first use there is no row, which reads as none spent. */
export async function getFeatureUses(characterId: string): Promise<FeatureUsesSpent> {
  const { data, error } = await supabase
    .from('character_feature_uses')
    .select('used')
    .eq('character_id', characterId)
    .maybeSingle();
  if (error) throw toDataError(error);
  return toSpent(data?.used);
}

async function rpc<T>(fn: () => PromiseLike<{ data: T; error: { code: string; message: string } | null }>) {
  const { data, error } = await fn();
  if (!error) return data;
  // the functions' own messages ("Not enough Rage left") are written for people
  if (error.code === '22023') throw new DataError('validation', error.message);
  throw toDataError(error);
}

/** Spends `amount` uses (points, for a pool). Only the DM may pass a negative amount, to give uses back. */
export const spendFeatureUses = (characterId: string, feature: string, amount = 1) =>
  rpc(() => supabase.rpc('use_feature', { p_character: characterId, p_feature: feature, p_amount: amount })).then(
    toSpent,
  );

/** DM only: the simple short rest for one character. */
export const simpleShortRest = (characterId: string) =>
  rpc(() => supabase.rpc('simple_short_rest', { p_character: characterId })).then(() => undefined);

/** DM only: the simple short rest for every member of the Party. Returns how many rested. */
export const simpleShortRestParty = (campaignId: string) =>
  rpc(() => supabase.rpc('simple_short_rest_party', { p_campaign: campaignId })).then(n => Number(n));

/** What a use did on the server: the roll and healing, slots back, or a note to apply the effect by hand. */
export interface ResourceResult {
  roll?: number;
  die?: string;
  bonus?: number;
  healed?: number;
  /** False when the healing waits for the combat screen, or the sheet has no hit points. */
  applied?: boolean;
  note?: string;
  /** Arcane Recovery: the levels of the slots recovered. */
  slots?: number[];
  /** Magical Cunning: Pact Magic slots back. */
  regained?: number;
  /** Uncanny Metabolism: Focus Points back. */
  focusPointsBack?: number;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** Keeps only the fields the sheet understands: the column is free-form JSON. */
export function toResult(raw: unknown): ResourceResult {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const out: ResourceResult = {};
  for (const k of ['roll', 'bonus', 'healed', 'regained', 'focusPointsBack'] as const) {
    const v = num(r[k]);
    if (v !== undefined) out[k] = v;
  }
  if (typeof r.die === 'string') out.die = r.die;
  if (typeof r.applied === 'boolean') out.applied = r.applied;
  if (typeof r.note === 'string') out.note = r.note;
  if (Array.isArray(r.slots)) out.slots = r.slots.filter((x): x is number => typeof x === 'number');
  return out;
}

/**
 * Uses a resource: `amount` uses (points, for a pool), with `options` for Arcane Recovery ({ slots: [1, 1] }).
 * Returns what is spent now and what the use did.
 */
export const spendResource = (
  characterId: string,
  feature: string,
  amount = 1,
  options: { slots?: number[] } = {},
): Promise<{ used: FeatureUsesSpent; result: ResourceResult }> =>
  rpc(() =>
    supabase.rpc('use_resource', {
      p_character: characterId,
      p_feature: feature,
      p_amount: amount,
      p_options: options,
    }),
  ).then(data => {
    const d = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
    return { used: toSpent(d.used), result: toResult(d.result) };
  });

/** DM only: sets how many uses of a feature are spent (0 to its maximum), with an optional note. */
export const adjustResource = (characterId: string, feature: string, used: number, note?: string) =>
  rpc(() =>
    supabase.rpc('adjust_resource', {
      p_character: characterId,
      p_feature: feature,
      p_used: used,
      ...(note ? { p_note: note } : {}),
    }),
  ).then(toSpent);

export interface FeatureLogEntry {
  id: string;
  feature: string;
  kind: 'use' | 'give_back' | 'adjust';
  amount: number;
  usedAfter: number;
  result: ResourceResult;
  createdAt: string;
}

/** The character's latest feature uses, newest first (the owner and the DM read them). */
export async function getFeatureLog(characterId: string, limit = 6): Promise<FeatureLogEntry[]> {
  const { data, error } = await supabase
    .from('feature_use_log')
    .select('id, feature, kind, amount, used_after, details, created_at')
    .eq('character_id', characterId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw toDataError(error);
  return (data ?? []).map(r => ({
    id: r.id,
    feature: r.feature,
    kind: r.kind === 'give_back' || r.kind === 'adjust' ? r.kind : 'use',
    amount: r.amount,
    usedAfter: r.used_after,
    result: toResult(r.details),
    createdAt: r.created_at,
  }));
}
