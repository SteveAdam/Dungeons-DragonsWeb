import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axeViolations } from '../../../test/axe';
import { HOUND } from '../../../test/dmCombat';
import { EditHpDialog } from './EditHpDialog';

function open(onAction = vi.fn(async () => ({}) as Record<string, unknown> | null)) {
  const onClose = vi.fn();
  const view = render(
    <EditHpDialog combatant={HOUND} busy={false} error="Not now." onAction={onAction} onClose={onClose} />,
  );
  return { ...view, onAction, onClose };
}

describe('EditHpDialog', () => {
  it('asks for a confirmation before setting hit points', async () => {
    const user = userEvent.setup();
    const { onAction, onClose } = open();
    const box = screen.getByRole('textbox', { name: 'Hit points (0 to 13)' });
    await user.clear(box);
    await user.type(box, '4');
    await user.click(screen.getByRole('button', { name: 'Set hit points' }));
    expect(onAction).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Set Mirehound from 13 to 4 hit points?');
    expect(await axeViolations(document.body)).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Yes, set 4 hit points' }));
    expect(onAction).toHaveBeenCalledWith({ action: 'set_hp', args: { combatantId: 'h1', hp: 4 } });
    expect(onClose).toHaveBeenCalled();
  });

  it('refuses a number outside 0 to the maximum, and changing the number asks again', async () => {
    const user = userEvent.setup();
    open();
    const box = screen.getByRole('textbox', { name: 'Hit points (0 to 13)' });
    await user.clear(box);
    await user.type(box, '40');
    expect(screen.getByText('Enter a number from 0 to 13.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Set hit points' })).toBeDisabled();
    await user.clear(box);
    await user.type(box, '2');
    await user.click(screen.getByRole('button', { name: 'Set hit points' }));
    await user.type(box, '0');
    expect(screen.getByRole('button', { name: 'Set hit points' })).toBeInTheDocument();
  });

  it('stays open and says why when the function refuses', async () => {
    const user = userEvent.setup();
    const { onClose } = open(vi.fn(async () => null));
    await user.click(screen.getByRole('button', { name: 'Set hit points' }));
    await user.click(screen.getByRole('button', { name: 'Yes, set 13 hit points' }));
    expect(await screen.findByText('Not now.')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});
