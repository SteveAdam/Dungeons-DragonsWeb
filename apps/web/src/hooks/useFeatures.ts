// Feature uses on the sheet, and the DM's simple short rest.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getFeatureUses, simpleShortRest, simpleShortRestParty, spendFeatureUses } from '../data/features';
import { queryKeys } from './queryKeys';

export const useFeatureUses = (characterId: string | undefined) =>
  useQuery({
    queryKey: queryKeys.featureUses(characterId ?? ''),
    queryFn: () => getFeatureUses(characterId as string),
    enabled: !!characterId,
  });

/** Spends (or, for the DM, gives back) uses; what the function returns goes straight into the cache. */
export function useSpendFeature(characterId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (u: { feature: string; amount: number }) => spendFeatureUses(characterId, u.feature, u.amount),
    onSuccess: spent => client.setQueryData(queryKeys.featureUses(characterId), spent),
  });
}

/** DM only. Afterwards the sheet, its effects, its slots and its feature uses are read again. */
export function useSimpleShortRest(characterId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => simpleShortRest(characterId),
    onSuccess: () => client.invalidateQueries({ queryKey: ['characters', characterId] }),
  });
}

export function useSimpleShortRestParty(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => simpleShortRestParty(campaignId),
    onSuccess: () => client.invalidateQueries({ queryKey: ['characters'] }),
  });
}
