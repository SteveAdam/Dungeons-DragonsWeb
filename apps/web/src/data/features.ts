// Class features with limited uses (Rage, Second Wind, Channel Divinity…) and the DM's simple short rest. Every
// change goes through a database function (use_feature, simple_short_rest), which knows each feature's uses from
// the class table; the sheet shows the same numbers from the rules engine's limitedFeatures.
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
