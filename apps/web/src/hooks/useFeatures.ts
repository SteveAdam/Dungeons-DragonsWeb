// Feature uses on the sheet, and the DM's simple short rest.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  adjustResource,
  getFeatureLog,
  getFeatureUses,
  simpleShortRest,
  simpleShortRestParty,
  spendFeatureUses,
  spendResource,
} from '../data/features';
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

export const useFeatureLog = (characterId: string | undefined) =>
  useQuery({
    queryKey: queryKeys.featureLog(characterId ?? ''),
    queryFn: () => getFeatureLog(characterId as string),
    enabled: !!characterId,
  });

/**
 * Uses a resource on the server. The spent uses go straight into the cache; the sheet (hit points), the spell slots
 * and the log are read again, since Second Wind heals and Arcane Recovery gives slots back.
 */
export function useUseResource(characterId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (u: { feature: string; amount?: number; slots?: number[] }) =>
      spendResource(characterId, u.feature, u.amount ?? 1, u.slots ? { slots: u.slots } : {}),
    onSuccess: ({ used }) => {
      client.setQueryData(queryKeys.featureUses(characterId), used);
      void client.invalidateQueries({ queryKey: queryKeys.character(characterId), exact: true });
      void client.invalidateQueries({ queryKey: queryKeys.spellState(characterId) });
      void client.invalidateQueries({ queryKey: queryKeys.featureLog(characterId) });
    },
  });
}

/** DM only: sets what is spent. */
export function useAdjustResource(characterId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (u: { feature: string; used: number; note?: string }) =>
      adjustResource(characterId, u.feature, u.used, u.note),
    onSuccess: used => {
      client.setQueryData(queryKeys.featureUses(characterId), used);
      void client.invalidateQueries({ queryKey: queryKeys.featureLog(characterId) });
    },
  });
}
