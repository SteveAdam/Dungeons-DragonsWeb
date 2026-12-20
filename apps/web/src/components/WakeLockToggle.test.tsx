import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useConnectionState } from '../hooks/useRealtime';
import { useWakeLockSetting } from '../state/wakeLock';
import { WakeLockToggle } from './WakeLockToggle';

vi.mock('../hooks/useRealtime', () => ({ useConnectionState: vi.fn() }));
const request = vi.fn(async () => Object.assign(new EventTarget(), { release: vi.fn(async () => {}) }));

beforeEach(() => {
  request.mockClear();
  useWakeLockSetting.setState({ keepAwake: true });
  vi.mocked(useConnectionState).mockReturnValue('connected');
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
});
afterEach(() => {
  Reflect.deleteProperty(navigator, 'wakeLock');
});

it('is on while a campaign is live, and can be turned off', async () => {
  render(<WakeLockToggle />);
  const toggle = screen.getByRole('button', { name: 'Keep screen on' });
  expect(toggle).toHaveAttribute('aria-pressed', 'true');
  expect(request).toHaveBeenCalledWith('screen');
  await userEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-pressed', 'false');
});

it('is not shown, and holds nothing, without a live campaign or without support', () => {
  vi.mocked(useConnectionState).mockReturnValue(null);
  const { container, unmount } = render(<WakeLockToggle />);
  expect(container).toBeEmptyDOMElement();
  expect(request).not.toHaveBeenCalled();
  unmount();
  vi.mocked(useConnectionState).mockReturnValue('connected');
  Reflect.deleteProperty(navigator, 'wakeLock');
  expect(render(<WakeLockToggle />).container).toBeEmptyDOMElement();
});
