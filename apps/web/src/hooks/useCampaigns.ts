import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import {
  advanceClock,
  createCampaign,
  deleteCampaign,
  getCampaign,
  getInviteCode,
  joinCampaign,
  listCampaigns,
  listDeletedCampaigns,
  listSettingChanges,
  restoreCampaign,
  rotateInviteCode,
  setCampaignSetting,
  subscribeToClock,
  transferCampaign,
  withSettings,
  type Campaign,
} from '../data/campaigns';
import type { CampaignSettings, SettingKey } from '../lib/campaignSettings';
import { queryKeys } from './queryKeys';

export const useCampaigns = () => useQuery({ queryKey: queryKeys.campaigns, queryFn: listCampaigns });

export const useCampaign = (campaignId: string | undefined) =>
  useQuery({
    queryKey: queryKeys.campaign(campaignId ?? ''),
    queryFn: () => getCampaign(campaignId as string),
    enabled: !!campaignId,
  });

/** Pass enabled=false for anyone who is not a DM, so the request is never made. */
export const useInviteCode = (campaignId: string | undefined, enabled: boolean) =>
  useQuery({
    queryKey: queryKeys.inviteCode(campaignId ?? ''),
    queryFn: () => getInviteCode(campaignId as string),
    enabled: enabled && !!campaignId,
    staleTime: 5 * 60_000,
  });

export function useCreateCampaign() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => createCampaign(name),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.campaigns, exact: true }),
  });
}

export function useJoinCampaign() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (code: string) => joinCampaign(code),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.campaigns, exact: true }),
  });
}

/** Puts a new game time into the cached campaign, so every effect countdown on screen moves with it. */
function useSetClock(campaignId: string) {
  const client = useQueryClient();
  return (gameSeconds: number) =>
    client.setQueryData<Campaign>(queryKeys.campaign(campaignId), old => (old ? { ...old, gameSeconds } : old));
}

/** DM only (P2-8): moves the clock forward. */
export function useAdvanceClock(campaignId: string) {
  const setClock = useSetClock(campaignId);
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ seconds, reason }: { seconds: number; reason: string }) => advanceClock(campaignId, seconds, reason),
    onSuccess: gameSeconds => {
      setClock(gameSeconds);
      return client.invalidateQueries({ queryKey: queryKeys.campaign(campaignId), exact: true });
    },
  });
}

/** Keeps the cached game time and rules current while a screen is open: the DM's changes arrive over realtime. */
export function useLiveClock(campaignId: string | undefined) {
  const client = useQueryClient();
  useEffect(() => {
    if (!campaignId) return;
    const patch = (change: Partial<Campaign>) =>
      client.setQueryData<Campaign>(queryKeys.campaign(campaignId), old => (old ? { ...old, ...change } : old));
    return subscribeToClock(
      campaignId,
      gameSeconds => patch({ gameSeconds }),
      settings => patch(withSettings(settings)),
    );
  }, [campaignId, client]);
}

/** DM only (P4-10): changes one setting, then reads the campaign and the log again. */
export function useSetCampaignSetting(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ key, value }: { key: SettingKey; value: CampaignSettings[SettingKey] }) =>
      setCampaignSetting(campaignId, key, value),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.campaign(campaignId), exact: true }),
        client.invalidateQueries({ queryKey: queryKeys.settingChanges(campaignId) }),
      ]),
  });
}

/** DM only: the latest changes to the settings. */
export const useSettingChanges = (campaignId: string) =>
  useQuery({ queryKey: queryKeys.settingChanges(campaignId), queryFn: () => listSettingChanges(campaignId) });

/** DM only: a new invite code; the old one stops working. */
export function useRotateInviteCode(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => rotateInviteCode(campaignId),
    onSuccess: code => client.setQueryData(queryKeys.inviteCode(campaignId), code),
  });
}

/** Owner only. */
export function useTransferCampaign(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => transferCampaign(campaignId, userId),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.campaign(campaignId), exact: true }),
        client.invalidateQueries({ queryKey: queryKeys.members(campaignId) }),
      ]),
  });
}

/** Owner only. */
export function useDeleteCampaign(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => deleteCampaign(campaignId, name),
    // the list must lose it and the deleted list must offer it back, however recently either was loaded
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.campaigns, exact: true }),
        client.invalidateQueries({ queryKey: queryKeys.deletedCampaigns }),
      ]),
  });
}

export const useDeletedCampaigns = () =>
  useQuery({ queryKey: queryKeys.deletedCampaigns, queryFn: listDeletedCampaigns });

export function useRestoreCampaign() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (campaignId: string) => restoreCampaign(campaignId),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.campaigns, exact: true }),
        client.invalidateQueries({ queryKey: queryKeys.deletedCampaigns }),
      ]),
  });
}
