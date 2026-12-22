// P5-10: the end of a combat and the history of combats. The summary is the DM's (the combat function works it out
// from the combatants and their damage tallies); the history lists every combat for the DM, and for a player the
// combats their characters were in.
import { useQuery } from '@tanstack/react-query';
import { getEndSummary, listCombats } from '../data/combat';
import { queryKeys } from './queryKeys';

/** The end summary, fetched again when the combat's version changes while the DM looks at it. */
export function useEndSummary(args: { campaignId: string; combatId: string; version: number } | null) {
  return useQuery({
    queryKey: [...queryKeys.combat(args?.combatId ?? ''), 'end-summary', args?.version ?? 0],
    queryFn: () => getEndSummary({ campaignId: args!.campaignId, combatId: args!.combatId }),
    enabled: !!args,
    staleTime: 30_000,
  });
}

/** The campaign's combats this member may read, newest first. */
export function useCombatHistory(campaignId: string) {
  return useQuery({
    queryKey: queryKeys.combatHistory(campaignId),
    queryFn: () => listCombats(campaignId),
    enabled: !!campaignId,
  });
}
