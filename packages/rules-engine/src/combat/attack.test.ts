import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { WeaponDef } from '../equipment';
import { weaponProfile } from '../equipment';
import { mulberry32 } from '../simulation';
import {
  attackPreview,
  damageDice,
  lightExtraAttack,
  resolveAttack,
  weaponAttack,
  type AttackInput,
  type AttackProfile,
} from './attack';

const longsword: AttackProfile = {
  name: 'Longsword',
  kind: 'melee',
  attackBonus: 5,
  abilityModifier: 3,
  damage: [{ dice: '1d8', type: 'slashing', modifier: 3 }],
  reachFt: 5,
  mastery: 'sap',
};
const longbow: AttackProfile = {
  name: 'Longbow',
  kind: 'ranged',
  attackBonus: 5,
  abilityModifier: 3,
  damage: [{ dice: '1d8', type: 'piercing', modifier: 3 }],
  range: { normal: 150, long: 600 },
  mastery: 'slow',
};

const swing = (extra: Partial<AttackInput> = {}): AttackInput => ({
  attacker: { id: 'sera', proficiencyBonus: 2 },
  target: { id: 'orc', ac: 13, size: 'medium' },
  attack: longsword,
  distanceFt: 5,
  ...extra,
});
const mode = (input: AttackInput) => attackPreview(input).mode.mode;

