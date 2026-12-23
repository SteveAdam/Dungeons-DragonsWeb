// P6-8: injuries, kept live, and the DM's actions on them. A player's injuries come from get_my_injuries (no hidden
// cures, no notes); the DM's from get_injuries_dm. An injury changes the sheet (locked items, penalties, the odds),
// so the character's queries are read again with it.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import {
  applyInjury,
  cureInjury,
  dismissCureOffer,
  listInjuriesDm,
  listMyInjuries,
  listPathInjuries,
  subscribeToInjuries,
  undoInjury,
  type InjuryDraft,
} from '../data/injuries';
import { queryKeys } from './queryKeys';

export const useMyInjuries = (characterId: string, enabled = true) =>
  useQuery({
    queryKey: queryKeys.myInjuries(characterId),
    queryFn: () => listMyInjuries(characterId),
    enabled: enabled && !!characterId,
  });

/** DM only: the campaign's injuries ('' for every character), with every cure, the notes and the open prompts. */
export const useInjuriesDm = (campaignId: string, characterId = '', enabled = true) =>
  useQuery({
    queryKey: queryKeys.injuriesDm(campaignId, characterId),
    queryFn: () => listInjuriesDm(campaignId, characterId || undefined),
    enabled: enabled && !!campaignId,
  });

/** The injuries a path would mend ("Linked: this path would mend …"). */
export const usePathInjuries = (pathId: string, enabled = true) =>
  useQuery({
    queryKey: queryKeys.pathInjuries(pathId),
    queryFn: () => listPathInjuries(pathId),
    enabled: enabled && !!pathId,
  });

function refreshAll(client: ReturnType<typeof useQueryClient>, campaignId: string) {
  void client.invalidateQueries({ queryKey: ['campaigns', campaignId, 'injuries'] });
  void client.invalidateQueries({
    predicate: q => (q.queryKey[0] === 'characters' || q.queryKey[0] === 'paths') && q.queryKey[2] === 'injuries',
  });
}

/** Reads injuries again when anything the reader may see changes; hands each new notice to `onNotice`. */
export function useInjuriesLive(
  campaignId: string,
  enabled = true,
  onNotice?: (notice: { characterId: string; message: string }) => void,
  onOffer?: (message: string) => void,
) {
  const client = useQueryClient();
  useEffect(() => {
    if (!enabled || !campaignId) return;
    return subscribeToInjuries(campaignId, () => refreshAll(client, campaignId), onNotice, onOffer);
  }, [client, campaignId, enabled, onNotice, onOffer]);
}

export type InjuryAction =
  | { action: 'apply'; characterId: string; draft: InjuryDraft }
  | { action: 'cure'; injuryId: string; cureId?: string; offerId?: string; note?: string }
  | { action: 'undo'; injuryId: string; note?: string }
  | { action: 'dismiss'; offerId: string };

async function run(a: InjuryAction): Promise<unknown> {
  switch (a.action) {
    case 'apply':
      return applyInjury(a.characterId, a.draft);
    case 'cure':
      return cureInjury(a.injuryId, { cureId: a.cureId, offerId: a.offerId, note: a.note });
    case 'undo':
      return undoInjury(a.injuryId, a.note);
    case 'dismiss':
      return dismissCureOffer(a.offerId);
  }
}

export function useInjuryAction(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: () => refreshAll(client, campaignId),
  });
}
