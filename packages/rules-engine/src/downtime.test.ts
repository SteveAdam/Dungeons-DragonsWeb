import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { craftingPlan } from './downtime';

describe('craftingPlan (SRD 5.2.1, Crafting Nonmagical Items)', () => {
  it('follows the SRD examples: Plate Armor and a Heavy Crossbow', () => {
    // "you need 750 GP of raw materials to make Plate Armor, which sells for 1,500 GP"
    expect(craftingPlan(150_000)).toEqual({ days: 150, materialsCp: 75_000 });
    // "you need 5 days to make a Heavy Crossbow, which sells for 50 GP"
    expect(craftingPlan(5_000)?.days).toBe(5);
  });

  it('rounds a fraction up to a day, and never below one day', () => {
    expect(craftingPlan(1_100)?.days).toBe(2);
    expect(craftingPlan(10)).toEqual({ days: 1, materialsCp: 5 });
    expect(craftingPlan(1)).toEqual({ days: 1, materialsCp: 0 });
  });

  it('divides the time among the crafters', () => {
    expect(craftingPlan(5_000, 2)?.days).toBe(3);
    expect(craftingPlan(150_000, 2)?.days).toBe(75);
  });

  it('refuses a price or a number of crafters that makes no sense', () => {
    expect(craftingPlan(0)).toBeNull();
    expect(craftingPlan(12.5)).toBeNull();
    expect(craftingPlan(100, 0)).toBeNull();
  });

  it('more crafters never take longer, and materials never cost more than the item', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 10_000_000 }), fc.integer({ min: 1, max: 5 }), (price, n) => {
        const one = craftingPlan(price, n)!;
        const more = craftingPlan(price, n + 1)!;
        expect(more.days).toBeLessThanOrEqual(one.days);
        expect(one.materialsCp * 2).toBeLessThanOrEqual(price);
        expect(one.days).toBeGreaterThanOrEqual(1);
      }),
    );
  });
});
