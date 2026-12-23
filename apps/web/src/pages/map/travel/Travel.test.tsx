import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as downtime from '../../../data/downtime';
import type { MapTools } from '../../../data/maps';
import type { Region } from '../../../data/regions';
import * as travel from '../../../data/travel';
import { aGroup } from '../../../test/groupFixtures';
import { axeViolations } from '../../../test/axe';
import { CalibrateBar } from './CalibrateBar';
import { JourneyPanel } from './JourneyPanel';
import { JourneyProgress } from './JourneyProgress';
import { TravelPlanner } from './TravelPlanner';

vi.mock('../../../data/travel', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../data/travel')>()),
  listRoutes: vi.fn(),
  listTravelDays: vi.fn(),
  saveRoute: vi.fn(),
  startJourney: vi.fn(),
  setRouteShared: vi.fn(),
  advanceTravelDay: vi.fn(),
}));
vi.mock('../../../data/downtime', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../data/downtime')>()),
  clockWarnings: vi.fn(),
}));
vi.mock('../../../hooks/useCalendar', () => ({ useCalendar: () => ({ data: null }) }));

// a made-up map: 1000 pixels are 100 miles; fields, then open country, then a marsh
const SIZE = { width: 1000, height: 500 };
const TOOLS: MapTools = { scaleWidth: 100, scaleUnit: 'mi', northDegrees: 0, gridSize: null };
const region = (id: string, name: string, cx: number, terrain: Region['terrain']) =>
  ({ id, mapId: 'm1', name, cx, cy: 100, radius: 150, terrain }) as Region;
const REGIONS = [region('f', 'Barley Fields', 150, 'grassland'), region('m', 'Grey Marsh', 550, 'swamp')];
const POINTS = [
  { x: 0, y: 100 },
  { x: 700, y: 100 },
];
const WALKERS = aGroup({ id: 'g1', name: 'The Walkers' });
const ROUTE: travel.TravelRoute = {
  id: 'r1',
  campaignId: 'c1',
  mapId: 'm1',
  groupId: null,
  name: 'To the marsh',
  points: POINTS,
  pace: 'fast',
  hoursPerDay: 8,
  status: 'planned',
  dayIndex: 0,
  shared: false,
};

function show(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(travel.listTravelDays).mockResolvedValue([]);
});

describe('CalibrateBar (P6-9)', () => {
  it('asks for two points, then saves the width the real distance gives', async () => {
    const onSave = vi.fn();
    const { rerender } = show(
      <CalibrateBar
        points={[]}
        size={SIZE}
        tools={{ ...TOOLS, scaleWidth: null }}
        busy={false}
        error={null}
        onClear={vi.fn()}
        onSave={onSave}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('(0 of 2). The map has no scale yet.');
    expect(screen.getByRole('button', { name: 'Save the scale' })).toBeDisabled();
    rerender(
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient()}>
          <CalibrateBar
            points={[
              { x: 0, y: 0 },
              { x: 120, y: 160 },
            ]}
            size={SIZE}
            tools={{ ...TOOLS, scaleWidth: null }}
            busy={false}
            error={null}
            onClear={vi.fn()}
            onSave={onSave}
          />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Those points are 200 pixels apart.');
    await userEvent.type(screen.getByLabelText('Real distance between them'), '20');
    expect(screen.getByText('The map will be 100 miles across.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save the scale' }));
    expect(onSave).toHaveBeenCalledWith(100, 'mi');
    expect(await axeViolations(screen.getByRole('form', { name: 'Calibrate the scale' }))).toEqual([]);
  });
});

