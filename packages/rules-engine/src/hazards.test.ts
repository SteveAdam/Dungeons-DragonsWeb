import { describe, expect, it } from 'vitest';
import {
  addExhaustion,
  dehydration,
  extremeCold,
  extremeHeat,
  fallOutcome,
  fallPlan,
  malnutrition,
  suffocation,
  wearsMediumOrHeavy,
} from './hazards';

describe('falling', () => {
  it('1d6 for every 10 feet: a 30-foot fall is 3d6, and lands Prone', () => {
    const plan = fallPlan(30);
    expect(plan.expression).toBe('3d6');
    const out = fallOutcome(plan, [4, 2, 6]);
    expect(out).toMatchObject({ damage: 12, prone: true, halved: false });
  });

  it('caps at 20d6 and is nothing under 10 feet', () => {
    expect(fallPlan(500).dice).toBe(20);
    expect(fallPlan(9).expression).toBeNull();
    expect(fallOutcome(fallPlan(9), []).prone).toBe(false);
  });

  it('into water: a DC 15 check halves the damage, rounded down', () => {
    const plan = fallPlan(30, true);
    expect(plan.waterCheck).toEqual({ dc: 15, skills: ['athletics', 'acrobatics'] });
    expect(fallOutcome(plan, [4, 2, 5], true).damage).toBe(5);
    expect(() => fallOutcome(fallPlan(30), [4, 2, 5], true)).toThrow();
    expect(() => fallOutcome(plan, [4, 2])).toThrow();
  });
});

describe('suffocation', () => {
  it('holds breath for 1 + Constitution modifier minutes, at least 30 seconds', () => {
    expect(suffocation(2).holdSeconds).toBe(180);
    expect(suffocation(-1).holdSeconds).toBe(30);
    expect(suffocation(-3).holdSeconds).toBe(30);
  });

  it('then 1 Exhaustion level a turn until level 6', () => {
    expect(suffocation(0, 2)).toMatchObject({ turnsToDeath: 4, secondsToDeath: 24 });
  });
});

describe('extreme cold and heat', () => {
  it('cold: DC 10 every hour; Resistance to Cold succeeds', () => {
    expect(extremeCold({ hours: 3 }).saves).toEqual([
      { hour: 1, dc: 10 },
      { hour: 2, dc: 10 },
      { hour: 3, dc: 10 },
    ]);
    expect(extremeCold({ hours: 3, resistant: true }).saves).toEqual([]);
  });

  it('heat: DC 5 then 1 more each hour; armour gives Disadvantage; water means no save', () => {
    const h = extremeHeat({ hours: 3, heavyArmor: true });
    expect(h.saves.map(s => s.dc)).toEqual([5, 6, 7]);
    expect(h.disadvantage).toBe(true);
    expect(extremeHeat({ hours: 3, hasWater: true }).saves).toEqual([]);
    expect(extremeHeat({ hours: 2, resistant: true }).exempt).toContain('Fire');
    expect(() => extremeHeat({ hours: 0 })).toThrow();
  });

  it('reads medium and heavy armour from the sheet', () => {
    expect(wearsMediumOrHeavy({ dexCap: null })).toBe(false);
    expect(wearsMediumOrHeavy({ dexCap: 2 })).toBe(true);
    expect(wearsMediumOrHeavy({ dexCap: 0 })).toBe(true);
    expect(wearsMediumOrHeavy(null)).toBe(false);
  });
});

describe('food and water', () => {
  it('dehydration: less than half the water is 1 Exhaustion level', () => {
    expect(dehydration('medium', 0.4)).toEqual({ needed: 1, exhaustion: 1 });
    expect(dehydration('medium', 0.5)).toEqual({ needed: 1, exhaustion: 0 });
    expect(dehydration('large', 1).exhaustion).toBe(1);
  });

  it('malnutrition: a DC 10 save for too little food; nothing for 5 days is automatic', () => {
    expect(malnutrition('medium', 0.25).save).toEqual({ ability: 'con', dc: 10 });
    expect(malnutrition('medium', 1).save).toBeNull();
    expect(malnutrition('medium', 0, 4).exhaustion).toBe(0);
    expect(malnutrition('medium', 0, 5).exhaustion).toBe(1);
  });

  it('Exhaustion stops at 6, where the creature dies', () => {
    expect(addExhaustion(5, 2)).toEqual({ before: 5, after: 6, dies: true });
    expect(addExhaustion(1, 1).dies).toBe(false);
  });
});
