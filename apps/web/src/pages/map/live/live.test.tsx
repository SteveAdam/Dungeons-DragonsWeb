// P4-11: the live table's action bar and tool column, against a mocked data layer.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as charactersApi from '../../../data/characters';
import * as entitiesApi from '../../../data/entities';
import { DataError } from '../../../data/errors';
import * as inspirationApi from '../../../data/inspiration';
import * as pagesApi from '../../../data/pages';
import * as partyApi from '../../../data/party';
import * as rollsApi from '../../../data/rolls';
import * as safetyApi from '../../../data/safety';
import { useLastTabStore } from '../../../state/lastTab';
import { useToasts } from '../../../state/toasts';
import { axeViolations } from '../../../test/axe';
import { aGroup } from '../../../test/groupFixtures';
import { ActionBar } from './ActionBar';
import { LiveTools } from './LiveTools';

vi.mock('../../../data/characters');
vi.mock('../../../data/entities');
vi.mock('../../../data/inspiration');
vi.mock('../../../data/pages');
vi.mock('../../../data/party');
vi.mock('../../../data/rolls');
vi.mock('../../../data/safety');

const character = (id: string, name: string) => ({ id, campaignId: 'c1', ownerId: 'u', name, xp: 0, levelApplied: 1 });
const roll = (total: number, success: boolean) => ({ kept: total - 2, bonus: 2, total, success }) as rollsApi.RollRow;
const pause = (paused: boolean) => ({ paused, since: null, anonymous: false, name: null });
const onReveal = vi.fn();

function renderWith(node: ReactNode) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}
    >
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}
const renderBar = () =>
  renderWith(
    <ActionBar
      campaignId="c1"
      groups={[aGroup({ id: 'g1', name: 'Vanguard', characterIds: ['ch1'] })]}
      selectedGroupId={null}
      revealing={false}
      onReveal={onReveal}
    />,
  );
const action = (name: string | RegExp) => screen.getByRole('button', { name });

beforeEach(() => {
  vi.clearAllMocks();
  useLastTabStore.setState({ tabs: {} });
  useToasts.setState({ toasts: [] });
  vi.mocked(charactersApi.listCharacters).mockResolvedValue([character('ch1', 'Aldric'), character('ch2', 'Sera')]);
  vi.mocked(partyApi.getParty).mockResolvedValue({ id: 'p1', name: 'The Party', memberIds: ['ch1', 'ch2'] });
  vi.mocked(safetyApi.getTablePause).mockResolvedValue(pause(false) as never);
  vi.mocked(inspirationApi.listInspired).mockResolvedValue(['ch2']);
  vi.mocked(entitiesApi.listEntities).mockResolvedValue([]);
  vi.mocked(pagesApi.listPages).mockResolvedValue([]);
});

