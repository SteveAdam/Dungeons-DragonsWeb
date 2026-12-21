import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DAMAGE_TYPES } from '../customContent';
import {
  applyDamage,
  doubleDice,
  gainTempHp,
  heal,
  healthBand,
  isBloodied,
  UP,
  type DamagePart,
  type DamageType,
  type DeathState,
  type Health,
} from './health';

const body = (hp: number, max = hp, extra: Partial<Health> = {}): Health => ({
  hp,
  max,
  temp: 0,
  resistances: [],
  vulnerabilities: [],
  immunities: [],
  ...extra,
});
const hit = (amount: number, type: DamageType = 'slashing', adjust?: number): DamagePart => ({ amount, type, adjust });
const pc = { usesDeathSaves: true };
const monster = { usesDeathSaves: false };
const dying = (failures = 0, successes = 0): DeathState => ({ status: 'dying', successes, failures });

describe('Immunity, Resistance and Vulnerability', () => {
  it('takes damage as rolled with no defences', () => {
    const r = applyDamage(body(20), [hit(7)], pc);
    expect(r.health.hp).toBe(13);
    expect(r.dealt).toEqual({ slashing: 7 });
  });

  it('halves resisted damage, rounding down', () => {
    expect(applyDamage(body(20, 20, { resistances: ['cold'] }), [hit(9, 'cold')], pc).dealt).toEqual({ cold: 4 });
  });

  it('doubles damage the creature is vulnerable to', () => {
    expect(applyDamage(body(20, 20, { vulnerabilities: ['fire'] }), [hit(6, 'fire')], pc).dealt).toEqual({ fire: 12 });
  });

  it('takes none of a type it is immune to, whatever else applies', () => {
    const r = applyDamage(
      body(20, 20, { immunities: ['poison'], vulnerabilities: ['poison'] }),
      [hit(10, 'poison')],
      pc,
    );
    expect(r.health.hp).toBe(20);
    expect(r.events[0]).toMatchObject({ kind: 'damage', amount: 0, defence: 'immune' });
  });

  it('counts two Resistances to the same damage only once (Necrotic, and all damage)', () => {
    const r = applyDamage(body(20, 20, { resistances: ['necrotic', 'all'] }), [hit(12, 'necrotic')], pc);
    expect(r.dealt).toEqual({ necrotic: 6 });
  });

  it('follows the SRD’s order: adjustments, then Resistance, then Vulnerability (28 Fire becomes 22)', () => {
    const r = applyDamage(body(40, 40, { resistances: ['all'], vulnerabilities: ['fire'] }), [hit(28, 'fire', -5)], pc);
    expect(r.dealt).toEqual({ fire: 22 });
    expect(r.events[0]).toMatchObject({ defence: 'resisted_and_vulnerable' });
  });

  it('applies each type’s defences to its own part only', () => {
    const r = applyDamage(body(30, 30, { resistances: ['slashing'] }), [hit(9, 'slashing'), hit(6, 'fire')], pc);
    expect(r.dealt).toEqual({ slashing: 4, fire: 6 });
    expect(r.health.hp).toBe(20);
  });

  it('never deals negative damage when a penalty is larger than the roll', () => {
    expect(applyDamage(body(10), [hit(3, 'bludgeoning', -5)], pc).dealt).toEqual({ bludgeoning: 0 });
  });
});

describe('temporary hit points', () => {
  it('lose temporary hit points first, and carry the rest over (5 temp, 7 damage)', () => {
    const r = applyDamage(body(10, 10, { temp: 5 }), [hit(7)], pc);
    expect(r.health).toMatchObject({ temp: 0, hp: 8 });
    expect(r.events.map(e => e.kind)).toEqual(['damage', 'temp_absorbed', 'hp_lost']);
  });

  it('absorb all of a small hit', () => {
    expect(applyDamage(body(10, 10, { temp: 8 }), [hit(3)], pc).health).toMatchObject({ temp: 5, hp: 10 });
  });

  it('never add up: the higher is kept by default (12 over 10 gives 12, not 22)', () => {
    expect(gainTempHp(body(10, 10, { temp: 10 }), 12).temp).toBe(12);
    expect(gainTempHp(body(10, 10, { temp: 12 }), 10).temp).toBe(12);
  });

  it('can be swapped for a lower amount when the creature chooses', () => {
    expect(gainTempHp(body(10, 10, { temp: 12 }), 5, 'new').temp).toBe(5);
    expect(gainTempHp(body(10, 10, { temp: 3 }), 9, 'current').temp).toBe(3);
  });

  it('can be gained at full hit points, and healing does not restore them', () => {
    const h = gainTempHp(body(10), 5);
    expect(h).toMatchObject({ hp: 10, temp: 5 });
    expect(heal({ ...h, hp: 4, temp: 0 }, 20).health.temp).toBe(0);
  });
});

