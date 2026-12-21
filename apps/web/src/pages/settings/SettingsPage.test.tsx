// P4-10: the settings page, section by section, with the data layer mocked.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthState } from '../../auth/authContext';
import * as campaignsApi from '../../data/campaigns';
import * as charactersApi from '../../data/characters';
import { DataError } from '../../data/errors';
import * as membersApi from '../../data/members';
import { DEFAULT_SETTINGS } from '../../lib/campaignSettings';
import { axeViolations } from '../../test/axe';
import SettingsPage from './SettingsPage';

vi.mock('../../data/campaigns');
vi.mock('../../data/members');
vi.mock('../../data/characters');
vi.mock('../../hooks/useRealtime', () => ({ usePresence: () => [{ userId: 'u-pia', name: 'Pia', status: 'active' }] }));

const DAN = 'u-dan';
const daysAgo = (n: number) => new Date(Date.now() - n * 24 * 3600 * 1000).toISOString();
const member = (userId: string, role: membersApi.Role, displayName: string, lastSeenAt: string | null = null) => ({
  userId,
  role,
  joinedAt: '2026-10-18T10:00:00Z',
  lastSeenAt,
  displayName,
  avatarUrl: null,
});
const character = (id: string, ownerId: string | null, name: string) => ({
  id,
  campaignId: 'c1',
  ownerId,
  name,
  xp: 0,
  levelApplied: 1,
});

function show({ role = 'dm' as membersApi.Role | null, me = DAN, path = '/campaigns/c1/settings' } = {}) {
  vi.mocked(membersApi.getMyRole).mockResolvedValue(role);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider
        value={{
          session: { user: { id: me } } as unknown as AuthState['session'],
          loading: false,
          signOut: async () => {},
        }}
      >
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/campaigns" element={<p>The campaign list</p>} />
            <Route path="/campaigns/:campaignId" element={<p>The campaign hub</p>} />
            <Route path="/campaigns/:campaignId/settings" element={<SettingsPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { ...view, client };
}
const section = (name: string) => screen.findByRole('region', { name });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(campaignsApi.getCampaign).mockResolvedValue({
    id: 'c1',
    ownerId: DAN,
    name: 'The Sunken Crown',
    rulesEdition: '2024',
    nextSessionAt: null,
    gameSeconds: 0,
    settings: DEFAULT_SETTINGS,
    createdAt: '',
  });
  vi.mocked(campaignsApi.getInviteCode).mockResolvedValue('7F3A9C21');
  vi.mocked(campaignsApi.listSettingChanges).mockResolvedValue([]);
  vi.mocked(membersApi.listMembers).mockResolvedValue([
    member(DAN, 'dm', 'Dungeon Dan'),
    member('u-pia', 'player', 'Pia', daysAgo(3)),
    member('u-sam', 'spectator', 'Sam', daysAgo(3)),
  ]);
  vi.mocked(charactersApi.listCharacters).mockResolvedValue([
    character('ch1', 'u-pia', 'Mira'),
    character('ch2', null, 'Brannoc'),
  ]);
});

