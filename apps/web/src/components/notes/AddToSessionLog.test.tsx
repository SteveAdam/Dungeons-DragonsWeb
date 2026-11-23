import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as pagesApi from '../../data/pages';
import type { Page } from '../../data/pages';
import { AddToSessionLog } from './AddToSessionLog';

vi.mock('../../data/pages', async importOriginal => ({
  ...(await importOriginal<typeof import('../../data/pages')>()),
  listPages: vi.fn(),
  appendToSession: vi.fn(),
}));

const session = (id: string, sessionNo: number): Page => ({
  id,
  campaignId: 'c1',
  kind: 'session',
  title: `Session ${sessionNo}`,
  body: '',
  tags: [],
  visibleToPlayers: true,
  folderId: null,
  sessionNo,
  realDate: null,
  ingameDay: null,
  attendees: [],
  legacyDate: null,
  updatedAt: 'v1',
});

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AddToSessionLog campaignId="c1" text={'Orsa: “Mind the roots.”'} what="Orsa’s line" />
    </QueryClientProvider>,
  );
}

beforeEach(() => vi.resetAllMocks());

describe('Add to session log (NOT-5)', () => {
  it('appends to the newest session log and says which', async () => {
    const user = userEvent.setup();
    vi.mocked(pagesApi.listPages).mockResolvedValue([
      session('s11', 11),
      session('s12', 12),
      { ...session('n1', 0), kind: 'note', sessionNo: null, title: 'A note' },
    ]);
    vi.mocked(pagesApi.appendToSession).mockResolvedValue(undefined);
    show();
    await user.click(await screen.findByRole('button', { name: 'Add Orsa’s line to the Session 12 log' }));
    expect(pagesApi.appendToSession).toHaveBeenCalledWith('s12', 'Orsa: “Mind the roots.”');
    expect(await screen.findByRole('status')).toHaveTextContent('Added to Session 12.');
  });

  it('is disabled until there is a session log', async () => {
    vi.mocked(pagesApi.listPages).mockResolvedValue([]);
    show();
    const button = await screen.findByRole('button', { name: 'Add Orsa’s line to a session log (none yet)' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('title', 'Start a session log in Notes first');
  });
});
