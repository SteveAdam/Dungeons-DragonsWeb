import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthState } from '../auth/authContext';
import { getSpotlight } from '../data/groupTokens';
import { markSeen } from '../data/members';
import { CampaignRealtime, getRealtime, setRealtimeTransport } from '../lib/realtime';
import { useToasts } from '../state/toasts';
import { createFakeCampaign, type FakeCampaign } from '../test/fakeRealtime';
import { queryKeys } from './queryKeys';
import { useLiveClock } from './useCampaigns';
import { useCharacters } from './useCharacters';
import { usePartyGroups } from './useHere';
import { SEEN_EVERY_MS, useLiveCampaign } from './useLiveCampaign';
import { useMembers, useMyRole } from './useMembers';

vi.mock('./useMembers', () => ({ useMembers: vi.fn(), useMyRole: vi.fn() }));
vi.mock('../data/members', () => ({ markSeen: vi.fn(async () => {}) }));
vi.mock('./useCharacters', () => ({ useCharacters: vi.fn() }));
vi.mock('./useHere', () => ({ usePartyGroups: vi.fn() }));
vi.mock('./useCampaigns', () => ({ useLiveClock: vi.fn(), useCampaign: vi.fn() }));
vi.mock('../data/groupTokens', async importOriginal => ({
  ...(await importOriginal<typeof import('../data/groupTokens')>()),
  getSpotlight: vi.fn(async () => null),
}));

const CAMPAIGN = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const DM = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const PAT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const STRANGER = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const CHAR = '22222222-2222-4222-8222-222222222222';
const GROUP = '33333333-3333-4333-8333-333333333333';
const MAP = '11111111-1111-4111-8111-111111111111';

let fake: FakeCampaign;
let client: QueryClient;
/** Other people's connections a test opened; stopped after each test, pass or fail. */
let others: CampaignRealtime[] = [];

type Role = 'dm' | 'player' | 'spectator' | null;

function given({
  role = 'player',
  characters = [{ id: CHAR, ownerId: PAT, name: 'Aldric' }],
  groups = [{ id: GROUP, characterIds: [CHAR] }],
}: {
  role?: Role;
  characters?: { id: string; ownerId: string; name: string }[];
  groups?: { id: string; characterIds: string[]; mapId?: string | null }[];
} = {}) {
  vi.mocked(useMyRole).mockReturnValue({ data: role } as ReturnType<typeof useMyRole>);
  vi.mocked(useMembers).mockReturnValue({
    data: [
      { userId: DM, role: 'dm', joinedAt: '2026-01-01', displayName: 'Dee', avatarUrl: null },
      { userId: PAT, role: 'player', joinedAt: '2026-01-02', displayName: 'Pat', avatarUrl: null },
    ],
  } as ReturnType<typeof useMembers>);
  vi.mocked(useCharacters).mockReturnValue({ data: characters } as unknown as ReturnType<typeof useCharacters>);
  vi.mocked(usePartyGroups).mockReturnValue({ data: groups } as unknown as ReturnType<typeof usePartyGroups>);
}

/** Mounts the hook as this person, then lets every channel join. */
async function mount(me: string | null = PAT, onLost?: () => void) {
  setRealtimeTransport(fake.connect(me ?? PAT));
  const session = me ? ({ user: { id: me, email: 'someone@example.test' } } as AuthState['session']) : null;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={{ session, loading: false, signOut: async () => {} }}>
        {children}
      </AuthContext.Provider>
    </QueryClientProvider>
  );
  const hook = renderHook(() => useLiveCampaign(CAMPAIGN, onLost), { wrapper });
  await act(async () => {});
  act(() => fake.flush());
  return hook;
}

/** The DM's own connection, for sending events to the table. */
async function dmAtTheTable() {
  const dm = new CampaignRealtime(fake.connect(DM), { campaignId: CAMPAIGN, userId: DM, isDm: true });
  others.push(dm);
  await dm.start();
  act(() => fake.flush());
  return dm;
}

beforeEach(() => {
  vi.clearAllMocks();
  fake = createFakeCampaign(CAMPAIGN, { [DM]: 'dm', [PAT]: 'player' });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  useToasts.setState({ toasts: [] });
  given();
});

