import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fogApi from '../data/fog';
import type { SavedFogStroke } from '../data/fog';
import * as mapsApi from '../data/maps';
import type { CampaignMap } from '../data/maps';
import type { PartyGroup } from '../data/partyGroups';
import { CampaignRealtime, getRealtime, openCampaignRealtime, setRealtimeTransport } from '../lib/realtime';
import { createFakeCampaign, type FakeCampaign } from '../test/fakeRealtime';
import { queryKeys } from './queryKeys';
import { useCharacters } from './useCharacters';
import {
  useAddFogStroke,
  useClearFog,
  useFogBroadcast,
  useFogStrokes,
  useLiveFog,
  useReplaceFog,
  useSetMapFog,
  type FogEvent,
} from './useFog';

vi.mock('../data/fog', () => ({
  listFogStrokes: vi.fn(),
  addFogStroke: vi.fn(),
  clearFog: vi.fn(),
  replaceFog: vi.fn(),
}));
vi.mock('../data/maps', () => ({ setMapFog: vi.fn() }));
vi.mock('./useCharacters', () => ({ useCharacters: vi.fn() }));

const CAMPAIGN = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const DM = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const PAT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ANA = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const MAP = '11111111-1111-4111-8111-111111111111';
const OTHER_MAP = '12121212-1212-4212-8212-121212121212';
const RED = '33333333-3333-4333-8333-333333333333';
const BLUE = '44444444-4444-4444-8444-444444444444';
const PAT_CHAR = '55555555-5555-4555-8555-555555555555';
const ANA_CHAR = '66666666-6666-4666-8666-666666666666';
const DM_CHAR = '77777777-7777-4777-8777-777777777777';
const KEY = '99999999-9999-4999-8999-999999999999';
const KEY2 = '98989898-9898-4898-8898-989898989898';

let fake: FakeCampaign;
let client: QueryClient;
let release: (() => void) | undefined;
/** Other people's connections a test opened; stopped after each test, pass or fail. */
let others: CampaignRealtime[] = [];

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

const fogEvent = (over: Partial<FogEvent> = {}): FogEvent => ({
  mapId: MAP,
  groupId: null,
  kind: 'partial',
  strokeKey: KEY,
  mode: 'reveal',
  radius: 40,
  points: [
    [10, 10],
    [20, 20],
  ],
  ...over,
});

const saved = (over: Partial<SavedFogStroke> = {}): SavedFogStroke => ({
  id: 'old-stroke',
  groupId: null,
  seq: 3,
  mode: 'hide',
  radius: 10,
  points: [[0, 0]],
  ...over,
});

const map = (over: Partial<CampaignMap> = {}): CampaignMap => ({
  id: MAP,
  name: 'Saltmarsh',
  imagePath: 'maps/saltmarsh.png',
  visibleToPlayers: true,
  createdAt: '2026-01-01',
  campaignId: CAMPAIGN,
  width: 1000,
  height: 800,
  fogMode: 'shared',
  fogEnabled: true,
  parentPinId: null,
  parentRegionId: null,
  tools: { scaleWidth: null, scaleUnit: 'mi', northDegrees: 0, gridSize: null },
  ambientLight: 'bright',
  ...over,
});

const group = (id: string, characterIds: string[]): PartyGroup =>
  ({
    id,
    name: id,
    color: 'red',
    mapId: MAP,
    regionId: null,
    x: null,
    y: null,
    memberCount: 1,
    characterIds,
  }) as PartyGroup;

/** Goes live as this person, and lets every channel join. */
async function goLive(userId: string, isDm: boolean) {
  setRealtimeTransport(fake.connect(userId));
  await act(async () => {
    release = openCampaignRealtime({ campaignId: CAMPAIGN, userId, isDm });
  });
  act(() => fake.flush());
  return getRealtime()!;
}

