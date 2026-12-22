import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Effect } from './effects';
import { hillGiantStrength } from './fixtures';
import {
  canRest,
  dieFaces,
  hitDiceHealing,
  isRestInterrupted,
  longRest,
  longRestBlocked,
  longRestHoursNeeded,
  shortRest,
  simpleLongRest,
  type RestState,
} from './rest';

const HOUR = 3600;

const untilRest = (rest: 'short' | 'long'): Effect => ({
  id: `rest-${rest}`,
  name: `Until a ${rest} rest`,
  source: 'Test',
  stat: 'ac',
  mode: 'add',
  value: 1,
  duration: { kind: 'rest', rest },
});

/** A made-up level 5 character: 5d10 Hit Point Dice, slots of levels 1 to 3. */
const base = (over: Partial<RestState> = {}): RestState => ({
  hp: 20,
  maxHp: 44,
  maxHpReduction: 0,
  temp: 0,
  hitDice: [{ die: 'd10', total: 5, spent: 0 }],
  exhaustion: 0,
  effects: [],
  spellSlots: [
    { level: 1, total: 4, spent: 0 },
    { level: 2, total: 3, spent: 0 },
    { level: 3, total: 2, spent: 0 },
  ],
  resources: [],
  concentration: null,
  lastLongRestAt: null,
  ...over,
});

const ok = { hoursResting: 8, startedWithAtLeastOneHp: true, now: 100 * HOUR };

describe('dieFaces', () => {
  it('reads dN and rejects anything else', () => {
    expect(dieFaces('d10')).toBe(10);
    expect(dieFaces('d6')).toBe(6);
    expect(dieFaces('10')).toBeNull();
    expect(dieFaces('2d6')).toBeNull();
  });
});

