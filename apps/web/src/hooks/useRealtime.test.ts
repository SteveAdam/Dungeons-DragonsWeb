import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CampaignRealtime, getRealtime, openCampaignRealtime, setRealtimeTransport } from '../lib/realtime';
import { createFakeCampaign, type FakeCampaign } from '../test/fakeRealtime';
import { useConnectionState, usePresence, useRealtime, useRealtimeEvent } from './useRealtime';

const CAMPAIGN = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const DM = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const PAT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const MAP = '11111111-1111-4111-8111-111111111111';

let fake: FakeCampaign;
let release: (() => void) | undefined;
/** Other people's connections a test opened; stopped after each test, pass or fail. */
let others: CampaignRealtime[] = [];

/** Goes live as this person in this test's campaign, and lets every channel join. */
async function goLive(userId: string, isDm = false) {
  setRealtimeTransport(fake.connect(userId));
  await act(async () => {
    release = openCampaignRealtime({ campaignId: CAMPAIGN, userId, isDm });
  });
  act(() => fake.flush());
  return getRealtime()!;
}

/** A second person at the table, on their own connection. */
async function dmAtTheTable() {
  const dm = new CampaignRealtime(fake.connect(DM), { campaignId: CAMPAIGN, userId: DM, isDm: true });
  others.push(dm);
  await dm.start();
  return dm;
}

beforeEach(() => {
  fake = createFakeCampaign(CAMPAIGN, { [DM]: 'dm', [PAT]: 'player' });
});

afterEach(() => {
  for (const other of others) other.stop();
  others = [];
  release?.();
  release = undefined;
  setRealtimeTransport(fake.connect(PAT)); // forgets the connection
});

describe('useRealtime', () => {
  it('is null outside a live campaign', () => {
    const { result } = renderHook(() => useRealtime());
    expect(result.current).toBeNull();
  });

  it('gives the live connection once a campaign goes live, and null again after it closes', async () => {
    const { result } = renderHook(() => useRealtime());
    const live = await goLive(PAT);
    expect(result.current).toBe(live);
    expect(result.current?.campaignId).toBe(CAMPAIGN);

    act(() => release?.());
    release = undefined;
    await waitFor(() => expect(result.current).toBeNull());
  });
});

describe('usePresence', () => {
  it('is nobody outside a live campaign', () => {
    const { result } = renderHook(() => usePresence());
    expect(result.current).toEqual([]);
  });

  it('lists the members at the table as they arrive', async () => {
    const { result } = renderHook(() => usePresence());
    const live = await goLive(PAT);
    act(() => {
      live.setMembers(new Set([DM, PAT]));
      live.setIdentity({ name: 'Aldric', characterId: null, groupId: null });
      fake.flush();
    });
    expect(result.current.map(p => p.userId)).toEqual([PAT]);

    const dm = await dmAtTheTable();
    act(() => dm.setIdentity({ name: 'The DM', characterId: null, groupId: null }));
    // the name follows the first announcement a moment later (P4-12: presence is paced)
    await waitFor(() => {
      act(() => fake.flush());
      expect(result.current.find(p => p.userId === PAT)?.name).toBe('Aldric');
    });
    expect(result.current.map(p => p.userId).sort()).toEqual([DM, PAT].sort());
  });
});

describe('useConnectionState', () => {
  it('is null outside a live campaign', () => {
    const { result } = renderHook(() => useConnectionState());
    expect(result.current).toBeNull();
  });

  it('follows the connection as it joins, drops and comes back', async () => {
    const { result } = renderHook(() => useConnectionState());
    await goLive(PAT);
    expect(result.current).toBe('connected');

    act(() => {
      fake.drop();
      fake.flush();
    });
    expect(result.current).toBe('reconnecting');

    act(() => {
      fake.restore();
      fake.flush();
    });
    expect(result.current).toBe('connected');
  });
});

describe('useRealtimeEvent', () => {
  const toast = { message: 'Roll for initiative' };

  it('does nothing outside a live campaign', () => {
    const handler = vi.fn();
    expect(() => renderHook(() => useRealtimeEvent('toast', handler))).not.toThrow();
    expect(handler).not.toHaveBeenCalled();
  });

  it('calls the handler for each event of its type, with who sent it', async () => {
    const handler = vi.fn();
    renderHook(() => useRealtimeEvent('toast', handler));
    await goLive(PAT);
    const dm = await dmAtTheTable();
    act(() => fake.flush());

    await dm.send('campaign', 'toast', toast);
    await dm.send('campaign', 'spotlight', { groupId: null, summary: null });
    act(() => fake.flush());

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(toast, expect.objectContaining({ sender: DM, senderRole: 'dm' }));
  });

  it('drops an event that does not match its schema', async () => {
    const handler = vi.fn();
    renderHook(() => useRealtimeEvent('fog_stroke', handler));
    await goLive(PAT);
    act(() => {
      fake.inject(`campaign:${CAMPAIGN}`, 'fog_stroke', {
        sender: DM,
        senderRole: 'dm',
        sentAt: '2026-01-01T00:00:00.000Z',
        data: { mapId: MAP, kind: 'everything' },
      });
      fake.flush();
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it('uses the newest handler without listening twice', async () => {
    const first = vi.fn();
    const second = vi.fn();
    const live = await goLive(PAT);
    const on = vi.spyOn(live, 'on');
    const { rerender } = renderHook(({ handler }) => useRealtimeEvent('toast', handler), {
      initialProps: { handler: first },
    });
    rerender({ handler: second });
    expect(on).toHaveBeenCalledTimes(1);

    const dm = await dmAtTheTable();
    act(() => fake.flush());
    await dm.send('campaign', 'toast', toast);
    act(() => fake.flush());
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('stops listening when unmounted', async () => {
    const handler = vi.fn();
    const { unmount } = renderHook(() => useRealtimeEvent('toast', handler));
    await goLive(PAT);
    const dm = await dmAtTheTable();
    act(() => fake.flush());
    unmount();

    await dm.send('campaign', 'toast', toast);
    act(() => fake.flush());
    expect(handler).not.toHaveBeenCalled();
  });

  it('moves to the new connection when the live campaign changes hands', async () => {
    const handler = vi.fn();
    renderHook(() => useRealtimeEvent('toast', handler));
    const first = await goLive(PAT);
    const firstOn = vi.spyOn(first, 'on');

    // the same browser goes live as someone else: a new connection replaces the old one
    const second = await goLive(DM, true);
    expect(second).not.toBe(first);
    expect(firstOn).not.toHaveBeenCalled();

    act(() => {
      fake.inject(`campaign:${CAMPAIGN}`, 'toast', {
        sender: DM,
        senderRole: 'dm',
        sentAt: '2026-01-01T00:00:00.000Z',
        data: toast,
      });
      fake.flush();
    });
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