/** Puts a fog event on the player's own channel, as the DM's broadcast would arrive. */
function hear(event: FogEvent) {
  act(() => {
    fake.inject(`user:${CAMPAIGN}:${PAT}`, 'fog_stroke', {
      sender: DM,
      senderRole: 'dm',
      sentAt: '2026-01-01T00:00:00.000Z',
      data: event,
    });
    fake.flush();
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  fake = createFakeCampaign(CAMPAIGN, { [DM]: 'dm', [PAT]: 'player', [ANA]: 'player' });
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  vi.mocked(useCharacters).mockReturnValue({
    data: [
      { id: PAT_CHAR, ownerId: PAT },
      { id: ANA_CHAR, ownerId: ANA },
      { id: DM_CHAR, ownerId: DM },
    ],
  } as unknown as ReturnType<typeof useCharacters>);
});

afterEach(() => {
  for (const other of others) other.stop();
  others = [];
  release?.();
  release = undefined;
  setRealtimeTransport(fake.connect(PAT)); // forgets the connection
});

describe('useFogStrokes', () => {
  it('reads a map’s strokes', async () => {
    vi.mocked(fogApi.listFogStrokes).mockResolvedValue([saved()]);
    const { result } = renderHook(() => useFogStrokes(MAP, true), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual([saved()]));
    expect(fogApi.listFogStrokes).toHaveBeenCalledWith(MAP);
  });

  it('reads nothing while turned off, or without a map', () => {
    renderHook(() => useFogStrokes(MAP, false), { wrapper });
    renderHook(() => useFogStrokes('', true), { wrapper });
    expect(fogApi.listFogStrokes).not.toHaveBeenCalled();
  });
});

describe('useLiveFog', () => {
  it('shows a stroke while the DM draws it, and keeps it up to date', async () => {
    await goLive(PAT, false);
    const { result } = renderHook(() => useLiveFog(MAP), { wrapper });
    expect(result.current.size).toBe(0);

    hear(fogEvent({ groupId: RED }));
    expect(result.current.get(KEY)).toEqual({
      groupId: RED,
      mode: 'reveal',
      radius: 40,
      points: [
        [10, 10],
        [20, 20],
      ],
    });

    hear(fogEvent({ points: [[1, 1]] }));
    expect(result.current.size).toBe(1);
    expect(result.current.get(KEY)?.points).toEqual([[1, 1]]);
  });

  it('ignores fog news about another map', async () => {
    await goLive(PAT, false);
    const { result } = renderHook(() => useLiveFog(MAP), { wrapper });
    hear(fogEvent({ mapId: OTHER_MAP }));
    hear(fogEvent({ mapId: OTHER_MAP, kind: 'reload' }));
    expect(result.current.size).toBe(0);
  });

  it('moves a finished stroke into the saved fog, after the last one', async () => {
    await goLive(PAT, false);
    client.setQueryData(queryKeys.fog(MAP), [saved()]);
    const { result } = renderHook(() => useLiveFog(MAP), { wrapper });
    hear(fogEvent());
    hear(fogEvent({ kind: 'final' }));

    expect(result.current.size).toBe(0);
    expect(client.getQueryData(queryKeys.fog(MAP))).toEqual([
      saved(),
      {
        id: KEY,
        seq: 4,
        groupId: null,
        mode: 'reveal',
        radius: 40,
        points: [
          [10, 10],
          [20, 20],
        ],
      },
    ]);
  });

  it('does not add a finished stroke twice, or to a fog it has not read yet', async () => {
    await goLive(PAT, false);
    renderHook(() => useLiveFog(MAP), { wrapper });
    hear(fogEvent({ kind: 'final' }));
    expect(client.getQueryData(queryKeys.fog(MAP))).toBeUndefined();

    client.setQueryData(queryKeys.fog(MAP), [saved({ id: KEY, seq: 1 })]);
    hear(fogEvent({ kind: 'final' }));
    expect(client.getQueryData(queryKeys.fog(MAP))).toEqual([saved({ id: KEY, seq: 1 })]);
  });

  it('numbers the first stroke of an empty fog 1', async () => {
    await goLive(PAT, false);
    client.setQueryData(queryKeys.fog(MAP), []);
    renderHook(() => useLiveFog(MAP), { wrapper });
    hear(fogEvent({ kind: 'final' }));
    expect(client.getQueryData<SavedFogStroke[]>(queryKeys.fog(MAP))?.[0]?.seq).toBe(1);
  });

  it('forgets strokes in progress and reads the map again on a reload', async () => {
    await goLive(PAT, false);
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useLiveFog(MAP), { wrapper });
    hear(fogEvent());
    hear(fogEvent({ strokeKey: KEY2 }));
    expect(result.current.size).toBe(2);

    hear(fogEvent({ kind: 'reload', strokeKey: KEY2 }));
    expect(result.current.size).toBe(0);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['maps', MAP] });
  });
});

