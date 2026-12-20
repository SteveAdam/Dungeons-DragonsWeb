// Class features with limited uses (levels 1 to 3): how many uses a character has, and what a Short or Long Rest
// gives back. The numbers come from the class tables and feature texts of the SRD 5.2.1. The database's
// feature_uses_max and simple_short_rest do the same to the stored character; this is their reference.
//
// This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast
// LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons
// Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
import { abilityModifier, type Ability } from './core';

/**
 * What a rest gives back. Every limited feature comes back in full after a Long Rest.
 * - 'long': nothing on a Short Rest.
 * - 'short-one': one expended use on a Short Rest ("You regain one expended use when you finish a Short Rest").
 * - 'short-all': everything on a Short Rest ("until you finish a Short or Long Rest").
 */
export type FeatureRecovery = 'long' | 'short-one' | 'short-all';

export interface LimitedFeature {
  /** The feature's SRD name, which is also its key in the stored uses. */
  name: string;
  /** Uses (or points, for a pool) at this level. */
  max: number;
  recovery: FeatureRecovery;
  /** A pool of points spent several at a time (Focus Points, Sorcery Points, Lay On Hands). */
  pool: boolean;
  /** What one use is called, for the sheet: "use", "point" or "hit point". */
  unit: 'use' | 'point' | 'hit point';
}

export interface FeatureUseInput {
  className: string;
  level: number;
  /** Old sheets may have none; a missing score counts as 10. */
  abilityScores?: Partial<Record<Ability, number>>;
}

/** Spent uses by feature name; a feature missing from it has spent none. */
export type FeatureUsesSpent = Record<string, number>;

const use = (name: string, max: number, recovery: FeatureRecovery): LimitedFeature => ({
  name,
  max,
  recovery,
  pool: false,
  unit: 'use',
});
const pool = (name: string, max: number, recovery: FeatureRecovery, unit: 'point' | 'hit point'): LimitedFeature => ({
  name,
  max,
  recovery,
  pool: true,
  unit,
});

// The class table columns, levels 1 to 3 (the database reads the same columns from srd_classes).
const RAGES = [2, 2, 3];
const SECOND_WIND = [2, 2, 2];
const CHANNEL_DIVINITY_CLERIC = [0, 2, 2];
const CHANNEL_DIVINITY_PALADIN = [0, 0, 2];
const WILD_SHAPE = [0, 2, 2];
const FOCUS_POINTS = [0, 2, 3];
const FAVORED_ENEMY = [2, 2, 2];
const SORCERY_POINTS = [0, 2, 3];

/** The character's class features with limited uses, in the order the class gains them. Levels above 3 count as 3. */
export function limitedFeatures({ className, level, abilityScores }: FeatureUseInput): LimitedFeature[] {
  if (level < 1) return [];
  const i = Math.min(level, 3) - 1;
  const at = (minLevel: number) => level >= minLevel;
  const list: (LimitedFeature | false)[] = (() => {
    switch (className) {
      case 'Barbarian':
        return [use('Rage', RAGES[i], 'short-one')];
      case 'Bard':
        // "a number of times equal to your Charisma modifier (minimum of once)"
        return [use('Bardic Inspiration', Math.max(1, abilityModifier(abilityScores?.cha ?? 10)), 'long')];
      case 'Cleric':
        return [at(2) && use('Channel Divinity', CHANNEL_DIVINITY_CLERIC[i], 'short-one')];
      case 'Druid':
        return [at(2) && use('Wild Shape', WILD_SHAPE[i], 'short-one')];
      case 'Fighter':
        return [use('Second Wind', SECOND_WIND[i], 'short-one'), at(2) && use('Action Surge', 1, 'short-all')];
      case 'Monk':
        return [
          at(2) && pool('Monk’s Focus', FOCUS_POINTS[i], 'short-all', 'point'),
          at(2) && use('Uncanny Metabolism', 1, 'long'),
        ];
      case 'Paladin':
        return [
          pool('Lay On Hands', 5 * Math.min(level, 3), 'long', 'hit point'),
          at(2) && use('Paladin’s Smite', 1, 'long'),
          at(3) && use('Channel Divinity', CHANNEL_DIVINITY_PALADIN[i], 'short-one'),
        ];
      case 'Ranger':
        return [use('Favored Enemy', FAVORED_ENEMY[i], 'long')];
      case 'Sorcerer':
        return [use('Innate Sorcery', 2, 'long'), at(2) && pool('Font of Magic', SORCERY_POINTS[i], 'long', 'point')];
      case 'Warlock':
        return [at(2) && use('Magical Cunning', 1, 'long')];
      case 'Wizard':
        return [use('Arcane Recovery', 1, 'long')];
      default:
        return [];
    }
  })();
  return list.filter((f): f is LimitedFeature => !!f && f.max > 0);
}

/** Uses left: never below 0 or above the maximum (a level-down or a lower Charisma can leave too many spent). */
export function usesLeft(feature: LimitedFeature, spent: FeatureUsesSpent): number {
  return Math.max(0, feature.max - Math.min(feature.max, Math.max(0, spent[feature.name] ?? 0)));
}

/**
 * Spends `amount` uses (points, for a pool). Throws when the feature is unknown or there are not enough left; a
 * feature that is not a pool spends one at a time.
 */
export function spendFeature(features: readonly LimitedFeature[], spent: FeatureUsesSpent, name: string, amount = 1) {
  const f = features.find(x => x.name === name);
  if (!f) throw new Error(`${name} has no limited uses for this character`);
  if (!Number.isInteger(amount) || amount < 1) throw new Error('Spend at least one');
  if (!f.pool && amount !== 1) throw new Error(`${name} is used one at a time`);
  if (amount > usesLeft(f, spent)) throw new Error(`Not enough ${name} left`);
  return { ...spent, [name]: (spent[name] ?? 0) + amount };
}

/** What is spent after a Short Rest. Features the character no longer has are dropped. */
export function shortRestFeatures(features: readonly LimitedFeature[], spent: FeatureUsesSpent): FeatureUsesSpent {
  const out: FeatureUsesSpent = {};
  for (const f of features) {
    const s = Math.min(f.max, Math.max(0, spent[f.name] ?? 0));
    const after = f.recovery === 'short-all' ? 0 : f.recovery === 'short-one' ? Math.max(0, s - 1) : s;
    if (after > 0) out[f.name] = after;
  }
  return out;
}

/** What is spent after a Long Rest: nothing. */
export function longRestFeatures(): FeatureUsesSpent {
  return {};
}
