import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useMenuDismiss } from './useMenuDismiss';

function Page() {
  useMenuDismiss();
  return (
    <>
      <details data-menu open data-testid="display">
        <summary>Display</summary>
        <button type="button">Inside</button>
      </details>
      <details open data-testid="hazards">
        <summary>Hazards</summary>
      </details>
      <button type="button">Outside</button>
    </>
  );
}

describe('useMenuDismiss', () => {
  it('closes a menu on a press outside it, and leaves a plain disclosure open', () => {
    render(<Page />);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Inside' }));
    expect(screen.getByTestId('display')).toHaveProperty('open', true);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Outside' }));
    expect(screen.getByTestId('display')).toHaveProperty('open', false);
    expect(screen.getByTestId('hazards')).toHaveProperty('open', true);
  });

  it('closes on Escape and gives focus back to the menu’s button', () => {
    render(<Page />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByTestId('display')).toHaveProperty('open', false);
    expect(screen.getByText('Display')).toHaveFocus();
  });
});