describe('useFogBroadcast', () => {
  const groups = [group(RED, [PAT_CHAR, DM_CHAR]), group(BLUE, [ANA_CHAR])];

  async function broadcaster(forMap: CampaignMap | undefined) {
    const live = await goLive(DM, true);
    const send = vi.spyOn(live, 'sendBatched').mockReturnValue(undefined);
    const { result } = renderHook(() => useFogBroadcast(CAMPAIGN, forMap, groups), { wrapper });
    return { send, broadcast: result.current };
  }

  it('sends a shared fog stroke to the whole table when players can see the map', async () => {
    const { send, broadcast } = await broadcaster(map());
    broadcast(fogEvent());
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('campaign', 'fog_stroke', fogEvent().strokeKey, fogEvent());
  });

  it('keeps a stroke on a hidden map to itself', async () => {
    const { send, broadcast } = await broadcaster(map({ visibleToPlayers: false }));
    broadcast(fogEvent());
    expect(send).not.toHaveBeenCalled();
  });

  it('sends a reload to the whole table even for a hidden map', async () => {
    const { send, broadcast } = await broadcaster(map({ visibleToPlayers: false, fogMode: 'per_group' }));
    broadcast(fogEvent({ kind: 'reload', groupId: RED }));
    expect(send).toHaveBeenCalledWith(
      'campaign',
      'fog_stroke',
      fogEvent().strokeKey,
      fogEvent({ kind: 'reload', groupId: RED }),
    );
  });

  it('in per-group mode tells only the group’s own players, never the sender', async () => {
    const { send, broadcast } = await broadcaster(map({ fogMode: 'per_group' }));
    broadcast(fogEvent({ groupId: RED }));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({ user: PAT }, 'fog_stroke', fogEvent().strokeKey, fogEvent({ groupId: RED }));

    send.mockClear();
    broadcast(fogEvent({ groupId: BLUE }));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({ user: ANA }, 'fog_stroke', fogEvent().strokeKey, fogEvent({ groupId: BLUE }));
  });

  it('in per-group mode sends a stroke for a group it does not know to nobody', async () => {
    const { send, broadcast } = await broadcaster(map({ fogMode: 'per_group' }));
    broadcast(fogEvent({ groupId: KEY2 }));
    expect(send).not.toHaveBeenCalled();
  });

  it('in per-group mode treats a stroke with no group as the shared fog', async () => {
    const { send, broadcast } = await broadcaster(map({ fogMode: 'per_group' }));
    broadcast(fogEvent({ groupId: null }));
    expect(send).toHaveBeenCalledWith('campaign', 'fog_stroke', fogEvent().strokeKey, fogEvent({ groupId: null }));
  });

  it('does nothing without a map or outside a live campaign', async () => {
    const { send, broadcast } = await broadcaster(undefined);
    broadcast(fogEvent());
    expect(send).not.toHaveBeenCalled();

    act(() => release?.());
    release = undefined;
    setRealtimeTransport(fake.connect(DM));
    const offline = renderHook(() => useFogBroadcast(CAMPAIGN, map(), groups), { wrapper });
    expect(() => offline.result.current(fogEvent())).not.toThrow();
  });

  it('players actually hear what is sent to them', async () => {
    // the real send path, end to end through the fake campaign
    const pat = new CampaignRealtime(fake.connect(PAT), {
      campaignId: CAMPAIGN,
      userId: PAT,
      isDm: false,
    });
    others.push(pat);
    await pat.start();
    const heard = vi.fn();
    pat.on('fog_stroke', heard);
    await goLive(DM, true);
    const { result } = renderHook(() => useFogBroadcast(CAMPAIGN, map({ fogMode: 'per_group' }), groups), {
      wrapper,
    });
    await act(async () => result.current(fogEvent({ groupId: RED })));
    act(() => fake.flush());
    expect(heard).toHaveBeenCalledWith(fogEvent({ groupId: RED }), expect.objectContaining({ sender: DM }));
  });
});