afterEach(() => {
  vi.restoreAllMocks(); // the prototype spies, even when a test failed
  for (const other of others) other.stop();
  others = [];
  setRealtimeTransport(fake.connect(PAT)); // forgets any connection the test left open
});

describe('going live', () => {
  it('opens the campaign’s connection for a player', async () => {
    await mount();
    const live = getRealtime();
    expect(live).toMatchObject({ campaignId: CAMPAIGN, userId: PAT, isDm: false });
    expect(fake.topicsOf(PAT).sort()).toEqual([`campaign:${CAMPAIGN}`, `user:${CAMPAIGN}:${PAT}`].sort());
  });

  it('opens it as the DM for the DM, with the DM channel', async () => {
    given({ role: 'dm', characters: [] });
    await mount(DM);
    expect(getRealtime()).toMatchObject({ userId: DM, isDm: true });
    expect(fake.topicsOf(DM)).toContain(`dm:${CAMPAIGN}`);
  });

  it('stays quiet until the role is known, and for someone who is not a member', async () => {
    given({ role: null });
    await mount();
    expect(getRealtime()).toBeNull();
  });

  it('stays quiet when nobody is signed in', async () => {
    await mount(null);
    expect(getRealtime()).toBeNull();
  });

  it('keeps the campaign clock live', async () => {
    await mount();
    expect(useLiveClock).toHaveBeenCalledWith(CAMPAIGN);
  });

  it('lets the connection go once unmounted', async () => {
    const { unmount } = await mount();
    expect(getRealtime()).not.toBeNull();
    unmount();
    await waitFor(() => expect(getRealtime()).toBeNull());
  });
});

describe('who this person is at the table', () => {
  it('tells the connection the members, and shows the character’s name and group', async () => {
    const members = vi.spyOn(CampaignRealtime.prototype, 'setMembers');
    const identity = vi.spyOn(CampaignRealtime.prototype, 'setIdentity');
    await mount();
    expect(members).toHaveBeenLastCalledWith(new Set([DM, PAT]));
    expect(identity).toHaveBeenLastCalledWith({ name: 'Aldric', characterId: CHAR, groupId: GROUP });
  });

  it('falls back to the display name, with no character or group', async () => {
    given({ characters: [{ id: CHAR, ownerId: DM, name: 'Someone else' }] });
    const identity = vi.spyOn(CampaignRealtime.prototype, 'setIdentity');
    await mount();
    expect(identity).toHaveBeenLastCalledWith({ name: 'Pat', characterId: null, groupId: null });
  });

  it('leaves the group out when the character is in none', async () => {
    given({ groups: [{ id: GROUP, characterIds: [] }] });
    const identity = vi.spyOn(CampaignRealtime.prototype, 'setIdentity');
    await mount();
    expect(identity).toHaveBeenLastCalledWith({ name: 'Aldric', characterId: CHAR, groupId: null });
  });
});

describe('in scene sets itself (P4-12)', () => {
  const OTHER_MAP = '12121212-1212-4212-8212-121212121212';
  const status = () => vi.spyOn(CampaignRealtime.prototype, 'setStatus');
  const on = (mapId: string | null) => ({ groups: [{ id: GROUP, characterIds: [CHAR], mapId }] });

  async function dmOpens(mapId: string | null) {
    const dm = await dmAtTheTable();
    await act(async () => {
      dm.setMap(mapId);
      await new Promise(done => setTimeout(done, 300)); // presence is paced
      fake.flush();
    });
  }

  it('while their group has the spotlight', async () => {
    vi.mocked(getSpotlight).mockResolvedValueOnce({ groupId: GROUP } as Awaited<ReturnType<typeof getSpotlight>>);
    const set = status();
    await mount();
    await waitFor(() => expect(set).toHaveBeenLastCalledWith('in-scene'));
  });

  it('while their group is on another map than the DM', async () => {
    given(on(OTHER_MAP));
    const set = status();
    await mount();
    expect(set).toHaveBeenLastCalledWith('active');
    await dmOpens(MAP);
    expect(set).toHaveBeenLastCalledWith('in-scene');
  });

  it('not while the DM is on the same map', async () => {
    given(on(MAP));
    const set = status();
    await mount();
    await dmOpens(MAP);
    expect(set).toHaveBeenLastCalledWith('active');
  });

  it('does not believe another player who says they have a map open', async () => {
    given(on(OTHER_MAP));
    vi.mocked(useMembers).mockReturnValue({
      data: [
        { userId: DM, role: 'player', joinedAt: '2026-01-01', displayName: 'Dee', avatarUrl: null },
        { userId: PAT, role: 'player', joinedAt: '2026-01-02', displayName: 'Pat', avatarUrl: null },
      ],
    } as ReturnType<typeof useMembers>);
    const set = status();
    await mount();
    await dmOpens(MAP);
    expect(set).not.toHaveBeenCalledWith('in-scene');
  });
});

