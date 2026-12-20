// P4-1: what keeps a campaign live while any of its screens is open. Called once, from the app shell.
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useAuth } from '../auth/authContext';
import { markSeen } from '../data/members';
import { openCampaignRealtime } from '../lib/realtime';
import { useToasts } from '../state/toasts';
import { useLiveClock } from './useCampaigns';
import { useCharacters } from './useCharacters';
import { usePartyGroups } from './useHere';
import { useMembers, useMyRole } from './useMembers';
import { queryKeys } from './queryKeys';
import { useRealtime, useRealtimeEvent } from './useRealtime';

/** P4-10: how often "last seen" is written while a campaign stays open. */
export const SEEN_EVERY_MS = 5 * 60_000;

/** `onLost` runs when the campaign is closed to this person while they are in it (P4-10). */
export function useLiveCampaign(campaignId: string, onLost?: () => void) {
  const { session } = useAuth();
  const userId = session?.user.id;
  const client = useQueryClient();
  const role = useMyRole(campaignId);
  const members = useMembers(campaignId);
  const characters = useCharacters(campaignId);
  const groups = usePartyGroups(campaignId, !!role.data);
  const realtime = useRealtime();
  const pushToast = useToasts(s => s.push);

  useLiveClock(campaignId);

  const isDm = role.data === 'dm';
  const isMember = !!role.data;
  useEffect(() => {
    if (!userId || !isMember) return;
    return openCampaignRealtime({ campaignId, userId, isDm });
  }, [campaignId, userId, isMember, isDm]);

  // a missed note only makes "last seen" a little older, so a failure is not worth telling anyone
  useEffect(() => {
    if (!isMember) return;
    const note = () => void markSeen(campaignId).catch(() => {});
    note();
    const timer = setInterval(note, SEEN_EVERY_MS);
    return () => clearInterval(timer);
  }, [campaignId, isMember]);

  const memberList = members.data;
  useEffect(() => {
    if (memberList) realtime?.setMembers(new Set(memberList.map(m => m.userId)));
  }, [realtime, memberList]);

  const me = memberList?.find(m => m.userId === userId);
  const character = characters.data?.find(c => c.ownerId === userId);
  const name = character?.name ?? me?.displayName ?? 'Adventurer';
  const characterId = character?.id ?? null;
  const groupId = (characterId && groups.data?.find(g => g.characterIds.includes(characterId))?.id) || null;
  useEffect(() => {
    realtime?.setIdentity({ name, characterId, groupId });
  }, [realtime, name, characterId, groupId]);

  // broadcasts are not replayed, so everything durable is read again after a gap
  useEffect(() => realtime?.onReconnect(() => void client.invalidateQueries()), [realtime, client]);
  useEffect(
    () => realtime?.onStranger(() => void client.invalidateQueries({ queryKey: queryKeys.members(campaignId) })),
    [realtime, client, campaignId],
  );

  useRealtimeEvent('toast', payload => {
    pushToast(payload.message);
    // the DM's news may be about a character (Inspiration, P4-11): an open sheet is read again
    void client.invalidateQueries({ queryKey: ['characters'] });
  });
  // P4-10: the database already refuses everything; this takes what is on screen away too
  useRealtimeEvent('access', ({ change }) => {
    if (change === 'role') {
      void client.invalidateQueries();
      return;
    }
    pushToast(change === 'removed' ? 'The DM has removed you from this campaign.' : 'This campaign has been deleted.');
    onLost?.();
    void client.resetQueries();
  });
  // a group moved, or the DM changed who can see the groups: read the groups again (what a player may read is the
  // database's decision, so the event itself carries nothing a player must trust)
  useRealtimeEvent('group_moved', () => {
    void client.invalidateQueries({ queryKey: queryKeys.partyGroups(campaignId) });
    void client.invalidateQueries({ queryKey: ['entrance-counts'] });
    void client.invalidateQueries({ queryKey: ['here'] });
  });
  useRealtimeEvent('spotlight', () => {
    void client.invalidateQueries({ queryKey: queryKeys.spotlight(campaignId) });
  });
}
