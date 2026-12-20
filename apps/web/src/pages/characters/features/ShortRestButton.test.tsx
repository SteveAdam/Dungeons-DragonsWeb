import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../../../data/features';
import { DataError } from '../../../data/errors';
import { PartyShortRestButton, ShortRestButton } from './ShortRestButton';

vi.mock('../../../data/features', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../data/features')>()),
  simpleShortRest: vi.fn(),
  simpleShortRestParty: vi.fn(),
}));

beforeEach(() => vi.clearAllMocks());
const wrap = (ui: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

describe('the simple short rest buttons', () => {
  it('rests one character and says what came back', async () => {
    vi.mocked(api.simpleShortRest).mockResolvedValue(undefined);
    wrap(<ShortRestButton characterId="ch1" name="Tor" />);
    await userEvent.click(screen.getByRole('button', { name: /Simple short rest/ }));
    expect(api.simpleShortRest).toHaveBeenCalledWith('ch1');
    expect(await screen.findByRole('status')).toHaveTextContent('Tor has rested');
  });

  it('rests the party and counts who rested', async () => {
    vi.mocked(api.simpleShortRestParty).mockResolvedValue(3);
    wrap(<PartyShortRestButton campaignId="c1" />);
    await userEvent.click(screen.getByRole('button', { name: /short rest for the party/ }));
    expect(await screen.findByRole('status')).toHaveTextContent('3 characters have rested');
  });

  it('says why a rest was refused', async () => {
    vi.mocked(api.simpleShortRest).mockRejectedValue(new DataError('forbidden', 'Only the DM can do that'));
    wrap(<ShortRestButton characterId="ch1" name="Tor" />);
    await userEvent.click(screen.getByRole('button', { name: /Simple short rest/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Only the DM can do that');
  });
});
