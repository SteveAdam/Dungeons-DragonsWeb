import { dateToAbsoluteDay, type CalendarDefinition } from '@dnd-manager/rules-engine';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as calendarApi from '../../../data/calendar';
import * as charactersApi from '../../../data/characters';
import * as pagesApi from '../../../data/pages';
import { PageConflict, type Page } from '../../../data/pages';
import { NotesTab } from './NotesTab';

vi.mock('../calendar/PrivateNotes', () => ({ PrivateNotes: () => null }));
vi.mock('../../../data/calendar');
vi.mock('../../../data/characters', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../data/characters')>()),
  listCharacters: vi.fn(),
}));
vi.mock('../../../data/pages', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../data/pages')>()),
  listPages: vi.fn(),
  listPageFolders: vi.fn(),
  listLinkTargets: vi.fn(),
  listBacklinks: vi.fn(),
  listLinksFrom: vi.fn(),
  getPageSecret: vi.fn(),
  savePage: vi.fn(),
  savePageSecret: vi.fn(),
  createPage: vi.fn(),
  deletePage: vi.fn(),
}));

const harptos: CalendarDefinition = {
  name: 'Harptos',
  months: [
    { name: 'Hammer', days: 30 },
    { name: 'Alturiak', days: 30 },
    { name: 'Mirtul', days: 31 },
  ],
  weekdays: ['One', 'Two', 'Three', 'Four', 'Five'],
  yearLabel: 'DR',
  epochYear: 1492,
  startWeekdayIndex: 0,
  seasons: [{ name: 'Thaw', startMonthIndex: 0, endMonthIndex: 2 }],
};
const MIRTUL_14 = dateToAbsoluteDay(harptos, { year: 1492, monthIndex: 2, dayOfMonth: 14 });

const page = (over: Partial<Page>): Page => ({
  id: 'g1',
  campaignId: 'c1',
  kind: 'note',
  title: 'Untitled',
  body: '',
  tags: [],
  visibleToPlayers: true,
  folderId: null,
  sessionNo: null,
  realDate: null,
  ingameDay: null,
  attendees: [],
  legacyDate: null,
  updatedAt: 'v1',
  ...over,
});

const S12 = page({
  id: 's12',
  kind: 'session',
  title: 'The harbour burns',
  sessionNo: 12,
  realDate: '2026-10-10',
  ingameDay: MIRTUL_14,
  body: 'The fog lifted. [[Captain Maren]] shouted from [[Port Vellum]]; nobody knew [[The Drowned Choir]].',
  tags: ['harbour', 'act 2'],
  attendees: ['ch1'],
});
const S11 = page({ id: 's11', kind: 'session', title: 'A bargain in the fog', sessionNo: 11 });
const S13 = page({
  id: 's13',
  kind: 'session',
  title: 'Prep: the drowned vault',
  sessionNo: 13,
  visibleToPlayers: false,
});
const QUEST = page({ id: 'q1', kind: 'quest', title: 'The crown shard', tags: ['act 2'] });

function setup(pages: Page[] = [S11, S12, S13, QUEST], calendar: CalendarDefinition | null = harptos) {
  vi.mocked(pagesApi.listPages).mockResolvedValue(pages);
  vi.mocked(pagesApi.listPageFolders).mockResolvedValue([]);
  vi.mocked(pagesApi.listLinkTargets).mockResolvedValue([
    { name: 'Captain Maren', kind: 'entity', id: 'e1', subtype: 'npc', mapId: null },
    { name: 'Port Vellum', kind: 'pin', id: 'p1', subtype: 'location', mapId: 'm1' },
    { name: 'Prep: the drowned vault', kind: 'page', id: 's13', subtype: 'session', mapId: null },
  ]);
  vi.mocked(pagesApi.listBacklinks).mockResolvedValue([
    { sourceKind: 'page', sourceId: 's13', targetName: 'the harbour burns', targetKind: 'page', targetId: 's12' },
  ]);
  vi.mocked(pagesApi.listLinksFrom).mockResolvedValue([
    { sourceKind: 'page', sourceId: 's12', targetName: 'captain maren', targetKind: 'entity', targetId: 'e1' },
    { sourceKind: 'page', sourceId: 's12', targetName: 'port vellum', targetKind: 'pin', targetId: 'p1' },
  ]);
  vi.mocked(pagesApi.getPageSecret).mockResolvedValue('Harbourmaster is the cultist.');
  vi.mocked(calendarApi.getCalendar).mockResolvedValue(calendar);
  vi.mocked(calendarApi.listWorldEvents).mockResolvedValue([
    {
      id: 'w1',
      campaignId: 'c1',
      day: MIRTUL_14 - 3,
      title: 'The fleet sails',
      description: '',
      visibleToPlayers: true,
    },
  ]);
  vi.mocked(charactersApi.listCharacters).mockResolvedValue([
    { id: 'ch1', campaignId: 'c1', ownerId: 'u1', name: 'Brannoc', xp: 0, levelApplied: 1 },
  ]);
}

