import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import TestErrorButton, { TEST_ERROR_MESSAGE } from './TestErrorButton';

it('throws a recognisable error and says so', async () => {
  const raise = vi.fn();
  render(<TestErrorButton raise={raise} />);
  await userEvent.click(screen.getByRole('button', { name: 'Throw a test error' }));
  expect(raise).toHaveBeenCalledWith(new Error(TEST_ERROR_MESSAGE));
  expect(screen.getByRole('button', { name: 'Test error thrown' })).toBeInTheDocument();
});