describe('resolveAttack: the table', () => {
  it('hits when the total reaches the armour class, and misses below it', () => {
    expect(resolveAttack(swing(), { d20: [8], damage: [5] })).toMatchObject({ hit: true, total: 13, critical: false });
    expect(resolveAttack(swing(), { d20: [7] })).toMatchObject({ hit: false, total: 12, damageParts: [] });
  });

  it('adds the modifier to the damage once', () => {
    expect(resolveAttack(swing(), { d20: [15], damage: [6] }).damageParts).toEqual([{ amount: 9, type: 'slashing' }]);
  });

  it('always hits on a natural 20, as a Critical Hit, and doubles only the dice', () => {
    const r = resolveAttack(swing({ target: { id: 'orc', ac: 30, size: 'medium' } }), { d20: [20], damage: [11] });
    expect(r).toMatchObject({ hit: true, critical: true });
    expect(damageDice(longsword, true)).toEqual(['2d8']);
    expect(r.damageParts).toEqual([{ amount: 14, type: 'slashing' }]);
  });

  it('always misses on a natural 1', () => {
    expect(resolveAttack(swing({ target: { id: 'orc', ac: 2, size: 'medium' } }), { d20: [1] })).toMatchObject({
      hit: false,
      fumble: true,
    });
  });

  it('keeps the higher d20 with Advantage from a condition (a Blinded target)', () => {
    const input = swing({ target: { id: 'orc', ac: 13, size: 'medium', conditions: ['blinded'] } });
    expect(mode(input)).toBe('advantage');
    expect(resolveAttack(input, { d20: [3, 12], damage: [4] })).toMatchObject({ natural: 12, hit: true });
  });

  it('keeps the lower d20 with Disadvantage at long range', () => {
    const input = swing({ attack: longbow, distanceFt: 200 });
    expect(attackPreview(input).band).toBe('long');
    expect(resolveAttack(input, { d20: [18, 4] })).toMatchObject({ natural: 4, hit: false });
  });

  it('gives the bonus with the odds: the screen shows it even when the odds are hidden (P5-6)', () => {
    const p = attackPreview(swing());
    expect(p.bonus).toBe(5);
    expect(p.needed).toBe(13 - 5);
  });

  it('has Disadvantage with a ranged attack when an enemy is within 5 feet', () => {
    expect(mode(swing({ attack: longbow, distanceFt: 30, hostileWithin5ft: true }))).toBe('disadvantage');
  });

  it('refuses a target beyond long range or out of reach', () => {
    expect(attackPreview(swing({ attack: longbow, distanceFt: 605 }))).toMatchObject({ allowed: false, chance: 0 });
    expect(resolveAttack(swing({ distanceFt: 10 }), { d20: [20] })).toMatchObject({ allowed: false, hit: false });
    expect(attackPreview(swing({ attack: { ...longsword, reachFt: 10 }, distanceFt: 10 })).allowed).toBe(true);
  });

  it('adds +2 for Half Cover and +5 for Three-Quarters Cover to the armour class', () => {
    expect(resolveAttack(swing({ cover: 'half' }), { d20: [9] })).toMatchObject({ needed: 15, hit: false });
    expect(resolveAttack(swing({ cover: 'half' }), { d20: [10], damage: [1] }).hit).toBe(true);
    expect(attackPreview(swing({ cover: 'three_quarters' }))).toMatchObject({ coverBonus: 5, needed: 13 });
  });

  it('refuses a target behind Total Cover', () => {
    expect(attackPreview(swing({ cover: 'total' }))).toMatchObject({ allowed: false, chance: 0 });
  });

  it('gives Disadvantage against a Dodging target that sees the attacker, and not one that does not', () => {
    expect(mode(swing({ target: { id: 'orc', ac: 13, size: 'medium', dodging: true } }))).toBe('disadvantage');
    expect(mode(swing({ target: { id: 'orc', ac: 13, size: 'medium', dodging: true, canSeeAttacker: false } }))).toBe(
      'advantage',
    );
  });

  it('gives Advantage against a Prone target at 5 feet and Disadvantage at 30 feet', () => {
    const prone = { id: 'orc', ac: 13, size: 'medium' as const, conditions: ['prone' as const] };
    expect(mode(swing({ target: prone }))).toBe('advantage');
    expect(mode(swing({ target: prone, attack: longbow, distanceFt: 30 }))).toBe('disadvantage');
  });

  it('gives Advantage from an ally’s Help', () => {
    expect(mode(swing({ target: { id: 'orc', ac: 13, size: 'medium', helped: true } }))).toBe('advantage');
  });

  it('gives a hidden attacker Advantage and says the attack gives it away', () => {
    const p = attackPreview(swing({ attacker: { id: 'sera', proficiencyBonus: 2, hidden: true } }));
    expect(p.mode.mode).toBe('advantage');
    expect(p.notes.join(' ')).toMatch(/gives away/);
  });

  it('gives Disadvantage against a target the attacker cannot see', () => {
    expect(mode(swing({ target: { id: 'orc', ac: 13, size: 'medium', seenByAttacker: false } }))).toBe('disadvantage');
  });

  it('cancels Advantage and Disadvantage to a normal roll', () => {
    const input = swing({ target: { id: 'orc', ac: 13, size: 'medium', helped: true, dodging: true } });
    expect(mode(input)).toBe('normal');
    expect(resolveAttack(input, { d20: [10], damage: [3] }).natural).toBe(10);
  });

  it('makes any hit on an Unconscious target within 5 feet a Critical Hit', () => {
    const out = { id: 'orc', ac: 13, size: 'medium' as const, conditions: ['unconscious' as const] };
    expect(resolveAttack(swing({ target: out }), { d20: [2, 9], damage: [8] })).toMatchObject({
      hit: true,
      critical: true,
    });
  });

  it('takes Exhaustion off the total', () => {
    const tired = swing({ attacker: { id: 'sera', proficiencyBonus: 2, exhaustion: 2 } });
    expect(resolveAttack(tired, { d20: [10] }).total).toBe(11);
  });

  it('wants two d20s when the roll has Advantage', () => {
    expect(() =>
      resolveAttack(swing({ target: { id: 'orc', ac: 13, size: 'medium', helped: true } }), { d20: [12] }),
    ).toThrow(/2 d20s/);
  });

  it('refuses an attacker who cannot act', () => {
    expect(
      attackPreview(swing({ attacker: { id: 'sera', proficiencyBonus: 2, conditions: ['stunned'] } })).allowed,
    ).toBe(false);
  });
});

describe('Vex followed by a second attack', () => {
  it('gives Advantage on the next attack against the same target only', () => {
    const vexing = { ...longsword, mastery: 'vex' as const };
    const first = resolveAttack(
      swing({ attack: vexing, attacker: { id: 'sera', proficiencyBonus: 2, masteries: ['vex'] } }),
      { d20: [14], damage: [5] },
    );
    expect(first.mastery).toMatchObject({ kind: 'vex', advantageOnNextAttackAgainst: 'orc' });
    const attacker = { id: 'sera', proficiencyBonus: 2, masteries: ['vex' as const], vexing: ['orc'] };
    expect(mode(swing({ attack: vexing, attacker }))).toBe('advantage');
    expect(mode(swing({ attack: vexing, attacker, target: { id: 'goblin', ac: 15, size: 'small' } }))).toBe('normal');
  });
});