describe('shortRest (SRD 5.2.1 "Short Rest")', () => {
  it('spends one die: roll plus Constitution modifier', () => {
    const r = shortRest(base(), [{ die: 'd10', roll: 6 }], 2);
    expect(r.refusedReason).toBeUndefined();
    expect(r.healed).toBe(8);
    expect(r.state.hp).toBe(28);
    expect(r.state.hitDice[0]!.spent).toBe(1);
    expect(r.clockAdvanceSeconds).toBe(HOUR);
  });

  it('spends several dice, one after another', () => {
    const r = shortRest(
      base(),
      [
        { die: 'd10', roll: 3 },
        { die: 'd10', roll: 9 },
        { die: 'd10', roll: 1 },
      ],
      1,
    );
    expect(r.perDie.map(d => d.healed)).toEqual([4, 10, 2]);
    expect(r.healed).toBe(16);
    expect(r.state.hitDice[0]!.spent).toBe(3);
  });

  it('heals at least 1 per die when the Constitution modifier is negative', () => {
    const r = shortRest(base(), [{ die: 'd10', roll: 1 }], -2);
    expect(r.perDie[0]!.healed).toBe(1);
    expect(r.state.hp).toBe(21);
  });

  it('a negative modifier still lowers a higher roll', () => {
    const r = shortRest(base(), [{ die: 'd10', roll: 7 }], -2);
    expect(r.healed).toBe(5);
  });

  it('refuses to spend more dice than are left, and changes nothing', () => {
    const s = base({ hitDice: [{ die: 'd10', total: 5, spent: 4 }] });
    const r = shortRest(
      s,
      [
        { die: 'd10', roll: 5 },
        { die: 'd10', roll: 5 },
      ],
      0,
    );
    expect(r.refusedReason).toMatch(/No d10 Hit Point Dice are left/);
    expect(r.state).toBe(s);
    expect(r.clockAdvanceSeconds).toBe(0);
  });

  it('refuses a die size the character does not have', () => {
    expect(shortRest(base(), [{ die: 'd8', roll: 4 }], 0).refusedReason).toMatch(/no d8/);
  });

  it('refuses a roll the die cannot make', () => {
    expect(shortRest(base(), [{ die: 'd10', roll: 11 }], 0).refusedReason).toMatch(/cannot roll 11/);
    expect(shortRest(base(), [{ die: 'd10', roll: 0 }], 0).refusedReason).toMatch(/cannot roll 0/);
  });

  it('uses the right pool for a multiclass character', () => {
    const s = base({
      hitDice: [
        { die: 'd10', total: 3, spent: 0 },
        { die: 'd6', total: 2, spent: 0 },
      ],
    });
    const r = shortRest(s, [{ die: 'd6', roll: 4 }], 0);
    expect(r.state.hitDice).toEqual([
      { die: 'd10', total: 3, spent: 0 },
      { die: 'd6', total: 2, spent: 1 },
    ]);
  });

  it('never heals above the maximum', () => {
    const r = shortRest(base({ hp: 40 }), [{ die: 'd10', roll: 10 }], 3);
    expect(r.state.hp).toBe(44);
    expect(r.healed).toBe(4);
  });

  it('spending no dice is allowed and still takes an hour', () => {
    const r = shortRest(base(), [], 2);
    expect(r.healed).toBe(0);
    expect(r.clockAdvanceSeconds).toBe(HOUR);
  });

  it('refuses at 0 Hit Points ("you must have at least 1 Hit Point")', () => {
    expect(shortRest(base({ hp: 0 }), [], 0).refusedReason).toMatch(/at least 1 Hit Point/);
  });

  it('refuses under an hour', () => {
    expect(shortRest(base(), [], 0, 0.5).refusedReason).toMatch(/1 hour/);
  });

  it('ends short-rest effects but keeps long-rest ones; Pact Magic and short resources come back', () => {
    const r = shortRest(
      base({
        effects: [untilRest('short'), untilRest('long')],
        spellSlots: [
          { level: 1, total: 4, spent: 2 },
          { level: 2, total: 2, spent: 2, pact: true },
        ],
        resources: [
          { id: 'second-wind', used: 1, restoresOn: 'short' },
          { id: 'rage', used: 2, restoresOn: 'long' },
        ],
      }),
      [],
      0,
    );
    expect(r.state.effects.map(e => e.name)).toEqual(['Until a long rest']);
    expect(r.state.spellSlots.map(s => s.spent)).toEqual([2, 0]);
    expect(r.state.resources.map(x => x.used)).toEqual([0, 2]);
  });
});

describe('hitDiceHealing (the short-rest preview)', () => {
  it('averages roll + Constitution modifier over the faces, at least 1 a die', () => {
    // d8 +2: rolls 1..8 give 3..10, an average of 6.5 a die
    expect(hitDiceHealing('d8', 2, 2)).toEqual({ average: 13, least: 6, most: 20 });
    // d6 -2: rolls 1..6 give 1, 1, 1, 2, 3, 4 (the minimum of 1), so 2 a die
    expect(hitDiceHealing('d6', -2, 3)).toEqual({ average: 6, least: 3, most: 12 });
    expect(hitDiceHealing('d10', 0, 0)).toEqual({ average: 0, least: 0, most: 0 });
  });

  it('rounds the average to one decimal place', () => {
    // d12 +1: 2..13, average 7.5; d10 -1: 1,1,2..9 = 46 / 10 = 4.6
    expect(hitDiceHealing('d12', 1, 1)?.average).toBe(7.5);
    expect(hitDiceHealing('d10', -1, 1)?.average).toBe(4.6);
  });

  it('refuses what is not a die or a count', () => {
    expect(hitDiceHealing('8', 0, 1)).toBeNull();
    expect(hitDiceHealing('d8', 0, -1)).toBeNull();
    expect(hitDiceHealing('d8', 0, 1.5)).toBeNull();
  });

  it('agrees with shortRest for every roll it could make (property)', () => {
    fc.assert(
      fc.property(fc.constantFrom('d6', 'd8', 'd10', 'd12'), fc.integer({ min: -5, max: 5 }), (die, con) => {
        const faces = dieFaces(die)!;
        let total = 0;
        for (let roll = 1; roll <= faces; roll += 1) {
          const state: RestState = { ...base(), hp: 1, maxHp: 1000, hitDice: [{ die, total: 1, spent: 0 }] };
          total += shortRest(state, [{ die, roll }], con).healed;
        }
        expect(hitDiceHealing(die, con, 1)!.average).toBe(Math.round((total / faces) * 10) / 10);
      }),
    );
  });
});

