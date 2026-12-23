import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as combatApi from '../../../data/combat';
import { axeViolations } from '../../../test/axe';
import { HOUND, TAMSIN } from '../../../test/dmCombat';
import { HealthDialog, type HealthMode } from './HealthDialog';

vi.mock('../../../data/combat', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../data/combat')>()),
  previewDamage: vi.fn(),
}));

const wrap = (ui: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {ui}
    </QueryClientProvider>,
  );

function open(
  mode: HealthMode,
  onAction = vi.fn(async () => ({}) as Record<string, unknown> | null),
  combatant = HOUND,
) {
  const onClose = vi.fn();
  const view = wrap(
    <HealthDialog
      mode={mode}
      combatant={combatant}
      campaignId="c1"
      combatId="k1"
      version={10}
      busy={false}
      error="The rules say no."
      onAction={onAction}
      onClose={onClose}
    />,
  );
  return { ...view, onAction, onClose };
}

beforeEach(() => {
  vi.mocked(combatApi.previewDamage)
    .mockReset()
    .mockResolvedValue({
      byType: { slashing: 6, fire: 2 },
      total: 8,
      hpBefore: 13,
      tempBefore: 0,
      hpAfter: 5,
      tempAfter: 0,
      down: false,
      concentration: { spellId: 'bless', dc: 10 },
    });
});

describe('HealthDialog: damage', () => {
  it('takes an amount per type and a critical, previews it from the function, then applies it', async () => {
    const user = userEvent.setup();
    const { onAction, onClose } = open('damage');
    const dialog = screen.getByRole('dialog', { name: 'Damage: Mirehound' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Amount' }), '6');
    await user.click(screen.getByRole('button', { name: 'Add another damage type' }));
    const second = screen.getByRole('group', { name: 'Damage 2' });
    await user.type(within(second).getByRole('textbox', { name: 'Amount' }), '4');
    await user.click(screen.getByRole('checkbox', { name: /Critical Hit/ }));
    const preview = screen.getByRole('status', { name: 'What it will do' });
    await waitFor(() => expect(preview).toHaveTextContent('Takes 8: 6 slashing, 2 fire (of 4)'));
    expect(preview).toHaveTextContent('Hit points 13 → 5.');
    expect(preview).toHaveTextContent('Concentration on bless: a DC 10 save will be due.');
    expect(combatApi.previewDamage).toHaveBeenLastCalledWith({
      campaignId: 'c1',
      combatId: 'k1',
      combatantId: 'h1',
      parts: [
        { amount: 6, type: 'slashing' },
        { amount: 4, type: 'fire' },
      ],
      critical: true,
    });
    expect(await axeViolations(document.body)).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Apply the damage' }));
    expect(onAction).toHaveBeenCalledWith({
      action: 'apply_damage',
      args: {
        combatantId: 'h1',
        parts: [
          { amount: 6, type: 'slashing' },
          { amount: 4, type: 'fire' },
        ],
        critical: true,
      },
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('cannot apply nothing, and stays open with the reason when the function refuses', async () => {
    const user = userEvent.setup();
    const { onClose } = open(
      'damage',
      vi.fn(async () => null),
    );
    expect(screen.getByRole('button', { name: 'Apply the damage' })).toBeDisabled();
    await user.type(screen.getByRole('textbox', { name: 'Amount' }), '3');
    await user.click(screen.getByRole('button', { name: 'Apply the damage' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The rules say no.');
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('HealthDialog: healing and temporary hit points', () => {
  it('heals by an amount', async () => {
    const user = userEvent.setup();
    const { onAction } = open('heal', undefined, TAMSIN);
    expect(screen.getByText('Now 20 of 24 hit points.')).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: 'Hit points to restore' }), '4');
    await user.click(screen.getByRole('button', { name: 'Heal' }));
    expect(onAction).toHaveBeenCalledWith({ action: 'heal', args: { combatantId: 't', amount: 4 } });
    expect(combatApi.previewDamage).not.toHaveBeenCalled();
  });

  it('gives temporary hit points', async () => {
    const user = userEvent.setup();
    const { onAction } = open('temp', undefined, TAMSIN);
    await user.type(screen.getByRole('textbox', { name: 'Temporary hit points' }), '5');
    await user.click(screen.getByRole('button', { name: 'Give temporary hit points' }));
    expect(onAction).toHaveBeenCalledWith({ action: 'set_temp_hp', args: { combatantId: 't', amount: 5 } });
  });
});

describe('HealthDialog: the injury shortcut (P6-8)', () => {
  it('offers "Apply an injury instead" for a character, and only on damage', async () => {
    const user = userEvent.setup();
    const onApplyInjury = vi.fn();
    const props = {
      combatant: TAMSIN,
      campaignId: 'c1',
      combatId: 'k1',
      version: 10,
      busy: false,
      error: null,
      onAction: vi.fn(async () => ({}) as Record<string, unknown> | null),
      onClose: vi.fn(),
      onApplyInjury,
    };
    const view = wrap(<HealthDialog mode="damage" {...props} />);
    await user.click(screen.getByRole('button', { name: 'Apply an injury instead' }));
    expect(onApplyInjury).toHaveBeenCalledTimes(1);
    view.unmount();
    wrap(<HealthDialog mode="heal" {...props} />);
    expect(screen.queryByRole('button', { name: 'Apply an injury instead' })).not.toBeInTheDocument();
  });
});
