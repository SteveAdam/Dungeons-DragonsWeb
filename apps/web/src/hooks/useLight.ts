// P6-10: a map's light sources and ambient light, and the DM's changes to them.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  addLight,
  listLights,
  removeLight,
  setAmbientLight,
  updateLight,
  type AmbientSetting,
  type LightDraft,
} from '../data/light';
import { queryKeys } from './queryKeys';

export const useLights = (mapId: string | null | undefined) =>
  useQuery({
    queryKey: queryKeys.mapLights(mapId ?? ''),
    queryFn: () => listLights(mapId!),
    enabled: !!mapId,
  });

export type LightAction =
  | { kind: 'add'; draft: LightDraft }
  | { kind: 'update'; lightId: string; changes: Pick<LightDraft, 'brightFt' | 'dimFt' | 'label' | 'color'> }
  | { kind: 'remove'; lightId: string }
  | { kind: 'ambient'; ambient: AmbientSetting };

/** DM only: place, change or remove a light, or set the map's ambient light. */
export function useLightAction(campaignId: string, mapId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (a: LightAction): Promise<void> => {
      if (a.kind === 'add') await addLight(campaignId, mapId, a.draft);
      else if (a.kind === 'update') await updateLight(a.lightId, a.changes);
      else if (a.kind === 'remove') await removeLight(a.lightId);
      else await setAmbientLight(mapId, a.ambient);
    },
    onSuccess: (_r, a) =>
      client.invalidateQueries({ queryKey: a.kind === 'ambient' ? ['maps', mapId] : queryKeys.mapLights(mapId) }),
  });
}
