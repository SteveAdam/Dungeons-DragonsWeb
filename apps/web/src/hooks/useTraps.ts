// P6-11: traps on a map. The DM's traps, prompts and log; the traps a player's groups have found; and what each may do
// with them. Everything is refetched when the database says traps changed (traps_updated: never a secret).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { TrapDraft } from '@dnd-manager/rules-engine/traps';
import {
  addTrap,
  checkTraps,
  dismissTrapPrompt,
  duplicateTrap,
  listFoundTraps,
  listTrapLog,
  listTrapPrompts,
  listTraps,
  removeTrap,
  requestDisarm,
  resetTrap,
  resolveDisarmFailure,
  resolveTrap,
  triggerTrap,
  updateTrap,
} from '../data/traps';
import { useToasts } from '../state/toasts';
import { useRealtimeEvent } from './useRealtime';

/** Every trap query starts with 'traps', so one invalidation refreshes them all. */
export const trapKeys = {
  map: (mapId: string) => ['traps', 'map', mapId] as const,
  found: (mapId: string) => ['traps', 'found', mapId] as const,
  prompts: (campaignId: string) => ['traps', 'prompts', campaignId] as const,
  log: (campaignId: string) => ['traps', 'log', campaignId] as const,
};

/** Refetches every trap query when the database says something about traps changed for this person. */
export function useTrapUpdates() {
  const client = useQueryClient();
  useRealtimeEvent('traps_updated', () => void client.invalidateQueries({ queryKey: ['traps'] }));
}

/** DM only: every trap on the map, with its effect. */
export const useMapTraps = (mapId: string, enabled: boolean) =>
  useQuery({ queryKey: trapKeys.map(mapId), queryFn: () => listTraps(mapId), enabled: enabled && !!mapId });

/** Players: the traps their groups have found on this map. */
export const useFoundTraps = (mapId: string, enabled: boolean) =>
  useQuery({ queryKey: trapKeys.found(mapId), queryFn: () => listFoundTraps(mapId), enabled: enabled && !!mapId });

export const useTrapPrompts = (campaignId: string, enabled: boolean) =>
  useQuery({
    queryKey: trapKeys.prompts(campaignId),
    queryFn: () => listTrapPrompts(campaignId),
    enabled: enabled && !!campaignId,
  });

export const useTrapLog = (campaignId: string, enabled: boolean) =>
  useQuery({ queryKey: trapKeys.log(campaignId), queryFn: () => listTrapLog(campaignId), enabled });

export type TrapAction =
  | { kind: 'add'; draft: TrapDraft }
  | { kind: 'update'; trapId: string; draft: TrapDraft }
  | { kind: 'remove'; trapId: string }
  | { kind: 'duplicate'; trapId: string }
  | { kind: 'reset'; trapId: string }
  | { kind: 'trigger'; trapId: string }
  | { kind: 'dismiss'; promptId: string }
  | { kind: 'disarm-failed'; promptId: string; setOff: boolean };

/** DM only: place, change, copy, reset, set off or remove a trap, or answer a prompt without applying it. */
export function useTrapAction(campaignId: string, mapId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (a: TrapAction): Promise<void> => {
      if (a.kind === 'add') await addTrap(campaignId, mapId, a.draft);
      else if (a.kind === 'update') await updateTrap(a.trapId, a.draft);
      else if (a.kind === 'remove') await removeTrap(a.trapId);
      else if (a.kind === 'duplicate') await duplicateTrap(a.trapId);
      else if (a.kind === 'reset') await resetTrap(a.trapId);
      else if (a.kind === 'trigger') await triggerTrap(a.trapId);
      else if (a.kind === 'dismiss') await dismissTrapPrompt(a.promptId);
      else await resolveDisarmFailure(a.promptId, a.setOff);
    },
    onSettled: () => client.invalidateQueries({ queryKey: ['traps'] }),
  });
}

/** DM only: "Trap triggered: apply?" — the server rolls the saves and damage and applies them. */
export function useResolveTrap(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ promptId, characterIds }: { promptId: string; characterIds: string[] | null }) =>
      resolveTrap(campaignId, promptId, characterIds),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ['traps'] });
      void client.invalidateQueries({ queryKey: ['campaigns', campaignId, 'member-vitals'] });
    },
  });
}

/** Players: try to disarm a found trap; the check then arrives like any other check request. */
export function useRequestDisarm(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ trapId, characterId }: { trapId: string; characterId: string }) =>
      requestDisarm(trapId, characterId),
    onSuccess: () => client.invalidateQueries({ queryKey: ['campaigns', campaignId, 'my-check-requests'] }),
  });
}

/**
 * DM only: after a group's token is placed, what its passive scores notice nearby and the traps it walked into. Says
 * so in a toast; a failed check never undoes the move.
 */
export function useTrapCheck(campaignId: string) {
  const client = useQueryClient();
  const toast = useToasts(s => s.push);
  return useMutation({
    mutationFn: (group: { id: string; name: string }) => checkTraps(campaignId, group.id),
    onSuccess: ({ found, triggered }, group) => {
      if (found.length > 0) toast(`${group.name} found a trap: ${found.join(', ')}.`);
      if (triggered.length > 0) toast(`Trap triggered: ${triggered.join(', ')}. Apply it from the Traps tool.`);
      if (found.length + triggered.length > 0) void client.invalidateQueries({ queryKey: ['traps'] });
    },
  });
}
