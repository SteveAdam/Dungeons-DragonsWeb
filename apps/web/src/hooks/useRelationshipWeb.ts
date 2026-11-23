// P4-8: the relationship web's data: entities, relationships, folders (DM), saved positions, and what was just
// revealed. A reveal announced on the campaign channel refreshes everyone's web; the revealed ids are kept a moment so
// the canvas can show them arriving.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { listPositions, revealInWeb, savePosition, savePositions, type NodePosition } from '../data/graph';
import { useEntities, useEntityFolders, useEntityLinks } from './useEntities';
import { queryKeys } from './queryKeys';
import { useRealtimeEvent } from './useRealtime';

export const positionsKey = (campaignId: string) => ['campaigns', campaignId, 'graph-positions'] as const;

export function useRelationshipWeb(campaignId: string, dmMode: boolean) {
  const client = useQueryClient();
  const entities = useEntities(campaignId, dmMode);
  const links = useEntityLinks(campaignId, dmMode);
  const folders = useEntityFolders(campaignId, dmMode);
  const positions = useQuery({
    queryKey: positionsKey(campaignId),
    queryFn: () => listPositions(campaignId),
    enabled: !!campaignId,
  });
  const [arriving, setArriving] = useState<ReadonlySet<string>>(new Set());

  const refresh = useCallback(() => {
    void client.invalidateQueries({ queryKey: queryKeys.registry(campaignId) });
    void client.invalidateQueries({ queryKey: positionsKey(campaignId) });
  }, [client, campaignId]);

  useRealtimeEvent('reveal', payload => {
    if (payload.kind !== 'entity' && payload.kind !== 'link') return;
    setArriving(now => new Set(now).add(payload.id));
    refresh();
  });

  const settled = useCallback((ids: readonly string[]) => {
    setArriving(now => {
      const next = new Set(now);
      for (const id of ids) next.delete(id);
      return next;
    });
  }, []);

  return { entities, links, folders, positions, arriving, settled, refresh };
}

export function useSavePosition(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (p: NodePosition) => savePosition(campaignId, p),
    onMutate: async p => {
      // the canvas already shows the move: keep the cache in step so a re-render does not jump back
      client.setQueryData<NodePosition[]>(positionsKey(campaignId), now => [
        ...(now ?? []).filter(x => x.entityId !== p.entityId),
        p,
      ]);
    },
    onError: () => client.invalidateQueries({ queryKey: positionsKey(campaignId) }),
  });
}

export function usePinAll(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (positions: NodePosition[]) => savePositions(campaignId, positions),
    onSettled: () => client.invalidateQueries({ queryKey: positionsKey(campaignId) }),
  });
}

export function useReveal(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ kind, id }: { kind: 'entity' | 'link'; id: string }) => revealInWeb(kind, id),
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.registry(campaignId) }),
  });
}
