import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ViewCombatant } from '../../data/combat';
import { axeViolations } from '../../test/axe';
import { ActionPanel, type ActionPanelProps } from './ActionPanel';

const ALDRIC: ViewCombatant = {
  id: 'a',
  kind: 'character',
  name: 'Aldric',
  side: 'party',
  size: 'medium',
  x: 2,
  y: 2,
  initiative: 15,
  conditions: [],
  defeated: false,
  characterId: 'ch1',
  mine: true,
  hp: 12,
  hpMax: 12,
  ac: 16,
  speed: 25,
  resources: { actions: 1, bonusActions: 1, reactions: 1, movementRemainingFt: 25, attacksRemaining: 0, speedFt: 25 },
};
const WOLF = { ...ALDRIC, id: 'w', name: 'Wolf 1', side: 'enemy', kind: 'monster', mine: false } as ViewCombatant;

function setup(over: Partial<ActionPanelProps> = {}) {
  const props: ActionPanelProps = {
    current: ALDRIC,
    canAct: true,
    isDm: false,
    weapons: [
      { id: 'axe', name: 'Greataxe' },
      { id: 'unarmed', name: 'Unarmed Strike' },
    ],
    weaponId: 'axe',
    onWeapon: vi.fn(),
    target: null,
    pendingMove: null,
    onConfirmMove: vi.fn(),
    onCancelMove: vi.fn(),
    onAction: vi.fn(),
    busy: false,
    message: null,
    error: null,
    ...over,
  };
  return { props, ...render(<ActionPanel {...props} />) };
}

describe('ActionPanel', () => {
  it('shows the economy and the actions; Attack waits for a target', async () => {
    const { container } = setup();
    const economy = container.querySelector('dl')!;
    expect(economy).toHaveTextContent('ActionReadyBonus actionReadyMovement25 of 25 ftReactionReady');
    expect(screen.getByRole('button', { name: 'Attack: choose a target' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Dash' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Help' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Use an item' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cast a spell' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'End turn' })).toBeEnabled();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('with a target: attacks with the chosen weapon, helps against an enemy, ends the turn', async () => {
    const user = userEvent.setup();
    const { props } = setup({ target: WOLF });
    await user.click(screen.getByRole('button', { name: 'Attack Wolf 1 with Greataxe' }));
    expect(props.onAction).toHaveBeenCalledWith({ action: 'attack', args: { targetId: 'w', weaponId: 'axe' } });
    await user.click(screen.getByRole('button', { name: 'Help against Wolf 1' }));
    expect(props.onAction).toHaveBeenCalledWith({
      action: 'take_action',
      args: { choice: 'help', help: { kind: 'attack', enemyId: 'w' } },
    });
    await user.selectOptions(screen.getByRole('combobox', { name: 'Weapon' }), 'unarmed');
    expect(props.onWeapon).toHaveBeenCalledWith('unarmed');
    await user.click(screen.getByRole('button', { name: 'End turn' }));
    expect(props.onAction).toHaveBeenLastCalledWith({ action: 'next_turn' });
  });

  it('once the action is spent, only what is left stays open', () => {
    setup({
      target: WOLF,
      current: { ...ALDRIC, resources: { ...ALDRIC.resources, actions: 0, movementRemainingFt: 10 } },
    });
    expect(screen.getByRole('button', { name: 'Attack Wolf 1 with Greataxe' })).toBeDisabled();
    for (const name of ['Dash', 'Disengage', 'Dodge', 'Hide', 'Ready']) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
    expect(screen.getByText('10 of 25 ft')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'End turn' })).toBeEnabled();
  });

  it('attacks left from the Attack action keep Attack open', () => {
    setup({
      target: WOLF,
      current: { ...ALDRIC, resources: { ...ALDRIC.resources, actions: 0, attacksRemaining: 1 } },
    });
    expect(screen.getByText('1 attacks left')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Attack Wolf 1 with Greataxe' })).toBeEnabled();
  });

  it('a pending move is confirmed or cancelled, with the feet left after it', async () => {
    const user = userEvent.setup();
    const { props } = setup({ pendingMove: { feet: 10, to: { x: 4, y: 2 } } });
    expect(screen.getByRole('group', { name: 'Move' })).toHaveTextContent(
      'Move 10 ft to column 5, row 3 (15 ft left after).',
    );
    await user.click(screen.getByRole('button', { name: 'Confirm the move' }));
    expect(props.onConfirmMove).toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Cancel the move' }));
    expect(props.onCancelMove).toHaveBeenCalled();
  });

  it('Ready asks what for, then readies it', async () => {
    const user = userEvent.setup();
    const { props } = setup();
    await user.click(screen.getByRole('button', { name: 'Ready' }));
    await user.type(screen.getByRole('textbox', { name: 'When' }), 'the wolf comes close');
    await user.type(screen.getByRole('textbox', { name: 'I will' }), 'attack it');
    await user.click(screen.getByRole('button', { name: 'Ready it' }));
    expect(props.onAction).toHaveBeenCalledWith({
      action: 'take_action',
      args: { choice: 'ready', ready: { trigger: 'the wolf comes close', response: 'attack it' } },
    });
  });

  it('someone else’s turn: read only, saying whose turn it is', () => {
    setup({ current: WOLF, canAct: false });
    expect(screen.getByRole('heading', { name: 'Wolf 1’s turn' })).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('nobody’s turn: waiting', () => {
    setup({ current: null, canAct: false });
    expect(screen.getByText('Waiting for the next turn.')).toBeInTheDocument();
  });
});
