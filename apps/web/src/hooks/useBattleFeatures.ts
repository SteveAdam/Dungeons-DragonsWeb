// P5-8: the terrain and obstacles on a battle map, refetched when the DM changes them (features_updated). A change also
// refreshes the combat's attack previews, since cover comes from the obstacles.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createBattleFeature,
  deleteBattleFeature,
  listBattleFeatures,
  updateBattleFeature,
  validateFeature,
  type FeatureCover,
  type NewBattleFeature,
} from '../data/battleFeatures';
import { queryKeys } from './queryKeys';
import { useRealtimeEvent } from './useRealtime';

export function useBattleFeatures(mapId: string | null) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.battleFeatures(mapId ?? ''),
    queryFn: () => listBattleFeatures(mapId!),
    enabled: !!mapId,
  });
  useRealtimeEvent('features_updated', payload => {
    if (payload.mapId !== mapId) return;
    void client.invalidateQueries({ queryKey: queryKeys.battleFeatures(payload.mapId) });
    void client.invalidateQueries({ queryKey: ['combats'] });
  });
  return query;
}

export function useBattleFeatureActions(mapId: string | null, map: { width: number; height: number } | null) {
  const client = useQueryClient();
  const settle = () => {
    if (!mapId) return;
    void client.invalidateQueries({ queryKey: queryKeys.battleFeatures(mapId) });
    void client.invalidateQueries({ queryKey: ['combats'] });
  };
  const create = useMutation({
    mutationFn: (f: Omit<NewBattleFeature, 'mapId'>) => {
      if (!mapId || !map) throw new Error('The map has not loaded yet.');
      return createBattleFeature(validateFeature({ ...f, mapId }, map));
    },
    onSettled: settle,
  });
  const update = useMutation({
    mutationFn: ({ id, ...changes }: { id: string; label?: string; cover?: FeatureCover }) =>
      updateBattleFeature(id, changes),
    onSettled: settle,
  });
  const remove = useMutation({ mutationFn: (id: string) => deleteBattleFeature(id), onSettled: settle });
  return { create, update, remove };
}
