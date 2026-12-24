import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DmModeIndicator } from '../../components/DmModeIndicator';
import * as campaignsApi from '../../data/campaigns';
import { DataError } from '../../data/errors';
import type { CampaignMap } from '../../data/maps';
import * as mapsApi from '../../data/maps';
import * as membersApi from '../../data/members';
import * as notesApi from '../../data/pinSecrets';
import type { Pin } from '../../data/pins';
import * as pinsApi from '../../data/pins';
import type { Region } from '../../data/regions';
import * as regionsApi from '../../data/regions';
import * as contentApi from '../../data/regionContent';
import type { SpawnPin } from '../../data/spawnPins';
import * as weatherApi from '../../data/weather';
import * as calendarApi from '../../data/calendar';
import * as spawnApi from '../../data/spawnPins';
import * as groupsApi from '../../data/partyGroups';
import * as tokensApi from '../../data/groupTokens';
import * as fogApi from '../../data/fog';
import * as pingsApi from '../../data/pings';
import * as lightApi from '../../data/light';
import * as trapsApi from '../../data/traps';
import { AuthContext, type AuthState } from '../../auth/authContext';
import { openCampaignRealtime, setRealtimeTransport } from '../../lib/realtime';
import { createFakeCampaign, type FakeCampaign } from '../../test/fakeRealtime';
import { axeViolations } from '../../test/axe';
import { aGroup } from '../../test/groupFixtures';
import { setViewport } from '../../test/viewport';
import * as charactersApi from '../../data/characters';
import { useHereSheet } from '../../state/hereSheet';
import { useDmModeStore } from '../../state/dmModeStore';
import { useMapModeStore } from '../../state/mapMode';
import type { MapCanvasProps } from './MapCanvas';
import { MapViewPage } from './MapViewPage';

// Leaflet needs a real layout engine, so the canvas is replaced by buttons: one per pin it was given,
// and one that "clicks the map" at (120, 80).
vi.mock('./MapCanvas', () => ({
  MapCanvas: ({
    pins,
    weatherZones = [],
    canEditZones,
    zoneDrawMode,
    onDrawZone,
    onSelectPin,
    addMode,
    onPlace,
    imageUrl,
    canMovePins,
    onMovePin,
    subMapPinIds,
    onEnterSubMap,
    subMapRegionIds,
    onEnterRegionMap,
    regions,
    onSelectRegion,
    drawMode,
    onDrawRegion,
    canEditRegions,
    onChangeRegion,
    measuring,
    onMeasurePoint,
    gridCellPx,
    spawnPins,
    onSelectSpawnPin,
    spawnMode,
    onPlaceSpawnPin,
    groupTokens = [],
    onSelectGroup,
    canMoveGroups,
    onMoveGroup,
    entranceCounts,
    fog,
    brush,
    onBrushStroke,
    pings = [],
    pingMode,
    onPing,
    light,
    lightMode,
    onPlaceLight,
    traps = [],
    trapMode,
    onTrapClick,
  }: MapCanvasProps) => (
    <div
      data-testid="map"
      data-image={imageUrl}
      data-adding={String(addMode)}
      data-drawing={String(drawMode)}
      data-grid={String(gridCellPx)}
      data-spawning={String(spawnMode)}
      data-pinging={String(!!pingMode)}
      data-light={light ? `${light.ambient}:${light.lights.length}` : 'none'}
      data-traps={traps.map(t => `${t.name}:${t.state ?? 'found'}`).join(',')}
    >
      {trapMode && onTrapClick && <button onClick={() => onTrapClick({ x: 400, y: 300 })}>place a trap</button>}
      {lightMode && onPlaceLight && <button onClick={() => onPlaceLight({ x: 400, y: 300 })}>place a light</button>}
      {onPing && <button onClick={() => onPing({ x: 120, y: 80 })}>ping the map</button>}
      {pings.map(p => (
        <span key={p.key}>{`ripple: ${p.name} (${p.colour}) at ${p.x},${p.y}`}</span>
      ))}
      {spawnPins.map(sp => (
        <button key={sp.id} onClick={() => onSelectSpawnPin(sp.id)}>{`spawn: ${sp.label}`}</button>
      ))}
      {spawnMode && <button onClick={() => onPlaceSpawnPin({ x: 120, y: 80 })}>spawn click</button>}
      {measuring && (
        <>
          <button onClick={() => onMeasurePoint({ x: 0, y: 500 })}>measure from the west edge</button>
          <button onClick={() => onMeasurePoint({ x: 2000, y: 500 })}>measure to the east edge</button>
        </>
      )}
      {regions.map(r => (
        <span key={r.id}>
          <button onClick={() => onSelectRegion(r.id)}>{`region: ${r.name}`}</button>
          {subMapRegionIds.has(r.id) && (
            <button onClick={() => onEnterRegionMap(r.id)}>{`enter region: ${r.name}`}</button>
          )}
          {canEditRegions && (
            <button onClick={() => onChangeRegion(r.id, { cx: 500, cy: 400 })}>{`move region: ${r.name}`}</button>
          )}
        </span>
      ))}
      {zoneDrawMode && <button onClick={() => onDrawZone({ cx: 640, cy: 410, radius: 180 })}>draw zone</button>}
      {weatherZones.map(z => (
        <span
          key={z.id}
        >{`zone: ${z.name} (${z.condition})${canEditZones ? ' editable' : ''}${z.showBorder ? ' bordered' : ''}`}</span>
      ))}
      {drawMode && <button onClick={() => onDrawRegion({ cx: 600, cy: 500, radius: 150 })}>draw region</button>}
      {pins.map(p => (
        <span key={p.id}>
          <button data-pos={`${p.x},${p.y}`} onClick={() => onSelectPin(p.id)}>{`pin: ${p.title}`}</button>
          {canMovePins && <button onClick={() => onMovePin(p.id, { x: 300, y: 200 })}>{`move: ${p.title}`}</button>}
          {subMapPinIds.has(p.id) && <button onClick={() => onEnterSubMap(p.id)}>{`enter: ${p.title}`}</button>}
        </span>
      ))}
      <button onClick={() => onPlace({ x: 120, y: 80 })}>map click</button>
      {groupTokens.map(t => (
        <span key={t.id}>
          <button
            data-pos={`${t.x},${t.y}`}
            onClick={() => onSelectGroup?.(t.id)}
          >{`token: ${t.name} (${t.count})`}</button>
          {canMoveGroups && (
            <>
              <button onClick={() => onMoveGroup?.(t.id, { x: t.x + 10, y: t.y }, false)}>{`nudge: ${t.name}`}</button>
              <button
                onClick={() => onMoveGroup?.(t.id, { x: 100, y: 100 }, true)}
              >{`drop on the sands: ${t.name}`}</button>
              <button
                onClick={() => onMoveGroup?.(t.id, { x: 900, y: 700 }, true)}
              >{`drop in the open: ${t.name}`}</button>
            </>
          )}
        </span>
      ))}
      {entranceCounts && [...entranceCounts].map(([key, n]) => <span key={key}>{`${key} has ${n} inside`}</span>)}
      {fog && (
        <span data-testid="fog">{`fog: ${fog.strokes.map(st => `${st.mode}@${st.points.length}`).join(' ') || 'all hidden'} (${fog.dm ? 'dm' : 'player'})`}</span>
      )}
      {brush && onBrushStroke && (
        <button
          onClick={() => {
            onBrushStroke([[10, 10]], false);
            onBrushStroke(
              [
                [10, 10],
                [20, 20],
                [30, 30],
              ],
              true,
            );
          }}
        >{`brush (${brush.radius})`}</button>
      )}
    </div>
  ),
}));
vi.mock('../../lib/storage', () => ({ mapImageStore: { getUrl: vi.fn(async () => 'blob:the-map') } }));
// keep the real validation; mock only the calls that reach the server
vi.mock('../../data/pins', async importOriginal => ({
  ...(await importOriginal<typeof import('../../data/pins')>()),
  listPins: vi.fn(),
  createPin: vi.fn(),
  updatePin: vi.fn(),
  deletePin: vi.fn(),
}));
vi.mock('../../data/regions', async importOriginal => ({
  ...(await importOriginal<typeof import('../../data/regions')>()),
  listRegions: vi.fn(),
  createRegion: vi.fn(),
  updateRegion: vi.fn(),
  deleteRegion: vi.fn(),
}));
vi.mock('../../data/pinSecrets');
vi.mock('../../data/regionContent', async importOriginal => ({
  ...(await importOriginal<typeof import('../../data/regionContent')>()),
  listRegionContent: vi.fn(async () => []),
}));
vi.mock('../../data/spawnPins');
vi.mock('../../data/weather', async importOriginal => ({
  ...(await importOriginal<typeof import('../../data/weather')>()),
  listWeatherZones: vi.fn(),
  listWeatherDays: vi.fn(),
  listLinkPoints: vi.fn(),
  createWeatherZone: vi.fn(),
}));
vi.mock('../../data/calendar');
vi.mock('../../data/partyGroups', async importOriginal => ({
  ...(await importOriginal<typeof import('../../data/partyGroups')>()),
  listGroups: vi.fn(async () => []),
  createGroup: vi.fn(),
}));
vi.mock('../../data/groupTokens', async importOriginal => ({
  ...(await importOriginal<typeof import('../../data/groupTokens')>()),
  getSpotlight: vi.fn(async () => null),
  listEntranceCounts: vi.fn(async () => new Map()),
  listMemberVitals: vi.fn(async () => []),
  placeGroup: vi.fn(async () => []),
  setSpotlight: vi.fn(),
}));
vi.mock('../../data/fog', async importOriginal => ({
  ...(await importOriginal<typeof import('../../data/fog')>()),
  listFogStrokes: vi.fn(async () => []),
  addFogStroke: vi.fn(async (_map: string, groupId: string | null, stroke: object) => ({
    ...stroke,
    id: 'saved',
    groupId,
    seq: 99,
  })),
  clearFog: vi.fn(),
  replaceFog: vi.fn(),
}));
vi.mock('../../data/characters', async importOriginal => ({
  ...(await importOriginal<typeof import('../../data/characters')>()),
  listCharacters: vi.fn(async () => []),
}));
vi.mock('../../data/maps');
// P6-9: no journeys on these maps
vi.mock('../../data/travel', async importOriginal => ({
  ...(await importOriginal<typeof import('../../data/travel')>()),
  listRoutes: vi.fn(async () => []),
  listTravelDays: vi.fn(async () => []),
}));
// P6-10: no lights on these maps unless a test places one
vi.mock('../../data/light', async importOriginal => ({
  ...(await importOriginal<typeof import('../../data/light')>()),
  listLights: vi.fn(async () => []),
  addLight: vi.fn(async () => ({})),
  setAmbientLight: vi.fn(async () => undefined),
}));
// P6-11: no traps unless a test places one
vi.mock('../../data/traps', async importOriginal => ({
  ...(await importOriginal<typeof import('../../data/traps')>()),
  listTraps: vi.fn(async () => []),
  listFoundTraps: vi.fn(async () => []),
  listTrapPrompts: vi.fn(async () => []),
  listTrapLog: vi.fn(async () => []),
  addTrap: vi.fn(async () => 't1'),
  requestDisarm: vi.fn(async () => 'r1'),
  checkTraps: vi.fn(async () => ({ found: ['Dart trap'], triggered: [] })),
}));
vi.mock('../../data/campaigns');
vi.mock('../../data/members');
vi.mock('../../data/pings');