describe('longRest (SRD 5.2.1 "Long Rest")', () => {
  const tired = base({
    hp: 3,
    temp: 5,
    hitDice: [{ die: 'd10', total: 5, spent: 5 }],
    exhaustion: 2,
    effects: [untilRest('short'), untilRest('long'), hillGiantStrength(0)],
    spellSlots: [
      { level: 1, total: 4, spent: 4 },
      { level: 2, total: 3, spent: 1 },
      { level: 3, total: 2, spent: 2 },
    ],
    resources: [{ id: 'rage', used: 2, restoresOn: 'long' }],
    concentration: 'Bless',
  });

  it('restores all Hit Points, all spent Hit Point Dice and every slot', () => {
    const r = longRest(tired, ok);
    expect(r.refusedReason).toBeUndefined();
    expect(r.state.hp).toBe(44);
    expect(r.state.hitDice[0]!.spent).toBe(0);
    expect(r.state.spellSlots.every(s => s.spent === 0)).toBe(true);
    expect(r.restored).toMatchObject({ hp: 41, hitDice: 5, slots: 7 });
  });

  it('a single Hit Point Die comes back too', () => {
    const r = longRest(base({ hitDice: [{ die: 'd8', total: 1, spent: 1 }] }), ok);
    expect(r.state.hitDice[0]).toEqual({ die: 'd8', total: 1, spent: 0 });
  });

  it('every pool of a multiclass character comes back', () => {
    const r = longRest(
      base({
        hitDice: [
          { die: 'd10', total: 3, spent: 2 },
          { die: 'd6', total: 2, spent: 2 },
        ],
      }),
      ok,
    );
    expect(r.state.hitDice.map(p => p.spent)).toEqual([0, 0]);
  });

  it('a reduced Hit Point maximum returns to normal', () => {
    const r = longRest(base({ hp: 10, maxHp: 34, maxHpReduction: 10 }), ok);
    expect(r.state.maxHp).toBe(44);
    expect(r.state.maxHpReduction).toBe(0);
    expect(r.state.hp).toBe(44);
  });

  it('Exhaustion drops by 1 level, never below 0', () => {
    expect(longRest(tired, ok).state.exhaustion).toBe(1);
    expect(longRest(base({ exhaustion: 0 }), ok).state.exhaustion).toBe(0);
  });

  it('Temporary Hit Points are lost', () => {
    const r = longRest(tired, ok);
    expect(r.state.temp).toBe(0);
    expect(r.restored.tempLost).toBe(5);
  });

  it('ends rest effects of both kinds and concentration; timed effects carry on', () => {
    const r = longRest(tired, ok);
    expect(r.state.effects.map(e => e.name)).toEqual(['Potion of Hill Giant Strength']);
    expect(r.restored.effectsEnded).toEqual(['Until a short rest', 'Until a long rest']);
    expect(r.state.concentration).toBeNull();
    expect(r.restored.concentrationEnded).toBe(true);
  });

  it('restores every class resource', () => {
    expect(longRest(tired, ok).state.resources[0]!.used).toBe(0);
  });

  it('refuses when the character had 0 Hit Points at the start', () => {
    const r = longRest(base({ hp: 0 }), { ...ok, startedWithAtLeastOneHp: false });
    expect(r.refusedReason).toMatch(/at least 1 Hit Point/);
    expect(r.clockAdvanceSeconds).toBe(0);
  });

  it('refuses under 8 hours', () => {
    expect(longRest(base(), { ...ok, hoursResting: 7 }).refusedReason).toMatch(/at least 8 hours/);
  });

  it('needs 1 more hour per interruption it was resumed after', () => {
    expect(longRestHoursNeeded(2)).toBe(10);
    expect(longRest(base(), { ...ok, hoursResting: 9, resumedInterruptions: 2 }).refusedReason).toMatch(/10 hours/);
    expect(longRest(base(), { ...ok, hoursResting: 10, resumedInterruptions: 2 }).clockAdvanceSeconds).toBe(10 * HOUR);
  });

  it('records when it finished and advances the clock by the hours rested', () => {
    const r = longRest(base(), ok);
    expect(r.clockAdvanceSeconds).toBe(8 * HOUR);
    expect(r.state.lastLongRestAt).toBe(108 * HOUR);
  });

  it('a second Long Rest within 16 hours of the last one finishing is refused', () => {
    const first = longRest(tired, ok).state; // finished at 108 h
    const r = longRest(first, { ...ok, now: 120 * HOUR });
    expect(r.refusedReason).toMatch(/wait at least 16 hours.*4 h 0 min left/);
    expect(r.state).toBe(first);
  });

  it('is allowed again exactly 16 hours after the last one finished', () => {
    const first = longRest(tired, ok).state;
    expect(longRestBlocked(first, 124 * HOUR - 1)).not.toBeNull();
    expect(longRestBlocked(first, 124 * HOUR)).toBeNull();
    expect(longRest(first, { ...ok, now: 124 * HOUR }).refusedReason).toBeUndefined();
  });

  it('never leaves Hit Points above the maximum or Hit Point Dice outside 0..total (property)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 300 }),
        fc.integer({ min: 0, max: 50 }),
        fc.integer({ min: 0, max: 300 }),
        fc.array(fc.tuple(fc.constantFrom('d6', 'd8', 'd10', 'd12'), fc.integer({ min: 1, max: 20 })), {
          minLength: 1,
          maxLength: 3,
        }),
        fc.integer({ min: 0, max: 6 }),
        (maxHp, reduction, hpSeed, pools, exhaustion) => {
          const cut = reduction % maxHp;
          const current = maxHp - cut;
          const s = base({
            hp: 1 + (hpSeed % current),
            maxHp: current,
            maxHpReduction: cut,
            hitDice: pools.map(([die, total]) => ({ die, total, spent: Math.floor(total / 2) })),
            exhaustion,
          });
          const r = longRest(s, ok).state;
          expect(r.hp).toBeLessThanOrEqual(r.maxHp);
          expect(r.hp).toBe(maxHp);
          for (const p of r.hitDice) {
            expect(p.spent).toBeGreaterThanOrEqual(0);
            expect(p.spent).toBeLessThanOrEqual(p.total);
          }
          expect(r.exhaustion).toBe(Math.max(0, exhaustion - 1));
        },
      ),
    );
  });

  it('a short rest never heals above the maximum either (property)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 100 }),
        fc.array(fc.integer({ min: 1, max: 10 }), { maxLength: 5 }),
        fc.integer({ min: -5, max: 5 }),
        (hp, rolls, con) => {
          const s = base({ hp: Math.min(hp, 44) });
          const r = shortRest(
            s,
            rolls.map(roll => ({ die: 'd10', roll })),
            con,
          );
          expect(r.state.hp).toBeLessThanOrEqual(44);
          expect(r.state.hitDice[0]!.spent).toBeLessThanOrEqual(5);
        },
      ),
    );
  });
});

