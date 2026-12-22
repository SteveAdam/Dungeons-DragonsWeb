// P6-1: Short and Long Rests (SRD 5.2.1, Rules Glossary: "Short Rest", "Long Rest", "Hit Point Dice", "Exhaustion",
// "Temporary Hit Points", "Concentration"). Pure functions: the rest Edge Function (P6-3) applies their results to the
// stored characters and moves the campaign clock by `clockAdvanceSeconds`.
//
// Where the P6-1 ticket and the SRD 5.2.1 differ, the SRD wins (the user's decision, 2026-12-22):
// - a Long Rest regains ALL spent Hit Point Dice (not half);
// - another Long Rest can start only 16 hours after the last one finished (not 24);
// - each Hit Point Die spent on a Short Rest heals at least 1 Hit Point (not 0).
// Rules the SRD leaves to the table are marked "app rule" where they appear.
//
// P2-11's simple long rest stays as `simpleLongRest`: the database's simple_long_rest mirrors it until P6-3 replaces
// that button.
//
// This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast
// LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons
// Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
import { exhaustionAfterLongRest } from './conditions';
import { applyRest, SECONDS_PER_HOUR, type Effect } from './effects';
import type { CharacterSheet } from './sheet';

/** "A Short Rest is a 1-hour period of downtime" */
export const SHORT_REST_HOURS = 1;
/** "A Long Rest is a period of extended downtime--at least 8 hours" */
export const LONG_REST_HOURS = 8;
/** "After you finish a Long Rest, you must wait at least 16 hours before starting another one." */
export const LONG_REST_GAP_HOURS = 16;

export type RestKind = 'short' | 'long';

/** One pool of Hit Point Dice (a multiclass character has one per die size). */
export interface HitDicePool {
  /** 'd6', 'd8', 'd10' or 'd12'. */
  die: string;
  total: number;
  spent: number;
}

/** One level of spell slots. Pact Magic slots come back on a Short Rest too. */
export interface SlotPool {
  level: number;
  total: number;
  spent: number;
  /** Warlock Pact Magic: "You regain all expended Pact Magic spell slots when you finish a Short or Long Rest." */
  pact?: boolean;
}

/**
 * A placeholder for P6-2's class resources: what comes back on which rest. A Long Rest restores everything; a Short
 * Rest restores the 'short' ones.
 */
export interface RestResource {
  id: string;
  used: number;
  restoresOn: RestKind;
}

export interface RestState {
  hp: number;
  /** The Hit Point maximum as it is now (after any reduction). */
  maxHp: number;
  /** How much the maximum is reduced; a Long Rest returns it to normal. */
  maxHpReduction: number;
  temp: number;
  hitDice: HitDicePool[];
  exhaustion: number;
  effects: Effect[];
  spellSlots: SlotPool[];
  resources: RestResource[];
  /** The spell being concentrated on, or null. */
  concentration: string | null;
  /** Game seconds at which the last Long Rest finished, or null if none yet. */
  lastLongRestAt: number | null;
}

/** The faces of a die such as 'd8', or null for anything else. */
export function dieFaces(die: string): number | null {
  const m = /^d(\d+)$/.exec(die);
  return m ? Number(m[1]) : null;
}

const clampHp = (s: RestState, hp: number) => Math.max(0, Math.min(s.maxHp, hp));

// ---------------------------------------------------------------------------------------------------------------
// Short Rest

export interface SpentDie {
  die: string;
  /** The die as rolled (on the server, through the roll function). */
  roll: number;
}

export interface ShortRestResult {
  state: RestState;
  /** Hit points regained, after the cap at the maximum. */
  healed: number;
  /** What each die gave: roll + Constitution modifier, at least 1. */
  perDie: { die: string; roll: number; healed: number }[];
  clockAdvanceSeconds: number;
  refusedReason?: string;
}