const map: CampaignMap = {
  id: 'm1',
  campaignId: 'c1',
  name: 'Port Vellum',
  imagePath: 'c1/port.png',
  width: 2000,
  height: 1500,
  visibleToPlayers: true,
  fogMode: 'shared',
  fogEnabled: false,
  parentPinId: null,
  parentRegionId: null,
  createdAt: '',
  tools: { scaleWidth: null, scaleUnit: 'mi', northDegrees: 0, gridSize: null },
  ambientLight: 'bright',
};
const pin = (over: Partial<Pin>): Pin => ({
  id: 'p',
  mapId: 'm1',
  type: 'location',
  title: 'Pin',
  x: 10,
  y: 10,
  color: '#8E2A22',
  size: 32,
  visibleToPlayers: true,
  description: '',
  history: '',
  traits: [],
  tags: [],
  musicUrl: null,
  ...over,
});
const tavern = pin({ id: 'p1', title: 'The Drowned Rat', description: 'A harbour tavern', tags: ['inn'] });
const lair = pin({ id: 'p2', title: 'Smugglers’ cave', visibleToPlayers: false, type: 'faction' });

// people, as UUIDs because live events carry their ids
const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ANA = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const DEE = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
let me = ME;

function signInAs(role: 'dm' | 'player') {
  me = role === 'dm' ? DEE : ME;
  vi.mocked(membersApi.getMyRole).mockResolvedValue(role);
  vi.mocked(membersApi.listMembers).mockResolvedValue([
    { userId: DEE, role: 'dm', joinedAt: '2026-01-01T00:00:00Z', displayName: 'Dee', avatarUrl: null },
    { userId: ME, role: 'player', joinedAt: '2026-01-02T00:00:00Z', displayName: 'Pat', avatarUrl: null },
    { userId: ANA, role: 'player', joinedAt: '2026-01-03T00:00:00Z', displayName: 'Ana', avatarUrl: null },
  ]);
  vi.mocked(pingsApi.listPingMutes).mockResolvedValue([]);
  vi.mocked(campaignsApi.getCampaign).mockResolvedValue({
    id: 'c1',
    name: 'The Sunken Crown',
    rulesEdition: '2024',
    nextSessionAt: null,
    gameSeconds: 0,
    createdAt: '',
  });
  vi.mocked(mapsApi.getMap).mockResolvedValue(map);
  // what the database would return: hidden pins only for a DM who asks for them
  vi.mocked(pinsApi.listPins).mockImplementation(async (_id, { includeHidden }) =>
    role === 'dm' && includeHidden ? [tavern, lair] : [tavern],
  );
  vi.mocked(notesApi.getPinNotes).mockResolvedValue('The cave floods at high tide');
  vi.mocked(mapsApi.listSubMaps).mockResolvedValue({ byPin: new Map(), byRegion: new Map() });
  vi.mocked(mapsApi.listAllMaps).mockResolvedValue([]);
  vi.mocked(spawnApi.listSpawnPins).mockResolvedValue([]);
  vi.mocked(weatherApi.listWeatherZones).mockResolvedValue([]);
  vi.mocked(weatherApi.listWeatherDays).mockResolvedValue([]);
  vi.mocked(weatherApi.listLinkPoints).mockResolvedValue({});
  vi.mocked(calendarApi.getCalendar).mockResolvedValue(null);
  vi.mocked(contentApi.listRegionContent).mockResolvedValue([]);
  vi.mocked(mapsApi.getMapTrail).mockResolvedValue([]);
  vi.mocked(regionsApi.listRegions).mockImplementation(async (_id, { includeHidden }) =>
    role === 'dm' && includeHidden ? [sands, wraithwood] : [sands],
  );
}

const region = (over: Partial<Region>): Region => ({
  id: 'r',
  mapId: 'm1',
  name: 'Region',
  cx: 100,
  cy: 100,
  radius: 50,
  terrain: 'grassland',
  weather: 'clear',
  description: '',
  visibleToPlayers: true,
  ...over,
});
const sands = region({ id: 'r1', name: 'The Glass Sands', terrain: 'desert', weather: 'extreme_heat' });
const wraithwood = region({
  id: 'r2',
  name: 'Wraithwood',
  terrain: 'boreal_forest',
  weather: 'snow',
  visibleToPlayers: false,
});

const sessionOf = (id: string) =>
  ({ user: { id, email: 'someone@example.test' } }) as NonNullable<AuthState['session']>;

function renderMap(mapId = 'm1', search = '') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={{ session: sessionOf(me), loading: false, signOut: async () => {} }}>
        <MemoryRouter initialEntries={[`/campaigns/c1/maps/${mapId}${search}`]}>
          <DmModeIndicator />
          <Routes>
            <Route path="/campaigns/:campaignId/maps/:mapId" element={<MapViewPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  useDmModeStore.setState({ dmMode: true });
  useMapModeStore.setState({ modes: {} });
});

describe('map view as a player (acceptance 2)', () => {
  it('shows the map and the visible pin only, and never asks for hidden data or DM notes', async () => {
    signInAs('player');
    const user = userEvent.setup();
    renderMap();

    expect(await screen.findByRole('button', { name: 'pin: The Drowned Rat' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Smugglers/ })).not.toBeInTheDocument();
    expect(screen.getByTestId('map')).toHaveAttribute('data-image', 'blob:the-map');
    expect(mapsApi.getMap).toHaveBeenCalledWith('m1', { includeHidden: false });
    expect(pinsApi.listPins).toHaveBeenCalledWith('m1', { includeHidden: false });
    expect(pinsApi.listPins).not.toHaveBeenCalledWith('m1', { includeHidden: true });

    await user.click(screen.getByRole('button', { name: 'pin: The Drowned Rat' }));
    const panel = screen.getByRole('complementary', { name: 'Pin: The Drowned Rat' });
    expect(within(panel).getByText('A harbour tavern')).toBeInTheDocument();
    expect(within(panel).getByText('inn')).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: /Save pin/ })).not.toBeInTheDocument();
    expect(within(panel).queryByText(/DM notes/)).not.toBeInTheDocument();
    expect(notesApi.getPinNotes).not.toHaveBeenCalled();
  });

  it('a [[link]] to a pin (?pin=) opens the map with that pin selected (P4-7)', async () => {
    signInAs('player');
    renderMap('m1', '?pin=p1');
    expect(await screen.findByRole('complementary', { name: 'Pin: The Drowned Rat' })).toBeInTheDocument();
  });

  it('has no DM tools, no DM switch and no DM badge', async () => {
    signInAs('player');
    renderMap();
    await screen.findByTestId('map');
    expect(screen.queryByRole('toolbar', { name: 'Map tools' })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: /DM mode/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('note', { name: 'DM mode is on' })).not.toBeInTheDocument();
  });

  it('is told plainly when the map is hidden or gone', async () => {
    signInAs('player');
    vi.mocked(mapsApi.getMap).mockRejectedValue(new DataError('not-found', 'We could not find that map.'));
    renderMap();
    expect(await screen.findByRole('alert')).toHaveTextContent('We could not find that map.');
    expect(screen.getByRole('link', { name: 'The Sunken Crown' })).toHaveAttribute('href', '/campaigns/c1/maps');
  });
});

describe('map view as a DM (acceptance 1)', () => {
  it('shows hidden pins, the DM badge, and a breadcrumb back to the campaign', async () => {
    signInAs('dm');
    renderMap();
    expect(await screen.findByRole('button', { name: 'pin: Smugglers’ cave' })).toBeInTheDocument();
    expect(screen.getByRole('note', { name: 'DM mode is on' })).toBeInTheDocument();
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(crumbs).getByRole('link', { name: 'The Sunken Crown' })).toBeInTheDocument();
    expect(within(crumbs).getByText('Port Vellum')).toHaveAttribute('aria-current', 'page');
  });

  it('places a new pin by clicking "Add pin" then the map, and opens it', async () => {
    signInAs('dm');
    const created = pin({ id: 'p3', title: 'New pin', visibleToPlayers: false, x: 120, y: 80 });
    vi.mocked(pinsApi.createPin).mockResolvedValue(created);
    const user = userEvent.setup();
    renderMap();
    await screen.findByTestId('map');

    await user.click(screen.getByRole('button', { name: 'Add pin' }));
    expect(screen.getByTestId('map')).toHaveAttribute('data-adding', 'true');
    vi.mocked(pinsApi.listPins).mockResolvedValue([tavern, lair, created]);
    await user.click(screen.getByRole('button', { name: 'map click' }));

    expect(pinsApi.createPin).toHaveBeenCalledWith('m1', { x: 120, y: 80 }, undefined);
    expect(await screen.findByRole('complementary', { name: 'Pin: New pin' })).toBeInTheDocument();
    expect(screen.getByTestId('map')).toHaveAttribute('data-adding', 'false');
  });

  it('edits the fields and the DM notes, saving notes only through pin_secrets', async () => {
    signInAs('dm');
    vi.mocked(pinsApi.updatePin).mockImplementation(async (_id, changes) => ({ ...lair, ...changes }) as Pin);
    vi.mocked(notesApi.savePinNotes).mockImplementation(async (_id, notes) => notes);
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'pin: Smugglers’ cave' }));

    const panel = screen.getByRole('complementary', { name: 'Pin: Smugglers’ cave' });
    const notes = await within(panel).findByRole('textbox', { name: /DM notes/ });
    await waitFor(() => expect(notes).toHaveValue('The cave floods at high tide'));
    expect(notesApi.getPinNotes).toHaveBeenCalledWith('p2');

    await user.clear(within(panel).getByRole('textbox', { name: 'Title' }));
    await user.type(within(panel).getByRole('textbox', { name: 'Title' }), 'Smugglers’ grotto');
    await user.type(within(panel).getByRole('textbox', { name: /Tags/ }), 'secret, coast');
    await user.click(within(panel).getByRole('switch', { name: /Visible to players/ }));
    await user.type(notes, ' — guarded by Maren');
    await user.click(within(panel).getByRole('button', { name: 'Save pin' }));

    await waitFor(() => expect(pinsApi.updatePin).toHaveBeenCalled());
    const [pinId, changes] = vi.mocked(pinsApi.updatePin).mock.calls[0];
    expect(pinId).toBe('p2');
    expect(changes).toMatchObject({ title: 'Smugglers’ grotto', tags: ['secret', 'coast'], visibleToPlayers: true });
    expect(changes).not.toHaveProperty('dmNotes');
    expect(notesApi.savePinNotes).toHaveBeenCalledWith('p2', 'The cave floods at high tide — guarded by Maren');
    expect(await within(panel).findByRole('status')).toHaveTextContent('Saved');
  });

  it('refuses a bad colour or a plain http music link before saving', async () => {
    signInAs('dm');
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'pin: The Drowned Rat' }));
    const panel = screen.getByRole('complementary', { name: /The Drowned Rat/ });

    const colour = within(panel).getByRole('textbox', { name: 'Colour' });
    await user.clear(colour);
    await user.type(colour, 'crimson');
    await user.click(within(panel).getByRole('button', { name: 'Save pin' }));
    expect(await within(panel).findByRole('alert')).toHaveTextContent('six hex digits');

    await user.clear(colour);
    await user.type(colour, '#8E2A22');
    await user.type(within(panel).getByRole('textbox', { name: /Music link/ }), 'http://bard.example/song.mp3');
    await user.click(within(panel).getByRole('button', { name: 'Save pin' }));
    expect(await within(panel).findByRole('alert')).toHaveTextContent('https://');
    expect(pinsApi.updatePin).not.toHaveBeenCalled();
  });

  it('deletes a pin only after confirming', async () => {
    signInAs('dm');
    vi.mocked(pinsApi.deletePin).mockResolvedValue();
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'pin: Smugglers’ cave' }));
    const panel = screen.getByRole('complementary', { name: /Smugglers/ });

    await user.click(within(panel).getByRole('button', { name: 'Delete pin' }));
    expect(pinsApi.deletePin).not.toHaveBeenCalled();
    await user.click(within(panel).getByRole('button', { name: 'Keep' }));
    await user.click(within(panel).getByRole('button', { name: 'Delete pin' }));
    vi.mocked(pinsApi.listPins).mockResolvedValue([tavern]);
    await user.click(within(panel).getByRole('button', { name: 'Yes, delete' }));

    expect(pinsApi.deletePin).toHaveBeenCalledWith('p2');
    await waitFor(() => expect(screen.queryByRole('complementary')).not.toBeInTheDocument());
  });
});

