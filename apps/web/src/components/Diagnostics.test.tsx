import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { useRealtime } from '../hooks/useRealtime';
import Diagnostics from './Diagnostics';

vi.mock('../hooks/useRealtime', () => ({ useRealtime: vi.fn() }));

it('reads the connection only while it is open', async () => {
  const diagnostics = vi.fn(() => ({
    connection: 'connected',
    channels: [{ topic: 'campaign:c1', status: 'subscribed' }],
    sentPerSecond: 0.4,
    receivedPerSecond: 12,
    sentTotal: 2,
    receivedTotal: 60,
  }));
  vi.mocked(useRealtime).mockReturnValue({ diagnostics } as unknown as ReturnType<typeof useRealtime>);
  render(<Diagnostics />);
  expect(diagnostics).not.toHaveBeenCalled();
  await userEvent.setup().click(screen.getByText('Diagnostics'));
  expect(await screen.findByText('12.0 a second, 60 in all')).toBeInTheDocument();
  expect(screen.getByText('0.4 a second, 2 in all')).toBeInTheDocument();
  expect(within(screen.getByRole('list', { name: 'Channels' })).getByRole('listitem')).toHaveTextContent(
    'campaign:c1 subscribed',
  );
});

it('says so when no campaign is live', () => {
  vi.mocked(useRealtime).mockReturnValue(null);
  render(<Diagnostics />);
  expect(screen.getByText('No campaign is live.')).toBeInTheDocument();
});
