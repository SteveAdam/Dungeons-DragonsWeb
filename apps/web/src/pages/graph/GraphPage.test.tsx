import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as entitiesApi from '../../data/entities';
import type { Entity, EntityLink } from '../../data/entities';
import * as graphApi from '../../data/graph';
import * as membersApi from '../../data/members';
import { openCampaignRealtime, setRealtimeTransport } from '../../lib/realtime';
import type { GraphElement } from '../../lib/relationshipGraph';
import { useDmModeStore } from '../../state/dmModeStore';
import { createFakeCampaign } from '../../test/fakeRealtime';
import GraphPage from './GraphPage';

// jsdom has no canvas: a stand-in shows what the page hands Cytoscape, as buttons
const canvas = vi.hoisted(() => ({ arriving: [] as string[] }));
vi.mock('./GraphCanvas', () => ({
  GraphCanvas: (props: {
    elements: GraphElement[];
    description: string;
    arriving: ReadonlySet<string>;
    onSelect: (id: string | null) => void;
    onMoved: (id: string, x: number, y: number) => void;
  }) => {
    canvas.arriving = [...props.arriving];
    const nodes = props.elements.filter(e => e.group === 'nodes');
    const edges = props.elements.filter(e => e.group === 'edges');
    return (
      <div role="img" aria-label={`Relationship web: ${props.description}`}>
        <ul aria-label="Nodes">
          {nodes.map(n => (
            <li key={n.data.id}>
              <button type="button" onClick={() => props.onSelect(n.data.id)}>
                {`${n.data.label} (${'shape' in n.data ? n.data.shape : ''}${n.classes ? `, ${n.classes}` : ''})`}
              </button>
              <button type="button" onClick={() => props.onMoved(n.data.id, 120, -40)}>
                {`drop ${n.data.label}`}
              </button>
            </li>
          ))}
        </ul>
        <ul aria-label="Edges">
          {edges.map(e => (
            <li key={e.data.id}>{`${'label' in e.data ? e.data.label : ''}${e.classes ? ` (${e.classes})` : ''}`}</li>
          ))}
        </ul>
      </div>
    );
  },
}));
vi.mock('../../data/entities', async importOriginal => ({
  ...(await importOriginal<typeof import('../../data/entities')>()),
  listEntities: vi.fn(),
  listLinks: vi.fn(),
  listFolders: vi.fn(),
  addLink: vi.fn(),
  removeLink: vi.fn(),
}));
vi.mock('../../data/graph', async importOriginal => ({
  ...(await importOriginal<typeof import('../../data/graph')>()),
  listPositions: vi.fn(),
  savePosition: vi.fn(),
  revealInWeb: vi.fn(),
}));
vi.mock('../../data/members', async importOriginal => ({
  ...(await importOriginal<typeof import('../../data/members')>()),
  getMyRole: vi.fn(),
}));
vi.mock('../../data/pages', async importOriginal => ({
  ...(await importOriginal<typeof import('../../data/pages')>()),
  getEntityPage: vi.fn(async () => ({ body: 'A fog-bound **harbour** town.', updatedAt: 't' })),
}));

const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const DM = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CHOIR = '33333333-3333-4333-8333-333333333333';
const SERVES = '44444444-4444-4444-8444-444444444444';

const entity = (id: string, name: string, type: Entity['type'], over: Partial<Entity> = {}): Entity => ({
  id,
  campaignId: C,
  type,
  name,
  folderId: null,
  visibleToPlayers: true,
  sortOrder: 0,
  tags: [],
  ...over,
});
const maren = entity('maren', 'Captain Maren', 'npc', { tags: ['harbour'] });
const port = entity('port', 'Port Vellum', 'location', { tags: ['harbour'] });
const choir = entity(CHOIR, 'Drowned Choir', 'faction', { visibleToPlayers: false });
const wood = entity('wood', 'Mourning Wood', 'location');
const owns: EntityLink = {
  id: 'l1',
  aId: 'maren',
  bId: 'port',
  labelAb: 'owns',
  labelBa: 'is owned by',
  hidden: false,
};
const serves: EntityLink = {
  id: SERVES,
  aId: 'port',
  bId: CHOIR,
  labelAb: 'serves',
  labelBa: 'is served by',
  hidden: true,
};
const holds: EntityLink = {
  id: 'l3',
  aId: 'port',
  bId: 'wood',
  labelAb: 'holds',
  labelBa: 'is held by',
  hidden: false,
};

function setup(role: 'dm' | 'player') {
  vi.mocked(membersApi.getMyRole).mockResolvedValue(role);
  vi.mocked(entitiesApi.listEntities).mockImplementation(async (_c, { includeHidden }) =>
    includeHidden ? [maren, port, choir, wood] : [maren, port, wood],
  );
  vi.mocked(entitiesApi.listLinks).mockImplementation(async (_c, { includeHidden }) =>
    includeHidden ? [owns, serves, holds] : [owns, holds],
  );
  vi.mocked(entitiesApi.listFolders).mockResolvedValue([]);
  vi.mocked(graphApi.listPositions).mockResolvedValue([{ entityId: 'maren', x: 10, y: 20, pinned: true }]);
}

