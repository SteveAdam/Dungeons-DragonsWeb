import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as paths from '../../../../data/paths';
import { axeViolations } from '../../../../test/axe';
import { PathFeed } from './PathFeed';

vi.mock('../../../../data/paths', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../../data/paths')>()),
  listPathFeed: vi.fn(),
}));

beforeEach(() => vi.clearAllMocks());

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <PathFeed campaignId="c1" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('the automatic progress feed (P6-7)', () => {
  it('lists each step completed automatically, with the event, and links to the paths', async () => {
    vi.mocked(paths.listPathFeed).mockResolvedValue([
      {
        id: 2,
        characterId: 'ch1',
        characterName: 'Tolin',
        pathId: 'p1',
        pathName: 'The Art of Mending',
        stepTitle: 'Bring a heartroot bloom',
        eventText: 'Came to own Heartroot Bloom',
        at: '2026-12-23T10:05:00Z',
      },
      {
        id: 1,
        characterId: 'ch1',
        characterName: 'Tolin',
        pathId: 'p1',
        pathName: 'The Art of Mending',
        stepTitle: 'Reach the Mourning Wood',
        eventText: 'Entered Mourning Wood',
        at: '2026-12-23T10:05:00Z',
      },
    ]);
    const { container } = show();
    const feed = await screen.findByRole('region', { name: 'Steps completed automatically' });
    const items = await within(feed).findAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent(
      'Step completed automatically: Tolin, The Art of Mending: Bring a heartroot bloom',
    );
    expect(within(items[0]).getByText('Came to own Heartroot Bloom')).toBeInTheDocument();
    expect(within(items[1]).getByRole('link', { name: 'Open paths' })).toHaveAttribute(
      'href',
      '/campaigns/c1/characters/ch1/paths',
    );
    expect(await axeViolations(container)).toEqual([]);
  });

  it('says when nothing has happened yet', async () => {
    vi.mocked(paths.listPathFeed).mockResolvedValue([]);
    show();
    expect(await screen.findByText('Nothing yet. Steps that play completes on its own show here.')).toBeInTheDocument();
  });
});
