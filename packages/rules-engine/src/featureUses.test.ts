import { describe, expect, it } from 'vitest';
import type { Ability } from './core';
import {
  arcaneRecovery,
  arcaneRecoveryBudget,
  limitedFeatures,
  longRestFeatures,
  magicalCunning,
  resourcesFor,
  restoreResources,
  secondWindHealing,
  shortRestFeatures,
  spendFeature,
  spendResource,
  uncannyMetabolism,
  usesLeft,
  type LimitedFeature,
} from './featureUses';

const scores = (cha = 10): Record<Ability, number> => ({ str: 10, dex: 10, con: 10, int: 10, wis: 10, cha });
const of = (className: string, level: number, cha?: number) =>
  limitedFeatures({ className, level, abilityScores: scores(cha) });
const summary = (fs: LimitedFeature[]) => fs.map(f => `${f.name} ${f.max} ${f.recovery}`);

describe('limitedFeatures (SRD 5.2.1 class tables, levels 1 to 3)', () => {
  it('gives each class its features with uses, as it gains them', () => {
    expect(summary(of('Barbarian', 1))).toEqual(['Rage 2 short-one']);
    expect(summary(of('Barbarian', 3))).toEqual(['Rage 3 short-one']);
    expect(summary(of('Cleric', 1))).toEqual([]);
    expect(summary(of('Cleric', 2))).toEqual(['Channel Divinity 2 short-one']);
    expect(summary(of('Druid', 2))).toEqual(['Wild Shape 2 short-one']);
    expect(summary(of('Fighter', 1))).toEqual(['Second Wind 2 short-one']);
    expect(summary(of('Fighter', 2))).toEqual(['Second Wind 2 short-one', 'Action Surge 1 short-all']);
    expect(summary(of('Monk', 1))).toEqual([]);
    expect(summary(of('Monk', 3))).toEqual(['Monk’s Focus 3 short-all', 'Uncanny Metabolism 1 long']);
    expect(summary(of('Paladin', 1))).toEqual(['Lay On Hands 5 long']);
    expect(summary(of('Paladin', 3))).toEqual([
      'Lay On Hands 15 long',
      'Paladin’s Smite 1 long',
      'Channel Divinity 2 short-one',
    ]);
    expect(summary(of('Ranger', 1))).toEqual(['Favored Enemy 2 long']);
    expect(summary(of('Rogue', 3))).toEqual([]);
    expect(summary(of('Sorcerer', 1))).toEqual(['Innate Sorcery 2 long']);
    expect(summary(of('Sorcerer', 3))).toEqual(['Innate Sorcery 2 long', 'Font of Magic 3 long']);
    expect(summary(of('Warlock', 1))).toEqual([]);
    expect(summary(of('Warlock', 2))).toEqual(['Magical Cunning 1 long']);
    expect(summary(of('Wizard', 1))).toEqual(['Arcane Recovery 1 long']);
  });

  it('gives Bardic Inspiration a use per point of Charisma modifier, at least one', () => {
    expect(of('Bard', 1, 16)[0].max).toBe(3);
    expect(of('Bard', 1, 8)[0].max).toBe(1);
  });

  it('marks pools of points', () => {
    expect(of('Paladin', 1)[0]).toMatchObject({ pool: true, unit: 'hit point' });
    expect(of('Monk', 2)[0]).toMatchObject({ pool: true, unit: 'point' });
    expect(of('Fighter', 2)[1]).toMatchObject({ pool: false, unit: 'use' });
  });

  it('treats levels above 3 as level 3 and knows no unknown class', () => {
    expect(summary(of('Barbarian', 7))).toEqual(['Rage 3 short-one']);
    expect(of('Paladin', 9)[0].max).toBe(15);
    expect(of('Artificer', 3)).toEqual([]);
    expect(of('Fighter', 0)).toEqual([]);
  });
});

