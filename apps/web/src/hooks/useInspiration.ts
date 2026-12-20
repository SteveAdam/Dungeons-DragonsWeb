import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { listInspired, setInspiration } from '../data/inspiration';
import { queryKeys } from './queryKeys';

export const useInspired = (campaignId: string) =>
  useQuery({
    queryKey: queryKeys.inspired(campaignId),
    queryFn: () => listInspired(campaignId),
    enabled: !!campaignId,
  });

export function useSetInspiration(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ characterId, on }: { characterId: string; on: boolean }) => setInspiration(characterId, on),
    onSuccess: (_, { characterId }) =>
      Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.inspired(campaignId) }),
        client.invalidateQueries({ queryKey: queryKeys.character(characterId) }),
      ]),
  });
}