function show(at = `/campaigns/${C}/graph`) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route path="/campaigns/:campaignId/graph" element={<GraphPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const nodeNames = () =>
  within(screen.getByRole('list', { name: 'Nodes' }))
    .getAllByRole('button')
    .filter(b => !b.textContent?.startsWith('drop '))
    .map(b => b.textContent);

beforeEach(() => {
  vi.clearAllMocks();
  useDmModeStore.setState({ dmMode: true });
});

describe('the relationship web, DM (REL-1)', () => {
  it('shows everything: a shape per type, hidden things marked, pinned nodes marked, both labels on each edge', async () => {
    setup('dm');
    show();
    await screen.findByRole('list', { name: 'Nodes' });
    expect(nodeNames()).toEqual([
      'Captain Maren (ellipse, pinned)',
      'Port Vellum (round-rectangle)',
      'Drowned Choir (hexagon, hidden)',
      'Mourning Wood (round-rectangle)',
    ]);
    expect(
      within(screen.getByRole('list', { name: 'Edges' }))
        .getAllByRole('listitem')
        .map(li => li.textContent),
    ).toEqual(['owns / is owned by', 'serves / is served by (hidden)', 'holds / is held by']);
    expect(screen.getByRole('img', { name: /4 entities and 3 relationships shown/ })).toBeInTheDocument();
  });

  it('a dragged node is pinned where it was dropped (REL-4)', async () => {
    const user = userEvent.setup();
    setup('dm');
    vi.mocked(graphApi.savePosition).mockResolvedValue();
    show();
    await user.click(await screen.findByRole('button', { name: 'drop Port Vellum' }));
    expect(graphApi.savePosition).toHaveBeenCalledWith(C, { entityId: 'port', x: 120, y: -40, pinned: true });
  });

  it('the panel: summary, Open page, relationships from its side; reveals a hidden one and a hidden entity', async () => {
    const user = userEvent.setup();
    setup('dm');
    vi.mocked(graphApi.revealInWeb).mockResolvedValue(true);
    show();
    await user.click(await screen.findByRole('button', { name: /^Port Vellum \(/ }));
    const panel = screen.getByRole('region', { name: 'Port Vellum' });
    expect(await within(panel).findByText('A fog-bound harbour town.')).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: 'Open page' })).toHaveAttribute(
      'href',
      `/campaigns/${C}/entities?entity=port`,
    );
    expect(
      within(within(panel).getByRole('list', { name: 'Relationships' }))
        .getAllByRole('listitem')
        .map(li => li.textContent?.trim()),
    ).toEqual(['is owned by Captain Maren', 'serves Drowned Choir · hidden', 'holds Mourning Wood']);
    await user.click(within(panel).getByRole('button', { name: 'Reveal: Port Vellum serves Drowned Choir' }));
    expect(graphApi.revealInWeb).toHaveBeenCalledWith('link', SERVES);

    await user.click(within(panel).getByRole('button', { name: 'Drowned Choir' }));
    const choirPanel = screen.getByRole('region', { name: 'Drowned Choir' });
    await user.click(within(choirPanel).getByRole('button', { name: 'Reveal Drowned Choir' }));
    expect(graphApi.revealInWeb).toHaveBeenCalledWith('entity', CHOIR);
  });

  it('ties a new thread with both labels, hidden if wished, and cuts one', async () => {
    const user = userEvent.setup();
    setup('dm');
    vi.mocked(entitiesApi.addLink).mockResolvedValue({ ...owns, id: 'l9' });
    vi.mocked(entitiesApi.removeLink).mockResolvedValue();
    show(`/campaigns/${C}/graph?entity=maren`);
    const form = await screen.findByRole('form', { name: 'Add a relationship from Captain Maren' });
    await user.type(within(form).getByLabelText('Captain Maren…'), 'fears');
    await user.selectOptions(within(form).getByLabelText('To'), 'Mourning Wood');
    await user.type(within(form).getByLabelText('Read from their side'), 'is feared by');
    await user.click(within(form).getByLabelText('Hidden from players'));
    await user.click(within(form).getByRole('button', { name: 'Tie the thread' }));
    expect(entitiesApi.addLink).toHaveBeenCalledWith({
      fromId: 'maren',
      toId: 'wood',
      label: 'fears',
      reverseLabel: 'is feared by',
      hidden: true,
    });
    await user.click(screen.getByRole('button', { name: 'Remove: Captain Maren owns Port Vellum' }));
    expect(entitiesApi.removeLink).toHaveBeenCalledWith('l1');
  });

  it('pins and unpins the selected node', async () => {
    const user = userEvent.setup();
    setup('dm');
    vi.mocked(graphApi.savePosition).mockResolvedValue();
    show(`/campaigns/${C}/graph?entity=maren`);
    const unpin = await screen.findByRole('button', { name: 'Unpin' });
    expect(unpin).toHaveAttribute('aria-pressed', 'true');
    await user.click(unpin);
    expect(graphApi.savePosition).toHaveBeenCalledWith(C, { entityId: 'maren', x: 10, y: 20, pinned: false });
  });
});

