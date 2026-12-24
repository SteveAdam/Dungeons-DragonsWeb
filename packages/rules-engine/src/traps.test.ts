import { describe, expect, it } from 'vitest';
import {
  TRAP_TEMPLATE_KEYS,
  TRAP_TEMPLATES,
  disarmText,
  nearTrap,
  noticesPassively,
  rollTrapDamage,
  trapDistance,
  trapFromTemplate,
  trapHit,
  trapProblems,
  type TrapArea,
  type TrapEffect,
} from './traps';

const circle: TrapArea = { shape: 'circle', x: 100, y: 100, radius: 20, points: [] };
const cell: TrapArea = { shape: 'cell', x: 100, y: 100, radius: 35, points: [] };
const square: TrapArea = {
  shape: 'polygon',
  x: 0,
  y: 0,
  radius: 0,
  points: [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ],
};

describe('trap areas (P6-11)', () => {
  it('measures the distance to each shape, 0 inside it', () => {
    expect(trapDistance(circle, { x: 110, y: 100 })).toBe(0);
    expect(trapDistance(circle, { x: 150, y: 100 })).toBe(30);
    expect(trapDistance(cell, { x: 130, y: 70 })).toBe(0);
    expect(trapDistance(cell, { x: 145, y: 100 })).toBe(10);
    expect(trapDistance(cell, { x: 138, y: 139 })).toBeCloseTo(5);
    expect(trapDistance(square, { x: 50, y: 50 })).toBe(0);
    expect(trapDistance(square, { x: 50, y: 130 })).toBe(30);
    expect(trapDistance({ ...square, points: square.points.slice(0, 2) }, { x: 0, y: 0 })).toBe(Infinity);
  });

  it('a group within 10 feet is near (app default); without a scale only inside counts', () => {
    // 0.5 feet a pixel: 20 pixels is 10 feet
    expect(nearTrap(circle, { x: 140, y: 100 }, 0.5)).toBe(true);
    expect(nearTrap(circle, { x: 141, y: 100 }, 0.5)).toBe(false);
    expect(nearTrap(circle, { x: 140, y: 100 }, null)).toBe(false);
    expect(nearTrap(circle, { x: 105, y: 100 }, null)).toBe(true);
  });

  it('a passive score meets the DC, unless the trap can only be found by searching', () => {
    expect(noticesPassively({ skill: 'perception', dc: 15, passive: true }, 15)).toBe(true);
    expect(noticesPassively({ skill: 'perception', dc: 15, passive: true }, 14)).toBe(false);
    expect(noticesPassively({ skill: 'perception', dc: 5, passive: false }, 20)).toBe(false);
  });
});

describe('trap effects (P6-11)', () => {
  const darts: TrapEffect = {
    save: { ability: 'dex', dc: 13, onSuccess: 'half' },
    damage: [
      { dice: '2d4', type: 'piercing' },
      { dice: '1d6 + 1', type: 'poison' },
    ],
    conditions: ['poisoned'],
    text: '',
  };
  const rolls = [3, 4, 5];
  const rolled = rollTrapDamage(darts, () => rolls.shift()!);

  it('rolls the damage once: 2d4 of 3 and 4, then 1d6 + 1 of 5', () => {
    expect(rolled).toEqual([
      { type: 'piercing', expression: '2d4', rolls: [3, 4], total: 7 },
      { type: 'poison', expression: '1d6 + 1', rolls: [5], total: 6 },
    ]);
  });

  it('a failed save takes it all, with the conditions; a success halves it, rounded down, and avoids them', () => {
    expect(trapHit(darts, rolled, false)).toEqual({
      saved: false,
      damage: [
        { type: 'piercing', amount: 7 },
        { type: 'poison', amount: 6 },
      ],
      total: 13,
      conditions: ['poisoned'],
    });
    expect(trapHit(darts, rolled, true)).toMatchObject({ total: 6, conditions: [] });
    const none = { ...darts, save: { ability: 'dex' as const, dc: 13, onSuccess: 'none' as const } };
    expect(trapHit(none, rolled, true).total).toBe(0);
    expect(trapHit({ ...darts, save: null }, rolled, null).total).toBe(13);
  });
});

describe('trap templates and checks (P6-11)', () => {
  it('every template is an app default that passes its own checks', () => {
    for (const key of TRAP_TEMPLATE_KEYS) {
      const t = trapFromTemplate(key, { x: 10.4, y: 20.6 });
      expect(trapProblems(t), key).toEqual([]);
      expect(t.notes).toMatch(/App default/);
      expect(t).toMatchObject({ x: 10, y: 21 });
    }
    // placing a copy never changes the template
    const t = trapFromTemplate('darts', { x: 0, y: 0 });
    (t.effect.damage[0] as { dice: string }).dice = '9d9';
    expect(TRAP_TEMPLATES.darts.effect.damage[0].dice).toBe('2d4');
  });

  it('names what is wrong', () => {
    const t = trapFromTemplate('darts', { x: 0, y: 0 });
    expect(
      trapProblems({
        ...t,
        name: ' ',
        detect: { ...t.detect, dc: 31 },
        effect: { ...t.effect, damage: [{ dice: 'lots', type: 'piercing' }], conditions: ['sleepy' as never] },
      }),
    ).toEqual([
      'Name the trap (up to 60 characters).',
      'The DC to find it is a whole number from 1 to 30.',
      '"lots" is not damage dice like 2d6 or 1d10 + 2.',
      '"sleepy" is not a condition.',
    ]);
    expect(trapProblems({ ...t, shape: 'polygon', points: [{ x: 1, y: 1 }] })).toContain(
      'An area needs 3 to 40 corners.',
    );
    expect(trapProblems({ ...t, effect: { save: null, damage: [], conditions: [], text: '' } })).toContain(
      'Say what the trap does.',
    );
  });

  it('says the disarm check in words, with the DC only when it is shown', () => {
    const labels = { sleightOfHand: 'Dexterity (Sleight of Hand)' };
    expect(disarmText({ skill: 'sleightOfHand', tool: "Thieves' Tools", dc: 15 }, labels)).toBe(
      "DC 15 Dexterity (Sleight of Hand) with Thieves' Tools",
    );
    expect(disarmText({ skill: 'sleightOfHand', tool: null }, labels)).toBe('Dexterity (Sleight of Hand)');
  });
});