describe('events from the table', () => {
  it('shows a toast the DM sends', async () => {
    await mount();
    const dm = await dmAtTheTable();
    await dm.send('campaign', 'toast', { message: 'A cold wind blows' });
    act(() => fake.flush());
    expect(useToasts.getState().toasts.map(t => t.message)).toEqual(['A cold wind blows']);
  });

  it('reads the groups, entrances and “here” again when a group moves', async () => {
    await mount();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const dm = await dmAtTheTable();
    await dm.send('campaign', 'group_moved', { groupId: GROUP, mapId: MAP, regionId: null, x: 1, y: 2 });
    act(() => fake.flush());
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.partyGroups(CAMPAIGN) });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['entrance-counts'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['here'] });
  });

  it('reads the spotlight again when it changes', async () => {
    await mount();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const dm = await dmAtTheTable();
    await dm.send('campaign', 'spotlight', { groupId: GROUP, summary: 'The rogue scouts ahead' });
    act(() => fake.flush());
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.spotlight(CAMPAIGN) });
  });
});

describe('gaps and newcomers', () => {
  it('reads everything again after the connection comes back', async () => {
    await mount();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    act(() => {
      fake.drop();
      fake.flush();
    });
    expect(invalidate).not.toHaveBeenCalled();
    act(() => {
      fake.restore();
      fake.flush();
    });
    expect(invalidate).toHaveBeenCalledWith();
  });

  it('reads the member list again when someone it does not know appears', async () => {
    fake = createFakeCampaign(CAMPAIGN, { [DM]: 'dm', [PAT]: 'player', [STRANGER]: 'player' });
    await mount();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const newcomer = new CampaignRealtime(fake.connect(STRANGER), {
      campaignId: CAMPAIGN,
      userId: STRANGER,
      isDm: false,
    });
    others.push(newcomer);
    await newcomer.start();
    act(() => fake.flush());
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.members(CAMPAIGN) });
  });
});

describe('access (P4-10)', () => {
  const access = (change: string) =>
    act(() => {
      fake.inject(`user:${CAMPAIGN}:${PAT}`, 'access', {
        id: GROUP,
        sender: DM,
        senderRole: 'dm',
        sentAt: new Date().toISOString(),
        data: { change },
      });
      fake.flush();
    });

  it('notes that this person is here, and again while they stay', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const hook = await mount();
      expect(markSeen).toHaveBeenCalledTimes(1);
      act(() => void vi.advanceTimersByTime(SEEN_EVERY_MS));
      expect(markSeen).toHaveBeenCalledTimes(2);
      hook.unmount();
      vi.advanceTimersByTime(SEEN_EVERY_MS);
      expect(markSeen).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['removed', 'The DM has removed you from this campaign.'],
    ['deleted', 'This campaign has been deleted.'],
  ])('%s: leaves, says why, and forgets what was read', async (change, message) => {
    const onLost = vi.fn();
    await mount(PAT, onLost);
    client.setQueryData(['entities', CAMPAIGN], ['secret']);
    access(change);
    expect(onLost).toHaveBeenCalledTimes(1);
    expect(useToasts.getState().toasts.map(t => t.message)).toEqual([message]);
    expect(client.getQueryData(['entities', CAMPAIGN])).toBeUndefined();
  });

  it('a new role reads everything again and stays', async () => {
    const onLost = vi.fn();
    await mount(PAT, onLost);
    const again = vi.spyOn(client, 'invalidateQueries');
    access('role');
    expect(again).toHaveBeenCalledWith();
    expect(onLost).not.toHaveBeenCalled();
  });
});