describe('isRestInterrupted (SRD 5.2.1 "Interrupting the Rest")', () => {
  it('nothing strenuous: not interrupted', () => {
    expect(
      isRestInterrupted('long', [
        { kind: 'cast_spell', level: 0 },
        { kind: 'exertion', minutes: 30 },
      ]),
    ).toEqual({
      interrupted: false,
      reasons: [],
      shortRestBenefits: false,
    });
  });

  it('rolling Initiative, a levelled spell or damage interrupts either rest', () => {
    for (const kind of ['short', 'long'] as const) {
      expect(isRestInterrupted(kind, [{ kind: 'initiative' }]).interrupted).toBe(true);
      expect(isRestInterrupted(kind, [{ kind: 'cast_spell', level: 1 }]).interrupted).toBe(true);
      expect(isRestInterrupted(kind, [{ kind: 'damage', amount: 1 }]).interrupted).toBe(true);
    }
    expect(isRestInterrupted('short', [{ kind: 'damage', amount: 0 }]).interrupted).toBe(false);
  });

  it('an hour of walking or exertion interrupts a Long Rest only; the minutes add up', () => {
    const walk = [
      { kind: 'exertion', minutes: 40 },
      { kind: 'exertion', minutes: 20 },
    ] as const;
    expect(isRestInterrupted('long', walk).reasons).toEqual(['An hour of walking or other physical exertion.']);
    expect(isRestInterrupted('short', walk).interrupted).toBe(false);
  });

  it('an interrupted Long Rest after at least 1 hour gives a Short Rest; an interrupted Short Rest gives nothing', () => {
    expect(isRestInterrupted('long', [{ kind: 'initiative' }], 3).shortRestBenefits).toBe(true);
    expect(isRestInterrupted('long', [{ kind: 'initiative' }], 0.5).shortRestBenefits).toBe(false);
    expect(isRestInterrupted('short', [{ kind: 'initiative' }], 1).shortRestBenefits).toBe(false);
  });
});