describe('DM previewing as a player (acceptance 3)', () => {
  it('turning DM mode off makes the same requests a player makes: no hidden pins, no notes', async () => {
    signInAs('dm');
    const user = userEvent.setup();
    renderMap();
    await screen.findByRole('button', { name: 'pin: Smugglers’ cave' });

    await user.click(screen.getByRole('switch', { name: /DM mode/ }));

    await waitFor(() => expect(screen.queryByRole('button', { name: /Smugglers/ })).not.toBeInTheDocument());
    expect(pinsApi.listPins).toHaveBeenLastCalledWith('m1', { includeHidden: false });
    expect(mapsApi.getMap).toHaveBeenLastCalledWith('m1', { includeHidden: false });
    expect(screen.queryByRole('toolbar', { name: 'Map tools' })).not.toBeInTheDocument();
    expect(screen.queryByRole('note', { name: 'DM mode is on' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'pin: The Drowned Rat' }));
    expect(screen.queryByRole('textbox', { name: /DM notes/ })).not.toBeInTheDocument();
    expect(notesApi.getPinNotes).not.toHaveBeenCalled();
  });

  it('closes a hidden pin’s panel when DM mode goes off', async () => {
    signInAs('dm');
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'pin: Smugglers’ cave' }));
    expect(screen.getByRole('complementary')).toBeInTheDocument();
    await user.click(screen.getByRole('switch', { name: /DM mode/ }));
    await waitFor(() => expect(screen.queryByRole('complementary')).not.toBeInTheDocument());
  });
});

describe('maps beneath pins', () => {
  const kingdom = {
    id: 'm-kingdom',
    name: 'The Kingdom',
    imagePath: 'c1/k.png',
    visibleToPlayers: true,
    createdAt: '',
    parentPinId: 'p1',
    parentRegionId: null,
  };

  it('a pin with a map beneath shows an Enter link, and entering opens that map', async () => {
    signInAs('player');
    vi.mocked(mapsApi.listSubMaps).mockResolvedValue({ byPin: new Map([['p1', kingdom]]), byRegion: new Map() });
    const user = userEvent.setup();
    renderMap();

    await user.click(await screen.findByRole('button', { name: 'pin: The Drowned Rat' }));
    const enter = await screen.findByRole('link', { name: 'Enter The Kingdom' });
    expect(enter).toHaveAttribute('href', '/campaigns/c1/maps/m-kingdom');
    expect(mapsApi.listSubMaps).toHaveBeenCalledWith(
      { pinIds: ['p1'], regionIds: [sands.id] },
      { includeHidden: false },
    );

    vi.mocked(mapsApi.getMap).mockResolvedValue({ ...map, id: 'm-kingdom', name: 'The Kingdom', parentPinId: 'p1' });
    vi.mocked(mapsApi.getMapTrail).mockResolvedValue([{ mapId: 'm1', name: 'Port Vellum' }]);
    await user.click(screen.getByRole('button', { name: 'enter: The Drowned Rat' })); // the double-click
    const crumbs = await screen.findByRole('navigation', { name: 'Breadcrumb' });
    await waitFor(() => expect(within(crumbs).getByText('The Kingdom')).toHaveAttribute('aria-current', 'page'));
    expect(within(crumbs).getByRole('link', { name: 'Port Vellum' })).toHaveAttribute('href', '/campaigns/c1/maps/m1');
    expect(mapsApi.getMap).toHaveBeenLastCalledWith('m-kingdom', { includeHidden: false });
  });

  it('a DM can link a detail map beneath a location pin, but not beneath other types', async () => {
    signInAs('dm');
    const user = userEvent.setup();
    renderMap();

    await user.click(await screen.findByRole('button', { name: 'pin: The Drowned Rat' })); // location
    await user.click(await screen.findByRole('button', { name: 'Link detail map' }));
    await user.click(screen.getByRole('button', { name: 'Upload a new map' }));
    expect(screen.getByRole('form', { name: 'A detail map beneath The Drowned Rat' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'pin: Smugglers’ cave' })); // faction
    await screen.findByRole('complementary', { name: /Smugglers/ });
    expect(screen.queryByRole('button', { name: 'Link detail map' })).not.toBeInTheDocument();
  });

  it('the option follows the Type picked in the editor, before saving', async () => {
    signInAs('dm');
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'pin: The Drowned Rat' })); // location
    const panel = await screen.findByRole('complementary', { name: /The Drowned Rat/ });
    await within(panel).findByRole('button', { name: 'Link detail map' });

    await user.selectOptions(within(panel).getByRole('combobox', { name: 'Type' }), 'character');
    expect(within(panel).queryByRole('button', { name: 'Link detail map' })).not.toBeInTheDocument();
    await user.selectOptions(within(panel).getByRole('combobox', { name: 'Type' }), 'location');
    expect(within(panel).getByRole('button', { name: 'Link detail map' })).toBeInTheDocument();

    // the faction pin starts from its own saved type, not the one picked for the tavern
    await user.click(screen.getByRole('button', { name: 'pin: Smugglers’ cave' }));
    await screen.findByRole('complementary', { name: /Smugglers/ });
    expect(screen.queryByRole('button', { name: 'Link detail map' })).not.toBeInTheDocument();
  });

  it('players never get the option', async () => {
    signInAs('player');
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'pin: The Drowned Rat' }));
    expect(screen.queryByRole('button', { name: 'Link detail map' })).not.toBeInTheDocument();
  });

  it('warns that the map beneath is kept when its pin is deleted', async () => {
    signInAs('dm');
    vi.mocked(mapsApi.listSubMaps).mockResolvedValue({ byPin: new Map([['p1', kingdom]]), byRegion: new Map() });
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'pin: The Drowned Rat' }));
    await screen.findByRole('link', { name: 'Enter The Kingdom' });
    await user.click(screen.getByRole('button', { name: 'Delete pin' }));
    expect(screen.getByText(/The Kingdom, is kept as a separate hidden map/)).toBeInTheDocument();
  });
});

