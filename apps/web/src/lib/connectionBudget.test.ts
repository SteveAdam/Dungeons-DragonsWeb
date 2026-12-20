import { expect, it } from 'vitest';
import { budgetLevel, warnAt } from './connectionBudget';

it.each([
  [0, 25, 'ok'],
  [19, 25, 'ok'],
  [20, 25, 'near'],
  [24, 25, 'near'],
  [25, 25, 'full'],
  [40, 25, 'full'],
  [3, 5, 'ok'],
  [4, 5, 'near'],
  [5, 5, 'full'],
] as const)('%i of %i connections is %s', (used, budget, level) => {
  expect(budgetLevel(used, budget)).toBe(level);
});

it('warns at four fifths, rounded up', () => {
  expect([5, 25, 33, 200].map(warnAt)).toEqual([4, 20, 27, 160]);
});