describe('TravelPlanner (P6-9)', () => {
  const planner = (over: Partial<Parameters<typeof TravelPlanner>[0]> = {}) => (
    <TravelPlanner
      campaignId="c1"
      mapId="m1"
      points={POINTS}
      size={SIZE}
      tools={TOOLS}
      regions={REGIONS}
      groups={[WALKERS]}
      onUndo={vi.fn()}
      onClear={vi.fn()}
      {...over}
    />
  );

  it('shows the distance, the days, each night’s stop and the regions crossed at the chosen pace', async () => {
    show(planner());
    expect(screen.getByText('70 miles · 4 travel days, 26.7 hours on the move')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Pace'), 'fast');
    const stops = screen.getByRole('list', { name: 'Stops for the night' });
    expect(
      within(stops)
        .getAllByRole('listitem')
        .map(li => li.textContent),
    ).toEqual([
      'Day 1: miles 0 to 30, through Barley Fields. Stops in Barley Fields.',
      'Day 2: miles 30 to 52, through Grey Marsh. Stops in Grey Marsh.',
      'Day 3: miles 52 to 70, through Grey Marsh. Arrives.',
    ]);
    expect(screen.getByText('Regions crossed: Barley Fields, Grey Marsh.')).toBeInTheDocument();
    expect(screen.getByText('Slowed by swamp: the terrain allows no faster pace.')).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Travel hours a day'));
    await userEvent.type(screen.getByLabelText('Travel hours a day'), '10');
    expect(screen.getByText(/Constitution save \(DC 11, 12\)/)).toBeInTheDocument();
    expect(await axeViolations(screen.getByRole('form', { name: 'Plan a journey' }))).toEqual([]);
  });

  it('saves the route with its name, pace, hours and group', async () => {
    vi.mocked(travel.saveRoute).mockResolvedValue('r9');
    const onClear = vi.fn();
    show(planner({ onClear }));
    expect(screen.getByRole('button', { name: 'Save route' })).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Route name'), 'To the marsh');
    await userEvent.selectOptions(screen.getByLabelText('Group (optional)'), 'g1');
    await userEvent.click(screen.getByRole('button', { name: 'Save route' }));
    expect(travel.saveRoute).toHaveBeenCalledWith(
      'm1',
      { name: 'To the marsh', points: POINTS, pace: 'normal', hoursPerDay: 8, groupId: 'g1' },
      null,
    );
    expect(await screen.findByText('Saved To the marsh. Set a group out on it below.')).toBeInTheDocument();
    expect(onClear).toHaveBeenCalled();
  });

  it('without a scale, says how to set one', () => {
    show(planner({ tools: { ...TOOLS, scaleWidth: null } }));
    expect(screen.getByText(/Set the map’s scale first/)).toBeInTheDocument();
  });
});

describe('JourneyPanel (P6-9)', () => {
  const panel = () => (
    <JourneyPanel campaignId="c1" mapId="m1" size={SIZE} tools={TOOLS} regions={REGIONS} groups={[WALKERS]} />
  );

  it('sets a group out on a planned route', async () => {
    vi.mocked(travel.listRoutes).mockResolvedValue([ROUTE]);
    vi.mocked(travel.startJourney).mockResolvedValue();
    show(panel());
    const card = await screen.findByRole('article', { name: 'To the marsh' });
    expect(within(card).getByText('Planned')).toBeInTheDocument();
    await userEvent.click(within(card).getByRole('button', { name: 'Start journey' }));
    expect(travel.startJourney).toHaveBeenCalledWith('r1', 'g1');
    expect(await axeViolations(screen.getByRole('region', { name: 'Journeys' }))).toEqual([]);
  });

  it('advances a day: asks first when the clock would cut across another group, then reports the day', async () => {
    vi.mocked(travel.listRoutes).mockResolvedValue([{ ...ROUTE, status: 'active', groupId: 'g1', dayIndex: 1 }]);
    vi.mocked(downtime.clockWarnings).mockResolvedValue(['The Riders have the spotlight.']);
    vi.mocked(travel.advanceTravelDay).mockResolvedValue({
      dayIndex: 1,
      arrived: false,
      clock: 172_800,
      regions: [{ id: 'm', name: 'Grey Marsh' }],
      encounters: [
        {
          regionId: 'm',
          regionName: 'Grey Marsh',
          isDay: true,
          results: [{ contentId: 'x', name: 'Bog hag', monsterRef: null, count: 1 }],
        },
      ],
      revealed: ['Sunken shrine'],
      day: { index: 1, of: 3, fromMile: 30, toMile: 52, hours: 8 },
      forcedMarchDcs: [],
      weather: {
        zoneId: 'z',
        day: 2,
        condition: 'rain',
        temperature: 'cool',
        wind: 'breeze',
        trend: 'steady',
        overridden: false,
        note: '',
      },
    });
    show(panel());
    const card = await screen.findByRole('article', { name: 'To the marsh' });
    expect(within(card).getByText('1 of 3 days travelled')).toBeInTheDocument();
    await userEvent.click(within(card).getByRole('radio', { name: 'The 8 travel hours' }));
    await userEvent.click(within(card).getByRole('button', { name: 'Advance a day' }));
    const dialog = await screen.findByRole('dialog', { name: 'Moving the clock affects other groups' });
    expect(within(dialog).getByText('The Riders have the spotlight.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move the clock anyway' }));
    expect(travel.advanceTravelDay).toHaveBeenCalledWith('c1', 'r1', 'travel');
    const report = await within(card).findByRole('status', { name: 'Day 2 of 3' });
    expect(report).toHaveTextContent('Day 2 of 3: miles 30 to 52. They stop for the night.');
    expect(within(report).getByRole('list', { name: 'Encounter rolls' })).toHaveTextContent('Grey Marsh: Bog hag');
    expect(report).toHaveTextContent('Noticed along the way: Sunken shrine.');
    expect(within(report).getByRole('region', { name: 'Weather where they stop' })).toBeInTheDocument();
  });

  it('travels without moving the clock, and shares the route', async () => {
    vi.mocked(travel.listRoutes).mockResolvedValue([{ ...ROUTE, status: 'active', groupId: 'g1', dayIndex: 0 }]);
    vi.mocked(travel.advanceTravelDay).mockResolvedValue({
      dayIndex: 0,
      arrived: false,
      clock: 0,
      regions: [],
      encounters: [],
      revealed: [],
      day: { index: 0, of: 3, fromMile: 0, toMile: 30, hours: 8 },
      forcedMarchDcs: [],
      weather: null,
    });
    vi.mocked(travel.setRouteShared).mockResolvedValue();
    show(panel());
    const card = await screen.findByRole('article', { name: 'To the marsh' });
    await userEvent.click(within(card).getByRole('radio', { name: 'Not at all' }));
    await userEvent.click(within(card).getByRole('button', { name: 'Advance a day' }));
    expect(downtime.clockWarnings).not.toHaveBeenCalled();
    expect(travel.advanceTravelDay).toHaveBeenCalledWith('c1', 'r1', 'none');
    await userEvent.click(within(card).getByRole('switch', { name: 'Share route with the group' }));
    expect(travel.setRouteShared).toHaveBeenCalledWith('r1', true);
  });
});

describe('JourneyProgress (P6-9)', () => {
  it('tells the group’s players how far along the shared route they are', () => {
    show(
      <JourneyProgress
        routes={[{ ...ROUTE, status: 'active', groupId: 'g1', dayIndex: 2, shared: true }]}
        groups={[WALKERS]}
        size={SIZE}
        tools={TOOLS}
        regions={REGIONS}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('The Walkers’ journey, To the marsh: day 2 of 3 travelled.');
  });
});