describe('layered maps (P3-1)', () => {
  const oasis = {
    id: 'm-oasis',
    name: 'Oasis of Sefir',
    imagePath: 'c1/oasis.png',
    visibleToPlayers: true,
    createdAt: '',
    parentPinId: null,
    parentRegionId: 'r1',
  };
  const linkable = (id: string, name: string, over: Partial<mapsApi.LinkableMap> = {}): mapsApi.LinkableMap => ({
    id,
    name,
    imagePath: `c1/${id}.png`,
    visibleToPlayers: true,
    createdAt: '',
    parentPinId: null,
    parentRegionId: null,
    ...over,
  });

  it('a region with a detail map shows an Enter link, and a double-click enters it', async () => {
    signInAs('player');
    vi.mocked(mapsApi.listSubMaps).mockResolvedValue({ byPin: new Map(), byRegion: new Map([['r1', oasis]]) });
    const user = userEvent.setup();
    renderMap();

    await user.click(await screen.findByRole('button', { name: 'region: The Glass Sands' }));
    const panel = await screen.findByRole('complementary', { name: 'Region: The Glass Sands' });
    expect(within(panel).getByRole('link', { name: 'Enter Oasis of Sefir' })).toHaveAttribute(
      'href',
      '/campaigns/c1/maps/m-oasis',
    );
    expect(within(panel).queryByRole('button', { name: 'Unlink' })).not.toBeInTheDocument();

    vi.mocked(mapsApi.getMap).mockResolvedValue({
      ...map,
      id: 'm-oasis',
      name: 'Oasis of Sefir',
      parentRegionId: 'r1',
    });
    vi.mocked(mapsApi.getMapTrail).mockResolvedValue([{ mapId: 'm1', name: 'Port Vellum' }]);
    await user.click(screen.getByRole('button', { name: 'enter region: The Glass Sands' }));
    const crumbs = await screen.findByRole('navigation', { name: 'Breadcrumb' });
    await waitFor(() => expect(within(crumbs).getByText('Oasis of Sefir')).toHaveAttribute('aria-current', 'page'));
    // a player's trail is asked for as a player
    expect(mapsApi.getMapTrail).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'm-oasis' }), {
      includeHidden: false,
    });
  });

  it('the breadcrumb links every map above; Up one level and Alt+Up go to the parent', async () => {
    signInAs('dm');
    vi.mocked(mapsApi.getMap).mockImplementation(async id =>
      id === 'm-hut'
        ? { ...map, id: 'm-hut', name: "Hermit's hut", parentPinId: 'p-hut' }
        : { ...map, id: 'm-wood', name: 'Mourning Wood', parentRegionId: 'r-wood' },
    );
    vi.mocked(mapsApi.getMapTrail).mockImplementation(async m =>
      m.id === 'm-hut'
        ? [
            { mapId: 'm-world', name: 'Sword Coast' },
            { mapId: 'm-wood', name: 'Mourning Wood' },
          ]
        : [{ mapId: 'm-world', name: 'Sword Coast' }],
    );
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <AuthContext.Provider value={{ session: sessionOf(me), loading: false, signOut: async () => {} }}>
          <MemoryRouter initialEntries={['/campaigns/c1/maps/m-hut']}>
            <Routes>
              <Route path="/campaigns/:campaignId/maps/:mapId" element={<MapViewPage />} />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>,
    );

    // the breadcrumb shown while the map loads is replaced, so wait for the trail before holding on to it
    await screen.findByRole('link', { name: 'Mourning Wood' });
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(
      within(crumbs)
        .getAllByRole('link')
        .map(a => a.textContent),
    ).toEqual(['The Sunken Crown', 'Sword Coast', 'Mourning Wood']);
    expect(within(crumbs).getByText("Hermit's hut")).toHaveAttribute('aria-current', 'page');
    const upLink = screen.getByRole('link', { name: 'Up one level' });
    expect(upLink).toHaveAttribute('href', '/campaigns/c1/maps/m-wood');
    expect(upLink).toHaveAttribute('aria-keyshortcuts', 'Alt+ArrowUp');

    // DM mode survives the trip up
    await user.keyboard('{Alt>}{ArrowUp}{/Alt}');
    await waitFor(() =>
      expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByText('Mourning Wood')).toHaveAttribute(
        'aria-current',
        'page',
      ),
    );
    expect(screen.getByRole('switch', { name: /DM mode/ })).toBeChecked();
    expect(mapsApi.getMapTrail).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'm-wood' }), {
      includeHidden: true,
    });
    expect(screen.getByRole('link', { name: 'Up one level' })).toHaveAttribute('href', '/campaigns/c1/maps/m-world');
  });

  it('a top-level map has no Up one level', async () => {
    signInAs('player');
    renderMap();
    await screen.findByRole('button', { name: 'pin: The Drowned Rat' });
    expect(screen.queryByRole('link', { name: 'Up one level' })).not.toBeInTheDocument();
  });

  it('a DM links an existing map beneath a region; this map and the maps above it are not offered', async () => {
    signInAs('dm');
    vi.mocked(mapsApi.getMapTrail).mockResolvedValue([{ mapId: 'm-world', name: 'Sword Coast' }]);
    vi.mocked(mapsApi.getMap).mockResolvedValue({ ...map, parentPinId: 'p-port' });
    vi.mocked(mapsApi.listAllMaps).mockResolvedValue([
      linkable('m-world', 'Sword Coast'),
      linkable('m1', 'Port Vellum', { parentPinId: 'p-port' }),
      linkable('m-oasis', 'Oasis of Sefir', { visibleToPlayers: false }),
    ]);
    vi.mocked(mapsApi.linkMap).mockResolvedValue({ ...map, id: 'm-oasis', parentRegionId: 'r1' });
    const user = userEvent.setup();
    renderMap();

    await user.click(await screen.findByRole('button', { name: 'region: The Glass Sands' }));
    const panel = await screen.findByRole('complementary', { name: 'Region: The Glass Sands' });
    await user.click(within(panel).getByRole('button', { name: 'Link detail map' }));
    const picker = await within(panel).findByRole('combobox', { name: 'An existing map' });
    expect(
      within(picker)
        .getAllByRole('option')
        .map(o => o.textContent),
    ).toEqual(['Choose a map…', 'Oasis of Sefir (top level, hidden)']);
    await user.selectOptions(picker, 'm-oasis');
    await user.click(within(panel).getByRole('button', { name: 'Link this map' }));
    await waitFor(() => expect(mapsApi.linkMap).toHaveBeenCalledWith('m-oasis', { kind: 'region', id: 'r1' }));
  });

  it('a DM unlinks a detail map; the refusal for a cycle is shown in plain words', async () => {
    signInAs('dm');
    vi.mocked(mapsApi.listSubMaps).mockResolvedValue({ byPin: new Map(), byRegion: new Map([['r1', oasis]]) });
    vi.mocked(mapsApi.linkMap).mockRejectedValue(
      new DataError('validation', 'A map cannot be placed beneath itself or one of its own detail maps.'),
    );
    const user = userEvent.setup();
    renderMap();

    await user.click(await screen.findByRole('button', { name: 'region: The Glass Sands' }));
    const panel = await screen.findByRole('complementary', { name: 'Region: The Glass Sands' });
    await user.click(await within(panel).findByRole('button', { name: 'Unlink' }));
    expect(mapsApi.linkMap).toHaveBeenCalledWith('m-oasis', null);
    expect(await within(panel).findByRole('alert')).toHaveTextContent(/beneath itself/);
  });

  it('warns that the detail map is kept when its region is deleted', async () => {
    signInAs('dm');
    vi.mocked(mapsApi.listSubMaps).mockResolvedValue({ byPin: new Map(), byRegion: new Map([['r1', oasis]]) });
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'region: The Glass Sands' }));
    const panel = await screen.findByRole('complementary', { name: 'Region: The Glass Sands' });
    await within(panel).findByRole('link', { name: 'Enter Oasis of Sefir' });
    await user.click(within(panel).getByRole('button', { name: 'Delete region' }));
    expect(within(panel).getByText(/Oasis of Sefir, is kept as a separate map/)).toBeInTheDocument();
  });
});

describe('region content and spawn pins stay with the DM (P3-2)', () => {
  const den: SpawnPin = { id: 'sp1', mapId: 'm1', x: 50, y: 60, kind: 'creature', label: 'Wolf den', contentId: null };

  it.each([
    ['a player', 'player' as const, true],
    ['a DM previewing as a player', 'dm' as const, false],
  ])('%s never requests region content or spawn pins', async (_who, role, dmMode) => {
    useDmModeStore.setState({ dmMode });
    signInAs(role);
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'region: The Glass Sands' }));
    const panel = await screen.findByRole('complementary', { name: 'Region: The Glass Sands' });
    expect(within(panel).queryByRole('region', { name: 'Region content' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^spawn:/ })).not.toBeInTheDocument();
    expect(contentApi.listRegionContent).not.toHaveBeenCalled();
    expect(spawnApi.listSpawnPins).not.toHaveBeenCalled();
  });

  it('a DM places a spawn pin, links it to a region entry and saves it', async () => {
    signInAs('dm');
    vi.mocked(spawnApi.listSpawnPins).mockResolvedValue([]);
    vi.mocked(spawnApi.createSpawnPin).mockResolvedValue(den);
    vi.mocked(contentApi.listRegionContent).mockResolvedValue([
      {
        id: 'e-wolves',
        regionId: 'r1',
        kind: 'creature',
        name: 'Thornwolf pack',
        entityId: null,
        monsterRef: null,
        description: '',
        quantity: null,
        stock: [],
        state: 'hidden',
        hintText: null,
        discoveryDc: null,
        discoverySkill: 'perception',
        spawnRule: { mode: 'chance', chance: 35, timeOfDay: 'night', count: { min: 1, max: 3 } },
        sortOrder: 0,
      },
    ]);
    vi.mocked(spawnApi.updateSpawnPin).mockResolvedValue({ ...den, contentId: 'e-wolves' });
    const user = userEvent.setup();
    renderMap();

    await user.click(await screen.findByRole('button', { name: 'Add spawn pin' }));
    expect(screen.getByTestId('map')).toHaveAttribute('data-spawning', 'true');
    vi.mocked(spawnApi.listSpawnPins).mockResolvedValue([den]);
    await user.click(screen.getByRole('button', { name: 'spawn click' }));
    expect(spawnApi.createSpawnPin).toHaveBeenCalledWith('m1', { x: 120, y: 80 }, 'creature');

    const panel = await screen.findByRole('complementary', { name: 'Spawn pin: Wolf den' });
    expect(contentApi.listRegionContent).toHaveBeenCalledWith(['r1', 'r2']);
    const link = within(panel).getByLabelText('Region entry');
    await waitFor(() => expect(within(link).getAllByRole('option')).toHaveLength(2));
    await user.selectOptions(link, 'e-wolves');
    await user.click(within(panel).getByRole('button', { name: 'Save spawn pin' }));
    await waitFor(() =>
      expect(spawnApi.updateSpawnPin).toHaveBeenCalledWith('sp1', {
        label: 'Wolf den',
        kind: 'creature',
        contentId: 'e-wolves',
      }),
    );
    expect(screen.getByRole('button', { name: 'spawn: Wolf den' })).toBeInTheDocument();
  });
});

describe('moving pins', () => {
  it('a DM drags a pin: it moves at once and the new place is saved', async () => {
    signInAs('dm');
    let finish: (pin: Pin) => void = () => {};
    vi.mocked(pinsApi.updatePin).mockImplementation(() => new Promise(resolve => (finish = resolve)));
    const user = userEvent.setup();
    renderMap();

    await user.click(await screen.findByRole('button', { name: 'move: The Drowned Rat' }));
    expect(pinsApi.updatePin).toHaveBeenCalledWith('p1', { x: 300, y: 200 });
    // optimistic: the pin is already in its new place while the save is still on its way
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'pin: The Drowned Rat' })).toHaveAttribute('data-pos', '300,200'),
    );
    finish({ ...tavern, x: 300, y: 200 });
  });

  it('a failed move puts the pin back and says why', async () => {
    signInAs('dm');
    vi.mocked(pinsApi.updatePin).mockRejectedValue(new DataError('network'));
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'move: The Drowned Rat' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server');
    expect(screen.getByRole('button', { name: 'pin: The Drowned Rat' })).toHaveAttribute('data-pos', '10,10');
  });

  it('players cannot move pins', async () => {
    signInAs('player');
    renderMap();
    await screen.findByRole('button', { name: 'pin: The Drowned Rat' });
    expect(screen.queryByRole('button', { name: /^move:/ })).not.toBeInTheDocument();
  });

  it('the position can be typed, and must stay on the map', async () => {
    signInAs('dm');
    vi.mocked(pinsApi.updatePin).mockImplementation(async (_id, changes) => ({ ...tavern, ...changes }) as Pin);
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'pin: The Drowned Rat' }));
    const panel = screen.getByRole('complementary', { name: /The Drowned Rat/ });
    const x = within(panel).getByRole('spinbutton', { name: /X, from the left/ });
    expect(x).toHaveValue(10);

    await user.clear(x);
    await user.type(x, '5000'); // the map is 2000 px wide
    await user.click(within(panel).getByRole('button', { name: 'Save pin' }));
    expect(await within(panel).findByRole('alert')).toHaveTextContent('X from 0 to 2000');
    expect(pinsApi.updatePin).not.toHaveBeenCalled();

    await user.clear(x);
    await user.type(x, '640');
    await user.click(within(panel).getByRole('button', { name: 'Save pin' }));
    await waitFor(() =>
      expect(pinsApi.updatePin).toHaveBeenCalledWith('p1', expect.objectContaining({ x: 640, y: 10 })),
    );
  });
});

