// P6-4: downtime periods and activities, kept live, and the actions on them. Approving charges a wallet, completing
// can give an item or an effect, and opening a period moves the clock: those are read again afterwards.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import {
  approveActivity,
  cancelActivity,
  closePeriod,
  completeActivity,
  editActivity,
  linkActivityStep,
  listActivities,
  listPeriods,
  openPeriod,
  proposeActivity,
  requestActivityCheck,
  spendDays,
  subscribeToDowntime,
  type ActivityTerms,
  type Coins,
  type Completion,
  type OpenPeriodInput,
  type Proposal,
} from '../data/downtime';
import { queryKeys } from './queryKeys';

export const useDowntimePeriods = (campaignId: string, enabled = true) =>
  useQuery({
    queryKey: queryKeys.downtimePeriods(campaignId),
    queryFn: () => listPeriods(campaignId),
    enabled: enabled && !!campaignId,
  });

/** The campaign's open period, if there is one (null when there is none; undefined while loading). */
export function useOpenPeriod(campaignId: string, enabled = true) {
  const periods = useDowntimePeriods(campaignId, enabled);
  return { ...periods, period: periods.data ? (periods.data.find(p => p.status === 'open') ?? null) : undefined };
}

export const useDowntimeActivities = (campaignId: string, periodId: string | undefined) =>
  useQuery({
    queryKey: queryKeys.downtimeActivities(campaignId, periodId ?? ''),
    queryFn: () => listActivities(periodId!),
    enabled: !!campaignId && !!periodId,
  });

/** Reads periods and activities again whenever one changes. */
export function useDowntimeLive(campaignId: string, enabled = true) {
  const client = useQueryClient();
  useEffect(() => {
    if (!enabled || !campaignId) return;
    return subscribeToDowntime(campaignId, () => {
      void client.invalidateQueries({ queryKey: ['campaigns', campaignId, 'downtime'] });
    });
  }, [client, campaignId, enabled]);
}

export type DowntimeAction =
  | { action: 'open'; input: OpenPeriodInput }
  | { action: 'close'; periodId: string }
  | { action: 'propose'; proposal: Proposal }
  | { action: 'approve'; activityId: string; terms: ActivityTerms; cost: Coins }
  | { action: 'edit'; activityId: string; terms: ActivityTerms }
  | { action: 'spend'; activityId: string; days: number }
  | { action: 'check'; activityId: string }
  | { action: 'complete'; activityId: string; completion: Completion }
  | { action: 'cancel'; activityId: string }
  | { action: 'link'; activityId: string; stepId: string | null };

function run(a: DowntimeAction): Promise<unknown> {
  switch (a.action) {
    case 'open':
      return openPeriod(a.input);
    case 'close':
      return closePeriod(a.periodId);
    case 'propose':
      return proposeActivity(a.proposal);
    case 'approve':
      return approveActivity(a.activityId, a.terms, a.cost);
    case 'edit':
      return editActivity(a.activityId, a.terms);
    case 'spend':
      return spendDays(a.activityId, a.days);
    case 'check':
      return requestActivityCheck(a.activityId);
    case 'complete':
      return completeActivity(a.activityId, a.completion);
    case 'cancel':
      return cancelActivity(a.activityId);
    case 'link':
      return linkActivityStep(a.activityId, a.stepId);
  }
}

export function useDowntimeAction(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSettled: (_data, _error, a) => {
      void client.invalidateQueries({ queryKey: ['campaigns', campaignId, 'downtime'] });
      // P6-7: finishing a linked activity can complete a path step
      if (a.action === 'complete' || a.action === 'link') {
        void client.invalidateQueries({ queryKey: ['campaigns', campaignId, 'paths'] });
        void client.invalidateQueries({ queryKey: ['characters'] });
      }
      if (a.action === 'approve') {
        void client.invalidateQueries({ queryKey: queryKeys.wallets(campaignId) });
        void client.invalidateQueries({ queryKey: queryKeys.ledger(campaignId) });
      }
      if (a.action === 'complete') {
        void client.invalidateQueries({ queryKey: queryKeys.items(campaignId) });
        void client.invalidateQueries({ queryKey: ['characters'] });
      }
    },
  });
}