describe('dropping to 0 hit points', () => {
  it('kills a monster outright', () => {
    const r = applyDamage(body(5), [hit(9)], monster);
    expect(r.health.hp).toBe(0);
    expect(r.death.status).toBe('dead');
    expect(r.events).toContainEqual({ kind: 'died', cause: 'zero_hp' });
    expect(r.concentrationDc).toBeNull();
  });

  it('knocks a character Unconscious and starts the dying', () => {
    const r = applyDamage(body(6, 12), [hit(10)], pc);
    expect(r.death).toEqual({ status: 'dying', successes: 0, failures: 0 });
    expect(r.events).toContainEqual({ kind: 'condition_added', condition: 'unconscious' });
  });

  it('lets an important NPC the DM chose make death saves too', () => {
    expect(applyDamage(body(5, 30), [hit(9)], { usesDeathSaves: true }).death.status).toBe('dying');
  });

  it('kills by massive damage when what is left equals the maximum (12 max, 6 hp, 18 damage)', () => {
    const r = applyDamage(body(6, 12), [hit(18)], pc);
    expect(r.death.status).toBe('dead');
    expect(r.events).toContainEqual({ kind: 'died', cause: 'massive_damage' });
  });

  it('does not kill when what is left is one short of the maximum (17 damage)', () => {
    expect(applyDamage(body(6, 12), [hit(17)], pc).death.status).toBe('dying');
  });

  it('measures massive damage after temporary hit points', () => {
    // 4 temp take 4 of 22; 18 reach the 6 hit points, 12 are left: equal to the maximum
    expect(applyDamage(body(6, 12, { temp: 4 }), [hit(22)], pc).death.status).toBe('dead');
    expect(applyDamage(body(6, 12, { temp: 5 }), [hit(22)], pc).death.status).toBe('dying');
  });
});

describe('damage at 0 hit points', () => {
  it('is one Death Saving Throw failure', () => {
    const r = applyDamage(body(0, 20), [hit(3)], { ...pc, death: dying(0, 2) });
    expect(r.death).toEqual({ status: 'dying', successes: 2, failures: 1 });
    expect(r.health.hp).toBe(0);
  });

  it('is two failures from a Critical Hit', () => {
    const r = applyDamage(body(0, 20), [hit(3)], { ...pc, critical: true, death: dying(0) });
    expect(r.death.failures).toBe(2);
    expect(r.events).toContainEqual({ kind: 'death_save_failures', count: 2, total: 2 });
  });

  it('kills on the third failure', () => {
    const r = applyDamage(body(0, 20), [hit(1)], { ...pc, critical: true, death: dying(2) });
    expect(r.death.status).toBe('dead');
    expect(r.death.failures).toBe(3);
    expect(r.events).toContainEqual({ kind: 'died', cause: 'death_saves' });
  });

  it('kills outright when it equals the maximum', () => {
    expect(applyDamage(body(0, 20), [hit(20)], { ...pc, death: dying(0) }).death.status).toBe('dead');
    expect(applyDamage(body(0, 20), [hit(19)], { ...pc, death: dying(0) }).death.status).toBe('dying');
  });

  it('ends being Stable', () => {
    const r = applyDamage(body(0, 20), [hit(2)], { ...pc, death: { status: 'stable', successes: 0, failures: 0 } });
    expect(r.death).toEqual({ status: 'dying', successes: 0, failures: 1 });
    expect(r.events).toContainEqual({ kind: 'no_longer_stable' });
  });

  it('does nothing to the dead', () => {
    const dead: DeathState = { status: 'dead', successes: 0, failures: 3 };
    const r = applyDamage(body(0, 20), [hit(5)], { ...pc, death: dead });
    expect(r.death).toBe(dead);
    expect(r.concentrationDc).toBeNull();
  });
});

