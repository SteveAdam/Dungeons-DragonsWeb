import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../data/tableMusic';
import { openCampaignRealtime, setRealtimeTransport } from '../lib/realtime';
import { createFakeCampaign, type FakeCampaign } from '../test/fakeRealtime';
import { useListening, useSetTableMusic, useStopTableMusic, useTableMusic } from './useTableMusic';

vi.mock('../data/tableMusic', () => ({ getTableMusic: vi.fn(), setTableMusic: vi.fn(), stopTableMusic: vi.fn() }));

const CAMPAIGN = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const DM = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const PAT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

// made-up fixtures
const tavern = {
  videoId: 'abcDEF12_-3',
  playlistId: null,
  index: 0,
  label: 'Tavern',
  playing: true,
  position: 30,
  updatedAt: '2026-12-29T12:00:00.000Z',
};

let fake: FakeCampaign;
let client: QueryClient;
let release: (() => void) | undefined;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

beforeEach(() => {
  vi.clearAllMocks();
  fake = createFakeCampaign(CAMPAIGN, { [DM]: 'dm', [PAT]: 'player' });
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  vi.mocked(api.getTableMusic).mockResolvedValue({ state: null, skewMs: 0 });
});

afterEach(() => {
  release?.();
  release = undefined;
  setRealtimeTransport(fake.connect(PAT));
  useListening.setState({ campaignId: null });
});

async function goLive() {
  setRealtimeTransport(fake.connect(PAT));
  await act(async () => {
    release = openCampaignRealtime({ campaignId: CAMPAIGN, userId: PAT, isDm: false });
  });
  act(() => fake.flush());
}

describe('useTableMusic', () => {
  it('reads what is playing, then takes each change from the music event', async () => {
    await goLive();
    const { result } = renderHook(() => useTableMusic(CAMPAIGN), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual({ state: null, skewMs: 0 }));
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-29T12:00:00.000Z'));
    act(() => {
      fake.inject(`campaign:${CAMPAIGN}`, 'music', {
        sender: DM,
        senderRole: 'dm',
        sentAt: '2026-12-29T12:00:02.000Z',
        data: { state: tavern },
      });
      fake.flush();
    });
    vi.restoreAllMocks();
    await waitFor(() => expect(result.current.data).toEqual({ state: tavern, skewMs: 2000 }));
    expect(api.getTableMusic).toHaveBeenCalledTimes(1);
  });

  it('drops a music event that is not the database’s shape', async () => {
    await goLive();
    const { result } = renderHook(() => useTableMusic(CAMPAIGN), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    act(() => {
      fake.inject(`campaign:${CAMPAIGN}`, 'music', {
        sender: DM,
        senderRole: 'dm',
        sentAt: '2026-12-29T12:00:02.000Z',
        data: { state: { ...tavern, videoId: '<script>' } },
      });
      fake.flush();
    });
    expect(result.current.data?.state).toBeNull();
  });

  it('reads nothing outside a campaign', () => {
    renderHook(() => useTableMusic(undefined), { wrapper });
    expect(api.getTableMusic).not.toHaveBeenCalled();
  });

  it('keeps what a DM set and forgets it when they stop', async () => {
    vi.mocked(api.setTableMusic).mockResolvedValue(tavern);
    vi.mocked(api.stopTableMusic).mockResolvedValue();
    const { result } = renderHook(
      () => ({ read: useTableMusic(CAMPAIGN), set: useSetTableMusic(CAMPAIGN), stop: useStopTableMusic(CAMPAIGN) }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.read.isSuccess).toBe(true));
    await act(() => result.current.set.mutateAsync({ ...tavern }));
    await waitFor(() => expect(result.current.read.data?.state).toEqual(tavern));
    await act(() => result.current.stop.mutateAsync());
    await waitFor(() => expect(result.current.read.data?.state).toBeNull());
  });
});
