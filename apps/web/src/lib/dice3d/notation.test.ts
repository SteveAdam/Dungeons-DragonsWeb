import { describe, expect, it } from 'vitest';
import { forcedNotation, MAX_DICE } from './notation';

describe('forcedNotation', () => {
  it('names exactly the server’s values', () => {
    expect(forcedNotation([17])).toBe('1d20@17');
    expect(forcedNotation([3, 20])).toBe('2d20@3,20');
    expect(forcedNotation([1, 6], 6)).toBe('2d6@1,6');
  });

  it('refuses anything it cannot show faithfully', () => {
    expect(forcedNotation([])).toBeNull();
    expect(forcedNotation([0])).toBeNull();
    expect(forcedNotation([21])).toBeNull();
    expect(forcedNotation([7.5])).toBeNull();
    expect(forcedNotation(Array.from({ length: MAX_DICE + 1 }, () => 4))).toBeNull();
  });
});
