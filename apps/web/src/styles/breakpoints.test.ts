import { describe, expect, it } from 'vitest';
import { resolveMedia } from './breakpoints';

describe('breakpoints', () => {
  it('writes the real query for a name, and leaves the rest alone', () => {
    expect(resolveMedia('(--phone)')).toBe('(max-width: 599px)');
    expect(resolveMedia('(--desk) and (hover: hover)')).toBe('(min-width: 1100px) and (hover: hover)');
    expect(resolveMedia('(prefers-reduced-motion: reduce)')).toBe('(prefers-reduced-motion: reduce)');
  });

  it('refuses a name that does not exist', () => {
    expect(() => resolveMedia('(--watch)')).toThrow('Unknown breakpoint (--watch)');
  });
});
