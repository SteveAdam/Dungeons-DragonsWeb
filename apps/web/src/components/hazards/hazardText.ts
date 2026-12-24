// P6-10: the Hazards panel's sums and sentences. The rules are the engine's (hazards.ts, from the SRD); this works
// them out for each character and puts them into words.
import {
  dehydration,
  extremeCold,
  extremeHeat,
  fallPlan,
  malnutrition,
  suffocation,
  type ExposureOutcome,
} from '@dnd-manager/rules-engine';
import type { HazardKind, HazardResult, HazardSubject } from '../../data/hazards';

export { HAZARD_LABEL, suggestedHazard } from './hazardSuggest';

/** What the panel's fields hold. */
export interface HazardParams {
  heightFt: number;
  intoLiquid: boolean;
  hours: number;
  hasWater: boolean;
  gallons: number;
  pounds: number;
  daysWithoutFood: number;
  /** Characters with Resistance or Immunity to Cold (cold) or Fire (heat) damage. */
  resistant: ReadonlySet<string>;
  /** Characters in Medium or Heavy armour (from the sheet, corrected by the DM). */
  armored: ReadonlySet<string>;
}

export const DEFAULT_PARAMS: HazardParams = {
  heightFt: 30,
  intoLiquid: false,
  hours: 1,
  hasWater: false,
  gallons: 0,
  pounds: 0,
  daysWithoutFood: 0,
  resistant: new Set(),
  armored: new Set(),
};

/** What the hazard does to one character, as worked out before anything is rolled or applied. */
export interface CharacterOutcome {
  text: string;
  /** A Constitution save to ask for, or null. */
  save: { dc: number; disadvantage: boolean; reason: string } | null;
  /** Exhaustion levels that follow without a save (thirst, five days without food). */
  autoExhaustion: number;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const time = (seconds: number) =>
  seconds % 60 === 0
    ? plural(seconds / 60, 'minute')
    : `${Math.floor(seconds / 60) ? `${Math.floor(seconds / 60)} min ` : ''}${seconds % 60} seconds`;

function exposureText(o: ExposureOutcome, hour: number): CharacterOutcome {
  if (o.exempt) return { text: o.exempt, save: null, autoExhaustion: 0 };
  const now = o.saves[Math.min(hour, o.saves.length) - 1];
  const dcs = o.saves.map(s => s.dc);
  const list = new Set(dcs).size === 1 ? `DC ${dcs[0]} each hour` : `DC ${dcs.join(', ')} hour by hour`;
  return {
    text: `Constitution save at the end of each hour (${list})${o.disadvantage ? ', with Disadvantage (Medium or Heavy armour)' : ''}; on a failure, ${o.onFail}.`,
    save: {
      dc: now.dc,
      disadvantage: o.disadvantage,
      reason: o.disadvantage ? 'Medium or Heavy armour in extreme heat' : '',
    },
    autoExhaustion: 0,
  };
}

/** One character's outcome; `hour` picks which hour's save the panel is asking for. */
export function outcomeFor(hazard: HazardKind, who: HazardSubject, p: HazardParams, hour = 1): CharacterOutcome {
  switch (hazard) {
    case 'fall': {
      const plan = fallPlan(p.heightFt, p.intoLiquid);
      if (!plan.expression) return { text: 'A fall of under 10 feet does no damage.', save: null, autoExhaustion: 0 };
      return {
        text: `${plan.expression} Bludgeoning damage, landing Prone unless it takes none${plan.waterCheck ? '; a DC 15 Strength (Athletics) or Dexterity (Acrobatics) check as a Reaction halves it' : ''}.`,
        save: null,
        autoExhaustion: 0,
      };
    }
    case 'suffocation': {
      const s = suffocation(who.conModifier, who.exhaustion);
      return {
        text: `Holds its breath for ${time(s.holdSeconds)}; then 1 Exhaustion level at the end of each of its turns, dying after ${plural(s.turnsToDeath, 'turn')} (${s.secondsToDeath} seconds). Breathing again removes the levels suffocation gave.`,
        save: null,
        autoExhaustion: 0,
      };
    }
    case 'cold':
      return exposureText(extremeCold({ hours: p.hours, resistant: p.resistant.has(who.id) }), hour);
    case 'heat':
      return exposureText(
        extremeHeat({
          hours: p.hours,
          hasWater: p.hasWater,
          heavyArmor: p.armored.has(who.id),
          resistant: p.resistant.has(who.id),
        }),
        hour,
      );
    case 'thirst': {
      const d = dehydration(who.size, p.gallons);
      return {
        text: `Needs ${d.needed} ${d.needed === 1 ? 'gallon' : 'gallons'} a day. ${d.exhaustion ? 'Less than half: 1 Exhaustion level at the day’s end.' : 'At least half: no Exhaustion.'}`,
        save: null,
        autoExhaustion: d.exhaustion,
      };
    }
    case 'hunger': {
      const m = malnutrition(who.size, p.pounds, p.daysWithoutFood);
      const needs = `Needs ${m.needed} ${m.needed === 1 ? 'pound' : 'pounds'} of food a day.`;
      if (m.save)
        return {
          text: `${needs} Less than half: a DC 10 Constitution save at the day’s end or 1 Exhaustion level.`,
          save: { dc: 10, disadvantage: false, reason: '' },
          autoExhaustion: 0,
        };
      if (m.exhaustion)
        return {
          text: `${needs} Five days or more without food: 1 Exhaustion level at the end of the day.`,
          save: null,
          autoExhaustion: 1,
        };
      return {
        text:
          p.pounds > 0
            ? `${needs} Enough: nothing happens.`
            : `${needs} The SRD sets no effect before the fifth day without food.`,
        save: null,
        autoExhaustion: 0,
      };
    }
  }
}

/** What happened, for the panel's result list. */
export function resultLine(r: HazardResult): string {
  if (r.skipped) return `${r.name}: no damage${r.rolls?.length ? '' : ' (under 10 feet)'}.`;
  const parts: string[] = [];
  if (r.damage > 0) {
    parts.push(`${r.damage} damage${r.rolls?.length ? ` (${r.rolls.join(', ')})` : ''}`);
    if (r.hpBefore !== undefined && r.hpAfter !== undefined) parts.push(`${r.hpBefore} → ${r.hpAfter} hit points`);
  }
  if (r.exhaustionAfter !== undefined && r.exhaustionAfter !== r.exhaustionBefore) {
    parts.push(`Exhaustion ${r.exhaustionBefore} → ${r.exhaustionAfter}`);
  }
  if (r.conditionsAdded?.length) parts.push(r.conditionsAdded.map(c => c[0].toUpperCase() + c.slice(1)).join(' and '));
  if (r.dead) parts.push('dead');
  return `${r.name}: ${parts.join(', ')}.`;
}