describe('filters (REL-3)', () => {
  it('by type, tag and name, and the neighbours of the selected node', async () => {
    const user = userEvent.setup();
    setup('dm');
    show(`/campaigns/${C}/graph?entity=maren`);
    await screen.findByRole('list', { name: 'Nodes' });
    const filters = screen.getByRole('group', { name: 'Filter the web' });
    await user.click(within(filters).getByLabelText('Location'));
    expect(nodeNames()).toEqual(['Captain Maren (ellipse, pinned)', 'Drowned Choir (hexagon, hidden)']);
    await user.click(within(filters).getByLabelText('Location'));
    await user.click(within(filters).getByRole('button', { name: 'harbour' }));
    expect(nodeNames()).toEqual(['Captain Maren (ellipse, pinned)', 'Port Vellum (round-rectangle)']);
    await user.click(within(filters).getByRole('button', { name: 'harbour' }));
    await user.type(within(filters).getByLabelText('Search'), 'wood');
    expect(nodeNames()).toEqual(['Mourning Wood (round-rectangle)']);
    await user.clear(within(filters).getByLabelText('Search'));
    await user.selectOptions(within(filters).getByLabelText('Show'), 'Captain Maren and neighbours');
    expect(nodeNames()).toEqual(['Captain Maren (ellipse, pinned)', 'Port Vellum (round-rectangle)']);
    await user.selectOptions(within(filters).getByLabelText('Show'), 'Captain Maren, two steps out');
    expect(nodeNames()).toHaveLength(4);
  });
});

describe('the table view (accessibility)', () => {
  it('lists every relationship (from, relationship, to), and choosing a name selects it', async () => {
    const user = userEvent.setup();
    setup('dm');
    show(`/campaigns/${C}/graph?view=table`);
    const table = await screen.findByRole('table', { name: 'Relationships (3)' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(
      rows.map(r =>
        within(r)
          .getAllByRole('cell')
          .map(c => c.textContent),
      ),
    ).toEqual([
      ['Captain Maren', 'owns (is owned by)', 'Port Vellum', 'Shown'],
      ['Port Vellum', 'serves (is served by)', 'Drowned Choir', 'Hidden'],
      ['Port Vellum', 'holds (is held by)', 'Mourning Wood', 'Shown'],
    ]);
    await user.click(within(rows[2]).getByRole('button', { name: 'Mourning Wood' }));
    expect(screen.getByRole('region', { name: 'Mourning Wood' })).toBeInTheDocument();
  });
});

describe('players (REL-1)', () => {
  it('ask only for what they may see, get no DM tools, and nothing hidden is in their data', async () => {
    const user = userEvent.setup();
    useDmModeStore.setState({ dmMode: false });
    setup('player');
    show(`/campaigns/${C}/graph?view=table`);
    const table = await screen.findByRole('table', { name: 'Relationships (2)' });
    expect(entitiesApi.listEntities).toHaveBeenCalledWith(C, { includeHidden: false });
    expect(entitiesApi.listLinks).toHaveBeenCalledWith(C, { includeHidden: false });
    expect(entitiesApi.listFolders).not.toHaveBeenCalled();
    expect(within(table).queryByRole('columnheader', { name: 'Players' })).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain('Drowned Choir');
    await user.click(within(table).getAllByRole('button', { name: 'Port Vellum' })[0]);
    const panel = screen.getByRole('region', { name: 'Port Vellum' });
    expect(within(panel).queryByRole('button', { name: /Pin|Reveal|Remove/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('form', { name: /Add a relationship/ })).not.toBeInTheDocument();
  });
});

describe('a reveal arrives live (REL-2)', () => {
  let close: () => void = () => {};
  afterEach(() => close());

  it('refetches the web and marks what arrived, for the canvas to show it appearing', async () => {
    useDmModeStore.setState({ dmMode: false });
    setup('player');
    const fake = createFakeCampaign(C, { [DM]: 'dm', [ME]: 'player' });
    setRealtimeTransport(fake.connect(ME));
    close = openCampaignRealtime({ campaignId: C, userId: ME, isDm: false });
    await act(async () => {
      await Promise.resolve();
      fake.flush();
    });
    show();
    await screen.findByRole('list', { name: 'Nodes' });
    expect(entitiesApi.listLinks).toHaveBeenCalledTimes(1);
    // the DM reveals "Port Vellum serves Drowned Choir" and the Choir
    vi.mocked(entitiesApi.listEntities).mockResolvedValue([maren, port, { ...choir, visibleToPlayers: true }, wood]);
    vi.mocked(entitiesApi.listLinks).mockResolvedValue([owns, { ...serves, hidden: false }, holds]);
    await act(async () => {
      await fake
        .connect(DM)
        .send({ campaignId: C, target: 'campaign', type: 'reveal', payload: { kind: 'entity', id: CHOIR } });
      fake.flush();
    });
    await waitFor(() => expect(nodeNames()).toContain('Drowned Choir (hexagon)'));
    expect(entitiesApi.listLinks).toHaveBeenCalledTimes(2);
    expect(canvas.arriving).toContain(CHOIR);
  });
});