describe('spending and resting', () => {
  const fighter = of('Fighter', 2);
  const monk = of('Monk', 3);
  const paladin = of('Paladin', 3);

  it('spends one use at a time, and points from a pool several at a time', () => {
    const spent = spendFeature(fighter, {}, 'Second Wind');
    expect(spent).toEqual({ 'Second Wind': 1 });
    expect(usesLeft(fighter[0], spent)).toBe(1);
    expect(spendFeature(paladin, {}, 'Lay On Hands', 7)).toEqual({ 'Lay On Hands': 7 });
    expect(() => spendFeature(fighter, {}, 'Second Wind', 2)).toThrow('one at a time');
  });

  it('refuses what is not there', () => {
    expect(() => spendFeature(fighter, { 'Action Surge': 1 }, 'Action Surge')).toThrow('Not enough');
    expect(() => spendFeature(paladin, { 'Lay On Hands': 10 }, 'Lay On Hands', 6)).toThrow('Not enough');
    expect(() => spendFeature(fighter, {}, 'Rage')).toThrow('no limited uses');
    expect(() => spendFeature(paladin, {}, 'Lay On Hands', 0)).toThrow('at least one');
  });

  it('a Short Rest gives back one use, all uses, or none, as each feature says', () => {
    expect(shortRestFeatures(fighter, { 'Second Wind': 2, 'Action Surge': 1 })).toEqual({ 'Second Wind': 1 });
    expect(shortRestFeatures(monk, { 'Monk’s Focus': 3, 'Uncanny Metabolism': 1 })).toEqual({
      'Uncanny Metabolism': 1,
    });
    expect(shortRestFeatures(paladin, { 'Lay On Hands': 9, 'Channel Divinity': 1 })).toEqual({ 'Lay On Hands': 9 });
  });

  it('a Short Rest drops features the character no longer has and clamps to the maximum', () => {
    expect(shortRestFeatures(of('Bard', 1, 12), { 'Bardic Inspiration': 4, Rage: 2 })).toEqual({
      'Bardic Inspiration': 1,
    });
  });

  it('never counts uses left below zero', () => {
    expect(usesLeft(of('Bard', 1, 12)[0], { 'Bardic Inspiration': 3 })).toBe(0);
  });

  it('a Long Rest gives back everything', () => {
    expect(longRestFeatures()).toEqual({});
  });
});

describe('P6-2: resources with what is used and left', () => {
  it('a level 3 fighter: Second Wind twice and Action Surge once, with what is spent', () => {
    const r = resourcesFor({ className: 'Fighter', level: 3, abilityScores: scores() }, { 'Second Wind': 1 });
    expect(r.map(x => [x.name, x.max, x.used, x.left, x.effect])).toEqual([
      ['Second Wind', 2, 1, 1, 'second_wind'],
      ['Action Surge', 1, 0, 1, undefined],
    ]);
  });

  it('marks the four features whose mechanics the server runs, and no others', () => {
    const all = [
      'Barbarian',
      'Bard',
      'Cleric',
      'Druid',
      'Fighter',
      'Monk',
      'Paladin',
      'Ranger',
      'Sorcerer',
      'Warlock',
      'Wizard',
    ]
      .flatMap(c => of(c, 3, 16))
      .filter(f => f.effect)
      .map(f => `${f.name}: ${f.effect}`);
    expect(all).toEqual([
      'Second Wind: second_wind',
      'Uncanny Metabolism: uncanny_metabolism',
      'Magical Cunning: magical_cunning',
      'Arcane Recovery: arcane_recovery',
    ]);
  });

  it('a fighter uses Second Wind and Action Surge; a Short Rest gives back one Second Wind and the Action Surge', () => {
    const fs = of('Fighter', 3);
    let spent = spendResource(fs, {}, 'Second Wind');
    spent = spendResource(fs, spent, 'Second Wind');
    spent = spendResource(fs, spent, 'Action Surge');
    expect(() => spendResource(fs, spent, 'Action Surge')).toThrow('Not enough Action Surge left');
    expect(restoreResources(fs, spent, 'short')).toEqual({ 'Second Wind': 1 });
    expect(restoreResources(fs, spent, 'long')).toEqual({});
  });

  it('long-rest resources wait for a Long Rest', () => {
    const fs = of('Sorcerer', 3);
    const spent = { 'Innate Sorcery': 2, 'Font of Magic': 3 };
    expect(restoreResources(fs, spent, 'short')).toEqual(spent);
    expect(restoreResources(fs, spent, 'long')).toEqual({});
  });
});

