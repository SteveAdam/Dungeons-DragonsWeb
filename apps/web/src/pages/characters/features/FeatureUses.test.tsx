import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../../../data/features';
import { DataError } from '../../../data/errors';
import * as spells from '../../../data/spells';
import { axeViolations } from '../../../test/axe';
import { FeatureUses } from './FeatureUses';

vi.mock('../../../data/features', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../data/features')>()),
  getFeatureUses: vi.fn(),
  getFeatureLog: vi.fn(),
  spendResource: vi.fn(),
  adjustResource: vi.fn(),
}));
vi.mock('../../../data/spells', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../data/spells')>()),
  getSpellState: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.getFeatureLog).mockResolvedValue([]);
});

const done = (
  used: Record<string, number>,
  result: api.ResourceResult = { note: 'Logged: apply the effect by hand' },
) => vi.mocked(api.spendResource).mockResolvedValue({ used, result });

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

  it('uses Second Wind: the server rolls and heals, and the sheet says so', async () => {
    done({ 'Second Wind': 2 }, { roll: 7, die: 'd10', bonus: 2, healed: 9, applied: true });
    show('Fighter', 2, { 'Second Wind': 1 });
    const button = await screen.findByRole('button', { name: 'Use Second Wind' });
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.click(button);
    expect(api.spendResource).toHaveBeenCalledWith('ch1', 'Second Wind', 1, {});
    expect(await screen.findByRole('img', { name: '0 of 2 uses left' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Second Wind: rolled 7 on the d10 + 2 = 9 hit points regained.',
    );
    expect(screen.getByRole('button', { name: 'Use Second Wind' })).toBeDisabled();
  });

  it('a feature without encoded mechanics is logged, to apply by hand', async () => {
    done({ 'Action Surge': 1 });
    show('Fighter', 2, {});
    const button = await screen.findByRole('button', { name: 'Use Action Surge' });
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.click(button);
    expect(await screen.findByText('Action Surge used. Logged: apply the effect by hand.')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '0 of 1 use left' })).toBeInTheDocument();
  });

  it('spends several points from a pool, never more than is left', async () => {
    done({ 'Lay On Hands': 13 });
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
    expect(api.spendResource).toHaveBeenCalledWith('ch1', 'Lay On Hands', 3, {});
    expect(await screen.findByText('2 of 15 hit points left')).toBeInTheDocument();
  });

  it('lets the DM give a use back', async () => {
    vi.mocked(api.adjustResource).mockResolvedValue({});
    show('Barbarian', 1, { Rage: 1 }, true);
    const back = await screen.findByRole('button', { name: 'Give back one Rage' });
    await waitFor(() => expect(back).toBeEnabled());
    await userEvent.click(back);
    expect(api.adjustResource).toHaveBeenCalledWith('ch1', 'Rage', 0, 'Given back by the DM');
    expect(await screen.findByRole('img', { name: '2 of 2 uses left' })).toBeInTheDocument();
  });

  it('shows no give-back button to players', async () => {
    show('Barbarian', 1, {});
    await screen.findByRole('button', { name: 'Use Rage' });
    expect(screen.queryByRole('button', { name: /Give back/ })).not.toBeInTheDocument();
  });

  it('says why a use was refused', async () => {
    vi.mocked(api.spendResource).mockRejectedValue(new DataError('validation', 'Not enough Rage left'));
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

  it('Arcane Recovery: picks expended slots within half the Wizard level, rounded up', async () => {
    vi.mocked(spells.getSpellState).mockResolvedValue({
      slotsUsed: [3, 1, 0, 0, 0, 0, 0, 0, 0],
      concentration: null,
      prepareOpen: false,
    });
    done({ 'Arcane Recovery': 1 }, { slots: [1, 1] });
    const view = show('Wizard', 3, {});
    const one = await screen.findByRole('spinbutton', { name: 'Level 1 (3 expended)' });
    const two = screen.getByRole('spinbutton', { name: 'Level 2 (1 expended)' });
    const use = screen.getByRole('button', { name: 'Use Arcane Recovery' });
    expect(screen.getByText('Up to 2 slot levels in all; chosen: 0.')).toBeInTheDocument();
    expect(use).toBeDisabled();
    await userEvent.clear(two);
    await userEvent.type(two, '1');
    await userEvent.clear(one);
    await userEvent.type(one, '1');
    expect(screen.getByText('Up to 2 slot levels in all; chosen: 3.')).toBeInTheDocument();
    expect(use).toBeDisabled();
    await userEvent.clear(two);
    await userEvent.type(two, '0');
    await userEvent.clear(one);
    await userEvent.type(one, '2');
    await waitFor(() => expect(use).toBeEnabled());
    expect(await axeViolations(view.container)).toEqual([]);
    await userEvent.click(use);
    expect(api.spendResource).toHaveBeenCalledWith('ch1', 'Arcane Recovery', 1, { slots: [1, 1] });
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Arcane Recovery: recovered a level 1 and a level 1 spell slot.',
    );
  });

  it('lists the latest uses', async () => {
    vi.mocked(api.getFeatureLog).mockResolvedValue([
      {
        id: 'l1',
        feature: 'Second Wind',
        kind: 'use',
        amount: 1,
        usedAfter: 1,
        result: {
          roll: 4,
          die: 'd10',
          bonus: 3,
          healed: 7,
          applied: false,
          note: 'In combat: apply the healing on the combat screen',
        },
        createdAt: '2026-12-22T10:00:00Z',
      },
      {
        id: 'l2',
        feature: 'Second Wind',
        kind: 'adjust',
        amount: -1,
        usedAfter: 0,
        result: {},
        createdAt: '2026-12-22T09:00:00Z',
      },
    ]);
    show('Fighter', 3, {});
    const list = await screen.findByRole('list', { name: 'Recent uses' });
    expect(list).toHaveTextContent(
      'Second Wind: rolled 4 on the d10 + 3 = 7 hit points. In combat: apply the healing on the combat screen.',
    );
    expect(list).toHaveTextContent('Second Wind: the DM set 0 spent.');
  });
});
