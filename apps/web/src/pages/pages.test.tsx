import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Campaign } from '../data/campaigns';
import * as campaignsApi from '../data/campaigns';
import { DataError } from '../data/errors';
import * as mapsApi from '../data/maps';
import type { Member } from '../data/members';
import * as membersApi from '../data/members';
import * as handoutsApi from '../data/handouts';
import { DmModeIndicator } from '../components/DmModeIndicator';
import { useDmModeStore } from '../state/dmModeStore';
import { useLastTabStore } from '../state/lastTab';
import { CampaignHubPage } from './CampaignHubPage';
import { CampaignListPage } from './CampaignListPage';
import { setViewport } from '../test/viewport';

// The data layer is mocked: these tests are about what each kind of person sees. The P0-3 components are swapped
// for plain stand-ins so the tests do not depend on their markup.
vi.mock('../components/ui', () => import('../test/uiStandIns'));
vi.mock('../data/campaigns');
vi.mock('../data/members');
vi.mock('../data/maps');
vi.mock('../data/handouts', async importOriginal => ({
  ...(await importOriginal<typeof import('../data/handouts')>()),
  listHandouts: vi.fn(async () => []),
}));
vi.mock('../data/partyGroups', async importOriginal => ({
  ...(await importOriginal<typeof import('../data/partyGroups')>()),
  listGroups: vi.fn(async () => []),
}));
vi.mock('../auth/authContext', () => ({ useAuth: () => ({ session: null }) }));