describe('weaponAttack', () => {
  const shortsword: WeaponDef = {
    id: 'shortsword',
    name: 'Shortsword',
    category: 'martial',
    kind: 'melee',
    damage: { dice: '1d6', type: 'piercing' },
    properties: ['finesse', 'light'],
    mastery: 'vex',
  };
  const scores = { str: 10, dex: 16, con: 10, int: 10, wis: 10, cha: 10 };

  it('builds the attack from the weapon’s profile', () => {
    const a = weaponAttack(shortsword, weaponProfile(shortsword, scores), { proficient: true, proficiencyBonus: 2 });
    expect(a).toMatchObject({ kind: 'melee', attackBonus: 5, abilityModifier: 3, reachFt: 5, mastery: 'vex' });
    expect(a.damage).toEqual([{ dice: '1d6', type: 'piercing', modifier: 3 }]);
  });

  it('adds no positive ability modifier to the Light extra attack’s damage, but keeps a negative one', () => {
    const extra = weaponAttack(shortsword, weaponProfile(shortsword, scores), {
      proficient: true,
      proficiencyBonus: 2,
      lightExtraAttack: true,
    });
    expect(extra.damage[0].modifier).toBe(0);
    const weak = { ...scores, dex: 8, str: 6 };
    const clumsy = weaponAttack(shortsword, weaponProfile(shortsword, weak), {
      proficient: true,
      proficiencyBonus: 2,
      lightExtraAttack: true,
    });
    expect(clumsy.damage[0].modifier).toBe(-1);
  });
});

describe('lightExtraAttack (two-weapon fighting)', () => {
  const base = {
    tookAttackAction: true,
    attackedWithLight: true,
    otherWeaponLight: true,
    sameWeapon: false,
    nick: false,
    nickUsedThisTurn: false,
    bonusActionLeft: true,
  };

  it('costs the Bonus Action', () => {
    expect(lightExtraAttack(base)).toEqual({ allowed: true, cost: 'bonus_action', reason: null });
  });

  it('is part of the Attack action with Nick, once a turn', () => {
    expect(lightExtraAttack({ ...base, nick: true }).cost).toBe('attack_action');
    expect(lightExtraAttack({ ...base, nick: true, nickUsedThisTurn: true }).cost).toBe('bonus_action');
  });

  it('needs the Attack action with a Light weapon, a different Light weapon, and a Bonus Action', () => {
    expect(lightExtraAttack({ ...base, tookAttackAction: false }).allowed).toBe(false);
    expect(lightExtraAttack({ ...base, sameWeapon: true }).allowed).toBe(false);
    expect(lightExtraAttack({ ...base, otherWeaponLight: false }).allowed).toBe(false);
    expect(lightExtraAttack({ ...base, bonusActionLeft: false }).allowed).toBe(false);
  });
});

describe('attackPreview matches the dice (property)', () => {
  it('is within 0.6 points of the hit rate of 40,000 resolved attacks', () => {
    const conditions = fc.subarray(['blinded', 'prone', 'poisoned', 'restrained', 'invisible'] as const, {
      maxLength: 2,
    });
    fc.assert(
      fc.property(
        fc.integer({ min: -2, max: 12 }),
        fc.integer({ min: 8, max: 24 }),
        conditions,
        conditions,
        fc.constantFrom(5, 30),
        fc.boolean(),
        fc.integer({ min: 1, max: 2 ** 31 - 1 }),
        (attackBonus, ac, mine, theirs, distanceFt, bless, seed) => {
          const input = swing({
            attacker: { id: 'sera', proficiencyBonus: 2, conditions: mine },
            target: { id: 'orc', ac, size: 'medium', conditions: theirs },
            attack: { ...longbow, attackBonus },
            distanceFt,
            bonusDice: bless ? [{ count: 1, sides: 4, sign: 1 }] : [],
          });
          const preview = attackPreview(input);
          const random = mulberry32(seed);
          const d = (sides: number) => Math.floor(random() * sides) + 1;
          const trials = 40_000;
          let hits = 0;
          for (let i = 0; i < trials; i++) {
            const r = resolveAttack(input, { d20: [d(20), d(20)], bonusDice: bless ? d(4) : 0, damage: [1] });
            if (r.hit) hits++;
          }
          // 0.6 points is about 2.4 standard errors at 40,000 trials and a 50% chance
          expect(Math.abs(hits / trials - preview.chance)).toBeLessThan(0.006);
        },
      ),
      { numRuns: 12, seed: 4213 },
    );
  });
});
