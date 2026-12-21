import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import * as combatApi from '../../data/combat';
import CombatPage from './CombatPage';

vi.mock('../../data/combat', async importOriginal => ({
  ...(await importOriginal<typeof import('../../data/combat')>()),
  getCombatOverview: vi.fn(),
}));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/campaigns/c1/combat/k1']}>
        <Routes>
          <Route path="/campaigns/:campaignId/combat/:combatId" element={<CombatPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('CombatPage (placeholder until P5-6)', () => {
  it('shows the round, the order of play and whose turn it is', async () => {
    vi.mocked(combatApi.getCombatOverview).mockResolvedValue({
      id: 'k1',
      name: 'Mourning Wood',
      status: 'active',
      round: 1,
      currentCombatantId: 'w1',
      combatants: [
        { id: 'w1', name: 'Thornwolf 1', side: 'enemy', initiative: 17 },
        { id: 'b', name: 'Brannoc', side: 'party', initiative: 12 },
      ],
    });
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Round 1' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Mourning Wood' })).toBeInTheDocument();
    const order = within(screen.getByRole('list', { name: 'Initiative order' })).getAllByRole('listitem');
    expect(order.map(li => li.textContent)).toEqual(['Thornwolf 1Initiative 17', 'BrannocInitiative 12']);
    expect(order[0]).toHaveAttribute('aria-current', 'true');
    expect(combatApi.getCombatOverview).toHaveBeenCalledWith('k1');
  });

  it('says so when the combat cannot be read', async () => {
    vi.mocked(combatApi.getCombatOverview).mockRejectedValue(new Error('gone'));
    renderPage();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});