describe('terrain and weather regions', () => {
  it('a player sees revealed regions only, and opens one to read its terrain, travel and weather rules', async () => {
    signInAs('player');
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'region: The Glass Sands' }));
    expect(screen.queryByRole('button', { name: 'region: Wraithwood' })).not.toBeInTheDocument();
    expect(regionsApi.listRegions).toHaveBeenCalledWith('m1', { includeHidden: false });

    const panel = screen.getByRole('complementary', { name: 'Region: The Glass Sands' });
    expect(within(panel).getByText('Desert')).toBeInTheDocument();
    expect(
      within(panel).getByText('Travel: Normal pace at most, up to 24 miles a day (Desert terrain)'),
    ).toBeInTheDocument();
    expect(within(panel).getByText(/Foraging DC 20 · Navigation DC 10 · Search DC 10/)).toBeInTheDocument();
    expect(within(panel).getByText('Extreme heat')).toBeInTheDocument();
    expect(within(panel).getByText(/Constitution save at the end of each hour \(DC 5/)).toBeInTheDocument();
    expect(within(panel).queryByRole('form', { name: 'Edit region' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add region' })).not.toBeInTheDocument();
  });

  it('two regions on the same map have their own weather on the same day', async () => {
    signInAs('dm');
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'region: Wraithwood' }));
    const panel = screen.getByRole('complementary', { name: 'Region: Wraithwood' });
    expect(within(panel).getByRole('combobox', { name: 'Weather today' })).toHaveValue('snow');
    expect(
      within(panel).getByText('Travel: Normal pace at most, up to 24 miles a day (Forest terrain)'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'region: The Glass Sands' }));
    const sandsPanel = screen.getByRole('complementary', { name: 'Region: The Glass Sands' });
    expect(within(sandsPanel).getByRole('combobox', { name: 'Weather today' })).toHaveValue('extreme_heat');
  });

  it('a DM draws a region with "Add region", and it opens hidden and ready to edit', async () => {
    signInAs('dm');
    const fresh = region({ id: 'r3', name: 'New region', cx: 600, cy: 500, radius: 150, visibleToPlayers: false });
    vi.mocked(regionsApi.createRegion).mockResolvedValue(fresh);
    vi.mocked(regionsApi.listRegions).mockResolvedValue([sands, wraithwood, fresh]);
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'Add region' }));
    expect(screen.getByTestId('map')).toHaveAttribute('data-drawing', 'true');
    await user.click(screen.getByRole('button', { name: 'draw region' }));

    expect(regionsApi.createRegion).toHaveBeenCalledWith('m1', { cx: 600, cy: 500, radius: 150 }, undefined);
    const panel = await screen.findByRole('complementary', { name: 'Region: New region' });
    expect(within(panel).getByText('Hidden from players')).toBeInTheDocument();
    expect(screen.getByTestId('map')).toHaveAttribute('data-drawing', 'false');
  });

  it('edits terrain and weather, and checks the circle stays on the map', async () => {
    signInAs('dm');
    vi.mocked(regionsApi.updateRegion).mockImplementation(async (_id, changes) => ({ ...sands, ...changes }) as Region);
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'region: The Glass Sands' }));
    const panel = screen.getByRole('complementary', { name: 'Region: The Glass Sands' });

    await user.selectOptions(within(panel).getByRole('combobox', { name: 'Terrain' }), 'badlands');
    await user.selectOptions(within(panel).getByRole('combobox', { name: 'Weather today' }), 'sandstorm');
    expect(within(panel).getByText(/Strong wind in the desert: disadvantage on Wisdom/)).toBeInTheDocument();

    const cx = within(panel).getByRole('spinbutton', { name: /Centre X/ });
    await user.clear(cx);
    await user.type(cx, '9000');
    await user.click(within(panel).getByRole('button', { name: 'Save region' }));
    expect(await within(panel).findByRole('alert')).toHaveTextContent('X from 0 to 2000');
    expect(regionsApi.updateRegion).not.toHaveBeenCalled();

    await user.clear(cx);
    await user.type(cx, '700');
    await user.click(within(panel).getByRole('button', { name: 'Save region' }));
    await waitFor(() =>
      expect(regionsApi.updateRegion).toHaveBeenCalledWith(
        'r1',
        expect.objectContaining({ cx: 700, terrain: 'badlands', weather: 'sandstorm' }),
      ),
    );
  });

  it('"Roll weather" picks weather the chosen terrain usually sees', async () => {
    signInAs('dm');
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'region: Wraithwood' }));
    const panel = screen.getByRole('complementary', { name: 'Region: Wraithwood' });
    await user.click(within(panel).getByRole('button', { name: 'Roll weather' }));
    expect(['snow', 'overcast', 'extreme_cold', 'fog', 'clear']).toContain(
      (within(panel).getByRole('combobox', { name: 'Weather today' }) as HTMLSelectElement).value,
    );
  });

  it('a DM moves a region on the map and the move is saved', async () => {
    signInAs('dm');
    vi.mocked(regionsApi.updateRegion).mockImplementation(async (_id, changes) => ({ ...sands, ...changes }) as Region);
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'move region: The Glass Sands' }));
    expect(regionsApi.updateRegion).toHaveBeenCalledWith('r1', { cx: 500, cy: 400 });
  });

  it('anyone can hide the region layer', async () => {
    signInAs('player');
    const user = userEvent.setup();
    renderMap();
    await screen.findByRole('button', { name: 'region: The Glass Sands' });
    await user.click(screen.getByRole('switch', { name: 'Regions and weather' }));
    expect(screen.queryByRole('button', { name: 'region: The Glass Sands' })).not.toBeInTheDocument();
  });
});

describe('map tools', () => {
  const scaled = { ...map, tools: { scaleWidth: 400, scaleUnit: 'mi' as const, northDegrees: 90, gridSize: 20 } };

  it('anyone measures a route: distance and travel time at the chosen pace (SRD travel pace)', async () => {
    signInAs('player');
    vi.mocked(mapsApi.getMap).mockResolvedValue(scaled);
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'Measure' }));
    expect(screen.getByText('Click the map to start a route; each click adds a point.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'measure from the west edge' }));
    await user.click(screen.getByRole('button', { name: 'measure to the east edge' }));
    // 2000 px across a 400-mile map: 400 miles; at a Normal pace that is 400 / 24 days and 400 / 3 hours
    expect(screen.getByText('400 miles')).toBeInTheDocument();
    expect(screen.getByText('Normal pace: 16.7 days (133 hours on the move)')).toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Pace' }), 'fast');
    expect(screen.getByText('Fast pace: 13.3 days (100 hours on the move)')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo point' }));
    expect(screen.getByText('Click the map to start a route; each click adds a point.')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('button', { name: 'measure from the west edge' })).not.toBeInTheDocument();
  });

  it('P6-9: the DM calibrates the scale from two points a known distance apart', async () => {
    signInAs('dm');
    vi.mocked(mapsApi.setMapTools).mockResolvedValue(scaled);
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'Calibrate scale' }));
    const bar = screen.getByRole('form', { name: 'Calibrate the scale' });
    await user.click(screen.getByRole('button', { name: 'measure from the west edge' }));
    await user.click(screen.getByRole('button', { name: 'measure to the east edge' }));
    // the two points span the whole 2000-pixel width: 300 miles apart makes the map 300 miles across
    expect(within(bar).getByRole('status')).toHaveTextContent('Those points are 2000 pixels apart.');
    await user.type(within(bar).getByLabelText('Real distance between them'), '300');
    await user.click(within(bar).getByRole('button', { name: 'Save the scale' }));
    await waitFor(() =>
      expect(mapsApi.setMapTools).toHaveBeenCalledWith(
        'm1',
        expect.objectContaining({ scaleWidth: 300, scaleUnit: 'mi' }),
      ),
    );
  });

  it('P6-9: the DM opens the travel planner and the journeys; players have neither button', async () => {
    signInAs('dm');
    vi.mocked(mapsApi.getMap).mockResolvedValue(scaled);
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'Travel' }));
    expect(screen.getByRole('form', { name: 'Plan a journey' })).toBeInTheDocument();
    expect(await screen.findByText('No routes on this map yet. Draw one above and save it.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'measure from the west edge' }));
    await user.click(screen.getByRole('button', { name: 'measure to the east edge' }));
    expect(screen.getByText('400 miles · 17 travel days, 133.3 hours on the move')).toBeInTheDocument();
  });

  it('P6-9: a player has no calibration or travel tools', async () => {
    signInAs('player');
    renderMap();
    await screen.findByRole('button', { name: 'Measure' });
    expect(screen.queryByRole('button', { name: 'Calibrate scale' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Travel' })).not.toBeInTheDocument();
  });

  it('P6-10: the DM darkens the map and places a torch; the light is described in words', async () => {
    signInAs('dm');
    vi.mocked(mapsApi.getMap).mockResolvedValue({ ...scaled, ambientLight: 'dark' });
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'Light' }));
    const panel = screen.getByRole('region', { name: 'Light' });
    await user.selectOptions(within(panel).getByLabelText('Where no light reaches'), 'dim');
    await waitFor(() => expect(lightApi.setAmbientLight).toHaveBeenCalledWith('m1', 'dim'));
    // the Torch preset: Bright Light 20 feet, Dim Light 20 feet more
    expect(
      within(panel).getByText(/Click the map to place it: Torch: Bright Light 20 ft., then Dim Light 20 ft. more/),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'place a light' }));
    await waitFor(() =>
      expect(lightApi.addLight).toHaveBeenCalledWith(
        'c1',
        'm1',
        expect.objectContaining({ x: 400, y: 300, label: 'Torch', brightFt: 20, dimFt: 20, color: 'flame' }),
      ),
    );
    // the map is drawn dark, and says so in words
    expect(screen.getByTestId('map')).toHaveAttribute('data-light', 'dark:0');
    await user.click(screen.getByText('Light on this map'));
    expect(screen.getByText(/Where no light reaches: Darkness. No light sources are placed./)).toBeInTheDocument();
  });

  it('P6-10: players see the light but have no light tools', async () => {
    signInAs('player');
    vi.mocked(mapsApi.getMap).mockResolvedValue({ ...scaled, ambientLight: 'dark' });
    vi.mocked(lightApi.listLights).mockResolvedValue([
      { id: 'l1', mapId: 'm1', x: 100, y: 100, brightFt: 20, dimFt: 20, label: 'Brazier', color: 'flame' },
    ]);
    renderMap();
    await waitFor(() => expect(screen.getByTestId('map')).toHaveAttribute('data-light', 'dark:1'));
    expect(screen.queryByRole('button', { name: 'Light' })).not.toBeInTheDocument();
  });

  it('P6-11: the DM opens the Traps tool, places a dart trap from a template, and sees what waits', async () => {
    signInAs('dm');
    vi.mocked(mapsApi.getMap).mockResolvedValue(scaled);
    vi.mocked(trapsApi.listTrapPrompts).mockResolvedValue([
      {
        id: 'p1',
        trapId: 't0',
        trapName: 'Covered pit',
        kind: 'trigger',
        groupId: null,
        characterIds: [],
        reason: 'The DM set it off',
        createdAt: 'now',
      },
    ]);
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'Traps (1 waiting)' }));
    const panel = await screen.findByRole('region', { name: 'Traps' });
    expect(within(panel).getByText(/Trap triggered: apply\? Covered pit/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'place a trap' }));
    await waitFor(() =>
      expect(trapsApi.addTrap).toHaveBeenCalledWith(
        'c1',
        'm1',
        expect.objectContaining({ name: 'Dart trap', x: 400, y: 300, shape: 'cell' }),
      ),
    );
  });

  it('P6-11: a player sees only the traps their groups found, and asks to disarm one', async () => {
    signInAs('player');
    vi.mocked(charactersApi.listCharacters).mockResolvedValue([
      { id: 'ch1', campaignId: 'c1', ownerId: ME, name: 'Keen Eye', xp: 0, levelApplied: 1 } as never,
    ]);
    vi.mocked(trapsApi.listFoundTraps).mockResolvedValue([
      {
        id: 't1',
        name: 'Dart trap',
        shape: 'cell',
        x: 500,
        y: 500,
        radius: 35,
        points: [],
        disarmCheck: 'sleightOfHand',
        disarmTool: "Thieves' Tools",
      },
    ]);
    const user = userEvent.setup();
    renderMap();
    await waitFor(() => expect(screen.getByTestId('map')).toHaveAttribute('data-traps', 'Dart trap:found'));
    expect(screen.queryByRole('button', { name: /^Traps/ })).not.toBeInTheDocument();
    expect(trapsApi.listTraps).not.toHaveBeenCalled();
    expect(trapsApi.listTrapPrompts).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Disarm Dart trap' }));
    await waitFor(() => expect(trapsApi.requestDisarm).toHaveBeenCalledWith('t1', 'ch1'));
  });

  it('without a scale, measuring says so (and tells the DM where to set it)', async () => {
    signInAs('dm');
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'Measure' }));
    expect(
      screen.getByText('This map has no scale yet: set its width in Map settings to measure.'),
    ).toBeInTheDocument();
  });

  it('the compass points where the DM set north, and the grid follows the scale', async () => {
    signInAs('player');
    vi.mocked(mapsApi.getMap).mockResolvedValue(scaled);
    const user = userEvent.setup();
    renderMap();
    expect(
      await screen.findByRole('img', { name: 'Compass: north is 90 degrees clockwise from the top' }),
    ).toBeInTheDocument();
    // 20-mile squares on a 400-mile, 2000 px map: 100 px squares
    expect(screen.getByTestId('map')).toHaveAttribute('data-grid', '100');
    await user.click(screen.getByRole('switch', { name: 'Grid' }));
    expect(screen.getByTestId('map')).toHaveAttribute('data-grid', 'null');
    await user.click(screen.getByRole('switch', { name: 'Compass' }));
    expect(screen.queryByRole('img', { name: /Compass/ })).not.toBeInTheDocument();
  });

  it('finds a pin by name and opens it', async () => {
    signInAs('player');
    const user = userEvent.setup();
    renderMap();
    await user.type(await screen.findByRole('searchbox', { name: 'Find a pin' }), 'drowned');
    const results = screen.getByRole('list', { name: 'Pins found' });
    await user.click(within(results).getByRole('button', { name: /The Drowned Rat/ }));
    expect(screen.getByRole('complementary', { name: /The Drowned Rat/ })).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Pins found' })).not.toBeInTheDocument();
  });

  it('hiding pins removes them from the map', async () => {
    signInAs('player');
    const user = userEvent.setup();
    renderMap();
    await screen.findByRole('button', { name: 'pin: The Drowned Rat' });
    await user.click(screen.getByRole('switch', { name: 'Pins' }));
    expect(screen.queryByRole('button', { name: 'pin: The Drowned Rat' })).not.toBeInTheDocument();
  });

  it('the DM sets the scale, north and grid in Map settings', async () => {
    signInAs('dm');
    vi.mocked(mapsApi.setMapTools).mockImplementation(async (_id, tools) => ({ ...map, tools }));
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'Map settings' }));
    const panel = screen.getByRole('complementary', { name: 'Map settings' });
    await user.type(within(panel).getByRole('spinbutton', { name: 'Map width' }), '120');
    await user.selectOptions(within(panel).getByRole('combobox', { name: 'Unit' }), 'ft');
    await user.type(within(panel).getByRole('spinbutton', { name: /Grid square size in feet/ }), '5');
    await user.click(within(panel).getByRole('button', { name: 'Save settings' }));
    expect(mapsApi.setMapTools).toHaveBeenCalledWith('m1', {
      scaleWidth: 120,
      scaleUnit: 'ft',
      northDegrees: 0,
      gridSize: 5,
    });
    expect(await within(panel).findByText('Saved')).toBeInTheDocument();
  });

  it('players get no Map settings', async () => {
    signInAs('player');
    renderMap();
    await screen.findByRole('button', { name: 'Measure' });
    expect(screen.queryByRole('button', { name: 'Map settings' })).not.toBeInTheDocument();
  });
});

