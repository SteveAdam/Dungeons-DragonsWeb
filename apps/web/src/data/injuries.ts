// P6-8: injuries and cures. Players never read the injury tables: their injuries come from get_my_injuries, with
// the visible cures and the hints of hinted ones only (hidden cures and the DM's notes never leave the database).
// The DM reads everything through get_injuries_dm. Every change goes through the functions in 0049, which log it.
import type { Consequence, Cure, Injury, InjuryStatus, PlayerCure } from '@dnd-manager/rules-engine';
import { supabase } from '../lib/supabase';
import type { Json } from '../types/database';
import { DataError, toDataError } from './errors';

/** A cure as its player sees it; a visible path cure comes with its path's name, owner and progress. */
export type PlayerInjuryCure = PlayerCure & {
  pathName?: string;
  pathStatus?: string;
  pathCharacterId?: string;
  pathCharacterName?: string;
  stepsDone?: number;
  stepsTotal?: number;
};

/** An injury as its player sees it. */
export interface PlayerInjury {
  id: string;
  characterId: string;
  name: string;
  bodyPart: string;
  context: string;
  consequences: Consequence[];
  cures: PlayerInjuryCure[];
  status: InjuryStatus;
  createdAt: string;
  curedAt: string | null;
}

export type InjuryLogAction = 'applied' | 'cured' | 'undone' | 'offered' | 'dismissed';

/** A "Cure this injury?" prompt, raised by a matching spell cast or a completed linked path. */
export interface CureOffer {
  id: string;
  cureId: string;
  sourceKind: 'spell' | 'path';
  sourceId: string;
  message: string;
  createdAt: string;
}

/** An injury as the DM sees it: every cure, the notes, the open prompts and the log. */
export interface DmInjury extends Omit<PlayerInjury, 'cures'> {
  characterName: string;
  cures: Cure[];
  curedByCure: string | null;
  notes: string;
  offers: CureOffer[];
  log: { id: number; action: InjuryLogAction; details: Record<string, unknown>; at: string }[];
}

/** What the DM fills in to apply an injury. A cure's id is given by the database when left out. */
export interface InjuryDraft {
  name: string;
  bodyPart: string;
  context?: string;
  consequences: Consequence[];
  cures: (Omit<Cure, 'id'> & { id?: string })[];
  notes?: string;
}

// the server's own words are kept: they say what to fix ("Pick at least one consequence from the list")
async function call<T>(fn: () => PromiseLike<{ data: T; error: { code?: string; message: string } | null }>) {
  const { data, error } = await fn();
  if (!error) return data;
  if (error.code === '42501') throw new DataError('forbidden', error.message);
  if (['22023', '23514'].includes(error.code ?? '')) throw new DataError('validation', error.message);
  throw toDataError(error);
}

/** The engine's shape of an injury, for computeSheet (cures play no part in the numbers). */
export const engineInjury = (i: PlayerInjury | DmInjury): Injury => ({
  id: i.id,
  characterId: i.characterId,
  name: i.name,
  bodyPart: i.bodyPart,
  consequences: i.consequences,
  cures: [],
  status: i.status,
});

/** A character's injuries as their player sees them: active and mended. */
export async function listMyInjuries(characterId: string): Promise<PlayerInjury[]> {
  const data = await call(() => supabase.rpc('get_my_injuries', { p_character: characterId }));
  return (data ?? []) as unknown as PlayerInjury[];
}

/** DM only: the campaign's injuries, or one character's. */
export async function listInjuriesDm(campaignId: string, characterId?: string): Promise<DmInjury[]> {
  const data = await call(() =>
    supabase.rpc('get_injuries_dm', { p_campaign: campaignId, ...(characterId ? { p_character: characterId } : {}) }),
  );
  return (data ?? []) as unknown as DmInjury[];
}

/** DM only. Returns the new injury's id. */
export async function applyInjury(characterId: string, draft: InjuryDraft): Promise<string> {
  const row = await call(() =>
    supabase.rpc('apply_injury', { p_character: characterId, p_injury: draft as unknown as Json }),
  );
  return row?.id ?? '';
}

/** DM only: cures an injury, by one of its cures, or by accepting a prompt. */
export async function cureInjury(
  injuryId: string,
  options: { cureId?: string; offerId?: string; note?: string } = {},
): Promise<void> {
  await call(() =>
    supabase.rpc('cure_injury', {
      p_injury: injuryId,
      ...(options.cureId ? { p_cure: options.cureId } : {}),
      ...(options.offerId ? { p_offer: options.offerId } : {}),
      ...(options.note ? { p_note: options.note } : {}),
    }),
  );
}

/** DM only, from the log: undoes the injury's last change (a cure, or the injury itself). */
export async function undoInjury(injuryId: string, note = ''): Promise<void> {
  await call(() => supabase.rpc('undo_injury', { p_injury: injuryId, ...(note ? { p_note: note } : {}) }));
}

/** The active injuries a path would mend, for the path's player and the DM. */
export async function listPathInjuries(
  pathId: string,
): Promise<{ injuryId: string; name: string; characterId: string; characterName: string }[]> {
  const data = await call(() => supabase.rpc('get_path_injuries', { p_path: pathId }));
  return (data ?? []) as unknown as { injuryId: string; name: string; characterId: string; characterName: string }[];
}

/** DM only: sets a prompt aside without curing. */
export async function dismissCureOffer(offerId: string): Promise<void> {
  await call(() => supabase.rpc('dismiss_cure_offer', { p_offer: offerId }));
}

/**
 * Calls back on any change to the campaign's injuries the reader may see. Row level security decides what arrives:
 * the DM gets the injuries and the prompts; a player gets their characters' notices only.
 */
export function subscribeToInjuries(
  campaignId: string,
  onChange: () => void,
  onNotice?: (notice: { characterId: string; message: string }) => void,
  /** The DM's new "Cure this injury?" prompts. */
  onOffer?: (message: string) => void,
): () => void {
  const filter = `campaign_id=eq.${campaignId}`;
  const channel = supabase
    .channel(`injuries:${campaignId}`, { config: { private: true } })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'injuries', filter }, () => onChange())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'injury_cure_offers', filter }, payload => {
      onChange();
      const p = payload as { eventType?: string; new?: { message?: string; status?: string } };
      if (p.eventType === 'INSERT' && p.new?.message && p.new.status === 'open') onOffer?.(p.new.message);
    })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'injury_notices', filter }, payload => {
      onChange();
      const row = (payload as { new?: { character_id?: string; message?: string } }).new;
      if (row?.character_id && row.message) onNotice?.({ characterId: row.character_id, message: row.message });
    })
    .subscribe();
  return () => {
    void supabase.removeChannel(channel);
  };
}
