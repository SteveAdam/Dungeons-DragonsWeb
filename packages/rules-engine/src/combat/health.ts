// P5-2: damage, hit points, temporary hit points, healing, and what players see of a monster's health.
//
// This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast
// LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons
// Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
import type { Condition } from '../conditions';
import { DAMAGE_TYPES } from '../customContent';
import { concentrationSaveDc } from '../spellcasting';

export type DamageType = (typeof DAMAGE_TYPES)[number];
/** A defence against one damage type, or against all damage ("Resistance to all damage"). */
export type DamageDefence = DamageType | 'all';

export interface Health {
  hp: number;
  max: number;
  temp: number;
  resistances: readonly DamageDefence[];
  vulnerabilities: readonly DamageDefence[];
  immunities: readonly DamageDefence[];
}

/**
 * Where a creature stands when its hit points run out.
 * - up: above 0 hit points (or at 0 without death saves yet: see applyDamage)
 * - dying: at 0, Unconscious, making Death Saving Throws
 * - stable: at 0, Unconscious, no Death Saving Throws
 * - dead
 */
export interface DeathState {
  status: 'up' | 'dying' | 'stable' | 'dead';
  successes: number;
  failures: number;
}
export const UP: DeathState = { status: 'up', successes: 0, failures: 0 };

export interface DamagePart {
  /** As rolled, with the modifiers of the roll (a 2d6 + 3 hit is one part). */
  amount: number;
  type: DamageType;
  /**
   * Other adjustments to this damage: a bonus, a penalty, a multiplier's result. They come before Resistance and
   * Vulnerability (SRD "Order of Application"), so -5 from an aura goes here.
   */
  adjust?: number;
}

export type HealthEvent =
  | {
      kind: 'damage';
      type: DamageType;
      amount: number;
      defence: 'immune' | 'resisted' | 'vulnerable' | 'resisted_and_vulnerable' | null;
    }
  | { kind: 'temp_absorbed'; amount: number }
  | { kind: 'hp_lost'; amount: number }
  | { kind: 'dropped_to_zero' }
  | { kind: 'condition_added'; condition: Condition }
  | { kind: 'condition_removed'; condition: Condition }
  | { kind: 'death_save_failures'; count: number; total: number }
  | { kind: 'no_longer_stable' }
  | { kind: 'died'; cause: 'zero_hp' | 'massive_damage' | 'death_saves' }
  | { kind: 'healed'; amount: number }
  | { kind: 'revived' };

export interface DamageResult {
  health: Health;
  death: DeathState;
  /** The damage of each type after Immunity, Resistance and Vulnerability, before temporary hit points. */
  dealt: Partial<Record<DamageType, number>>;
  /** All of it: what a Concentration save is measured against. */
  total: number;
  /** The DC of the Constitution save to keep Concentration, when damage was taken and the creature lives. */
  concentrationDc: number | null;
  events: HealthEvent[];
}

const has = (list: readonly DamageDefence[], type: DamageType) => list.includes(type) || list.includes('all');

/** One part after Immunity, then the adjustments, Resistance (halved, rounded down) and Vulnerability (doubled). */
function modify(
  part: DamagePart,
  health: Health,
): { amount: number; defence: (HealthEvent & { kind: 'damage' })['defence'] } {
  if (has(health.immunities, part.type)) return { amount: 0, defence: 'immune' };
  let amount = Math.max(0, Math.floor(part.amount + (part.adjust ?? 0)));
  const resisted = has(health.resistances, part.type);
  const vulnerable = has(health.vulnerabilities, part.type);
  if (resisted) amount = Math.floor(amount / 2);
  if (vulnerable) amount *= 2;
  return {
    amount,
    defence:
      resisted && vulnerable ? 'resisted_and_vulnerable' : resisted ? 'resisted' : vulnerable ? 'vulnerable' : null,
  };
}

export interface DamageOptions {
  /** The damage comes from a Critical Hit: at 0 hit points it counts as two Death Saving Throw failures. */
  critical?: boolean;
  /**
   * Whether this creature makes Death Saving Throws at 0 hit points: player characters always, and an important
   * NPC or monster the DM chooses to treat like a character. Others die at 0.
   */
  usesDeathSaves: boolean;
  /** Where it stood before the damage. Default: up. */
  death?: DeathState;
}

/**
 * Applies damage. Each part is adjusted for Immunity, Resistance and Vulnerability (in the SRD's order), the parts
 * are added, temporary hit points absorb what they can, and the rest comes off hit points, which stop at 0.
 *
 * Reaching 0: a creature without death saves dies; a creature with them dies if the damage left over equals or
 * exceeds its hit point maximum (massive damage), and otherwise falls Unconscious and starts dying. Damage that
 * reaches a creature already at 0 is a Death Saving Throw failure (two from a Critical Hit), ends being Stable, and
 * kills outright if it equals or exceeds the maximum.
 *
 * DECISION: damage that temporary hit points absorb entirely does not count as damage at 0 hit points.
 */
