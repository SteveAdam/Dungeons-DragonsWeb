import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as charactersApi from '../../data/characters';
import * as mapsApi from '../../data/maps';
import * as membersApi from '../../data/members';
import * as groupsApi from '../../data/partyGroups';
import { useHereSheet } from '../../state/hereSheet';
import { useLastTabStore } from '../../state/lastTab';
import { axeViolations } from '../../test/axe';
import { aGroup } from '../../test/groupFixtures';
import { setViewport } from '../../test/viewport';
import { PlayerNav } from './PlayerNav';

vi.mock('../../auth/authContext', () => ({ useAuth: () => ({ session: { user: { id: 'me' } } }) }));
vi.mock('../../data/characters');
vi.mock('../../data/maps');
vi.mock('../../data/members');
vi.mock('../../data/partyGroups');

const character = (id: string, ownerId: string) => ({
  id,
  campaignId: 'c1',
  ownerId,
  name: id,
  xp: 0,
  levelApplied: 1,
});
const Where = () => {
  const { pathname, search } = useLocation();
  return <output>{pathname + search}</output>;
};

function renderNav(path = '/campaigns/c1/notes') {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <PlayerNav campaignId="c1" />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const nav = () => screen.findByRole('navigation', { name: 'Your character' });

beforeEach(() => {
  vi.clearAllMocks();
  setViewport(360, 740);
  useHereSheet.setState({ open: true });
  useLastTabStore.setState({ tabs: {} });
  vi.mocked(membersApi.getMyRole).mockResolvedValue('player');
  vi.mocked(charactersApi.listCharacters).mockResolvedValue([character('theirs', 'other'), character('mine', 'me')]);
  vi.mocked(mapsApi.listMaps).mockResolvedValue([{ id: 'm1' }, { id: 'm2' }] as never);
  vi.mocked(groupsApi.listGroups).mockResolvedValue([aGroup({ mapId: 'm2', characterIds: ['mine'] })]);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the bottom navigation (P4-11)', () => {
  it("leads to the map of the character's own group, the sheet, the pack and the notes", async () => {
    const { container } = renderNav();
    const bar = await nav();
    await waitFor(() =>
      expect(within(bar).getByRole('link', { name: 'Here' })).toHaveAttribute('href', '/campaigns/c1/maps/m2'),
    );
    expect(
      within(bar)
        .getAllByRole('link')
        .map(a => [a.textContent, a.getAttribute('href')]),
    ).toEqual([
      ['Here', '/campaigns/c1/maps/m2'],
      ['Sheet', '/campaigns/c1/characters/mine'],
      ['Pack', '/campaigns/c1/characters/mine/pack'],
      ['Notes', '/campaigns/c1/notes'],
    ]);
    expect(within(bar).getByRole('link', { name: 'Notes' })).toHaveAttribute('aria-current', 'page');
    expect(document.documentElement.dataset.bottomBar).toBe('nav');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('remembers the tab, and Here on its own map folds the sheet and brings it back', async () => {
    renderNav();
    const bar = await nav();
    const here = within(bar).getByRole('link', { name: 'Here' });
    await waitFor(() => expect(here).toHaveAttribute('href', '/campaigns/c1/maps/m2'));
    act(() => useHereSheet.setState({ open: false }));
    await userEvent.click(here);
    expect(screen.getByText('/campaigns/c1/maps/m2')).toBeInTheDocument();
    expect(useHereSheet.getState().open).toBe(true);
    expect(useLastTabStore.getState().tabs.c1?.phone).toBe('here');
    await userEvent.click(here);
    expect(useHereSheet.getState().open).toBe(false);
    await userEvent.click(here);
    expect(useHereSheet.getState().open).toBe(true);
  });

  it('opens Here over the sheet while no map is shown to the player', async () => {
    vi.mocked(mapsApi.listMaps).mockResolvedValue([]);
    renderNav('/campaigns/c1/characters/mine?here=1');
    const here = within(await nav()).getByRole('link', { name: 'Here' });
    expect(here).toHaveAttribute('href', '/campaigns/c1/characters/mine?here=1');
    expect(here).toHaveAttribute('aria-current', 'page');
  });

  it.each([600, 768, 1024, 1366])('is not there at %i px', async width => {
    setViewport(width, 740);
    renderNav();
    await act(() => Promise.resolve());
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(membersApi.getMyRole).not.toHaveBeenCalled();
  });

  it.each(['a DM', 'someone without a character'])('is not there for %s', async who => {
    if (who === 'a DM') vi.mocked(membersApi.getMyRole).mockResolvedValue('dm');
    vi.mocked(charactersApi.listCharacters).mockResolvedValue([character('one', who === 'a DM' ? 'me' : 'other')]);
    renderNav();
    await waitFor(() => expect(charactersApi.listCharacters).toHaveBeenCalled());
    await waitFor(() => expect(membersApi.getMyRole).toHaveBeenCalled());
    await act(() => new Promise(done => setTimeout(done, 20)));
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });
});
