import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCampaign } from '../../hooks/useCampaigns';
import { useMyRole } from '../../hooks/useMembers';
import { useConnectionCount } from '../../hooks/useRealtime';
import { DEFAULT_SETTINGS } from '../../lib/campaignSettings';
import { useToasts } from '../../state/toasts';
import { axeViolations } from '../../test/axe';
import { ConnectionBudgetWarning, ConnectionMeter } from './ConnectionBudget';

vi.mock('../../hooks/useCampaigns', () => ({ useCampaign: vi.fn() }));
vi.mock('../../hooks/useMembers', () => ({ useMyRole: vi.fn() }));
vi.mock('../../hooks/useRealtime', () => ({ useConnectionCount: vi.fn() }));

const given = (used: number, { role = 'dm', budget = 25 } = {}) => {
  vi.mocked(useMyRole).mockReturnValue({ data: role } as ReturnType<typeof useMyRole>);
  vi.mocked(useCampaign).mockReturnValue({
    data: { settings: { ...DEFAULT_SETTINGS, connectionBudget: budget } },
  } as unknown as ReturnType<typeof useCampaign>);
  vi.mocked(useConnectionCount).mockReturnValue(used);
};
const ui = (
  <MemoryRouter>
    <ConnectionMeter campaignId="c1" />
    <ConnectionBudgetWarning campaignId="c1" />
  </MemoryRouter>
);
const toasts = () => useToasts.getState().toasts.map(t => t.message);

beforeEach(() => useToasts.setState({ toasts: [] }));

describe('the connection budget', () => {
  it('shows the DM how many are in use', () => {
    given(7);
    render(ui);
    expect(screen.getByRole('meter', { name: 'Live connections' })).toHaveAttribute('aria-valuetext', '7 of 25');
    expect(screen.getByText('7 of 25')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('warns once at 20, and again only after it has gone down', () => {
    given(19);
    const { rerender } = render(ui);
    const now = (used: number) => {
      given(used);
      rerender(
        <MemoryRouter>
          <ConnectionMeter campaignId="c1" />
          <ConnectionBudgetWarning campaignId="c1" />
        </MemoryRouter>,
      );
    };
    expect(toasts()).toEqual([]);
    now(20);
    now(21);
    now(22);
    expect(toasts()).toEqual(['20 of 25 live connections are in use.']);
    now(10);
    now(20);
    expect(toasts()).toHaveLength(2);
  });

  it('explains the plan’s limits in a banner at 25, and has no accessibility problems', async () => {
    given(25);
    const { container } = render(ui);
    const banner = screen.getByRole('alert');
    expect(banner).toHaveTextContent('25 of 25 live connections are in use.');
    expect(banner).toHaveTextContent('200 connections and 100 messages a second');
    expect(screen.getByRole('link', { name: 'Change the budget' })).toHaveAttribute(
      'href',
      '/campaigns/c1/settings#rules',
    );
    expect(await axeViolations(container)).toEqual([]);
  });

  it('follows the budget the DM set', () => {
    given(5, { budget: 5 });
    render(ui);
    expect(screen.getByRole('alert')).toHaveTextContent('5 of 5');
  });

  it.each(['player', 'spectator'])('tells a %s nothing', role => {
    given(30, { role });
    const { container } = render(ui);
    expect(container).toBeEmptyDOMElement();
    expect(toasts()).toEqual([]);
  });
});
