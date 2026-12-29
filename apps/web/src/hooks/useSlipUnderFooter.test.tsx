import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hiddenByFooter, useSlipUnderFooter } from './useSlipUnderFooter';

function Badge({ active }: { active: boolean }) {
  useSlipUnderFooter('[data-badge]', active);
  return null;
}

const box = (top: number, bottom: number) => ({ top, bottom }) as DOMRect;

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

function page(badgeBottom: number, footerTop: number) {
  const badge = document.createElement('div');
  badge.dataset.badge = '';
  const footer = document.createElement('footer');
  document.body.append(badge, footer);
  vi.spyOn(badge, 'getBoundingClientRect').mockReturnValue(box(badgeBottom - 44, badgeBottom));
  vi.spyOn(footer, 'getBoundingClientRect').mockReturnValue(box(footerTop, footerTop + 80));
  return badge;
}

describe('slipping under the footer', () => {
  it('counts only the part below the footer’s top edge', () => {
    expect(hiddenByFooter({ bottom: 700 }, 720)).toBe(0);
    expect(hiddenByFooter({ bottom: 700 }, 680)).toBe(20);
  });

  it('clips the badge where the footer starts, and lets go when it is no longer folded', () => {
    const badge = page(700, 680);
    const { rerender } = render(<Badge active />);
    expect(badge.style.clipPath).toBe('inset(0 0 20px 0)');
    rerender(<Badge active={false} />);
    expect(badge.style.clipPath).toBe('');
  });

  it('leaves it whole while the footer is further down', () => {
    const badge = page(700, 900);
    render(<Badge active />);
    expect(badge.style.clipPath).toBe('');
  });
});