describe('canRest', () => {
  it('a calm group can rest', () => {
    expect(canRest({ combatActive: false, members: [{ name: 'Brin', hp: 9 }] })).toEqual({
      ok: true,
      reasons: [],
      noBenefit: [],
    });
  });

  it('is blocked by a combat in progress and by a dying member', () => {
    const r = canRest({ combatActive: true, members: [{ name: 'Sera', hp: 0, dying: true }] });
    expect(r.ok).toBe(false);
    expect(r.reasons).toEqual(['A combat is in progress.', 'Sera is dying.']);
  });

  it('a Stable member at 0 Hit Points does not block the others but gains nothing', () => {
    const r = canRest({
      combatActive: false,
      members: [
        { name: 'Brin', hp: 0 },
        { name: 'Sera', hp: 5 },
      ],
    });
    expect(r.ok).toBe(true);
    expect(r.noBenefit).toEqual(['Brin']);
  });
});

describe("P2-11's simple long rest (kept until P6-3)", () => {
  it('restores all hit points, all spent Hit Point Dice and every slot; Exhaustion drops by 1; concentration ends', () => {
    const after = simpleLongRest({
      hp: { max: 20, current: 3, temp: 4 },
      hitDice: { die: 'd6', total: 3, spent: 3 },
      exhaustion: 2,
      slotsUsed: [4, 2, 0, 0, 0, 0, 0, 0, 0],
      concentration: 'Blur',
      effects: [untilRest('short'), untilRest('long'), hillGiantStrength(0)],
    });
    expect(after.hp).toEqual({ max: 20, current: 20, temp: 4 });
    expect(after.hitDice.spent).toBe(0);
    expect(after.exhaustion).toBe(1);
    expect(after.slotsUsed).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(after.concentration).toBeNull();
    expect(after.effects.map(e => e.name)).toEqual(['Potion of Hill Giant Strength']);
  });

  it('never takes Exhaustion below 0', () => {
    const after = simpleLongRest({
      hp: { max: 8, current: 8, temp: 0 },
      hitDice: { die: 'd8', total: 1, spent: 0 },
      exhaustion: 0,
      slotsUsed: [],
      concentration: null,
      effects: [],
    });
    expect(after.exhaustion).toBe(0);
  });
});
