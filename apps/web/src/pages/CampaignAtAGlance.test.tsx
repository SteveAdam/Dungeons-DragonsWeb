import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Campaign } from '../data/campaigns';
import * as calendarApi from '../data/calendar';
import * as mapsApi from '../data/maps';
import * as membersApi from '../data/members';
import { CampaignAtAGlance } from './CampaignAtAGlance';

vi.mock('../data/members');
vi.mock('../data/maps');
vi.mock('../data/calendar');
vi.mock('../hooks/useMapView', () => ({
  useMapImageUrl: (path: string | undefined) => ({ data: path ? `blob:${path}` : undefined }),
}));

// made-up fixtures
const campaign: Campaign = {
  id: 'c1',
  name: 'The Sunken Crown',
  rulesEdition: '2024',
  nextSessionAt: null,
  gameSeconds: 37 * 3600 + 600,
  createdAt: '2026-10-18T10:00:00Z',
};
const person = (userId: string, displayName: string, role: 'dm' | 'player' = 'player') => ({
  userId,
  displayName,
  role,
  joinedAt: '2026-10-18T10:00:00Z',
  avatarUrl: null,
});

function show(isDm: boolean, value: Campaign = campaign) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <CampaignAtAGlance campaign={value} isDm={isDm} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(calendarApi.getCalendar).mockResolvedValue(null as never);
  vi.mocked(membersApi.listMembers).mockResolvedValue([
    person('u1', 'Dungeon Dan', 'dm'),
    ...['Pia', 'Rook', 'Sable', 'Tamsin', 'Uri'].map((n, i) => person(`p${i}`, n)),
  ]);
  vi.mocked(mapsApi.listMaps).mockResolvedValue([
    {
      id: 'm1',
      name: 'Sword Coast',
      imagePath: 'c1/m1.png',
      visibleToPlayers: true,
      createdAt: '2026-10-18T10:00:00Z',
    },
  ]);
});

describe('the campaign at a glance', () => {
  it('shows who is at the table, the hours of story so far and the next session', async () => {
    show(false);
    const glance = screen.getByRole('complementary', { name: 'The Sunken Crown at a glance' });
    expect(await within(glance).findByText('6 people')).toBeInTheDocument();
    expect(within(glance).getByText('+1')).toBeInTheDocument();
    expect(within(glance).getByText('37 hours of story')).toBeInTheDocument();
    expect(within(glance).getByText('Not set yet')).toBeInTheDocument();
  });

  it('shows the first map, linked, and asks a player only for shared maps', async () => {
    show(false);
    const link = await screen.findByRole('link', { name: 'Sword Coast' });
    expect(link).toHaveAttribute('href', '/campaigns/c1/maps/m1');
    expect(link.querySelector('img')).toHaveAttribute('src', 'blob:c1/m1.png');
    expect(mapsApi.listMaps).toHaveBeenCalledWith('c1', { includeHidden: false });
  });

  it('asks for every map for the DM, and shows no map when there is none', async () => {
    vi.mocked(mapsApi.listMaps).mockResolvedValue([]);
    show(true, { ...campaign, nextSessionAt: '2027-01-02T19:00:00Z' });
    expect(await screen.findByText('6 people')).toBeInTheDocument();
    expect(mapsApi.listMaps).toHaveBeenCalledWith('c1', { includeHidden: true });
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByText('Not set yet')).not.toBeInTheDocument();
  });
});
