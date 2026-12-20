import { describe, expect, it } from 'vitest';
import type { Ability } from './core';
import {
  limitedFeatures,
  longRestFeatures,
  shortRestFeatures,
  spendFeature,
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
