import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as combatApi from '../../../data/combat';
import { axeViolations } from '../../../test/axe';
import { HOUND, LURKER, TAMSIN } from '../../../test/dmCombat';
import { MonsterActions } from './MonsterActions';

vi.mock('../../../data/combat', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../data/combat')>()),
  previewAttack: vi.fn(),
}));

type Act = (r: {
  action: string;
  args?: Record<string, unknown>;
  version?: number;
}) => Promise<Record<string, unknown> | null>;

function open(target = TAMSIN, onAction: Act = vi.fn(async () => ({}))) {
  const view = render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MonsterActions
        campaignId="c1"
        combatId="k1"
        version={10}
        monster={HOUND}
        combatants={[TAMSIN, HOUND, LURKER]}
        target={target}
        busy={false}
        onAction={onAction}
      />
    </QueryClientProvider>,
  );
  return { ...view, onAction: onAction as ReturnType<typeof vi.fn> };
}

beforeEach(() => {
  vi.mocked(combatApi.previewAttack)
    .mockReset()
    .mockResolvedValue({
      weapon: 'Bite',
      bonus: 4,
      allowed: true,
      refusal: null,
      mode: { mode: 'normal', reasons: [] },
      band: 'reach',
      cover: 'none',
      distanceFt: 5,
      notes: [],
      chance: 0.5,
      critChance: 0.05,
    });
});

describe('MonsterActions', () => {
  it('previews an attack from the stat block through the function, then rolls it in secret when asked', async () => {
    const user = userEvent.setup();
    const { onAction } = open();
    await waitFor(() =>
      expect(combatApi.previewAttack).toHaveBeenCalledWith({
        campaignId: 'c1',
        combatId: 'k1',
        attackerId: 'h1',
        targetId: 't',
        weaponId: 'Bite',
      }),
    );
    expect(await axeViolations(document.body)).toEqual([]);
    await user.click(screen.getByRole('checkbox', { name: /Roll in secret/ }));
    await user.click(screen.getByRole('button', { name: 'Attack Tamsin with Bite' }));
    expect(onAction).toHaveBeenCalledWith({
      action: 'attack',
      args: { attackerId: 'h1', targetId: 't', weaponId: 'Bite', hidden: true },
    });
  });

  it('Multiattack runs the listed attacks in order, each expecting the version the last one made', async () => {
    const user = userEvent.setup();
    const { onAction } = open();
    await user.click(screen.getByRole('button', { name: 'Multiattack: Bite, Bite' }));
    expect(onAction.mock.calls.map(c => [c[0].args.weaponId, c[0].version])).toEqual([
      ['Bite', 10],
      ['Bite', 11],
    ]);
  });

  it('a refused attack stops the Multiattack and says where', async () => {
    const user = userEvent.setup();
    open(
      TAMSIN,
      vi.fn(async () => null),
    );
    await user.click(screen.getByRole('button', { name: 'Multiattack: Bite, Bite' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The Multiattack stopped after 0 of 2 attacks.');
  });

  it('a saving-throw action picks its targets; the function rolls the saves', async () => {
    const user = userEvent.setup();
    const { onAction } = open(null as never);
    expect(screen.getByText('Choose a target on the map or in the list.')).toBeInTheDocument();
    const targets = screen.getByRole('list', { name: 'Targets' });
    await user.click(within(targets).getByRole('checkbox', { name: 'Tamsin' }));
    await user.click(within(targets).getByRole('checkbox', { name: 'Mirehound 2' }));
    await user.click(screen.getByRole('button', { name: 'Use Bog Breath on 2 targets' }));
    expect(onAction).toHaveBeenCalledWith({
      action: 'save_action',
      args: { attackerId: 'h1', actionName: 'Bog Breath', targetIds: ['t', 'h2'], hidden: false },
    });
  });

  it('bonus actions, reactions and lair actions are logged by name', async () => {
    const user = userEvent.setup();
    const { onAction } = open();
    await user.click(screen.getByRole('button', { name: 'Bonus Action: Slink' }));
    expect(onAction).toHaveBeenLastCalledWith({
      action: 'log_action',
      args: { combatantId: 'h1', kind: 'bonus', name: 'Slink', hidden: false },
    });
    await user.click(screen.getByRole('button', { name: 'Reaction: Snap' }));
    expect(onAction).toHaveBeenLastCalledWith(
      expect.objectContaining({ args: expect.objectContaining({ kind: 'reaction' }) }),
    );
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'The mire rises');
    await user.click(screen.getByRole('button', { name: 'Log it' }));
    expect(onAction).toHaveBeenLastCalledWith({
      action: 'log_action',
      args: { combatantId: 'h1', kind: 'lair', name: 'The mire rises', hidden: false },
    });
  });
});
