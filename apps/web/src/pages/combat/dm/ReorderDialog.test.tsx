import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axeViolations } from '../../../test/axe';
import { HOUND, LURKER, TAMSIN } from '../../../test/dmCombat';
import { ReorderDialog } from './ReorderDialog';

function open() {
  const onAction = vi.fn(async () => ({}) as Record<string, unknown> | null);
  const onClose = vi.fn();
  const view = render(
    <ReorderDialog
      combatants={[TAMSIN, HOUND, LURKER]}
      busy={false}
      error={null}
      onAction={onAction}
      onClose={onClose}
    />,
  );
  return { ...view, onAction, onClose };
}

const names = () =>
  within(screen.getByRole('list', { name: 'New initiative order' }))
    .getAllByRole('listitem')
    .map(li => li.textContent?.split(' (')[0]);

describe('ReorderDialog', () => {
  it('reorders from the keyboard with Move up and Move down, and saves the whole order', async () => {
    const user = userEvent.setup();
    const { onAction, onClose } = open();
    expect(screen.getByRole('button', { name: 'Move Tamsin up' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Move Mirehound 2 up' }));
    expect(names()).toEqual(['Tamsin', 'Mirehound 2', 'Mirehound']);
    expect(screen.getByRole('status')).toHaveTextContent('Mirehound 2 is now 2 of 3.');
    await user.click(screen.getByRole('button', { name: 'Move Tamsin down' }));
    expect(names()).toEqual(['Mirehound 2', 'Tamsin', 'Mirehound']);
    expect(await axeViolations(document.body)).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Save the order' }));
    expect(onAction).toHaveBeenCalledWith({ action: 'reorder_initiative', args: { order: ['h2', 't', 'h1'] } });
    expect(onClose).toHaveBeenCalled();
  });

  it('reorders by dragging a row onto another', () => {
    open();
    const rows = within(screen.getByRole('list', { name: 'New initiative order' })).getAllByRole('listitem');
    fireEvent.dragStart(rows[0]);
    fireEvent.dragOver(rows[2]);
    fireEvent.drop(rows[2]);
    expect(names()).toEqual(['Mirehound', 'Mirehound 2', 'Tamsin']);
  });
});