const campaign: Campaign = {
  id: 'c1',
  name: 'The Sunken Crown',
  rulesEdition: '2024',
  nextSessionAt: null,
  gameSeconds: 0,
  createdAt: '2026-10-18T10:00:00Z',
};
const members: Member[] = [
  { userId: 'u-dm', role: 'dm', joinedAt: '2026-10-18T10:00:00Z', displayName: 'Dungeon Dan', avatarUrl: null },
  {
    userId: 'u-pia',
    role: 'player',
    joinedAt: '2026-10-18T11:00:00Z',
    displayName: 'Pia',
    avatarUrl: 'https://cdn.example/pia.png',
  },
];
const hiddenMap = {
  id: 'm2',
  name: 'The drowned vault',
  imagePath: 'c1/vault.png',
  visibleToPlayers: false,
  createdAt: '',
};
const openMap = { id: 'm1', name: 'Sword Coast', imagePath: 'c1/coast.png', visibleToPlayers: true, createdAt: '' };

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        {/* the slot from the app header where the DM badge appears */}
        <DmModeIndicator />
        <Routes>
          <Route path="/campaigns" element={<CampaignListPage />} />
          <Route path="/campaigns/:campaignId/:tab?" element={<CampaignHubPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** What the database would answer for this person. */
function signInAs(role: 'dm' | 'player') {
  vi.mocked(campaignsApi.listCampaigns).mockResolvedValue([campaign]);
  vi.mocked(campaignsApi.getCampaign).mockResolvedValue(campaign);
  vi.mocked(membersApi.getMyRole).mockResolvedValue(role);
  vi.mocked(membersApi.listMembers).mockResolvedValue(members);
  vi.mocked(campaignsApi.getInviteCode).mockResolvedValue(role === 'dm' ? '7F3A9C21' : null);
  vi.mocked(mapsApi.listMaps).mockImplementation(async (_id, { includeHidden }) =>
    includeHidden ? [openMap, hiddenMap] : [openMap],
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(campaignsApi.listDeletedCampaigns).mockResolvedValue([]);
  localStorage.clear();
  useDmModeStore.setState({ dmMode: true });
});

describe('campaign list', () => {
  it('shows a friendly empty state', async () => {
    vi.mocked(campaignsApi.listCampaigns).mockResolvedValue([]);
    renderAt('/campaigns');
    expect(await screen.findByText('No campaigns yet')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Campaign name' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Invite code' })).toBeInTheDocument();
  });

  it('an invite link fills in the code, and joining still takes a press (P4-10)', async () => {
    renderAt('/campaigns?join=7F3A9C21');
    expect(await screen.findByRole('textbox', { name: 'Invite code' })).toHaveValue('7F3A9C21');
    expect(campaignsApi.joinCampaign).not.toHaveBeenCalled();
  });

  it('lets a DM restore a campaign deleted in the last day (P4-10)', async () => {
    vi.mocked(campaignsApi.listDeletedCampaigns).mockResolvedValueOnce([
      { id: 'c9', name: 'Lost Mine', restoreUntil: '2026-12-21T18:00:00Z' },
    ]);
    const user = userEvent.setup();
    renderAt('/campaigns');
    await user.click(await screen.findByRole('button', { name: 'Restore Lost Mine' }));
    expect(campaignsApi.restoreCampaign).toHaveBeenCalledWith('c9');
    await waitFor(() => expect(screen.queryByText('Lost Mine')).not.toBeInTheDocument());
  });

  it('lists my campaigns as links to their hubs', async () => {
    signInAs('player');
    renderAt('/campaigns');
    const link = await screen.findByRole('link', { name: /The Sunken Crown/ });
    expect(link).toHaveAttribute('href', '/campaigns/c1');
  });

  it('offers to continue the campaign opened last in this browser', async () => {
    const other = { ...campaign, id: 'c2', name: 'Ashes of Attara', rulesEdition: '2014' as const };
    vi.mocked(campaignsApi.listCampaigns).mockResolvedValue([campaign, other]);
    useLastTabStore.setState({ tabs: {}, last: 'c2' });
    renderAt('/campaigns');
    const hero = await screen.findByRole('region', { name: 'Continue where you left off' });
    expect(hero).toHaveTextContent('Ashes of Attara');
    expect(hero).toHaveTextContent('2014 rules');
    expect(within(hero).getByRole('link', { name: 'Open the campaign' })).toHaveAttribute('href', '/campaigns/c2');
    // every campaign still has its own card, the hero's too
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  it('has no hero while there are no campaigns', async () => {
    vi.mocked(campaignsApi.listCampaigns).mockResolvedValue([]);
    renderAt('/campaigns');
    await screen.findByText('No campaigns yet');
    expect(screen.queryByRole('region', { name: 'Continue where you left off' })).not.toBeInTheDocument();
  });

  it('acceptance 1: a DM creates a campaign and sees the invite code', async () => {
    signInAs('dm');
    vi.mocked(campaignsApi.listCampaigns).mockResolvedValue([]);
    vi.mocked(campaignsApi.createCampaign).mockResolvedValue(campaign);
    const user = userEvent.setup();
    renderAt('/campaigns');

    await user.type(await screen.findByRole('textbox', { name: 'Campaign name' }), 'The Sunken Crown');
    await user.click(screen.getByRole('button', { name: 'Create campaign' }));

    expect(campaignsApi.createCampaign).toHaveBeenCalledWith('The Sunken Crown');
    expect(await screen.findByRole('heading', { name: 'The Sunken Crown' })).toBeInTheDocument();
    const sealed = await screen.findByLabelText('Sealed invitation code');
    expect(await within(sealed).findByText('7F3A9C21')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'DM mode' })).toBeInTheDocument();
  });

  it('shows a create error in plain words', async () => {
    vi.mocked(campaignsApi.listCampaigns).mockResolvedValue([]);
    vi.mocked(campaignsApi.createCampaign).mockRejectedValue(
      new DataError('validation', 'Give your campaign a name of 1 to 120 characters.'),
    );
    const user = userEvent.setup();
    renderAt('/campaigns');
    await user.type(await screen.findByRole('textbox', { name: 'Campaign name' }), 'x');
    await user.click(screen.getByRole('button', { name: 'Create campaign' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Give your campaign a name of 1 to 120 characters.');
  });

  it('acceptance 3: a wrong code shows a friendly message and stays on the list', async () => {
    vi.mocked(campaignsApi.listCampaigns).mockResolvedValue([]);
    vi.mocked(campaignsApi.joinCampaign).mockRejectedValue(new DataError('invalid-code'));
    const user = userEvent.setup();
    renderAt('/campaigns');

    await user.type(await screen.findByRole('textbox', { name: 'Invite code' }), 'WRONG');
    await user.click(screen.getByRole('button', { name: 'Join campaign' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/does not match any campaign/);
    expect(screen.getByRole('heading', { name: 'Your campaigns' })).toBeInTheDocument();
  });

  it('survives a dropped connection and recovers with Try again', async () => {
    vi.mocked(campaignsApi.listCampaigns).mockRejectedValueOnce(new DataError('network'));
    const user = userEvent.setup();
    renderAt('/campaigns');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server');

    vi.mocked(campaignsApi.listCampaigns).mockResolvedValue([campaign]);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: /The Sunken Crown/ })).toBeInTheDocument();
  });
});

describe('campaign hub as a player (acceptance 2)', () => {
  it('joins with the code, then sees the hub without the code, the DM switch or the DM banner', async () => {
    signInAs('player');
    vi.mocked(campaignsApi.listCampaigns).mockResolvedValue([]);
    vi.mocked(campaignsApi.joinCampaign).mockResolvedValue('c1');
    const user = userEvent.setup();
    renderAt('/campaigns');

    await user.type(await screen.findByRole('textbox', { name: 'Invite code' }), '7F3A9C21');
    await user.click(screen.getByRole('button', { name: 'Join campaign' }));

    expect(await screen.findByRole('heading', { name: 'The Sunken Crown' })).toBeInTheDocument();
    expect(await screen.findByText(/2 members/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Sealed invitation code')).not.toBeInTheDocument();
    expect(screen.queryByText('7F3A9C21', { exact: false })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'DM mode' })).not.toBeInTheDocument();
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    expect(campaignsApi.getInviteCode).not.toHaveBeenCalled();
  });

  it('never asks for hidden maps and sees only the shared one', async () => {
    signInAs('player');
    renderAt('/campaigns/c1/maps');
    expect(await screen.findByText('Sword Coast')).toBeInTheDocument();
    expect(screen.queryByText('The drowned vault')).not.toBeInTheDocument();
    expect(mapsApi.listMaps).toHaveBeenCalledWith('c1', { includeHidden: false });
  });

  it('is told plainly when no map has been shared', async () => {
    signInAs('player');
    vi.mocked(mapsApi.listMaps).mockResolvedValue([]);
    renderAt('/campaigns/c1/maps');
    expect(await screen.findByText('Your DM has not shared a map with the party.')).toBeInTheDocument();
  });

  it('lists the people with their roles as words', async () => {
    signInAs('player');
    renderAt('/campaigns/c1/people');
    const dan = (await screen.findByText('Dungeon Dan')).closest('li') as HTMLElement;
    const pia = screen.getByText('Pia').closest('li') as HTMLElement;
    expect(within(dan).getByText('DM')).toBeInTheDocument();
    expect(within(pia).getByText('Player')).toBeInTheDocument();
  });

  it('cannot remove anyone', async () => {
    signInAs('player');
    renderAt('/campaigns/c1/people');
    await screen.findByText('Dungeon Dan');
    expect(screen.queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument();
  });
});

describe('removing members (CAM-2)', () => {
  it('a DM removes a player after confirming, and the list refreshes', async () => {
    signInAs('dm');
    vi.mocked(membersApi.removeMember).mockResolvedValue();
    const user = userEvent.setup();
    renderAt('/campaigns/c1/people');

    const dan = (await screen.findByText('Dungeon Dan')).closest('li') as HTMLElement;
    expect(within(dan).queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove Pia' }));
    expect(membersApi.removeMember).not.toHaveBeenCalled();
    expect(screen.getByText('Remove Pia?')).toBeInTheDocument();

    vi.mocked(membersApi.listMembers).mockResolvedValue([members[0]]);
    await user.click(screen.getByRole('button', { name: 'Yes, remove' }));
    expect(membersApi.removeMember).toHaveBeenCalledWith('c1', 'u-pia');
    await waitFor(() => expect(screen.queryByText('Pia')).not.toBeInTheDocument());
  });

  it('Keep cancels without removing', async () => {
    signInAs('dm');
    const user = userEvent.setup();
    renderAt('/campaigns/c1/people');
    await user.click(await screen.findByRole('button', { name: 'Remove Pia' }));
    await user.click(screen.getByRole('button', { name: 'Keep' }));
    expect(membersApi.removeMember).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Remove Pia' })).toBeInTheDocument();
  });

  it('shows a failure in plain words', async () => {
    signInAs('dm');
    vi.mocked(membersApi.removeMember).mockRejectedValue(new DataError('network'));
    const user = userEvent.setup();
    renderAt('/campaigns/c1/people');
    await user.click(await screen.findByRole('button', { name: 'Remove Pia' }));
    await user.click(screen.getByRole('button', { name: 'Yes, remove' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server');
    expect(screen.getByText('Pia')).toBeInTheDocument();
  });

  it('is hidden while the DM previews the player view', async () => {
    signInAs('dm');
    useDmModeStore.setState({ dmMode: false });
    renderAt('/campaigns/c1/people');
    await screen.findByText('Pia');
    expect(screen.queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument();
  });
});

describe('campaign hub as a DM', () => {
  it('shows the DM switch on, the sealed code and the hidden map, and copies the code', async () => {
    signInAs('dm');
    const user = userEvent.setup();
    renderAt('/campaigns/c1');

    expect(await screen.findByRole('switch', { name: 'DM mode' })).toBeChecked();
    const sealed = await screen.findByLabelText('Sealed invitation code');
    expect(await within(sealed).findByText('7F3A9C21')).toBeInTheDocument();
    expect(await screen.findByText('The drowned vault')).toBeInTheDocument();
    expect(screen.getByText('Hidden from players')).toBeInTheDocument();

    await user.click(within(sealed).getByRole('button', { name: 'Copy' }));
    expect(await within(sealed).findByText('Copied')).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe('7F3A9C21');
  });

  it('turning DM mode off previews the player view and stops asking for hidden maps', async () => {
    signInAs('dm');
    const user = userEvent.setup();
    renderAt('/campaigns/c1');
    await screen.findByText('The drowned vault');

    await user.click(screen.getByRole('switch', { name: 'DM mode' }));

    await waitFor(() => expect(screen.queryByText('The drowned vault')).not.toBeInTheDocument());
    expect(screen.queryByLabelText('Sealed invitation code')).not.toBeInTheDocument();
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'DM mode' })).toBeInTheDocument();
    expect(mapsApi.listMaps).toHaveBeenLastCalledWith('c1', { includeHidden: false });
    expect(JSON.parse(localStorage.getItem('dm-manager:dm-mode') ?? '{}').state.dmMode).toBe(false);
  });

  it('remembers DM mode being off after a reload', async () => {
    signInAs('dm');
    useDmModeStore.setState({ dmMode: false });
    renderAt('/campaigns/c1');
    await screen.findByText('Sword Coast');
    expect(screen.queryByLabelText('Sealed invitation code')).not.toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'DM mode' })).not.toBeChecked();
  });

  it('explains an empty chest', async () => {
    signInAs('dm');
    vi.mocked(mapsApi.listMaps).mockResolvedValue([]);
    renderAt('/campaigns/c1');
    expect(await screen.findByText('The chest is empty')).toBeInTheDocument();
  });
});

describe('the chronicle on a phone', () => {
  it('is a short header, with the DM desk folded into a drawer under it', async () => {
    setViewport(375, 812);
    signInAs('dm');
    const user = userEvent.setup();
    renderAt('/campaigns/c1');
    const chronicle = await screen.findByRole('region', { name: 'The chronicle' });
    expect(within(chronicle).getByRole('heading', { name: 'The Sunken Crown' })).toBeInTheDocument();
    expect(within(chronicle).getByText(/2 members/)).toBeInTheDocument();
    expect(within(chronicle).queryByText(/In the world it is/)).not.toBeInTheDocument();
    const drawer = within(chronicle).getByText('DM desk and hazards').closest('details') as HTMLElement;
    expect(drawer).not.toHaveAttribute('open');
    expect(within(drawer).getByRole('group', { name: 'DM desk' })).toBeInTheDocument();
    await user.click(within(drawer).getByText('DM desk and hazards'));
    expect(drawer).toHaveAttribute('open');
    vi.unstubAllGlobals();
  });

  it('opens the drawer when a weather card links to a hazard', async () => {
    setViewport(375, 812);
    signInAs('dm');
    renderAt('/campaigns/c1?hazard=cold');
    const chronicle = await screen.findByRole('region', { name: 'The chronicle' });
    expect(within(chronicle).getByText('DM desk and hazards').closest('details')).toHaveAttribute('open');
    vi.unstubAllGlobals();
  });

  it('keeps the whole page on a desk, with no drawer', async () => {
    signInAs('dm');
    renderAt('/campaigns/c1');
    const chronicle = await screen.findByRole('region', { name: 'The chronicle' });
    expect(within(chronicle).getByText(/In the world it is/)).toBeInTheDocument();
    expect(within(chronicle).queryByText('DM desk and hazards')).not.toBeInTheDocument();
  });
});

describe('hub navigation and errors', () => {
  it('Web points to the relationship web (P4-8)', async () => {
    signInAs('player');
    const user = userEvent.setup();
    renderAt('/campaigns/c1');
    await screen.findByRole('heading', { name: 'The Sunken Crown' });
    await user.click(screen.getByRole('tab', { name: 'Web' }));
    expect(await screen.findByRole('link', { name: 'Open the relationship web' })).toHaveAttribute(
      'href',
      '/campaigns/c1/graph',
    );
  });

  it('the Handouts tab is the DM’s: a player is sent back to Maps', async () => {
    signInAs('player');
    renderAt('/campaigns/c1/handouts');
    expect(await screen.findByText('Sword Coast')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Handouts' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Maps' })).toHaveAttribute('aria-selected', 'true');
  });

  it('a DM opens the Handouts library from the ribbon', async () => {
    signInAs('dm');
    vi.mocked(handoutsApi.listHandouts).mockResolvedValue([]);
    const user = userEvent.setup();
    renderAt('/campaigns/c1');
    await user.click(await screen.findByRole('tab', { name: 'Handouts' }));
    expect(await screen.findByText('No handouts yet')).toBeInTheDocument();
  });

  it('leads the DM, in DM mode only, to the campaign settings (P4-10)', async () => {
    signInAs('dm');
    const user = userEvent.setup();
    renderAt('/campaigns/c1');
    const link = await screen.findByRole('link', { name: 'Campaign settings' });
    expect(link).toHaveAttribute('href', '/campaigns/c1/settings');
    await user.click(screen.getByRole('switch', { name: 'DM mode' }));
    expect(screen.queryByRole('link', { name: 'Campaign settings' })).not.toBeInTheDocument();
  });

  it('sends an unknown tab back to Maps', async () => {
    signInAs('player');
    renderAt('/campaigns/c1/dragons');
    expect(await screen.findByText('Sword Coast')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Maps' })).toHaveAttribute('aria-selected', 'true');
  });

  it('says plainly when the campaign cannot be found, with a way back', async () => {
    vi.mocked(campaignsApi.getCampaign).mockRejectedValue(new DataError('not-found'));
    vi.mocked(membersApi.getMyRole).mockResolvedValue(null);
    renderAt('/campaigns/nope');
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not find that campaign/);
    expect(screen.getByRole('link', { name: /All campaigns/ })).toHaveAttribute('href', '/campaigns');
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('offers Try again when the hub cannot reach the server', async () => {
    vi.mocked(campaignsApi.getCampaign).mockRejectedValue(new DataError('network'));
    vi.mocked(membersApi.getMyRole).mockResolvedValue('player');
    renderAt('/campaigns/c1');
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});

describe('the last open tab (P4-11)', () => {
  beforeEach(() => useLastTabStore.setState({ tabs: { c1: { hub: 'people' } } }));

  it('is where a press on the campaign goes, while a plain address opens what it says', async () => {
    const user = userEvent.setup();
    signInAs('player');
    const list = renderAt('/campaigns');
    await user.click(await screen.findByRole('link', { name: /The Sunken Crown/ }));
    expect(await screen.findByRole('tabpanel', { name: 'People' })).toBeInTheDocument();
    list.unmount();
    renderAt('/campaigns/c1');
    expect(await screen.findByRole('tabpanel', { name: 'Maps' })).toBeInTheDocument();
  });

  it('is remembered from the address', async () => {
    signInAs('player');
    renderAt('/campaigns/c1/maps');
    await screen.findByRole('tabpanel', { name: 'Maps' });
    expect(useLastTabStore.getState().tabs.c1?.hub).toBe('maps');
  });
});
