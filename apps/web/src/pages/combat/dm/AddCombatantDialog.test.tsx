import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { LibraryEntry } from '../../../hooks/useEncounter';
import { axeViolations } from '../../../test/axe';
import { AddCombatantDialog } from './AddCombatantDialog';

const BOG_TROLL = {
  ref: 'custom:bog-troll',
  name: 'Bog Troll',
  source: 'Custom',
  challengeRating: '3',
  xp: 700,
} as unknown as LibraryEntry;
vi.mock('../../../hooks/useEncounter', () => ({
  useEncounterLibrary: () => ({ entries: [BOG_TROLL], isLoading: false, error: null }),
}));

type Act = (r: { action: string }) => Promise<Record<string, unknown> | null>;
const adds: Act = async r => (r.action === 'add_combatants' ? { added: [{ id: 'n1' }, { id: 'n2' }] } : {});

function open(onAction = vi.fn<Act>(adds)) {
  const onClose = vi.fn();
  const view = render(
    <AddCombatantDialog campaignId="c1" version={10} error={null} onAction={onAction} onClose={onClose} />,
  );
  return { ...view, onAction, onClose };
}

describe('AddCombatantDialog', () => {
  it('adds creatures hidden from the library and rolls their initiative straight after', async () => {
    const user = userEvent.setup();
    const { onAction, onClose } = open();
    expect(await axeViolations(document.body)).toEqual([]);
    await user.click(screen.getByRole('checkbox', { name: 'Hidden from the players until revealed' }));
    await user.type(screen.getByRole('searchbox'), 'bog');
    const count = screen.getByRole('spinbutton');
    await user.clear(count);
    await user.type(count, '2');
    await user.click(screen.getByRole('button', { name: /^Add \d+ Bog Troll$/ }));
    expect(onAction).toHaveBeenNthCalledWith(1, {
      action: 'add_combatants',
      args: {
        combatants: [
          { monsterRef: 'custom:bog-troll', side: 'enemy', hidden: true },
          { monsterRef: 'custom:bog-troll', side: 'enemy', hidden: true },
        ],
      },
      version: 10,
    });
    expect(onAction).toHaveBeenNthCalledWith(2, {
      action: 'roll_initiative',
      args: { combatantIds: ['n1', 'n2'] },
      version: 11,
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('says so when they could not be added', async () => {
    const user = userEvent.setup();
    const { onClose } = open(vi.fn<Act>(async () => null));
    await user.type(screen.getByRole('searchbox'), 'bog');
    await user.click(screen.getByRole('button', { name: /^Add \d+ Bog Troll$/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('They could not be added.');
    expect(onClose).not.toHaveBeenCalled();
  });
});