export function applyDamage(health: Health, parts: readonly DamagePart[], options: DamageOptions): DamageResult {
  const before = options.death ?? UP;
  const events: HealthEvent[] = [];
  const dealt: Partial<Record<DamageType, number>> = {};
  let total = 0;
  for (const part of parts) {
    const { amount, defence } = modify(part, health);
    dealt[part.type] = (dealt[part.type] ?? 0) + amount;
    total += amount;
    events.push({ kind: 'damage', type: part.type, amount, defence });
  }
  if (before.status === 'dead' || total === 0) {
    return { health, death: before, dealt, total, concentrationDc: null, events };
  }

  const absorbed = Math.min(health.temp, total);
  if (absorbed > 0) events.push({ kind: 'temp_absorbed', amount: absorbed });
  const rest = total - absorbed;
  const hp = Math.max(0, health.hp - rest);
  if (health.hp - hp > 0) events.push({ kind: 'hp_lost', amount: health.hp - hp });
  const after: Health = { ...health, temp: health.temp - absorbed, hp };
  let death: DeathState = before;

  if (health.hp > 0 && hp === 0) {
    events.push({ kind: 'dropped_to_zero' });
    const leftOver = rest - health.hp;
    if (!options.usesDeathSaves) {
      death = { status: 'dead', successes: 0, failures: 0 };
      events.push({ kind: 'died', cause: 'zero_hp' });
    } else if (leftOver >= health.max) {
      death = { status: 'dead', successes: 0, failures: 0 };
      events.push({ kind: 'died', cause: 'massive_damage' });
    } else {
      death = { status: 'dying', successes: 0, failures: 0 };
      events.push({ kind: 'condition_added', condition: 'unconscious' });
    }
  } else if (health.hp === 0 && rest > 0) {
    if (!options.usesDeathSaves) {
      death = { status: 'dead', successes: 0, failures: 0 };
      events.push({ kind: 'died', cause: 'zero_hp' });
    } else if (rest >= health.max) {
      death = { ...before, status: 'dead' };
      events.push({ kind: 'died', cause: 'massive_damage' });
    } else {
      if (before.status === 'stable') events.push({ kind: 'no_longer_stable' });
      const count = options.critical ? 2 : 1;
      const failures = Math.min(3, before.failures + count);
      events.push({ kind: 'death_save_failures', count, total: failures });
      death = { status: failures >= 3 ? 'dead' : 'dying', successes: before.successes, failures };
      if (failures >= 3) events.push({ kind: 'died', cause: 'death_saves' });
    }
  }

  return {
    health: after,
    death,
    dealt,
    total,
    concentrationDc: death.status === 'dead' ? null : concentrationSaveDc(total),
    events,
  };
}

/**
 * Restores hit points, never above the maximum. Healing a creature at 0 hit points brings it back: its death saves
 * are reset and it is no longer Unconscious (it stays Prone). The dead cannot be healed. Temporary hit points are
 * untouched: healing cannot restore them.
 */
export function heal(
  health: Health,
  amount: number,
  death: DeathState = UP,
): { health: Health; death: DeathState; healed: number; events: HealthEvent[] } {
  if (death.status === 'dead' || health.max <= 0 || amount <= 0) return { health, death, healed: 0, events: [] };
  const hp = Math.min(health.max, health.hp + Math.floor(amount));
  const healed = hp - health.hp;
  const events: HealthEvent[] = healed > 0 ? [{ kind: 'healed', amount: healed }] : [];
  if (health.hp === 0 && hp > 0 && death.status !== 'up') {
    events.push(
      { kind: 'revived' },
      { kind: 'condition_removed', condition: 'unconscious' },
      { kind: 'condition_added', condition: 'prone' },
    );
  }
  return { health: { ...health, hp }, death: hp > 0 ? UP : death, healed, events };
}

/**
 * Temporary hit points never add up: the creature keeps what it has or takes the new amount. By default the higher
 * is kept, which is what nearly everyone chooses; pass 'new' or 'current' to choose otherwise. They do not wake a
 * creature at 0 hit points.
 */
export function gainTempHp(health: Health, amount: number, keep: 'higher' | 'new' | 'current' = 'higher'): Health {
  const fresh = Math.max(0, Math.floor(amount));
  const temp = keep === 'new' ? fresh : keep === 'current' ? health.temp : Math.max(health.temp, fresh);
  return { ...health, temp };
}

/** SRD: a creature is Bloodied while it has half its hit points or fewer. */
export const isBloodied = (hp: number, max: number) => hp * 2 <= max;

export type HealthBand = 'unhurt' | 'wounded' | 'bloodied' | 'near_death' | 'down';

/**
 * What players see of a monster's health. These bands are this app's own, not the SRD's:
 * - unhurt: at its maximum
 * - wounded: above half
 * - bloodied: above a quarter, up to half (26 to 50 percent; "Bloodied" here matches the SRD's half or fewer)
 * - near_death: above 0, up to a quarter (1 to 25 percent)
 * - down: 0
 * Compared in whole numbers, so 30 of 60 is bloodied and 15 of 60 is near death.
 */
export function healthBand(hp: number, max: number): HealthBand {
  if (hp <= 0 || max <= 0) return 'down';
  if (hp >= max) return 'unhurt';
  if (hp * 2 > max) return 'wounded';
  if (hp * 4 > max) return 'bloodied';
  return 'near_death';
}

/**
 * A Critical Hit's damage expression: every damage die is rolled twice, the modifiers once. "2d6+3" becomes "4d6+3",
 * and "1d8+2d6+3" (a weapon with Sneak Attack) becomes "2d8+4d6+3". Throws on anything that is not dice and numbers
 * joined by + and -.
 */
export function doubleDice(expr: string): string {
  const compact = expr.replace(/\s+/g, '').replace(/−/g, '-');
  if (!/^[+-]?(\d+d\d+|\d+)([+-](\d+d\d+|\d+))*$/.test(compact)) throw new Error(`Not a damage expression: "${expr}"`);
  const terms = compact.match(/[+-]?(\d+d\d+|\d+)/g) ?? [];
  return terms
    .map((term, i) => {
      const dice = /^([+-]?)(\d+)d(\d+)$/.exec(term);
      const text = dice ? `${dice[1]}${Number(dice[2]) * 2}d${dice[3]}` : term;
      return i === 0 ? text.replace(/^\+/, '') : /^[+-]/.test(text) ? text : `+${text}`;
    })
    .join('');
}
