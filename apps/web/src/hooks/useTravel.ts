// P6-9: travel routes on a map and the DM's actions on them. A travel day moves the clock, the group and its finds,
// so those queries are read again after one.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  advanceTravelDay,
  deleteRoute,
  endJourney,
  listRoutes,
  listTravelDays,
  saveRoute,
  setRouteShared,
  startJourney,
  type JourneyClock,
  type RouteDraft,
} from '../data/travel';
import { queryKeys } from './queryKeys';

export const useRoutes = (mapId: string, enabled = true) =>
  useQuery({ queryKey: queryKeys.travelRoutes(mapId), queryFn: () => listRoutes(mapId), enabled: enabled && !!mapId });

/** DM only: the travel days of a route. */
export const useTravelDays = (routeId: string, enabled = true) =>
  useQuery({
    queryKey: queryKeys.travelDays(routeId),
    queryFn: () => listTravelDays(routeId),
    enabled: enabled && !!routeId,
  });

export type TravelAction =
  | { kind: 'save'; draft: RouteDraft; routeId?: string | null }
  | { kind: 'delete'; routeId: string }
  | { kind: 'share'; routeId: string; shared: boolean }
  | { kind: 'start'; routeId: string; groupId: string }
  | { kind: 'end'; routeId: string };

/** DM only: save, delete, share, start or end a route. */
export function useTravelAction(campaignId: string, mapId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (a: TravelAction): Promise<string | void> => {
      if (a.kind === 'save') return saveRoute(mapId, a.draft, a.routeId ?? null);
      if (a.kind === 'delete') return deleteRoute(a.routeId);
      if (a.kind === 'share') return setRouteShared(a.routeId, a.shared);
      if (a.kind === 'start') return startJourney(a.routeId, a.groupId);
      return endJourney(a.routeId);
    },
    onSuccess: (_r, a) => {
      void client.invalidateQueries({ queryKey: queryKeys.travelRoutes(mapId) });
      if (a.kind === 'start') void client.invalidateQueries({ queryKey: queryKeys.partyGroups(campaignId) });
    },
  });
}

/** DM only: one travel day of a journey. */
export function useAdvanceTravelDay(campaignId: string, mapId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ routeId, clock }: { routeId: string; clock: JourneyClock }) =>
      advanceTravelDay(campaignId, routeId, clock),
    onSuccess: (_r, { routeId }) => {
      void client.invalidateQueries({ queryKey: queryKeys.travelRoutes(mapId) });
      void client.invalidateQueries({ queryKey: queryKeys.travelDays(routeId) });
      // the clock, the group's place and what it noticed
      void client.invalidateQueries({ queryKey: queryKeys.campaign(campaignId) });
      void client.invalidateQueries({ queryKey: queryKeys.partyGroups(campaignId) });
    },
  });
}
