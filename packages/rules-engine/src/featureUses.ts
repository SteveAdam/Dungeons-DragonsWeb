// Class features with limited uses (levels 1 to 3): how many uses a character has, and what a Short or Long Rest
// gives back. The numbers come from the class tables and feature texts of the SRD 5.2.1. The database's
// feature_uses_max and simple_short_rest do the same to the stored character; this is their reference.
//
// P6-2: the same definitions are data in packages/srd-data/data/resources.json (loaded into srd_resources, which
// feature_uses_max reads); a test in srd-data checks the two agree at every level. The engine keeps its own copy
// because it runs in the Edge Functions without the SRD data. Four features have mechanics the server runs when
// they are used (`effect`); their rules are the functions at the end of this file.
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
  /** Mechanics the server runs when it is used; without one the use is logged and applied by hand. */
  effect?: ResourceEffect;
}

export type ResourceEffect = 'second_wind' | 'arcane_recovery' | 'magical_cunning' | 'uncanny_metabolism';

export interface FeatureUseInput {
  className: string;
  level: number;
  /** Old sheets may have none; a missing score counts as 10. */
  abilityScores?: Partial<Record<Ability, number>>;
}

/** Spent uses by feature name; a feature missing from it has spent none. */
export type FeatureUsesSpent = Record<string, number>;

const use = (name: string, max: number, recovery: FeatureRecovery, effect?: ResourceEffect): LimitedFeature => ({
  name,
  max,
  recovery,
  pool: false,
  unit: 'use',
  ...(effect ? { effect } : {}),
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
        return [
          use('Second Wind', SECOND_WIND[i], 'short-one', 'second_wind'),
          at(2) && use('Action Surge', 1, 'short-all'),
        ];
      case 'Monk':
        return [
          at(2) && pool('Monk’s Focus', FOCUS_POINTS[i], 'short-all', 'point'),
          at(2) && use('Uncanny Metabolism', 1, 'long', 'uncanny_metabolism'),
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
        return [at(2) && use('Magical Cunning', 1, 'long', 'magical_cunning')];
      case 'Wizard':
        return [use('Arcane Recovery', 1, 'long', 'arcane_recovery')];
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

// ---------------------------------------------------------------------------------------------------------------
// P6-2: resources with what is used and left, rests, and the four features whose mechanics the server runs.

export interface ResourceStatus extends LimitedFeature {
  used: number;
  left: number;
}

/** The character's features with limited uses, each with what is spent and what is left. */
export function resourcesFor(input: FeatureUseInput, spent: FeatureUsesSpent): ResourceStatus[] {
  return limitedFeatures(input).map(f => {
    const left = usesLeft(f, spent);
    return { ...f, used: f.max - left, left };
  });
}

/** Spends uses of a resource (the ticket's name for spendFeature). */
export const spendResource = spendFeature;

/** What is spent after a rest: a Short Rest gives back what each feature says; a Long Rest gives back everything. */
export function restoreResources(
  features: readonly LimitedFeature[],
  spent: FeatureUsesSpent,
  rest: 'short' | 'long',
): FeatureUsesSpent {
  return rest === 'long' ? longRestFeatures() : shortRestFeatures(features, spent);
}

const dieRoll = (roll: number, sides: number, what: string) => {
  if (!Number.isInteger(roll) || roll < 1 || roll > sides)
    throw new Error(`${what} is a d${sides}: ${roll} cannot be rolled`);
};

/** Second Wind: "regain Hit Points equal to 1d10 plus your Fighter level". */
export function secondWindHealing(roll: number, fighterLevel: number): number {
  dieRoll(roll, 10, 'Second Wind');
  return roll + fighterLevel;
}

/**
 * Uncanny Metabolism: "regain all expended Focus Points ... roll your Martial Arts die, and regain a number of Hit
 * Points equal to your Monk level plus the number rolled".
 */
export function uncannyMetabolism(
  spent: FeatureUsesSpent,
  roll: number,
  dieSides: number,
  monkLevel: number,
): { spent: FeatureUsesSpent; healed: number } {
  dieRoll(roll, dieSides, 'The Martial Arts die');
  const next = { ...spent };
  delete next['Monk’s Focus'];
  return { spent: next, healed: monkLevel + roll };
}

/** Arcane Recovery's budget: "a combined level equal to no more than half your Wizard level (round up)". */
export const arcaneRecoveryBudget = (wizardLevel: number) => Math.ceil(Math.max(0, wizardLevel) / 2);

/**
 * Arcane Recovery: recovers the chosen expended slots (a list of slot levels, e.g. [1, 1]). Throws unless the
 * combined level is within the budget, no slot is level 6 or higher, and each chosen slot is expended. Returns the
 * slots spent afterwards (index 0 is level 1).
 */
export function arcaneRecovery(wizardLevel: number, slotsUsed: readonly number[], chosen: readonly number[]): number[] {
  if (chosen.length === 0) throw new Error('Choose at least one expended spell slot to recover');
  if (chosen.some(l => !Number.isInteger(l) || l < 1)) throw new Error('Spell slots have levels 1 to 9');
  if (chosen.some(l => l >= 6)) throw new Error('Arcane Recovery cannot recover a slot of level 6 or higher');
  const total = chosen.reduce((n, l) => n + l, 0);
  const budget = arcaneRecoveryBudget(wizardLevel);
  if (total > budget) {
    throw new Error(`Arcane Recovery recovers slots with a combined level of at most ${budget} (chosen: ${total})`);
  }
  const next = Array.from({ length: Math.max(9, slotsUsed.length) }, (_, i) => slotsUsed[i] ?? 0);
  for (const l of chosen) {
    if (next[l - 1]! < 1) throw new Error(`No level ${l} spell slot is expended`);
    next[l - 1]! -= 1;
  }
  return next;
}

/**
 * Magical Cunning: "you regain expended Pact Magic spell slots but no more than a number equal to half your maximum
 * (round up)". Returns how many come back.
 */
export function magicalCunning(pactSlotsMax: number, pactSlotsSpent: number): number {
  return Math.max(0, Math.min(pactSlotsSpent, Math.ceil(pactSlotsMax / 2)));
}