describe('healing', () => {
  it('stops at the maximum (8 healing at 14 of 20 restores 6)', () => {
    const r = heal(body(14, 20), 8);
    expect(r.health.hp).toBe(20);
    expect(r.healed).toBe(6);
  });

  it('wakes a dying creature: saves reset, Unconscious gone, still Prone', () => {
    const r = heal(body(0, 20), 3, dying(2, 1));
    expect(r.health.hp).toBe(3);
    expect(r.death).toEqual(UP);
    expect(r.events).toEqual([
      { kind: 'healed', amount: 3 },
      { kind: 'revived' },
      { kind: 'condition_removed', condition: 'unconscious' },
      { kind: 'condition_added', condition: 'prone' },
    ]);
  });

  it('cannot heal the dead', () => {
    const dead: DeathState = { status: 'dead', successes: 0, failures: 3 };
    expect(heal(body(0, 20), 10, dead)).toMatchObject({ healed: 0, death: dead });
  });
});

describe('Critical Hit dice', () => {
  it('doubles the dice and not the modifier: 2d6+3 becomes 4d6+3', () => {
    expect(doubleDice('2d6+3')).toBe('4d6+3');
  });

  it('doubles every set of dice, such as Sneak Attack, and keeps penalties', () => {
    expect(doubleDice('1d8 + 2d6 + 3')).toBe('2d8+4d6+3');
    expect(doubleDice('1d4-1')).toBe('2d4-1');
    expect(doubleDice('5')).toBe('5');
  });

  it('refuses what is not a damage expression', () => {
    expect(() => doubleDice('2d6 fire')).toThrow(/Not a damage expression/);
  });
});

describe('healthBand', () => {
  it.each([
    [60, 60, 'unhurt'],
    [59, 60, 'wounded'],
    [31, 60, 'wounded'],
    [30, 60, 'bloodied'],
    [16, 60, 'bloodied'],
    [15, 60, 'near_death'],
    [1, 60, 'near_death'],
    [0, 60, 'down'],
  ] as const)('%i of %i is %s', (hp, max, band) => {
    expect(healthBand(hp, max)).toBe(band);
  });

  it('agrees with the SRD’s Bloodied: half or fewer', () => {
    expect(isBloodied(30, 60)).toBe(true);
    expect(isBloodied(31, 60)).toBe(false);
  });
});

describe('hit points stay between 0 and the maximum (property)', () => {
  it('whatever damage and healing come, in any order', () => {
    const part = fc.record({
      amount: fc.integer({ min: 0, max: 200 }),
      type: fc.constantFrom(...DAMAGE_TYPES),
      adjust: fc.integer({ min: -10, max: 10 }),
    });
    const step = fc.oneof(
      fc.record({ damage: fc.array(part, { maxLength: 3 }), critical: fc.boolean() }),
      fc.record({ healing: fc.integer({ min: 0, max: 200 }) }),
      fc.record({ temp: fc.integer({ min: 0, max: 50 }) }),
    );
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 150 }),
        fc.array(step, { maxLength: 15 }),
        fc.boolean(),
        fc.subarray([...DAMAGE_TYPES]),
        (max, steps, usesDeathSaves, resisted) => {
          let health = body(max, max, { resistances: resisted });
          let death = UP;
          for (const s of steps) {
            if ('damage' in s)
              ({ health, death } = applyDamage(health, s.damage, { usesDeathSaves, critical: s.critical, death }));
            else if ('healing' in s) ({ health, death } = heal(health, s.healing, death));
            else health = gainTempHp(health, s.temp);
            expect(health.hp).toBeGreaterThanOrEqual(0);
            expect(health.hp).toBeLessThanOrEqual(health.max);
            expect(health.temp).toBeGreaterThanOrEqual(0);
            if (death.status === 'up') expect(health.hp).toBeGreaterThan(0);
          }
        },
      ),
    );
  });
});
