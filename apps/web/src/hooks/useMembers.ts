import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { giveCharacter } from '../data/characters';
import { getMyRole, listMembers, removeMember, setMemberRole } from '../data/members';
import { queryKeys } from './queryKeys';

export const useMembers = (campaignId: string | undefined) =>
  useQuery({
    queryKey: queryKeys.members(campaignId ?? ''),
    queryFn: () => listMembers(campaignId as string),
    enabled: !!campaignId,
  });

export const useMyRole = (campaignId: string | undefined) =>
  useQuery({
    queryKey: queryKeys.myRole(campaignId ?? ''),
    queryFn: () => getMyRole(campaignId as string),
    enabled: !!campaignId,
  });

/** DM only: removes a member, then refreshes the members and their characters, which have no owner now (P4-10). */
export function useRemoveMember(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => removeMember(campaignId, userId),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.members(campaignId) }),
        client.invalidateQueries({ queryKey: queryKeys.characters(campaignId) }),
      ]),
  });
}

/** DM only (P4-10): player to spectator and back. */
export function useSetMemberRole(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: 'player' | 'spectator' }) =>
      setMemberRole(campaignId, userId, role),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.members(campaignId) }),
  });
}

/** DM only (P4-10): a character with no owner goes to a player. */
export function useGiveCharacter(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ characterId, userId }: { characterId: string; userId: string }) =>
      giveCharacter(characterId, userId),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.characters(campaignId) }),
  });
}
