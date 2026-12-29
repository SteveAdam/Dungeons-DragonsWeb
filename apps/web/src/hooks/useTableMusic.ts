// The table music, live: read once, then each 'music' event carries the new state (the database's own clock rides on
// the event, so a browser knows how far the music has gone since). Whether this person is listening is theirs alone.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { create } from 'zustand';
import {
  getTableMusic,
  setTableMusic,
  stopTableMusic,
  type TableMusicChoice,
  type TableMusicRead,
} from '../data/tableMusic';
import { clockSkew } from '../lib/tableMusic';
import { queryKeys } from './queryKeys';
import { useRealtimeEvent } from './useRealtime';

export const tableMusicKey = (campaignId: string) => [...queryKeys.campaign(campaignId), 'table-music'] as const;

export function useTableMusic(campaignId: string | undefined) {
  const client = useQueryClient();
  useRealtimeEvent('music', (payload, meta) => {
    if (!campaignId) return;
    const read: TableMusicRead = { state: payload.state, skewMs: clockSkew(meta.sentAt, Date.now()) };
    client.setQueryData(tableMusicKey(campaignId), read);
  });
  return useQuery({
    queryKey: tableMusicKey(campaignId ?? ''),
    queryFn: () => getTableMusic(campaignId ?? ''),
    enabled: !!campaignId,
  });
}

export function useSetTableMusic(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (choice: TableMusicChoice) => setTableMusic(campaignId, choice),
    onSuccess: state =>
      client.setQueryData<TableMusicRead>(tableMusicKey(campaignId), old => ({ state, skewMs: old?.skewMs ?? 0 })),
  });
}

export function useStopTableMusic(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => stopTableMusic(campaignId),
    onSuccess: () =>
      client.setQueryData<TableMusicRead>(tableMusicKey(campaignId), old => ({
        state: null,
        skewMs: old?.skewMs ?? 0,
      })),
  });
}

interface Listening {
  /** The campaign whose music this browser plays; null until the person chooses to listen. */
  campaignId: string | null;
  listen: (campaignId: string | null) => void;
}

export const useListening = create<Listening>(set => ({
  campaignId: null,
  listen: campaignId => set({ campaignId }),
}));