function show(dmMode: boolean, at = '/campaigns/c1/notes') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[at]}>
        <NotesTab campaignId="c1" dmMode={dmMode} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('the notes spread (DM)', () => {
  it('lists pages with whether players may read them; sessions newest first in their own ribbon', async () => {
    const user = userEvent.setup();
    setup();
    show(true);
    const pagesList = await screen.findByRole('list', { name: 'Pages' });
    expect(
      within(pagesList)
        .getAllByRole('button')
        .map(b => b.textContent),
    ).toEqual(['The crown shardShared · Quest · act 2']);
    await user.click(screen.getByRole('tab', { name: 'Sessions' }));
    const sessions = screen.getByRole('list', { name: 'Session logs' });
    expect(
      within(sessions)
        .getAllByRole('button')
        .map(b => b.textContent),
    ).toEqual([
      '#13 Prep: the drowned vaultDM only',
      '#12 The harbour burnsShared · 14 Mirtul 1492 DR · harbour, act 2',
      '#11 A bargain in the fogShared',
    ]);
  });

  it('reads a session log: dates, linked text, the DM box, who was there, tags and backlinks', async () => {
    setup();
    show(true, '/campaigns/c1/notes?page=s12');
    const reader = await screen.findByRole('article', { name: 'The harbour burns' });
    expect(within(reader).getByText('Session 12')).toBeInTheDocument();
    expect(within(reader).getByText('Played 10 Oct 2026 · In-world 14 Mirtul 1492 DR')).toBeInTheDocument();
    expect(await within(reader).findByRole('link', { name: 'Captain Maren' })).toHaveAttribute(
      'href',
      '/campaigns/c1/entities?entity=e1',
    );
    expect(within(reader).getByRole('link', { name: 'Port Vellum' })).toHaveAttribute(
      'href',
      '/campaigns/c1/maps/m1?pin=p1',
    );
    // the DM sees a link that finds nothing as broken
    expect(within(reader).getByTitle('Nothing is called “The Drowned Choir” yet')).toBeInTheDocument();
    expect(await within(reader).findByRole('complementary', { name: 'DM only' })).toHaveTextContent(
      'Harbourmaster is the cultist.',
    );
    expect(within(reader).getByText('Brannoc')).toBeInTheDocument();
    expect(within(within(reader).getByRole('list', { name: 'Linked from' })).getByRole('link')).toHaveTextContent(
      'Prep: the drowned vault',
    );
    expect(
      within(within(reader).getByRole('list', { name: 'Linked entities' }))
        .getAllByRole('link')
        .map(a => a.textContent),
    ).toEqual(['Captain Maren']);
  });

  it('the seal shares a page or keeps it to the DM, checking it was not changed meanwhile', async () => {
    const user = userEvent.setup();
    setup();
    vi.mocked(pagesApi.savePage).mockResolvedValue({ ...S12, visibleToPlayers: false });
    show(true, '/campaigns/c1/notes?page=s12');
    const seal = await screen.findByRole('button', { name: 'Players may read this page' });
    expect(seal).toHaveAttribute('aria-pressed', 'true');
    await user.click(seal);
    expect(pagesApi.savePage).toHaveBeenCalledWith('s12', { visibleToPlayers: false }, 'v1');
  });

  it('starts the next session log', async () => {
    const user = userEvent.setup();
    setup();
    vi.mocked(pagesApi.createPage).mockResolvedValue(page({ id: 's14', kind: 'session', title: 'Into the vault' }));
    show(true, '/campaigns/c1/notes?view=sessions');
    await user.click(await screen.findByRole('button', { name: '+ New session' }));
    const form = screen.getByRole('form', { name: 'New session log' });
    await user.type(within(form).getByLabelText('Title of session 14'), 'Into the vault');
    await user.click(within(form).getByRole('button', { name: 'Create' }));
    expect(pagesApi.createPage).toHaveBeenCalledWith('c1', {
      title: 'Into the vault',
      kind: 'session',
      sessionNo: 14,
      visibleToPlayers: false,
    });
  });

  it('the timeline puts world events and dated sessions in in-game order', async () => {
    const user = userEvent.setup();
    setup();
    show(true);
    await user.click(await screen.findByRole('tab', { name: 'Timeline' }));
    const rows = within(screen.getByRole('list', { name: 'Timeline' })).getAllByRole('listitem');
    expect(rows.map(r => r.textContent)).toEqual([
      '11 Mirtul 1492 DRThe fleet sails',
      '14 Mirtul 1492 DR#12 The harbour burns',
    ]);
  });

  it('there is no timeline without a calendar', async () => {
    setup(undefined, null);
    show(true);
    await screen.findByRole('tab', { name: 'Sessions' });
    expect(screen.queryByRole('tab', { name: 'Timeline' })).not.toBeInTheDocument();
  });
});

