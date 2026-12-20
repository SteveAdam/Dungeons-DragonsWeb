import type { DaylightHours } from '@dnd-manager/rules-engine';
import { readCampaignSettings, settingIsValid, type CampaignSettings, type SettingKey } from '../lib/campaignSettings';
import { supabase } from '../lib/supabase';
import { DataError, toDataError } from './errors';

export interface Campaign {
  id: string;
  name: string;
  rulesEdition: '2014' | '2024';
  nextSessionAt: string | null;
  /** The in-game clock in seconds (P2-2). Effect durations are measured against it, not real time. */
  gameSeconds: number;
  /** P4-10: who may delete it or hand it on. */
  ownerId?: string;
  /** P4-10: every rule the DM can change, with the defaults filled in. The fields below are the same values by name. */
  settings?: CampaignSettings;
  /** P2-10: players may take a feat instead of an Ability Score Improvement (campaigns.settings.optionalFeats). */
  optionalFeats?: boolean;
  /** P2-11: prepared spells change only after a long rest (campaigns.settings.prepareAfterRestOnly; on unless false). */
  prepareAfterRestOnly?: boolean;
  /** P3-2: when day is, for the day/night rule of spawn rules (campaigns.settings; default 6 to 18). */
  daylight?: DaylightHours;
  /** P4-2: players also see the other groups' tokens, names and places (campaigns.settings.shareGroupPositions). */
  shareGroupPositions?: boolean;
  /** P4-4: players may ping the map (campaigns.settings.pingsEnabled; on unless false). */
  pingsEnabled?: boolean;
  createdAt: string;
}

interface CampaignRow {
  id: string;
  owner_id?: string;
  name: string;
  rules_edition: string;
  next_session_at: string | null;
  game_seconds: number;
  settings?: unknown;
  created_at: string;
}

const COLUMNS = 'id, owner_id, name, rules_edition, next_session_at, game_seconds, settings, created_at';

const toCampaign = (r: CampaignRow): Campaign => {
  const settings = readCampaignSettings(r.settings);
  return {
    id: r.id,
    name: r.name,
    rulesEdition: r.rules_edition === '2014' ? '2014' : '2024',
    nextSessionAt: r.next_session_at,
    gameSeconds: Number(r.game_seconds ?? 0),
    ...(r.owner_id ? { ownerId: r.owner_id } : {}),
    ...withSettings(settings),
    createdAt: r.created_at,
  };
};

/** The settings with the names the screens use for some of them. */
export const withSettings = (settings: CampaignSettings) => ({
  settings,
  optionalFeats: settings.optionalFeats,
  prepareAfterRestOnly: settings.prepareAfterRestOnly,
  daylight: { start: settings.daylightStartHour, end: settings.daylightEndHour },
  shareGroupPositions: settings.shareGroupPositions,
  pingsEnabled: settings.pingsEnabled,
});

/** The campaigns I belong to (row level security does the filtering). */
export async function listCampaigns(): Promise<Campaign[]> {
  const { data, error } = await supabase.from('campaigns').select(COLUMNS).order('created_at', { ascending: true });
  if (error) throw toDataError(error);
  return ((data ?? []) as CampaignRow[]).map(toCampaign);
}

export async function getCampaign(id: string): Promise<Campaign> {
  const { data, error } = await supabase.from('campaigns').select(COLUMNS).eq('id', id).maybeSingle();
  if (error) throw toDataError(error);
  if (!data) throw new DataError('not-found');
  return toCampaign(data as CampaignRow);
}

/** The creator becomes the DM (a database trigger adds them to members). */
export async function createCampaign(name: string): Promise<Campaign> {
  const clean = name.trim();
  if (clean.length < 1 || clean.length > 120) {
    throw new DataError('validation', 'Give your campaign a name of 1 to 120 characters.');
  }
  const { data, error } = await supabase.from('campaigns').insert({ name: clean }).select(COLUMNS).single();
  if (error) throw toDataError(error);
  return toCampaign(data as CampaignRow);
}

/** Joins as a player and returns the campaign id. Calls the join_campaign function. */
export async function joinCampaign(code: string): Promise<string> {
  const clean = code.trim();
  if (!clean) throw new DataError('validation', 'Enter the invite code from your DM.');
  const { data, error } = await supabase.rpc('join_campaign', { code: clean });
  if (error) throw toDataError(error);
  return data as string;
}

/** The invite code. Only DMs can read it: for everyone else this returns null. */
export async function getInviteCode(campaignId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('campaign_secrets')
    .select('invite_code')
    .eq('campaign_id', campaignId)
    .maybeSingle();
  if (error) throw toDataError(error);
  return (data as { invite_code: string } | null)?.invite_code ?? null;
}