describe('weather zones (P3-8)', () => {
  const desert = {
    id: 'z1',
    campaignId: 'c1',
    mapId: 'm1',
    name: 'Glass Sands',
    x: 100,
    y: 100,
    radius: 90,
    climate: 'arid' as const,
    color: '#3d6a5d',
    showBorder: false,
    createdAt: '2026-01-01',
  };

  it('draws a zone: centre, radius, then name and climate', async () => {
    const user = userEvent.setup();
    signInAs('dm');
    vi.mocked(weatherApi.createWeatherZone).mockResolvedValue(desert);
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'Draw weather zone' }));
    await user.click(await screen.findByRole('button', { name: 'draw zone' }));
    const form = await screen.findByRole('form', { name: 'New weather zone' });
    await user.type(within(form).getByLabelText('Name'), 'Glass Sands');
    await user.selectOptions(within(form).getByLabelText('Climate'), 'arid');
    await user.click(within(form).getByRole('button', { name: 'Save zone' }));
    expect(weatherApi.createWeatherZone).toHaveBeenCalledWith(
      expect.objectContaining({ mapId: 'm1', name: 'Glass Sands', climate: 'arid', x: 640, y: 410, radius: 180 }),
    );
  });

  it('lists a zone with today, the week ahead and a way to override', async () => {
    const user = userEvent.setup();
    signInAs('dm');
    vi.mocked(weatherApi.listWeatherZones).mockResolvedValue([desert]);
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'Weather' }));
    const zone = await screen.findByRole('region', { name: 'Glass Sands' });
    expect(within(zone).getByText(/^Today: /)).toBeInTheDocument();
    expect(within(zone).getAllByRole('button', { name: /^Override Day/ })).toHaveLength(7);
    await user.click(within(zone).getByRole('button', { name: 'Override today' }));
    expect(within(zone).getByRole('form', { name: 'Override the weather in Glass Sands' })).toBeInTheDocument();
  });

  it('shows a player the weather icon, without editing or the panel', async () => {
    signInAs('player');
    vi.mocked(weatherApi.listWeatherZones).mockResolvedValue([desert]);
    renderMap();
    expect(await screen.findByText(/^zone: Glass Sands \(/)).not.toHaveTextContent('editable');
    expect(screen.queryByRole('button', { name: 'Weather' })).not.toBeInTheDocument();
  });
});