describe('editing (DM)', () => {
  it('autosaves the text after a pause, against the version it opened, with a live preview', async () => {
    const user = userEvent.setup();
    setup();
    vi.mocked(pagesApi.savePage).mockResolvedValue({ ...S12, updatedAt: 'v2' });
    show(true, '/campaigns/c1/notes?page=s12');
    await user.click(await screen.findByRole('button', { name: 'Edit page' }));
    const text = screen.getByLabelText('Text');
    await user.clear(text);
    await user.type(text, 'Fire on the pier. **Run.**');
    expect(screen.getByRole('status')).toHaveTextContent('Unsaved changes');
    expect(within(screen.getByRole('region', { name: 'Preview' })).getByText('Run.').tagName).toBe('STRONG');
    await waitFor(() => expect(pagesApi.savePage).toHaveBeenCalled(), { timeout: 4000 });
    expect(pagesApi.savePage).toHaveBeenLastCalledWith(
      's12',
      expect.objectContaining({ body: 'Fire on the pier. **Run.**', sessionNo: 12, attendees: ['ch1'] }),
      'v1',
    );
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Saved'));
  });

  it('warns when the page changed elsewhere, and stops saving until the DM chooses', async () => {
    const user = userEvent.setup();
    setup();
    vi.mocked(pagesApi.savePage)
      .mockRejectedValueOnce(new PageConflict({ body: 'Theirs.', updatedAt: 'v9' }))
      .mockResolvedValue({ ...S12, updatedAt: 'v10' });
    show(true, '/campaigns/c1/notes?page=s12');
    await user.click(await screen.findByRole('button', { name: 'Edit page' }));
    await user.type(screen.getByLabelText('Text'), ' More.');
    const alert = await screen.findByRole('alert', {}, { timeout: 4000 });
    expect(alert).toHaveTextContent('This page was saved somewhere else');
    await user.click(within(alert).getByRole('button', { name: 'Keep mine over it' }));
    await waitFor(() => expect(pagesApi.savePage).toHaveBeenCalledTimes(2));
    expect(vi.mocked(pagesApi.savePage).mock.calls[1][2]).toBe('v9');
  });
});

describe('the notes spread (players)', () => {
  it('a player reads shared pages only: no DM box, no editing, no folders', async () => {
    setup([S11, S12]);
    show(false, '/campaigns/c1/notes?page=s12');
    const reader = await screen.findByRole('article', { name: 'The harbour burns' });
    expect(pagesApi.listPages).toHaveBeenCalledWith('c1', { includeHidden: false });
    expect(within(reader).queryByRole('complementary', { name: 'DM only' })).not.toBeInTheDocument();
    expect(pagesApi.getPageSecret).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /Edit page|New|Players may read/ })).not.toBeInTheDocument();
    // a link that finds nothing reads as plain text to a player
    expect(within(reader).queryByTitle(/Nothing is called/)).not.toBeInTheDocument();
    expect(reader).toHaveTextContent('nobody knew The Drowned Choir.');
  });

  it('shows an old free-text date read-only', async () => {
    setup([page({ id: 'old', kind: 'session', title: 'The Vault', sessionNo: 3, legacyDate: 'Late spring' })]);
    show(false, '/campaigns/c1/notes?page=old');
    expect(await screen.findByText('In-world Late spring')).toBeInTheDocument();
  });
});