/** DM only (P2-8): moves the game clock forward and logs why. Returns the new time in game seconds. */
export async function advanceClock(campaignId: string, seconds: number, reason: string): Promise<number> {
  const { data, error } = await supabase.rpc('advance_clock', {
    p_campaign: campaignId,
    p_seconds: seconds,
    p_reason: reason,
  });
  if (error) {
    if (error.code === '22023') throw new DataError('validation', error.message);
    throw toDataError(error);
  }
  return Number(data);
}

/**
 * Calls back with the campaign's game time and settings whenever its row changes (realtime; the campaigns read policy
 * applies). Returns the function that stops listening.
 */
export function subscribeToClock(
  campaignId: string,
  onTime: (gameSeconds: number) => void,
  onSettings?: (settings: CampaignSettings) => void,
): () => void {
  const channel = supabase
    .channel(`clock:${campaignId}`, { config: { private: true } })
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'campaigns', filter: `id=eq.${campaignId}` },
      payload => {
        const row = payload.new as Partial<CampaignRow>;
        const seconds = Number(row.game_seconds);
        if (Number.isFinite(seconds)) onTime(seconds);
        if (row.settings && typeof row.settings === 'object') onSettings?.(readCampaignSettings(row.settings));
      },
    )
    .subscribe();
  return () => {
    void supabase.removeChannel(channel);
  };
}

/** DM only (P4-2): whether players also see where the other groups are. */
export const setShareGroupPositions = (campaignId: string, on: boolean) =>
  setCampaignSetting(campaignId, 'shareGroupPositions', on);

/** The database's own words for what it refused (22023), or the usual friendly message. */
const refusal = (error: { code?: string; message: string }): DataError =>
  error.code === '22023' ? new DataError('validation', `${error.message}.`) : toDataError(error);

/** DM only (P4-10): one setting. The database checks the value, keeps the other settings and logs the change. */
export async function setCampaignSetting<K extends SettingKey>(
  campaignId: string,
  key: K,
  value: CampaignSettings[K],
): Promise<void> {
  if (!settingIsValid(key, value)) throw new DataError('validation', 'That is not a value this setting takes.');
  const { error } = await supabase.rpc('set_campaign_setting', { p_campaign: campaignId, p_key: key, p_value: value });
  if (error) throw refusal(error);
}

export interface SettingChange {
  id: number;
  /** Who changed it; null once their account is gone. */
  userId: string | null;
  key: string;
  oldValue: unknown;
  newValue: unknown;
  at: string;
}

/** DM only: the latest changes to the settings, newest first. */
export async function listSettingChanges(campaignId: string, limit = 20): Promise<SettingChange[]> {
  const { data, error } = await supabase
    .from('settings_log')
    .select('id, user_id, key, old_value, new_value, created_at')
    .eq('campaign_id', campaignId)
    .order('id', { ascending: false })
    .limit(limit);
  if (error) throw toDataError(error);
  return (data ?? []).map(r => ({
    id: r.id,
    userId: r.user_id,
    key: r.key,
    oldValue: r.old_value,
    newValue: r.new_value,
    at: r.created_at,
  }));
}

/** DM only: a new invite code. The old one stops working at once. */
export async function rotateInviteCode(campaignId: string): Promise<string> {
  const { data, error } = await supabase.rpc('rotate_invite_code', { p_campaign: campaignId });
  if (error) throw refusal(error);
  return data;
}

/** Owner only: another member becomes the owner (and a DM). The old owner stays a DM. */
export async function transferCampaign(campaignId: string, userId: string): Promise<void> {
  const { error } = await supabase.rpc('transfer_campaign', { p_campaign: campaignId, p_user: userId });
  if (error) throw refusal(error);
}

/** Owner only, with the name typed: closes the campaign for everyone. Its DMs can restore it for 24 hours. */
export async function deleteCampaign(campaignId: string, name: string): Promise<void> {
  const { error } = await supabase.rpc('delete_campaign', { p_campaign: campaignId, p_name: name });
  if (error) throw refusal(error);
}

export interface DeletedCampaign {
  id: string;
  name: string;
  restoreUntil: string;
}

/** The campaigns I was a DM of that were deleted in the last 24 hours. */
export async function listDeletedCampaigns(): Promise<DeletedCampaign[]> {
  const { data, error } = await supabase.rpc('deleted_campaigns');
  if (error) throw toDataError(error);
  return (data ?? []).map(r => ({ id: r.id, name: r.name, restoreUntil: r.restore_until }));
}

export async function restoreCampaign(campaignId: string): Promise<void> {
  const { error } = await supabase.rpc('restore_campaign', { p_campaign: campaignId });
  if (error) throw refusal(error);
}
