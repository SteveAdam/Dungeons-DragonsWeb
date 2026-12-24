// P6-10: the hazard log and the DM's "apply" from the Hazards panel. A hazard changes characters' hit points,
// Exhaustion and conditions, so the characters are read again after one.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { offerCheck, type OfferInput } from '../data/dialogue';
import { applyHazard, listHazardLog, listHazardSubjects, type HazardRequest } from '../data/hazards';
import { queryKeys } from './queryKeys';

export const useHazardLog = (campaignId: string, enabled = true) =>
  useQuery({
    queryKey: queryKeys.hazardLog(campaignId),
    queryFn: () => listHazardLog(campaignId),
    enabled: enabled && !!campaignId,
  });

export const useHazardSubjects = (campaignId: string, enabled = true) =>
  useQuery({
    queryKey: [...queryKeys.characters(campaignId), 'hazard-subjects'],
    queryFn: () => listHazardSubjects(campaignId),
    enabled: enabled && !!campaignId,
  });

export function useApplyHazard(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (request: Omit<HazardRequest, 'campaignId'>) => applyHazard({ ...request, campaignId }),
    onSuccess: (_r, request) => {
      client.invalidateQueries({ queryKey: queryKeys.hazardLog(campaignId) });
      client.invalidateQueries({ queryKey: ['campaigns', campaignId, 'characters'] });
      for (const t of request.targets) client.invalidateQueries({ queryKey: ['characters', t.characterId] });
    },
  });
}

/**
 * The Hazards panel's "Ask for the save": a check request, as useDialogue's useOfferCheck sends (and refetching the
 * same requests), kept here so the panel's lazy chunk does not pull the dialogue hooks out of the main bundle.
 */
export function useOfferHazardSave(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<OfferInput, 'campaignId'>) => offerCheck({ ...input, campaignId }),
    onSuccess: () => client.invalidateQueries({ queryKey: [...queryKeys.campaign(campaignId), 'check-requests'] }),
  });
}