describe('the action bar', () => {
  it('has every action in order, each reached with Tab, and the waiting ones say why', async () => {
    const user = userEvent.setup();
    renderBar();
    const names = within(screen.getByRole('toolbar', { name: 'Table actions' }))
      .getAllByRole('button')
      .map(b => b.getAttribute('aria-label') ?? b.textContent);
    expect(names).toEqual([
      'Reveal fog',
      'Roll for party',
      'Award XP',
      'Inspiration',
      'Start combat (combat comes in a later update)',
      'Undo (undo comes in a later update)',
      'Pause table',
    ]);
    for (const name of names) {
      await user.tab();
      expect(screen.getByRole('button', { name: name as string })).toHaveFocus();
    }
    expect(action(/^Undo/)).toHaveAttribute('aria-disabled', 'true');
    expect(action(/^Start combat/)).toHaveAttribute('aria-disabled', 'true');
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('opens the fog tools', async () => {
    renderBar();
    await userEvent.click(action('Reveal fog'));
    expect(onReveal).toHaveBeenCalledOnce();
  });

  it('rolls one save for everyone, and shows a failure next to what worked', async () => {
    const user = userEvent.setup();
    vi.mocked(rollsApi.rollForCharacter)
      .mockResolvedValueOnce(roll(17, true))
      .mockRejectedValueOnce(new DataError('network', 'down'));
    renderBar();
    await user.click(action('Roll for party'));
    const card = screen.getByRole('dialog', { name: 'Roll for party' });
    await user.selectOptions(within(card).getByLabelText('Check or save'), 'Saving throw');
    await user.clear(within(card).getByLabelText('DC'));
    await user.type(within(card).getByLabelText('DC'), '15');
    await user.click(within(card).getByText('Roll in secret'));
    await user.click(await within(card).findByRole('button', { name: 'Roll for 2 characters' }));
    expect(await within(card).findByText('1 of 1 succeed')).toBeInTheDocument();
    expect(rollsApi.rollForCharacter).toHaveBeenCalledWith({
      campaignId: 'c1',
      characterId: 'ch1',
      kind: 'save',
      key: 'dex',
      target: 15,
      hidden: true,
    });
    expect(within(card).getAllByRole('listitem')).toHaveLength(2);
    await user.selectOptions(within(card).getByLabelText('Who rolls'), 'Vanguard');
    expect(within(card).getByRole('button', { name: 'Roll for Aldric' })).toBeEnabled();
    expect(await axeViolations(card)).toEqual([]);
  });

  it('gives Inspiration with a switch; Escape closes the card and the focus goes back', async () => {
    const user = userEvent.setup();
    vi.mocked(inspirationApi.setInspiration).mockResolvedValue();
    renderBar();
    await user.click(action('Inspiration'));
    const card = screen.getByRole('dialog', { name: 'Inspiration' });
    await waitFor(() => expect(within(card).getByRole('switch', { name: 'Sera' })).toBeChecked());
    expect(within(card).getByRole('switch', { name: 'Aldric' })).not.toBeChecked();
    await user.click(within(card).getByText('Aldric'));
    expect(inspirationApi.setInspiration).toHaveBeenCalledWith('ch1', true);
    // even when the focus has dropped out of the card
    (document.activeElement as HTMLElement).blur();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(action('Inspiration')).toHaveFocus();
  });

  it('tells of a pause that was refused, and offers to resume a paused table', async () => {
    const user = userEvent.setup();
    vi.mocked(safetyApi.requestPause).mockRejectedValue(new DataError('network', 'down'));
    const first = renderBar();
    await user.click(action('Pause table'));
    await waitFor(() => expect(useToasts.getState().toasts).toHaveLength(1));
    first.unmount();
    vi.mocked(safetyApi.getTablePause).mockResolvedValue(pause(true) as never);
    renderBar();
    await user.click(await screen.findByRole('button', { name: 'Resume table' }));
    expect(safetyApi.resumeTable).toHaveBeenCalled();
  });
});

describe('the tool column', () => {
  it('opens on Dialogue, and remembers the tab for the campaign', async () => {
    const user = userEvent.setup();
    const first = renderWith(<LiveTools campaignId="c1" />);
    expect(await screen.findByText(/No NPCs yet/)).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Combat' }));
    expect(screen.getByRole('tabpanel', { name: 'Combat' })).toHaveTextContent('in a later update');
    first.unmount();
    const { container } = renderWith(<LiveTools campaignId="c1" />);
    expect(screen.getByRole('tab', { name: 'Combat' })).toHaveAttribute('aria-selected', 'true');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('adds a note to the newest session log', async () => {
    const user = userEvent.setup();
    const page = { kind: 'session', body: 'They left town.', tags: [], visibleToPlayers: false };
    vi.mocked(pagesApi.listPages).mockResolvedValue([
      { ...page, id: 'p1', title: 'Session 1', sessionNo: 1 },
      { ...page, id: 'p2', title: 'Session 2', sessionNo: 2, body: 'They met Orsa.' },
    ] as never);
    useLastTabStore.setState({ tabs: { c1: { tools: 'notes' } } });
    renderWith(<LiveTools campaignId="c1" />);
    await user.type(await screen.findByLabelText('Add to the session 2 log'), 'She lied.');
    await user.click(screen.getByRole('button', { name: 'Add note' }));
    await waitFor(() => expect(pagesApi.appendToSession).toHaveBeenCalled());
    expect(vi.mocked(pagesApi.appendToSession).mock.calls[0]).toEqual(['p2', 'She lied.']);
    expect(screen.getByRole('article')).toHaveTextContent('They met Orsa.');
  });
});