describe('P6-2: Second Wind and Uncanny Metabolism', () => {
  it('Second Wind heals 1d10 plus the Fighter level', () => {
    expect(secondWindHealing(7, 3)).toBe(10);
    expect(secondWindHealing(1, 1)).toBe(2);
    expect(() => secondWindHealing(11, 3)).toThrow('cannot be rolled');
  });

  it('Uncanny Metabolism gives back every Focus Point and heals the Martial Arts die plus the Monk level', () => {
    const r = uncannyMetabolism({ 'Monk’s Focus': 3, 'Uncanny Metabolism': 1 }, 4, 6, 3);
    expect(r).toEqual({ spent: { 'Uncanny Metabolism': 1 }, healed: 7 });
    expect(() => uncannyMetabolism({}, 7, 6, 3)).toThrow('d6');
  });
});

describe('P6-2: Arcane Recovery (SRD 5.2.1)', () => {
  const used = (...n: number[]) => [...n, ...Array(9 - n.length).fill(0)];

  it('the budget is half the Wizard level, rounded up', () => {
    expect([1, 2, 3, 4, 5, 20].map(arcaneRecoveryBudget)).toEqual([1, 1, 2, 2, 3, 10]);
  });

  it('a level 3 Wizard recovers two level 1 slots, or one level 2 slot', () => {
    expect(arcaneRecovery(3, used(3, 1), [1, 1])).toEqual(used(1, 1));
    expect(arcaneRecovery(3, used(3, 1), [2])).toEqual(used(3, 0));
  });

  it('refuses more than the budget', () => {
    expect(() => arcaneRecovery(3, used(4, 2), [2, 1])).toThrow('combined level of at most 2 (chosen: 3)');
    expect(() => arcaneRecovery(1, used(2), [1, 1])).toThrow('at most 1');
  });

  it('refuses a slot that is not expended', () => {
    expect(() => arcaneRecovery(3, used(1, 0), [2])).toThrow('No level 2 spell slot is expended');
    expect(() => arcaneRecovery(3, used(1), [1, 1])).toThrow('No level 1 spell slot is expended');
  });

  it('never recovers a slot of level 6 or higher, and needs a choice', () => {
    expect(() => arcaneRecovery(20, used(0, 0, 0, 0, 0, 1), [6])).toThrow('level 6 or higher');
    expect(() => arcaneRecovery(3, used(1), [])).toThrow('at least one');
    expect(() => arcaneRecovery(3, used(1), [0])).toThrow('levels 1 to 9');
  });

  it('is once per Long Rest: one use, back only on a Long Rest', () => {
    const fs = of('Wizard', 3);
    const spent = spendResource(fs, {}, 'Arcane Recovery');
    expect(() => spendResource(fs, spent, 'Arcane Recovery')).toThrow('Not enough Arcane Recovery left');
    expect(restoreResources(fs, spent, 'short')).toEqual({ 'Arcane Recovery': 1 });
    expect(restoreResources(fs, spent, 'long')).toEqual({});
  });
});

describe('P6-2: Magical Cunning (SRD 5.2.1)', () => {
  it('gives back expended Pact Magic slots, no more than half the maximum rounded up', () => {
    expect(magicalCunning(2, 2)).toBe(1);
    expect(magicalCunning(1, 1)).toBe(1);
    expect(magicalCunning(3, 3)).toBe(2);
    expect(magicalCunning(4, 1)).toBe(1);
    expect(magicalCunning(2, 0)).toBe(0);
  });
});