describe('DM fog changes', () => {
  it('adds a saved stroke to the fog on screen', async () => {
    vi.mocked(fogApi.addFogStroke).mockResolvedValue(saved({ id: 'new', seq: 4 }));
    client.setQueryData(queryKeys.fog(MAP), [saved()]);
    const { result } = renderHook(() => useAddFogStroke(MAP), { wrapper });
    const stroke = { mode: 'hide' as const, radius: 10, points: [[0, 0]] as [number, number][] };
    await act(() => result.current.mutateAsync({ groupId: RED, stroke }));
    expect(fogApi.addFogStroke).toHaveBeenCalledWith(MAP, RED, stroke);
    expect(client.getQueryData(queryKeys.fog(MAP))).toEqual([saved(), saved({ id: 'new', seq: 4 })]);
  });

  it('starts the fog with the saved stroke when none was read yet', async () => {
    vi.mocked(fogApi.addFogStroke).mockResolvedValue(saved({ id: 'new' }));
    const { result } = renderHook(() => useAddFogStroke(MAP), { wrapper });
    await act(() => result.current.mutateAsync({ groupId: null, stroke: saved() }));
    expect(client.getQueryData(queryKeys.fog(MAP))).toEqual([saved({ id: 'new' })]);
  });

  it('clears a fog and reads it again', async () => {
    vi.mocked(fogApi.clearFog).mockResolvedValue();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useClearFog(MAP), { wrapper });
    await act(() => result.current.mutateAsync({ groupId: BLUE, mode: 'reveal' }));
    expect(fogApi.clearFog).toHaveBeenCalledWith(MAP, BLUE, 'reveal');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.fog(MAP) });
  });

  it('replaces a fog’s history and reads it again', async () => {
    vi.mocked(fogApi.replaceFog).mockResolvedValue(undefined as never);
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useReplaceFog(MAP), { wrapper });
    const strokes = [saved()];
    await act(() => result.current.mutateAsync({ groupId: null, strokes }));
    expect(fogApi.replaceFog).toHaveBeenCalledWith(MAP, null, strokes);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.fog(MAP) });
  });

  it('turns a map’s fog on and reads the map again', async () => {
    vi.mocked(mapsApi.setMapFog).mockResolvedValue(map({ fogMode: 'per_group' }));
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useSetMapFog(), { wrapper });
    await act(() => result.current.mutateAsync({ mapId: MAP, enabled: true, mode: 'per_group' }));
    expect(mapsApi.setMapFog).toHaveBeenCalledWith(MAP, { enabled: true, mode: 'per_group' });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['maps', MAP] });
  });

  it('leaves the fog alone when saving fails', async () => {
    vi.mocked(fogApi.addFogStroke).mockRejectedValue(new Error('denied'));
    client.setQueryData(queryKeys.fog(MAP), [saved()]);
    const { result } = renderHook(() => useAddFogStroke(MAP), { wrapper });
    await act(async () => {
      await expect(result.current.mutateAsync({ groupId: null, stroke: saved() })).rejects.toThrow('denied');
    });
    expect(client.getQueryData(queryKeys.fog(MAP))).toEqual([saved()]);
  });
});
