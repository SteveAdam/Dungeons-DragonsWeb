// P6-10: the SRD 5.2.1 hazards, as calculators (Rules Glossary: Falling, Suffocation, Dehydration, Malnutrition,
// Exhaustion; Gameplay Toolbox: Extreme Cold, Extreme Heat). Nothing here rolls: the server rolls the dice and
// passes them in, and saves go to the players through check requests.

export type CreatureSizeKey = 'tiny' | 'small' | 'medium' | 'large' | 'huge' | 'gargantuan';

/** "You die if your Exhaustion level is 6." */
export const DEADLY_EXHAUSTION = 6;

// FALLING ---------------------------------------------------------------------------------------------------------
// 1d6 Bludgeoning damage for every 10 feet fallen, to a maximum of 20d6. The creature lands Prone unless it takes no
// damage. Falling into water or another liquid: a Reaction for a DC 15 Strength (Athletics) or Dexterity (Acrobatics)
// check to hit the surface head or feet first; on a success the damage is halved.

export const FALL_MAX_DICE = 20;
export const FALL_WATER_DC = 15;

export interface FallPlan {
  heightFt: number;
  /** How many d6 to roll (0 for a fall under 10 feet). */
  dice: number;
  /** The damage dice as text, or null when there are none. */
  expression: string | null;
  damageType: 'bludgeoning';
  /** Only a fall into a liquid allows the check that halves the damage. */
  waterCheck: { dc: number; skills: ['athletics', 'acrobatics'] } | null;
}

export function fallPlan(heightFt: number, intoLiquid = false): FallPlan {
  if (!Number.isFinite(heightFt) || heightFt < 0) throw new RangeError('A fall is a height of 0 feet or more');
  const dice = Math.min(FALL_MAX_DICE, Math.floor(heightFt / 10));
  return {
    heightFt,
    dice,
    expression: dice > 0 ? `${dice}d6` : null,
    damageType: 'bludgeoning',
    waterCheck: intoLiquid ? { dc: FALL_WATER_DC, skills: ['athletics', 'acrobatics'] } : null,
  };
}

export interface FallOutcome {
  /** The d6s as rolled. */
  rolls: number[];
  damage: number;
  halved: boolean;
  prone: boolean;
}

/** The damage of a fall from the d6s rolled; halving rounds down, as halving always does. */
export function fallOutcome(plan: FallPlan, rolls: readonly number[], halved = false): FallOutcome {
  if (rolls.length !== plan.dice) throw new RangeError(`A fall of ${plan.heightFt} feet rolls ${plan.dice}d6`);
  if (rolls.some(r => !Number.isInteger(r) || r < 1 || r > 6)) throw new RangeError('Each roll is a d6');
  if (halved && !plan.waterCheck) throw new RangeError('Only a fall into a liquid can halve the damage');
  const total = rolls.reduce((n, r) => n + r, 0);
  const damage = halved ? Math.floor(total / 2) : total;
  return { rolls: [...rolls], damage, halved, prone: damage > 0 };
}

// SUFFOCATION -----------------------------------------------------------------------------------------------------
// A creature can hold its breath for 1 + its Constitution modifier minutes (minimum 30 seconds). Out of breath or
// choking, it gains 1 Exhaustion level at the end of each of its turns; when it can breathe again it removes all the
// levels it gained from suffocating.

export interface Suffocation {
  holdSeconds: number;
  /** Turns of suffocating before the Exhaustion level reaches 6. */
  turnsToDeath: number;
  /** The same in seconds of combat time (a round is 6 seconds). */
  secondsToDeath: number;
}

export function suffocation(conModifier: number, exhaustion = 0): Suffocation {
  const holdSeconds = Math.max(30, (1 + conModifier) * 60);
  const turnsToDeath = Math.max(0, DEADLY_EXHAUSTION - exhaustion);
  return { holdSeconds, turnsToDeath, secondsToDeath: turnsToDeath * 6 };
}

// EXTREME COLD AND HEAT -------------------------------------------------------------------------------------------
// Cold: at 0 °F or lower, a DC 10 Constitution save at the end of each hour or gain 1 Exhaustion level; Resistance or
// Immunity to Cold damage succeeds automatically.
// Heat: at 100 °F or higher, without drinkable water, a Constitution save at the end of each hour, DC 5 for the first
// hour and 1 higher for each hour after; Medium or Heavy armour gives Disadvantage; Resistance or Immunity to Fire
// damage succeeds automatically.