/**
 * A Short Rest. "To start a Short Rest, you must have at least 1 Hit Point." For each Hit Point Die spent, "roll the
 * die and add your Constitution modifier to it. You regain Hit Points equal to the total (minimum of 1 Hit Point)."
 * Effects that last until a Short Rest end; Pact Magic slots and short-rest resources come back.
 */
export function shortRest(
  state: RestState,
  hitDiceToSpend: readonly SpentDie[],
  conMod: number,
  hoursResting: number = SHORT_REST_HOURS,
): ShortRestResult {
  const refuse = (refusedReason: string): ShortRestResult => ({
    state,
    healed: 0,
    perDie: [],
    clockAdvanceSeconds: 0,
    refusedReason,
  });
  if (state.hp < 1) return refuse('To start a Short Rest, you must have at least 1 Hit Point.');
  if (hoursResting < SHORT_REST_HOURS) return refuse('A Short Rest takes 1 hour.');

  const pools = state.hitDice.map(p => ({ ...p }));
  const perDie: ShortRestResult['perDie'] = [];
  for (const d of hitDiceToSpend) {
    const faces = dieFaces(d.die);
    const pool = pools.find(p => p.die === d.die);
    if (!faces || !pool) return refuse(`There are no ${d.die} Hit Point Dice to spend.`);
    if (pool.spent >= pool.total) return refuse(`No ${d.die} Hit Point Dice are left to spend.`);
    if (!Number.isInteger(d.roll) || d.roll < 1 || d.roll > faces) {
      return refuse(`A ${d.die} cannot roll ${String(d.roll)}.`);
    }
    pool.spent += 1;
    perDie.push({ die: d.die, roll: d.roll, healed: Math.max(1, d.roll + conMod) });
  }
  const before = state.hp;
  const hp = clampHp(state, before + perDie.reduce((n, d) => n + d.healed, 0));
  const next: RestState = {
    ...state,
    hp,
    hitDice: pools,
    effects: applyRest(state.effects, 'short').effects,
    spellSlots: state.spellSlots.map(s => (s.pact ? { ...s, spent: 0 } : s)),
    resources: state.resources.map(r => (r.restoresOn === 'short' ? { ...r, used: 0 } : r)),
  };
  return { state: next, healed: hp - before, perDie, clockAdvanceSeconds: hoursResting * SECONDS_PER_HOUR };
}

export interface HitDiceHealing {
  /** The expected total, to one decimal place. */
  average: number;
  least: number;
  most: number;
}

/**
 * What spending `count` Hit Point Dice of one size heals, before the cap at the Hit Point maximum: each die gives
 * its roll plus the Constitution modifier, at least 1. For the short-rest dialog's preview; null for a die that is
 * not a die.
 */