describe('who may open it', () => {
  it.each(['player', 'spectator'] as const)('sends a %s back to the campaign', async role => {
    show({ role });
    expect(await screen.findByText('The campaign hub')).toBeInTheDocument();
    expect(campaignsApi.getInviteCode).not.toHaveBeenCalled();
  });

  it('sends someone with no role, as after the campaign is deleted, to the campaign list and not into the campaign', async () => {
    show({ role: null });
    expect(await screen.findByText('The campaign list')).toBeInTheDocument();
  });

  it('gives the DM the five sections, and has no accessibility problems', async () => {
    const { container } = show();
    const nav = await screen.findByRole('navigation', { name: 'Settings sections' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map(a => a.textContent),
    ).toEqual(['Members', 'Rules', 'Discord', 'Export', 'Danger zone']);
    for (const link of within(nav).getAllByRole('link')) {
      expect(container.querySelector(link.getAttribute('href') as string)).toBeInTheDocument();
    }
    await screen.findByText('Mira · here now');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('marks the section the link points to', async () => {
    show({ path: '/campaigns/c1/settings#rules' });
    expect(await screen.findByRole('link', { name: 'Rules' })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('link', { name: 'Members' })).not.toHaveAttribute('aria-current');
  });
});

describe('members', () => {
  it('lists each member with their character and when they were last here', async () => {
    show();
    const members = await section('Members');
    expect(await within(members).findByText('Mira · here now')).toBeInTheDocument();
    expect(within(members).getByText('last seen 3 days ago')).toBeInTheDocument();
    expect(within(members).getByText('DM · owner')).toBeInTheDocument();
    expect(within(members).queryByRole('button', { name: 'Remove Dungeon Dan' })).not.toBeInTheDocument();
  });

  it('removes a member only after a confirmation that says what happens to their characters', async () => {
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Remove Pia' }));
    expect(
      await screen.findByText('Remove Pia? They lose access at once. Their characters stay, without a player.'),
    ).toBeInTheDocument();
    expect(membersApi.removeMember).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Yes, remove' }));
    expect(membersApi.removeMember).toHaveBeenCalledWith('c1', 'u-pia');
  });

  it('turns a player into a spectator', async () => {
    const user = userEvent.setup();
    show();
    const role = await screen.findByRole('combobox', { name: 'Role of Pia' });
    expect(role).toHaveValue('player');
    await user.selectOptions(role, 'Spectator');
    expect(membersApi.setMemberRole).toHaveBeenCalledWith('c1', 'u-pia', 'spectator');
  });

  it('gives a character without a player to one, and never offers a spectator', async () => {
    const user = userEvent.setup();
    show();
    const to = await screen.findByRole('combobox', { name: 'New player for Brannoc' });
    await waitFor(() =>
      expect(
        within(to)
          .getAllByRole('option')
          .map(o => o.textContent),
      ).toEqual(['Choose a player', 'Pia']),
    );
    expect(screen.getByRole('button', { name: 'Give Brannoc' })).toBeDisabled();
    await user.selectOptions(to, 'Pia');
    await user.click(screen.getByRole('button', { name: 'Give Brannoc' }));
    expect(charactersApi.giveCharacter).toHaveBeenCalledWith('ch2', 'u-pia');
  });

  it('copies the invite link', async () => {
    const user = userEvent.setup();
    show();
    await screen.findByText('7F3A9C21');
    await user.click(screen.getByRole('button', { name: 'Copy invite link' }));
    expect(await screen.findByText('Invite link copied.')).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe(`${window.location.origin}/campaigns?join=7F3A9C21`);
  });

  it('makes a new invite code after a confirmation', async () => {
    vi.mocked(campaignsApi.rotateInviteCode).mockResolvedValue('AAAA1111');
    const user = userEvent.setup();
    show();
    await screen.findByText('7F3A9C21');
    await user.click(screen.getByRole('button', { name: 'New invite code' }));
    expect(campaignsApi.rotateInviteCode).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Yes, new code' }));
    expect(await screen.findByText('AAAA1111')).toBeInTheDocument();
    expect(screen.queryByText('7F3A9C21')).not.toBeInTheDocument();
  });
});

describe('rules', () => {
  it('shows the core rules as locked and every optional rule with its default', async () => {
    show();
    const rules = await section('Rules');
    expect(within(rules).getByText('Core rules: standard 2024 rules. These cannot be changed.')).toBeInTheDocument();
    expect(within(rules).getByRole('switch', { name: 'Flanking' })).not.toBeChecked();
    expect(within(rules).getByRole('switch', { name: 'Player pings' })).toBeChecked();
    expect(within(rules).getByRole('combobox', { name: 'Night falls' })).toHaveValue('18');
  });

  it('saves one setting at a time', async () => {
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('switch', { name: 'Players can give items to each other' }));
    expect(campaignsApi.setCampaignSetting).toHaveBeenCalledWith('c1', 'allowItemGifting', false);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Day starts' }), '07:00');
    expect(campaignsApi.setCampaignSetting).toHaveBeenCalledWith('c1', 'daylightStartHour', 7);
  });

  it('changes the connection budget, within its limits (P4-12)', async () => {
    const user = userEvent.setup();
    show();
    const budget = await screen.findByRole('spinbutton', { name: 'Connection budget' });
    const save = screen.getByRole('button', { name: 'Save budget' });
    expect(budget).toHaveValue(25);
    expect(save).toBeDisabled();
    await user.clear(budget);
    await user.type(budget, '4');
    expect(save).toBeDisabled();
    await user.clear(budget);
    await user.type(budget, '40');
    await user.click(save);
    expect(campaignsApi.setCampaignSetting).toHaveBeenCalledWith('c1', 'connectionBudget', 40);
  });

  it('says why a change was refused', async () => {
    vi.mocked(campaignsApi.setCampaignSetting).mockRejectedValue(new DataError('forbidden'));
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('switch', { name: 'Flanking' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Flanking' })).not.toBeChecked();
  });

  it('shows who changed what', async () => {
    vi.mocked(campaignsApi.listSettingChanges).mockResolvedValue([
      { id: 2, userId: DAN, key: 'pingsEnabled', oldValue: null, newValue: false, at: '2026-12-01T18:00:00Z' },
      { id: 1, userId: 'u-gone', key: 'flanking', oldValue: false, newValue: true, at: '2026-12-01T17:00:00Z' },
    ]);
    show();
    const log = await screen.findByRole('list', { name: 'Recent changes' });
    const [first, second] = within(log).getAllByRole('listitem');
    await waitFor(() => expect(first).toHaveTextContent('Player pings: from on to off · Dungeon Dan'));
    expect(second).toHaveTextContent('Flanking: from off to on · Someone who has left');
  });
});

describe('Discord and Export', () => {
  it.each(['Discord', 'Export'])('%s says it is coming and what it will do', async name => {
    show();
    expect(within(await section(name)).getByText('Coming soon')).toBeInTheDocument();
  });
});

describe('danger zone', () => {
  it('deletes only when the name is typed, then leaves for the campaign list', async () => {
    const user = userEvent.setup();
    show();
    const zone = await section('Danger zone');
    const button = within(zone).getByRole('button', { name: 'Delete campaign' });
    await user.type(within(zone).getByRole('textbox'), 'The sunken crown');
    expect(button).toBeDisabled();
    await user.clear(within(zone).getByRole('textbox'));
    await user.type(within(zone).getByRole('textbox'), 'The Sunken Crown');
    await user.click(button);
    expect(campaignsApi.deleteCampaign).toHaveBeenCalledWith('c1', 'The Sunken Crown');
    expect(await screen.findByText('The campaign list')).toBeInTheDocument();
  });

  it('stays on the campaign list when the role is found gone just after the delete (CI, 2026-12-20)', async () => {
    const user = userEvent.setup();
    const { client } = show();
    const zone = await section('Danger zone');
    await user.type(within(zone).getByRole('textbox'), 'The Sunken Crown');
    vi.mocked(membersApi.getMyRole).mockResolvedValue(null);
    const deleted = vi.spyOn(client, 'invalidateQueries');
    await user.click(within(zone).getByRole('button', { name: 'Delete campaign' }));
    await client.invalidateQueries();
    expect(await screen.findByText('The campaign list')).toBeInTheDocument();
    expect(screen.queryByText('The campaign hub')).not.toBeInTheDocument();
    expect(deleted).toHaveBeenCalledWith({ queryKey: ['deleted-campaigns'] });
  });

  it('transfers to another member after a confirmation', async () => {
    const user = userEvent.setup();
    show();
    const zone = await section('Danger zone');
    await user.selectOptions(await within(zone).findByRole('combobox', { name: 'New owner' }), 'Pia');
    await user.click(within(zone).getByRole('button', { name: 'Transfer' }));
    expect(campaignsApi.transferCampaign).not.toHaveBeenCalled();
    await user.click(within(zone).getByRole('button', { name: 'Yes, transfer' }));
    expect(campaignsApi.transferCampaign).toHaveBeenCalledWith('c1', 'u-pia');
  });

  it('offers neither to a DM who is not the owner', async () => {
    show({ me: 'u-other-dm' });
    const zone = await section('Danger zone');
    expect(within(zone).getByText('Only the owner can transfer or delete this campaign.')).toBeInTheDocument();
    expect(within(zone).queryByRole('button')).not.toBeInTheDocument();
  });
});