export interface HourlySave {
  hour: number;
  dc: number;
}

export interface ExposureOutcome {
  saves: HourlySave[];
  ability: 'con';
  disadvantage: boolean;
  /** Why no save is needed (Resistance, Immunity, water), or null. */
  exempt: string | null;
  /** What a failed save costs. */
  onFail: '1 Exhaustion level';
}

const hours = (n: number) => {
  if (!Number.isInteger(n) || n < 1 || n > 72) throw new RangeError('Exposure lasts 1 to 72 whole hours');
  return Array.from({ length: n }, (_, i) => i + 1);
};

export function extremeCold(input: { hours: number; resistant?: boolean }): ExposureOutcome {
  const list = hours(input.hours);
  const exempt = input.resistant ? 'Resistance or Immunity to Cold damage: the save succeeds automatically' : null;
  return {
    saves: exempt ? [] : list.map(hour => ({ hour, dc: 10 })),
    ability: 'con',
    disadvantage: false,
    exempt,
    onFail: '1 Exhaustion level',
  };
}

export function extremeHeat(input: {
  hours: number;
  hasWater?: boolean;
  /** Medium or Heavy armour. */
  heavyArmor?: boolean;
  resistant?: boolean;
}): ExposureOutcome {
  const list = hours(input.hours);
  const exempt = input.resistant
    ? 'Resistance or Immunity to Fire damage: the save succeeds automatically'
    : input.hasWater
      ? 'Drinkable water to hand: no save'
      : null;
  return {
    saves: exempt ? [] : list.map(hour => ({ hour, dc: 5 + hour - 1 })),
    ability: 'con',
    disadvantage: !exempt && !!input.heavyArmor,
    exempt,
    onFail: '1 Exhaustion level',
  };
}

/** Medium and Heavy armour, read from a sheet's armour (its Dexterity cap is 2 for medium, 0 for heavy). */
export const wearsMediumOrHeavy = (armor: { dexCap: number | null; noDex?: boolean } | null | undefined) =>
  !!armor && (armor.dexCap !== null || !!armor.noDex);

// FOOD AND WATER --------------------------------------------------------------------------------------------------

/** Water Needs per Day, in gallons. */
export const WATER_NEEDS: Record<CreatureSizeKey, number> = {
  tiny: 0.25,
  small: 1,
  medium: 1,
  large: 4,
  huge: 16,
  gargantuan: 64,
};

/** Food Needs per Day, in pounds. */
export const FOOD_NEEDS: Record<CreatureSizeKey, number> = {
  tiny: 0.25,
  small: 1,
  medium: 1,
  large: 4,
  huge: 16,
  gargantuan: 64,
};

/** Drinking less than half the day's water: 1 Exhaustion level at the day's end, no save. */
export function dehydration(size: CreatureSizeKey, gallonsDrunk: number) {
  const needed = WATER_NEEDS[size];
  if (!(gallonsDrunk >= 0)) throw new RangeError('Water drunk is 0 gallons or more');
  return { needed, exhaustion: gallonsDrunk < needed / 2 ? 1 : 0 };
}

/**
 * Eating, but less than half the day's food: a DC 10 Constitution save or 1 Exhaustion level at the day's end. Eating
 * nothing for 5 days: 1 level at the end of the fifth day and 1 more at the end of each day after. The SRD says
 * nothing about days 1 to 4 without any food, so they cost nothing here.
 */
export function malnutrition(size: CreatureSizeKey, poundsEaten: number, daysWithoutFood = 0) {
  const needed = FOOD_NEEDS[size];
  if (!(poundsEaten >= 0)) throw new RangeError('Food eaten is 0 pounds or more');
  if (poundsEaten > 0) {
    return { needed, save: poundsEaten < needed / 2 ? { ability: 'con' as const, dc: 10 } : null, exhaustion: 0 };
  }
  return { needed, save: null, exhaustion: daysWithoutFood >= 5 ? 1 : 0 };
}

/** Adds Exhaustion levels, capped at 6 (where the creature dies). */
export function addExhaustion(current: number, levels: number) {
  const after = Math.max(0, Math.min(DEADLY_EXHAUSTION, current + levels));
  return { before: current, after, dies: after >= DEADLY_EXHAUSTION };
}