export function hitDiceHealing(die: string, conMod: number, count: number): HitDiceHealing | null {
  const faces = dieFaces(die);
  if (!faces || !Number.isInteger(count) || count < 0) return null;
  let sum = 0;
  for (let roll = 1; roll <= faces; roll += 1) sum += Math.max(1, roll + conMod);
  return {
    average: Math.round(((sum * count) / faces) * 10) / 10,
    least: count * Math.max(1, 1 + conMod),
    most: count * Math.max(1, faces + conMod),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Long Rest

export interface LongRestContext {
  hoursResting: number;
  /** "To start a Long Rest, you must have at least 1 Hit Point." */
  startedWithAtLeastOneHp: boolean;
  /** Game seconds when the rest starts. */
  now: number;
  /** "If you do so, the rest requires 1 additional hour per interruption to finish." */
  resumedInterruptions?: number;
}

export interface LongRestResult {
  state: RestState;
  restored: {
    hp: number;
    hitDice: number;
    slots: number;
    exhaustion: number;
    tempLost: number;
    effectsEnded: string[];
    concentrationEnded: boolean;
  };
  clockAdvanceSeconds: number;
  refusedReason?: string;
}

const NOTHING: LongRestResult['restored'] = {
  hp: 0,
  hitDice: 0,
  slots: 0,
  exhaustion: 0,
  tempLost: 0,
  effectsEnded: [],
  concentrationEnded: false,
};

/** The hours a Long Rest needs: 8, plus 1 for each interruption it was resumed after. */
export function longRestHoursNeeded(resumedInterruptions = 0): number {
  return LONG_REST_HOURS + Math.max(0, resumedInterruptions);
}

/** Why a Long Rest cannot start now, or null when it can. */
export function longRestBlocked(state: Pick<RestState, 'lastLongRestAt'>, now: number): string | null {
  if (state.lastLongRestAt === null) return null;
  const waited = now - state.lastLongRestAt;
  if (waited >= LONG_REST_GAP_HOURS * SECONDS_PER_HOUR) return null;
  const left = Math.ceil((LONG_REST_GAP_HOURS * SECONDS_PER_HOUR - waited) / 60);
  const h = Math.floor(left / 60);
  const m = left % 60;
  return `After a Long Rest, you must wait at least 16 hours before starting another one (${h} h ${m} min left).`;
}

/**
 * A Long Rest. When it finishes: all lost Hit Points and all spent Hit Point Dice come back, a reduced Hit Point
 * maximum returns to normal, Exhaustion drops by 1 level, every spell slot comes back, Temporary Hit Points are gone
 * ("last until they're depleted or you finish a Long Rest"), effects that last until a rest end, and so does
 * Concentration ("During sleep, you have the Unconscious condition", which includes Incapacitated, and "Your
 * Concentration ends if you have the Incapacitated condition").
 */
export function longRest(state: RestState, ctx: LongRestContext): LongRestResult {
  const refuse = (refusedReason: string): LongRestResult => ({
    state,
    restored: NOTHING,
    clockAdvanceSeconds: 0,
    refusedReason,
  });
  if (!ctx.startedWithAtLeastOneHp) return refuse('To start a Long Rest, you must have at least 1 Hit Point.');
  const blocked = longRestBlocked(state, ctx.now);
  if (blocked) return refuse(blocked);
  const needed = longRestHoursNeeded(ctx.resumedInterruptions);
  if (ctx.hoursResting < needed) return refuse(`This Long Rest needs at least ${needed} hours.`);

  const maxHp = state.maxHp + state.maxHpReduction;
  const ended = applyRest(state.effects, 'long');
  const seconds = ctx.hoursResting * SECONDS_PER_HOUR;
  const next: RestState = {
    ...state,
    maxHp,
    maxHpReduction: 0,
    hp: maxHp,
    temp: 0,
    hitDice: state.hitDice.map(p => ({ ...p, spent: 0 })),
    exhaustion: exhaustionAfterLongRest(state.exhaustion),
    effects: ended.effects,
    spellSlots: state.spellSlots.map(s => ({ ...s, spent: 0 })),
    resources: state.resources.map(r => ({ ...r, used: 0 })),
    concentration: null,
    lastLongRestAt: ctx.now + seconds,
  };
  return {
    state: next,
    restored: {
      hp: maxHp - state.hp,
      hitDice: state.hitDice.reduce((n, p) => n + p.spent, 0),
      slots: state.spellSlots.reduce((n, s) => n + s.spent, 0),
      exhaustion: state.exhaustion - next.exhaustion,
      tempLost: state.temp,
      effectsEnded: ended.expired.map(e => e.name),
      concentrationEnded: state.concentration !== null,
    },
    clockAdvanceSeconds: seconds,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Interruptions

/** What happened during a rest. */
export type RestActivity =
  | { kind: 'initiative' }
  /** Level 0 is a cantrip, which interrupts nothing. */
  | { kind: 'cast_spell'; level: number }
  | { kind: 'damage'; amount: number }
  /** Walking or other physical exertion, in minutes (the minutes add up). */
  | { kind: 'exertion'; minutes: number };

export interface RestInterruption {
  interrupted: boolean;
  reasons: string[];
  /**
   * A Long Rest only: "If you rested at least 1 hour before the interruption, you gain the benefits of a Short Rest."
   * An interrupted Short Rest "confers no benefits".
   */
  shortRestBenefits: boolean;
}

/**
 * Whether a rest was interrupted. Both rests: "Rolling Initiative", "Casting a spell other than a cantrip", "Taking
 * any damage". A Long Rest also: "1 hour of walking or other physical exertion". How long the rest lasted before
 * the interruption is the DM's call (`hoursBeforeInterruption`).
 */
export function isRestInterrupted(
  kind: RestKind,
  activities: readonly RestActivity[],
  hoursBeforeInterruption = 0,
): RestInterruption {
  const reasons: string[] = [];
  if (activities.some(a => a.kind === 'initiative')) reasons.push('Initiative was rolled.');
  if (activities.some(a => a.kind === 'cast_spell' && a.level > 0))
    reasons.push('A spell other than a cantrip was cast.');
  if (activities.some(a => a.kind === 'damage' && a.amount > 0)) reasons.push('Damage was taken.');
  const exertion = activities.reduce((n, a) => n + (a.kind === 'exertion' ? a.minutes : 0), 0);
  if (kind === 'long' && exertion >= 60) reasons.push('An hour of walking or other physical exertion.');
  const interrupted = reasons.length > 0;
  return {
    interrupted,
    reasons,
    shortRestBenefits: interrupted && kind === 'long' && hoursBeforeInterruption >= SHORT_REST_HOURS,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Whether a group can rest

export interface GroupRestMember {
  name: string;
  hp: number;
  /** At 0 Hit Points and making Death Saving Throws (not Stable). */
  dying?: boolean;
}

export interface GroupRestCheck {
  ok: boolean;
  /** Why the group cannot rest now. */
  reasons: string[];
  /** Members who can rest with the others but gain nothing (fewer than 1 Hit Point). */
  noBenefit: string[];
}

/**
 * Whether a party group can start a rest. A combat in progress blocks it (rolling Initiative interrupts any rest);
 * so does a dying member (app rule: the group deals with the dying first). A member at 0 Hit Points who is Stable
 * does not block the others but gains nothing ("you must have at least 1 Hit Point").
 */
export function canRest(group: { combatActive: boolean; members: readonly GroupRestMember[] }): GroupRestCheck {
  const reasons: string[] = [];
  if (group.combatActive) reasons.push('A combat is in progress.');
  for (const m of group.members) if (m.dying) reasons.push(`${m.name} is dying.`);
  const noBenefit = group.members.filter(m => m.hp < 1 && !m.dying).map(m => m.name);
  return { ok: reasons.length === 0, reasons, noBenefit };
}

// ---------------------------------------------------------------------------------------------------------------
// P2-11's simple long rest (the database's simple_long_rest mirrors it until P6-3)

export interface SimpleRestState {
  hp: CharacterSheet['hp'];
  hitDice: CharacterSheet['hitDice'];
  exhaustion: number;
  /** Spell slots spent, by level (index 0 is level 1). */
  slotsUsed: number[];
  /** The spell being concentrated on, or null. */
  concentration: string | null;
  effects: readonly Effect[];
}

/**
 * The character after P2-11's simple long rest. It keeps Temporary Hit Points, which `longRest` (following the SRD)
 * removes; P6-3 replaces it.
 */
export function simpleLongRest(s: SimpleRestState): SimpleRestState {
  return {
    hp: { ...s.hp, current: s.hp.max },
    hitDice: { ...s.hitDice, spent: 0 },
    exhaustion: exhaustionAfterLongRest(s.exhaustion),
    slotsUsed: s.slotsUsed.map(() => 0),
    concentration: null,
    effects: applyRest(s.effects, 'long').effects,
  };
}