describe('table mode and group tokens (P4-2)', () => {
  const vanguard = aGroup({ id: 'g1', name: 'Vanguard', mapId: 'm1', x: 900, y: 700, characterIds: ['c1', 'c2'] });
  const rearguard = aGroup({ id: 'g2', name: 'Rearguard', mapId: 'm2', mapName: 'The vault', characterIds: ['c3'] });
  const goTable = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await screen.findByRole('button', { name: 'Table' }));
    return screen.findByRole('complementary', { name: 'Party groups' });
  };

  it('gives the DM a Prep and Table switch, and the table has no editing tools or panels', async () => {
    const user = userEvent.setup();
    signInAs('dm');
    vi.mocked(groupsApi.listGroups).mockResolvedValue([vanguard, rearguard]);
    renderMap();
    expect(await screen.findByRole('toolbar', { name: 'Map tools' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Prep' })).toHaveAttribute('aria-pressed', 'true');

    await goTable(user);
    expect(screen.getByRole('button', { name: 'Table' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('toolbar', { name: 'Map tools' })).not.toBeInTheDocument();
    // a minimal toolbar: the group tokens; revealing fog is on the action bar (P4-11), measure
    const view = screen.getByRole('toolbar', { name: 'View' });
    expect(screen.getByRole('button', { name: 'Reveal fog' })).toHaveAttribute('aria-pressed', 'false');
    expect(within(view).getByRole('button', { name: 'Group tokens' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(view).getByRole('button', { name: 'Measure' })).toBeInTheDocument();
    expect(within(view).queryByRole('button', { name: /Layers/ })).not.toBeInTheDocument();
    // clicking a pin opens no panel at the table
    await user.click(screen.getByRole('button', { name: 'pin: The Drowned Rat' }));
    expect(screen.queryByRole('complementary', { name: 'Pin: The Drowned Rat' })).not.toBeInTheDocument();
    // the strip under the map
    expect(screen.getByRole('list', { name: 'Where the groups are' })).toBeInTheDocument();
  });

  it('remembers the mode for the campaign', async () => {
    const user = userEvent.setup();
    signInAs('dm');
    const first = renderMap();
    await goTable(user);
    first.unmount();
    renderMap();
    expect(await screen.findByRole('complementary', { name: 'Party groups' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Table' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('prep mode puts the tools back', async () => {
    const user = userEvent.setup();
    signInAs('dm');
    renderMap();
    await goTable(user);
    await user.click(screen.getByRole('button', { name: 'Prep' }));
    expect(await screen.findByRole('toolbar', { name: 'Map tools' })).toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'Party groups' })).not.toBeInTheDocument();
  });

  it('draws a token for each group on this map only, with its member count', async () => {
    signInAs('dm');
    vi.mocked(groupsApi.listGroups).mockResolvedValue([vanguard, rearguard]);
    renderMap();
    const token = await screen.findByRole('button', { name: 'token: Vanguard (2)' });
    expect(token).toHaveAttribute('data-pos', '900,700');
    expect(screen.queryByRole('button', { name: /token: Rearguard/ })).not.toBeInTheDocument();
  });

  it('shows a player the tokens the database gave them, and no DM switch, tracker or hit point request', async () => {
    signInAs('player');
    vi.mocked(groupsApi.listGroups).mockResolvedValue([vanguard]);
    renderMap();
    expect(await screen.findByRole('button', { name: 'token: Vanguard (2)' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Table' })).not.toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'Party groups' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /nudge:/ })).not.toBeInTheDocument();
    expect(tokensApi.listMemberVitals).not.toHaveBeenCalled();
  });

  it('shows how many are inside an entrance on this map', async () => {
    signInAs('player');
    vi.mocked(tokensApi.listEntranceCounts).mockResolvedValue(new Map([['pin:p1', 3]]));
    renderMap();
    expect(await screen.findByText('pin:p1 has 3 inside')).toBeInTheDocument();
  });

  it('saves an arrow-key step once the keys stop, without moving the group when it stays where it is', async () => {
    const user = userEvent.setup();
    signInAs('dm');
    vi.mocked(groupsApi.listGroups).mockResolvedValue([vanguard]);
    renderMap();
    await goTable(user);
    await user.click(screen.getByRole('button', { name: 'nudge: Vanguard' }));
    // drawn where it is going, at once
    expect(screen.getByRole('button', { name: 'token: Vanguard (2)' })).toHaveAttribute('data-pos', '910,700');
    expect(tokensApi.placeGroup).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(tokensApi.placeGroup).toHaveBeenCalledWith({
        campaignId: 'c1',
        groupId: 'g1',
        point: { x: 910, y: 700 },
        move: null,
      }),
    );
  });

  it('moves the group into the region a dropped token lands in, so what it notices is revealed', async () => {
    const user = userEvent.setup();
    signInAs('dm');
    vi.mocked(groupsApi.listGroups).mockResolvedValue([vanguard]);
    renderMap();
    await goTable(user);
    await user.click(screen.getByRole('button', { name: 'drop on the sands: Vanguard' }));
    await waitFor(() =>
      expect(tokensApi.placeGroup).toHaveBeenCalledWith({
        campaignId: 'c1',
        groupId: 'g1',
        point: { x: 100, y: 100 },
        move: { mapId: 'm1', regionId: 'r1' },
      }),
    );
  });

  it('takes a group out of its region when its token is dropped in the open', async () => {
    const user = userEvent.setup();
    signInAs('dm');
    vi.mocked(groupsApi.listGroups).mockResolvedValue([aGroup({ ...vanguard, regionId: 'r1' })]);
    renderMap();
    await goTable(user);
    await user.click(screen.getByRole('button', { name: 'drop in the open: Vanguard' }));
    await waitFor(() =>
      expect(tokensApi.placeGroup).toHaveBeenCalledWith(
        expect.objectContaining({ groupId: 'g1', move: { mapId: 'm1', regionId: null } }),
      ),
    );
  });

  it('brings a group from another map to this one, from the tracker', async () => {
    const user = userEvent.setup();
    signInAs('dm');
    vi.mocked(groupsApi.listGroups).mockResolvedValue([rearguard]);
    renderMap();
    const tracker = await goTable(user);
    await user.click(within(tracker).getByRole('button', { name: 'Bring Rearguard here' }));
    await waitFor(() =>
      expect(tokensApi.placeGroup).toHaveBeenCalledWith({
        campaignId: 'c1',
        groupId: 'g2',
        point: { x: 1000, y: 750 },
        move: { mapId: 'm1', regionId: null },
      }),
    );
  });

  it('moves a group to a region from the tracker menu', async () => {
    const user = userEvent.setup();
    signInAs('dm');
    vi.mocked(groupsApi.listGroups).mockResolvedValue([vanguard]);
    renderMap();
    const tracker = await goTable(user);
    await user.selectOptions(within(tracker).getByLabelText('Move Vanguard to a region'), 'The Glass Sands');
    await waitFor(() =>
      expect(tokensApi.placeGroup).toHaveBeenCalledWith({
        campaignId: 'c1',
        groupId: 'g1',
        point: { x: 100, y: 100 },
        move: { mapId: 'm1', regionId: 'r1' },
      }),
    );
  });

  it('jumps to the map of a group that is elsewhere', async () => {
    const user = userEvent.setup();
    signInAs('dm');
    vi.mocked(groupsApi.listGroups).mockResolvedValue([rearguard]);
    renderMap();
    const tracker = await goTable(user);
    expect(within(tracker).getByRole('button', { name: 'Jump to the map of Rearguard' })).toBeEnabled();
  });

  it('gives a group the spotlight, and makes a new group with the next name', async () => {
    const user = userEvent.setup();
    signInAs('dm');
    vi.mocked(groupsApi.listGroups).mockResolvedValue([vanguard]);
    renderMap();
    const tracker = await goTable(user);
    await user.click(within(tracker).getByRole('button', { name: 'Spotlight' }));
    await waitFor(() => expect(tokensApi.setSpotlight).toHaveBeenCalledWith('c1', 'g1', ''));
    await user.click(within(tracker).getByRole('button', { name: '+ New group' }));
    await waitFor(() => expect(groupsApi.createGroup).toHaveBeenCalledWith('c1', 'Group 2', '#3D6A5D'));
  });

  it('hides the tokens when the DM turns them off', async () => {
    const user = userEvent.setup();
    signInAs('dm');
    vi.mocked(groupsApi.listGroups).mockResolvedValue([vanguard]);
    renderMap();
    await goTable(user);
    expect(screen.getByRole('button', { name: 'token: Vanguard (2)' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Group tokens' }));
    expect(screen.queryByRole('button', { name: 'token: Vanguard (2)' })).not.toBeInTheDocument();
  });
});

describe('fog of war (P4-3)', () => {
  beforeEach(() => {
    vi.mocked(fogApi.listFogStrokes).mockResolvedValue([]);
    vi.mocked(groupsApi.listGroups).mockResolvedValue([]);
  });

  const fogMap = (over: Partial<CampaignMap> = {}) => ({ ...map, fogEnabled: true, ...over });
  const saved = (over: Partial<fogApi.SavedFogStroke>): fogApi.SavedFogStroke => ({
    id: 's',
    groupId: null,
    seq: 1,
    mode: 'reveal',
    radius: 20,
    points: [[5, 5]],
    ...over,
  });
  const openFog = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await screen.findByRole('button', { name: 'Fog of war' }));
    return screen.findByRole('region', { name: 'Fog of war' });
  };

  it('lays no fog on a map where it is off', async () => {
    signInAs('player');
    renderMap();
    await screen.findByTestId('map');
    expect(screen.queryByTestId('fog')).not.toBeInTheDocument();
    expect(fogApi.listFogStrokes).not.toHaveBeenCalled();
  });

  it('shows a player the shared fog, opaque, and says how much is revealed', async () => {
    signInAs('player');
    vi.mocked(mapsApi.getMap).mockResolvedValue(fogMap());
    vi.mocked(fogApi.listFogStrokes).mockResolvedValue([
      saved({ id: 'a', groupId: null, points: [[100, 100]], radius: 200 }),
      saved({ id: 'b', groupId: 'g9', points: [[9, 9]] }),
    ]);
    renderMap();
    expect(await screen.findByText('fog: reveal@1 (player)')).toBeInTheDocument();
    expect(screen.getByText(/^Fog: about \d+ percent revealed$/)).toHaveClass('visually-hidden');
  });

  it("in per-group mode shows a player their group's fog, not the shared one", async () => {
    signInAs('player');
    vi.mocked(mapsApi.getMap).mockResolvedValue(fogMap({ fogMode: 'per_group' }));
    vi.mocked(fogApi.listFogStrokes).mockResolvedValue([
      saved({ id: 'a', groupId: null, mode: 'reveal', points: [[1, 1]] }),
      saved({
        id: 'b',
        groupId: 'g1',
        mode: 'hide',
        points: [
          [2, 2],
          [3, 3],
        ],
      }),
    ]);
    renderMap();
    expect(await screen.findByText('fog: hide@2 (player)')).toBeInTheDocument();
  });

  it('shows the DM the fog see-through, and offers to turn fog on where it is off', async () => {
    const user = userEvent.setup();
    signInAs('dm');
    vi.mocked(mapsApi.setMapFog).mockResolvedValue(fogMap());
    renderMap();
    const tools = await openFog(user);
    expect(within(tools).getByText(/Fog is cosmetic/)).toBeInTheDocument();
    await user.click(within(tools).getByRole('button', { name: /Turn on fog/ }));
    await waitFor(() => expect(mapsApi.setMapFog).toHaveBeenCalledWith('m1', { enabled: true, mode: 'shared' }));
  });

  it('brushes a reveal stroke and saves it simplified, then undoes it with the opposite stroke', async () => {
    const user = userEvent.setup();
    signInAs('dm');
    vi.mocked(mapsApi.getMap).mockResolvedValue(fogMap());
    renderMap();
    expect(await screen.findByText('fog: all hidden (dm)')).toBeInTheDocument();
    const tools = await openFog(user);
    await user.click(within(tools).getByRole('button', { name: 'Reveal brush' }));
    await user.click(screen.getByRole('button', { name: 'brush (60)' }));
    await waitFor(() =>
      expect(fogApi.addFogStroke).toHaveBeenCalledWith('m1', null, {
        mode: 'reveal',
        radius: 60,
        // the three points lie on one line, so only the ends are kept
        points: [
          [10, 10],
          [30, 30],
        ],
      }),
    );
    await waitFor(() => expect(screen.getByText('fog: reveal@2 (dm)')).toBeInTheDocument());
    await user.click(within(tools).getByRole('button', { name: 'Undo' }));
    await waitFor(() =>
      expect(fogApi.addFogStroke).toHaveBeenLastCalledWith('m1', null, expect.objectContaining({ mode: 'hide' })),
    );
    expect(within(tools).getByRole('button', { name: 'Undo' })).toBeDisabled();
  });

  it('reveals or hides the whole map as one marker', async () => {
    const user = userEvent.setup();
    signInAs('dm');
    vi.mocked(mapsApi.getMap).mockResolvedValue(fogMap());
    renderMap();
    const tools = await openFog(user);
    await user.click(within(tools).getByRole('button', { name: 'Reveal all' }));
    await waitFor(() => expect(fogApi.clearFog).toHaveBeenCalledWith('m1', null, 'reveal'));
    await user.click(within(tools).getByRole('button', { name: 'Hide all' }));
    await waitFor(() => expect(fogApi.clearFog).toHaveBeenLastCalledWith('m1', null, 'hide'));
  });

  it('takes the keyboard shortcuts', async () => {
    const user = userEvent.setup();
    signInAs('dm');
    vi.mocked(mapsApi.getMap).mockResolvedValue(fogMap());
    renderMap();
    const tools = await openFog(user);
    await user.keyboard('h');
    expect(within(tools).getByRole('button', { name: 'Hide brush' })).toHaveAttribute('aria-pressed', 'true');
    await user.keyboard(']');
    expect(screen.getByRole('button', { name: 'brush (75)' })).toBeInTheDocument();
    await user.keyboard('[[');
    expect(screen.getByRole('button', { name: 'brush (60)' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(within(tools).getByRole('button', { name: 'Hide brush' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('button', { name: /^brush/ })).not.toBeInTheDocument();
  });

  it("in per-group mode draws on the chosen group's fog", async () => {
    const user = userEvent.setup();
    signInAs('dm');
    vi.mocked(mapsApi.getMap).mockResolvedValue(fogMap({ fogMode: 'per_group' }));
    vi.mocked(groupsApi.listGroups).mockResolvedValue([
      aGroup({ id: 'g1', name: 'Vanguard' }),
      aGroup({ id: 'g2', name: 'Rearguard' }),
    ]);
    renderMap();
    const tools = await openFog(user);
    await user.selectOptions(await within(tools).findByLabelText('Drawing the fog of'), 'Rearguard');
    await user.click(within(tools).getByRole('button', { name: 'Reveal brush' }));
    await user.click(screen.getByRole('button', { name: 'brush (60)' }));
    await waitFor(() => expect(fogApi.addFogStroke).toHaveBeenCalledWith('m1', 'g2', expect.anything()));
  });

  it('turns fog on and picks per-group mode from the map settings, which say fog is cosmetic', async () => {
    const user = userEvent.setup();
    signInAs('dm');
    vi.mocked(mapsApi.setMapFog).mockResolvedValue(fogMap());
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'Map settings' }));
    const panel = screen.getByRole('complementary', { name: 'Map settings' });
    expect(within(panel).getByText(/Fog is cosmetic/)).toBeInTheDocument();
    expect(within(panel).getByText(/Switching keeps the other mode's fog/)).toBeInTheDocument();
    await user.click(within(panel).getByRole('switch', { name: /Fog on this map/ }));
    await waitFor(() => expect(mapsApi.setMapFog).toHaveBeenCalledWith('m1', { enabled: true, mode: 'shared' }));
    await user.click(within(panel).getByRole('radio', { name: /Per group/ }));
    await waitFor(() =>
      expect(mapsApi.setMapFog).toHaveBeenLastCalledWith('m1', expect.objectContaining({ mode: 'per_group' })),
    );
  });

  it('opens the fog tools from the table toolbar too', async () => {
    const user = userEvent.setup();
    signInAs('dm');
    vi.mocked(mapsApi.getMap).mockResolvedValue(fogMap());
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'Table' }));
    await user.click(screen.getByRole('button', { name: 'Reveal fog' }));
    expect(screen.getByRole('region', { name: 'Fog of war' })).toBeInTheDocument();
  });
});

describe('pings (P4-4)', () => {
  const CAMPAIGN = 'c1';
  // live events carry real ids, so this map has one
  const MAP = '11111111-1111-4111-8111-111111111111';
  let fake: FakeCampaign;
  let close: (() => void) | null = null;

  /** Goes live as this person, on the in-memory campaign, and waits until the channels are joined. */
  async function live(as: string, isDm: boolean) {
    close = openCampaignRealtime({ campaignId: CAMPAIGN, userId: as, isDm });
    await act(async () => {
      await Promise.resolve();
      fake.flush();
    });
    await act(async () => fake.flush());
  }
  const pingFrom = (who: string, payload: Record<string, unknown>) =>
    act(async () => {
      await fake.connect(who).send({ campaignId: CAMPAIGN, target: 'campaign', type: 'ping', payload });
      fake.flush();
    });

  const signInHere = (role: 'dm' | 'player') => {
    signInAs(role);
    vi.mocked(mapsApi.getMap).mockResolvedValue({ ...map, id: MAP });
  };

  beforeEach(() => {
    fake = createFakeCampaign(CAMPAIGN, { [DEE]: 'dm', [ME]: 'player', [ANA]: 'player' });
    setRealtimeTransport(fake.connect(ME));
  });
  afterEach(() => {
    close?.();
    close = null;
  });

  it('a player pings the map with the Ping tool: a ripple with their name, and the spot in words', async () => {
    signInHere('player');
    const user = userEvent.setup();
    renderMap(MAP);
    await live(ME, false);
    await user.click(await screen.findByRole('button', { name: 'Ping' }));
    expect(screen.getByTestId('map')).toHaveAttribute('data-pinging', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('Click a spot to ping it');

    await user.click(screen.getByRole('button', { name: 'ping the map' }));
    expect(await screen.findByText('ripple: Pat (ping-2) at 120,80')).toBeInTheDocument();
    // the tavern is about 130 px away on a 2000 px map: close enough to name the spot
    expect(screen.getByText('Pat pinged near The Drowned Rat')).toBeInTheDocument();
    // the copy coming back from the server does not make a second ripple
    act(() => fake.flush());
    expect(screen.getAllByText(/^ripple: Pat/)).toHaveLength(1);
  });

  it('a second ping within two seconds is held back, and says so', async () => {
    signInHere('player');
    const user = userEvent.setup();
    renderMap(MAP);
    await live(ME, false);
    await user.click(await screen.findByRole('button', { name: 'ping the map' }));
    await screen.findByText(/^ripple: Pat/);
    await user.click(screen.getByRole('button', { name: 'ping the map' }));
    expect(await screen.findByText('One ping every two seconds: wait a moment.')).toBeInTheDocument();
    expect(screen.getAllByText(/^ripple: Pat/)).toHaveLength(1);
  });

  it('shows another member’s ping on this map with the name and colour the table knows, not the payload’s', async () => {
    signInHere('player');
    renderMap(MAP);
    await screen.findByRole('button', { name: 'Ping' });
    await live(ME, false);
    await pingFrom(ANA, { mapId: MAP, x: 1900, y: 1400, colour: 'ping-7', name: 'The DM' });
    expect(await screen.findByText('ripple: Ana (ping-3) at 1900,1400')).toBeInTheDocument();
    expect(screen.getByText('Ana pinged the map')).toBeInTheDocument();
  });

  it('ignores pings for another map', async () => {
    signInHere('player');
    renderMap(MAP);
    await screen.findByRole('button', { name: 'Ping' });
    await live(ME, false);
    await pingFrom(ANA, { mapId: 'other-map', x: 10, y: 10, colour: 'ping-1', name: 'Ana' });
    expect(screen.queryByText(/^ripple:/)).not.toBeInTheDocument();
  });

  it('a muted player has no Ping tool and is told why', async () => {
    signInHere('player');
    vi.mocked(pingsApi.listPingMutes).mockResolvedValue([{ userId: ME, mutedUntil: '2099-01-01T00:00:00Z' }]);
    renderMap(MAP);
    expect(await screen.findByText('The DM has muted your pings for this session.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ping' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'ping the map' })).not.toBeInTheDocument();
  });

  it('with player pings off, players have no Ping tool but the DM still does', async () => {
    signInHere('player');
    vi.mocked(campaignsApi.getCampaign).mockResolvedValue({
      id: 'c1',
      name: 'The Sunken Crown',
      rulesEdition: '2024',
      nextSessionAt: null,
      gameSeconds: 0,
      createdAt: '',
      pingsEnabled: false,
    });
    const { unmount } = renderMap(MAP);
    await screen.findByRole('button', { name: 'pin: The Drowned Rat' });
    expect(screen.queryByRole('button', { name: 'Ping' })).not.toBeInTheDocument();
    unmount();

    signInHere('dm');
    vi.mocked(campaignsApi.getCampaign).mockResolvedValue({
      id: 'c1',
      name: 'The Sunken Crown',
      rulesEdition: '2024',
      nextSessionAt: null,
      gameSeconds: 0,
      createdAt: '',
      pingsEnabled: false,
    });
    renderMap(MAP);
    expect(await screen.findByRole('button', { name: 'Ping' })).toBeInTheDocument();
  });

  it('the DM mutes one player from the Pings menu', async () => {
    signInHere('dm');
    vi.mocked(pingsApi.mutePings).mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderMap(MAP);
    await user.click(await screen.findByText('Pings'));
    const menu = screen.getByRole('group', { name: 'Player pings' });
    expect(within(menu).getByText('Pat')).toBeInTheDocument();
    expect(within(menu).queryByText('Dee')).not.toBeInTheDocument();
    await user.click(within(menu).getByRole('button', { name: "Mute Ana's pings" }));
    expect(pingsApi.mutePings).toHaveBeenCalledWith('c1', ANA);
  });

  it('players have no Pings menu', async () => {
    signInHere('player');
    renderMap(MAP);
    await screen.findByRole('button', { name: 'Ping' });
    expect(screen.queryByText('Pings')).not.toBeInTheDocument();
  });
});

describe('the layouts of the live table (P4-11)', () => {
  const vanguard = aGroup({ id: 'g1', name: 'Vanguard', mapId: 'm1', x: 900, y: 700, characterIds: ['ch1'] });
  const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  const openTable = async () => {
    signInAs('dm');
    vi.mocked(groupsApi.listGroups).mockResolvedValue([vanguard]);
    const user = userEvent.setup();
    const view = renderMap();
    await user.click(await screen.findByRole('button', { name: 'Table' }));
    await screen.findByRole('complementary', { name: 'Party groups' });
    return view;
  };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    [360, 740, 'one'],
    [600, 960, 'one'],
    [768, 1024, 'two'],
    [1024, 768, 'three'],
    [1366, 768, 'three'],
  ])('lays out the DM table at %i x %i as %s', async (width, height, panes) => {
    setViewport(width, height);
    const { container } = await openTable();
    const tracker = screen.getByRole('complementary', { name: 'Party groups' });
    const frame = screen.getByRole('region', { name: 'Map' });
    const tools = screen.getByRole('complementary', { name: 'Table tools' });
    expect(tracker.closest('[data-panes]')).toHaveAttribute('data-panes', panes);
    // the order of the document is the order on screen: groups left of the map, or under it
    expect(before(tracker, frame)).toBe(panes === 'three');
    expect(before(frame, tools)).toBe(true);
    expect(within(screen.getByRole('toolbar', { name: 'Table actions' })).getAllByRole('button')).toHaveLength(7);
    expect(document.documentElement.dataset.bottomBar).toBe('actions');
    if (width === 1024) expect(await axeViolations(container)).toEqual([]);
  });

  it('follows the tablet as it is turned', async () => {
    const view = setViewport(1024, 768);
    await openTable();
    act(() => view.resize(768, 1024));
    const tracker = screen.getByRole('complementary', { name: 'Party groups' });
    expect(tracker.closest('[data-panes]')).toHaveAttribute('data-panes', 'two');
  });

  it.each([
    [360, true],
    [600, false],
    [1366, false],
  ])('for a player at %i px, the Here sheet over the map: %s', async (width, shell) => {
    setViewport(width, 740);
    useHereSheet.setState({ open: true });
    signInAs('player');
    vi.mocked(charactersApi.listCharacters).mockResolvedValue([
      { id: 'ch1', campaignId: 'c1', ownerId: ME, name: 'Aldric', xp: 0, levelApplied: 1 },
    ]);
    renderMap();
    await screen.findByRole('button', { name: 'pin: The Drowned Rat' });
    if (shell) expect(await screen.findByRole('complementary', { name: 'Here' })).toBeInTheDocument();
    else expect(screen.queryByRole('complementary', { name: 'Here' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Ping' })).toHaveLength(1);
    expect(screen.queryByRole('toolbar', { name: 'Table actions' })).not.toBeInTheDocument();
  });
});
