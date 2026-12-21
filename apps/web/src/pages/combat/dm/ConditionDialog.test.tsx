import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axeViolations } from '../../../test/axe';
import { HOUND, LURKER, TAMSIN } from '../../../test/dmCombat';
import { ConditionDialog } from './ConditionDialog';

function open(over: Partial<Parameters<typeof ConditionDialog>[0]> = {}) {
  const onAction = vi.fn(async () => ({}) as Record<string, unknown> | null);
  const onClose = vi.fn();
  const view = render(
    <ConditionDialog
      combatant={TAMSIN}
      combatants={[TAMSIN, HOUND, LURKER]}
      marks={[]}
      busy={false}
      error={null}
      onAction={onAction}
      onClose={onClose}
      {...over}
    />,
  );
  return { ...view, onAction, onClose };
}

describe('ConditionDialog', () => {
  it('applies a condition until removed', async () => {
    const user = userEvent.setup();
    const { onAction, onClose } = open();
    expect(await axeViolations(document.body)).toEqual([]);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Condition' }), 'prone');
    await user.click(screen.getByRole('button', { name: 'Apply prone' }));
    expect(onAction).toHaveBeenCalledWith({
      action: 'apply_condition',
      args: { combatantId: 't', condition: 'prone' },
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('for some rounds', async () => {
    const user = userEvent.setup();
    const { onAction } = open();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Condition' }), 'blinded');
    await user.click(screen.getByRole('radio', { name: 'For some rounds' }));
    const rounds = screen.getByRole('textbox', { name: 'Rounds' });
    await user.clear(rounds);
    await user.type(rounds, '3');
    await user.click(screen.getByRole('button', { name: 'Apply blinded' }));
    expect(onAction).toHaveBeenCalledWith({
      action: 'apply_condition',
      args: { combatantId: 't', condition: 'blinded', duration: { rounds: 3 } },
    });
  });

  it('until the end of a named combatant’s turn, with a repeated save', async () => {
    const user = userEvent.setup();
    const { onAction } = open();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Condition' }), 'frightened');
    await user.click(screen.getByRole('radio', { name: 'Until the end of a combatant’s turn' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Whose turn' }), 'Mirehound 2');
    await user.click(screen.getByRole('checkbox', { name: /Repeats a save/ }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Save' }), 'Wisdom');
    const dc = screen.getByRole('textbox', { name: 'DC' });
    await user.clear(dc);
    await user.type(dc, '15');
    await user.click(screen.getByRole('button', { name: 'Apply frightened' }));
    expect(onAction).toHaveBeenCalledWith({
      action: 'apply_condition',
      args: {
        combatantId: 't',
        condition: 'frightened',
        duration: { untilTurnEndOf: 'h2' },
        save: { ability: 'wis', dc: 15 },
      },
    });
  });

  it('lists the current conditions with their timers, and removes one', async () => {
    const user = userEvent.setup();
    const { onAction } = open({
      combatant: { ...TAMSIN, conditions: ['poisoned'] },
      marks: [
        {
          id: 'm1',
          kind: 'condition',
          sourceId: 'h1',
          targetId: 't',
          at: 'end_of_turn',
          combatantId: 't',
          turnsFromNow: 0,
          endless: true,
          condition: 'poisoned',
          save: { ability: 'con', dc: 12 },
        },
      ],
    });
    const list = screen.getByRole('list', { name: 'Current conditions' });
    expect(list).toHaveTextContent('poisoned save DC 12 CON at the end of each turn');
    await user.click(screen.getByRole('button', { name: 'Remove poisoned' }));
    expect(onAction).toHaveBeenCalledWith({
      action: 'remove_condition',
      args: { combatantId: 't', condition: 'poisoned' },
    });
  });
});
