import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../../../data/features';
import { DataError } from '../../../data/errors';
import { axeViolations } from '../../../test/axe';
import { FeatureUses } from './FeatureUses';

vi.mock('../../../data/features', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../data/features')>()),
  getFeatureUses: vi.fn(),
  spendFeatureUses: vi.fn(),
}));

beforeEach(() => vi.clearAllMocks());

function show(className: string, level: number, spent: Record<string, number>, dmMode = false) {
  vi.mocked(api.getFeatureUses).mockResolvedValue(spent);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <FeatureUses characterId="ch1" className={className} level={level} abilityScores={{ cha: 10 }} dmMode={dmMode} />
    </QueryClientProvider>,
  );
}

describe('FeatureUses', () => {
  it('shows a level 2 Fighter what is left of Second Wind and Action Surge, and how each comes back', async () => {
    const view = show('Fighter', 2, { 'Second Wind': 1 });
    expect(await screen.findByRole('img', { name: '1 of 2 uses left' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '1 of 1 use left' })).toBeInTheDocument();
    expect(screen.getByText('One use back on a short rest, all on a long rest')).toBeInTheDocument();
    expect(screen.getByText('All back on a short or long rest')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Use Second Wind' })).toBeEnabled());
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it('spends a use and shows the new count at once', async () => {
    vi.mocked(api.spendFeatureUses).mockResolvedValue({ 'Second Wind': 2 });
    show('Fighter', 2, { 'Second Wind': 1 });
    const button = await screen.findByRole('button', { name: 'Use Second Wind' });
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.click(button);
    expect(api.spendFeatureUses).toHaveBeenCalledWith('ch1', 'Second Wind', 1);
    expect(await screen.findByRole('img', { name: '0 of 2 uses left' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Use Second Wind' })).toBeDisabled();
  });

  it('spends several points from a pool, never more than is left', async () => {
    vi.mocked(api.spendFeatureUses).mockResolvedValue({ 'Lay On Hands': 13 });
    show('Paladin', 3, { 'Lay On Hands': 10 });
    expect(await screen.findByText('5 of 15 hit points left')).toBeInTheDocument();
    const amount = screen.getByRole('spinbutton', { name: 'Lay On Hands: hit points to spend' });
    const spend = screen.getByRole('button', { name: 'Spend Lay On Hands' });
    await userEvent.clear(amount);
    await userEvent.type(amount, '6');
    expect(spend).toBeDisabled();
    await userEvent.clear(amount);
    await userEvent.type(amount, '3');
    await userEvent.click(spend);
    expect(api.spendFeatureUses).toHaveBeenCalledWith('ch1', 'Lay On Hands', 3);
    expect(await screen.findByText('2 of 15 hit points left')).toBeInTheDocument();
  });

  it('lets the DM give a use back', async () => {
    vi.mocked(api.spendFeatureUses).mockResolvedValue({});
    show('Barbarian', 1, { Rage: 1 }, true);
    const back = await screen.findByRole('button', { name: 'Give back one Rage' });
    await waitFor(() => expect(back).toBeEnabled());
    await userEvent.click(back);
    expect(api.spendFeatureUses).toHaveBeenCalledWith('ch1', 'Rage', -1);
    expect(await screen.findByRole('img', { name: '2 of 2 uses left' })).toBeInTheDocument();
  });

  it('shows no give-back button to players', async () => {
    show('Barbarian', 1, {});
    await screen.findByRole('button', { name: 'Use Rage' });
    expect(screen.queryByRole('button', { name: /Give back/ })).not.toBeInTheDocument();
  });

  it('says why a use was refused', async () => {
    vi.mocked(api.spendFeatureUses).mockRejectedValue(new DataError('validation', 'Not enough Rage left'));
    show('Barbarian', 1, {});
    const use = await screen.findByRole('button', { name: 'Use Rage' });
    await waitFor(() => expect(use).toBeEnabled());
    await userEvent.click(use);
    expect(await screen.findByRole('alert')).toHaveTextContent('Not enough Rage left');
  });

  it('shows nothing for a class without limited features at this level', () => {
    const view = show('Rogue', 3, {});
    expect(view.container).toBeEmptyDOMElement();
    expect(api.getFeatureUses).not.toHaveBeenCalled();
  });
});
