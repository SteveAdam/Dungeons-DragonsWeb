// P6-3: rest requests and the rest log, kept live, and the rest actions. A finished rest changes sheets, spell slots,
// feature uses and the clock, so every character is read again afterwards (the clock has its own live feed).
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import {
  approveRest,
  cancelRestRequest,
  completeRest,
  declineRest,
  interruptRest,
  listRestLog,
  listRestRequests,
  requestRest,
  submitHitDice,
  subscribeToRests,
  UNDER_WAY,
  type ApproveOptions,
  type RestKind,
  type RestRequest,
} from '../data/rest';
import { queryKeys } from './queryKeys';

export const useRestRequests = (campaignId: string, enabled = true) =>
  useQuery({
    queryKey: queryKeys.restRequests(campaignId),
    queryFn: () => listRestRequests(campaignId),
    enabled: enabled && !!campaignId,
  });

export const useRestLog = (campaignId: string, enabled = true) =>
  useQuery({
    queryKey: queryKeys.restLog(campaignId),
    queryFn: () => listRestLog(campaignId),
    enabled: enabled && !!campaignId,
  });

function readAgain(client: QueryClient, campaignId: string, ended: boolean) {
  void client.invalidateQueries({ queryKey: queryKeys.restRequests(campaignId) });
  if (!ended) return;
  void client.invalidateQueries({ queryKey: queryKeys.restLog(campaignId) });
  void client.invalidateQueries({ queryKey: ['characters'] });
  void client.invalidateQueries({ queryKey: queryKeys.characters(campaignId) });
}

/** Reads the requests (and, when one ends, everything a rest changes) again whenever one changes. */
export function useRestsLive(campaignId: string, enabled = true) {
  const client = useQueryClient();
  useEffect(() => {
    if (!enabled || !campaignId) return;
    return subscribeToRests(campaignId, () => readAgain(client, campaignId, true));
  }, [client, campaignId, enabled]);
}

type Action =
  | { action: 'request'; who: { groupId: string } | { characterId: string }; kind: RestKind; note?: string }
  | { action: 'cancel'; requestId: string }
  | { action: 'decline'; requestId: string; note?: string }
  | { action: 'approve'; requestId: string; options: ApproveOptions }
  | {
      action: 'start';
      who: { groupId: string } | { characterId: string };
      kind: RestKind;
      options: ApproveOptions;
    }
  | { action: 'choose'; requestId: string; characterId: string; dice: number }
  | { action: 'complete'; requestId: string }
  | { action: 'interrupt'; requestId: string; hours: number; rollEncounter: boolean };

async function run(a: Action) {
  switch (a.action) {
    case 'request':
      return { ended: false, ...(await requestRest(a.who, a.kind, a.note)) };
    case 'cancel':
      return { ended: false, request: await cancelRestRequest(a.requestId) };
    case 'decline':
      return { ended: false, request: await declineRest(a.requestId, a.note) };
    case 'approve':
      return { ended: false, request: await approveRest({ requestId: a.requestId }, a.options) };
    case 'start':
      return { ended: false, request: await approveRest({ startNow: true, kind: a.kind, ...a.who }, a.options) };
    case 'choose': {
      const r = await submitHitDice(a.requestId, a.characterId, a.dice);
      return { ended: r.log !== null, ...r };
    }
    case 'complete':
      return { ended: true, ...(await completeRest(a.requestId)) };
    case 'interrupt':
      return { ended: true, ...(await interruptRest(a.requestId, a.hours, a.rollEncounter)) };
  }
}

export type RestActionResult = Awaited<ReturnType<typeof run>>;

/** Every rest action, through the rest Edge Function. */
export function useRestAction(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: r => readAgain(client, campaignId, r.ended),
  });
}

/**
 * Ends a rest once its time has passed: a short rest whose players have not all chosen, or a long rest the DM set to
 * end by itself. The server lets the DM, or a player whose character is resting, do it; if someone else's screen got
 * there first, the server says the rest has already ended, and nothing more happens.
 */
export function useEndWhenDue(campaignId: string, request: RestRequest | null | undefined, enabled: boolean) {
  const { mutate } = useRestAction(campaignId);
  const id = request && UNDER_WAY.includes(request.status) ? request.id : null;
  const due = request?.dueAt ?? null;
  useEffect(() => {
    if (!enabled || !id || !due) return;
    // a second late, so the server agrees the time has passed; setTimeout cannot wait longer than about 24 days
    const wait = Math.min(Math.max(0, new Date(due).getTime() - Date.now()) + 1000, 2_000_000_000);
    const timer = setTimeout(() => mutate({ action: 'complete', requestId: id }), wait);
    return () => clearTimeout(timer);
  }, [enabled, id, due, mutate]);
}
