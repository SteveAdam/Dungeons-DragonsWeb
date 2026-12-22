import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import * as combatApi from '../../../data/combat';
import * as itemsApi from '../../../data/items';
import * as partyApi from '../../../data/party';
import { EndCombatDialog } from './EndCombatDialog';

vi.mock('../../../data/combat', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../data/combat')>()),
  getEndSummary: vi.fn(),
}));
vi.mock('../../../data/items', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../data/items')>()),
  createItem: vi.fn(async () => ({})),
}));
vi.mock('../../../data/party', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../data/party')>()),
  awardCoins: vi.fn(async () => undefined),
}));

// made-up creatures
const SUMMARY: combatApi.EndSummary = {
  monsters: [
    { id: 'g1', name: 'Gloomrat 1', xp: 25 },
    { id: 'g2', name: 'Gloomrat 2', xp: 25 },
  ],
  totalXp: 50,
  members: 3,
  each: 16,
  remainder: 2,
  combatants: [
    { id: 'a', name: 'Aldric', side: 'party', dealt: 17, taken: 5 },
    { id: 'g1', name: 'Gloomrat 1', side: 'enemy', dealt: 5, taken: 17 },
  ],
  unsourced: 12,
  partyId: 'party-1',
  note: 'Barrow: Gloomrat ×2',
};

function show(
  onAction = vi.fn(async () => ({ ended: true, summary: SUMMARY, awarded: true }) as Record<string, unknown>),
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <EndCombatDialog
        campaignId="c1"
        combatId="k1"
        version={7}
        busy={false}
        error={null}
        onAction={onAction}
        onClose={() => {}}
      />
    </QueryClientProvider>,
  );
  return onAction;
}

describe('EndCombatDialog', () => {
  it('shows the summary, ends the combat with the XP award, then gives loot to the Party', async () => {
    vi.mocked(combatApi.getEndSummary).mockResolvedValue(SUMMARY);
    const user = userEvent.setup();
    const onAction = show();
    const dialog = await screen.findByRole('dialog', { name: 'End the combat' });
    const defeated = await within(dialog).findByRole('list', { name: 'Defeated monsters' });
    expect(
      within(defeated)
        .getAllByRole('listitem')
        .map(li => li.textContent),
    ).toEqual(['Gloomrat 1: 25 XP', 'Gloomrat 2: 25 XP']);
    expect(within(dialog).getByText('50 XP: 16 each for 3 members (2 left over, not awarded).')).toBeInTheDocument();
    const table = within(dialog).getByRole('table', { name: 'Damage dealt and taken' });
    expect(within(table).getByRole('row', { name: 'Aldric 17 5' })).toBeInTheDocument();
    expect(within(dialog).getByText('12 damage came from the DM’s controls, not a combatant.')).toBeInTheDocument();
    expect(within(dialog).getByRole('checkbox', { name: /Award 50 XP to the Party/ })).toBeChecked();
    await user.click(within(dialog).getByRole('button', { name: 'End the combat' }));
    expect(onAction).toHaveBeenCalledWith({ action: 'end_combat', args: { awardXp: true } });
    expect(await screen.findByText('Awarded 50 XP to the Party.')).toBeInTheDocument();

    const loot = screen.getByRole('form', { name: 'Add loot' });
    await user.type(within(loot).getByRole('textbox', { name: 'Item' }), 'Rat-tooth necklace');
    await user.clear(within(loot).getByRole('textbox', { name: 'Quantity' }));
    await user.type(within(loot).getByRole('textbox', { name: 'Quantity' }), '2');
    await user.click(within(loot).getByRole('button', { name: 'Give the item' }));
    await waitFor(() =>
      expect(itemsApi.createItem).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Rat-tooth necklace', quantity: 2, ownerType: 'party', ownerId: 'party-1' }),
      ),
    );
    await user.type(within(loot).getByRole('textbox', { name: 'GP' }), '12');
    await user.click(within(loot).getByRole('button', { name: 'Give the coins' }));
    await waitFor(() =>
      expect(partyApi.awardCoins).toHaveBeenCalledWith({
        targetType: 'party',
        targetId: 'party-1',
        coins: { cp: 0, sp: 0, gp: 12, pp: 0 },
        source: 'encounter',
        note: 'Barrow: Gloomrat ×2',
      }),
    );
    expect(within(loot).getByRole('status')).toHaveTextContent('Given to the Party: Rat-tooth necklace ×2; 12 GP.');
  });

  it('the award can be left out; an award that fails is said', async () => {
    vi.mocked(combatApi.getEndSummary).mockResolvedValue(SUMMARY);
    const user = userEvent.setup();
    const onAction = show(
      vi.fn(async () => ({ ended: true, summary: SUMMARY, awarded: false, awardError: 'No party' })),
    );
    const box = await screen.findByRole('checkbox', { name: /Award 50 XP/ });
    await user.click(box);
    await user.click(screen.getByRole('button', { name: 'End the combat' }));
    expect(onAction).toHaveBeenCalledWith({ action: 'end_combat', args: { awardXp: false } });
    expect(await screen.findByText('The combat ended, but the XP was not awarded: No party')).toBeInTheDocument();
  });
});
