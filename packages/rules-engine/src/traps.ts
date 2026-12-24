// P6-11: traps on a map. From SRD 5.2.1 ("Traps" in the Gameplay Toolbox, and Thieves' Tools in Equipment):
//
//   * A trap goes off when a creature enters an area or touches an object; after it goes off it is inert unless its
//     entry says it resets.
//   * A trap is found with a Search (Wisdom (Perception)) or Study (Intelligence (Investigation)) check against its
//     DC; a passive score that meets the DC notices it without a roll.
//   * Thieves' Tools: disarm a trap with a DC 15 check (Dexterity (Sleight of Hand)).
//   * A trap's save is "taking X damage on a failed save or half as much damage on a successful one", or the effect
//     happens only on a failed save.
//
// The templates below are the app's own starting points, not traps from any book: their names, numbers and text are
// app defaults for the DM to edit. "Near" (10 feet, for a passive check) is an app default too.
import type { Ability } from './core';
import type { Condition } from './conditions';
import { CONDITIONS } from './conditions';
import { DAMAGE_TYPES } from './customContent';
import { parseDice } from './monsters';
import type { Point } from './weather';
import { SKILL_KEYS, type SkillKey } from './sheet';

export const TRAP_SHAPES = ['cell', 'circle', 'polygon'] as const;
export type TrapShape = (typeof TRAP_SHAPES)[number];
export const TRAP_TRIGGERS = ['enter', 'touch', 'open', 'manual'] as const;
export type TrapTrigger = (typeof TRAP_TRIGGERS)[number];
export const TRAP_STATES = ['armed', 'detected', 'triggered', 'disarmed'] as const;
export type TrapState = (typeof TRAP_STATES)[number];
export type TrapDamageType = (typeof DAMAGE_TYPES)[number];

/** App default: a passive check runs when a group comes within this many feet of a trap. */
export const TRAP_NOTICE_FT = 10;

/** Where a trap is, in map image pixels. A cell is a square of side 2 × radius centred on (x, y). */
export interface TrapArea {
  shape: TrapShape;
  x: number;
  y: number;
  radius: number;
  points: readonly Point[];
}

export interface TrapDetect {
  skill: 'perception' | 'investigation';
  dc: number;
  /** A passive score can notice it (false: only an active search finds it). */
  passive: boolean;
}

export interface TrapDisarm {
  /** The check: a skill, or 'dex' for a plain Dexterity check with a tool. */
  skill: SkillKey | Ability;
  dc: number;
  /** A tool the check needs, by name ("Thieves' Tools"), or null. */
  tool: string | null;
  /** The player sees the DC and their odds (default: hidden). */
  showOdds: boolean;
}

export interface TrapDamage {
  dice: string;
  type: TrapDamageType;
}

export interface TrapEffect {
  save: { ability: Ability; dc: number; onSuccess: 'none' | 'half' } | null;
  damage: readonly TrapDamage[];
  conditions: readonly Condition[];
  text: string;
}

export interface TrapDraft extends TrapArea {
  name: string;
  detect: TrapDetect;
  trigger: TrapTrigger;
  disarm: TrapDisarm | null;
  effect: TrapEffect;
  notes: string;
}

export const TRAP_TEMPLATE_KEYS = ['pit', 'darts', 'net', 'ceiling', 'gas', 'alarm'] as const;
export type TrapTemplateKey = (typeof TRAP_TEMPLATE_KEYS)[number];

type Template = Omit<TrapDraft, 'x' | 'y' | 'points'>;

const THIEVES_TOOLS = { skill: 'sleightOfHand', dc: 15, tool: "Thieves' Tools", showOdds: false } as const;

/** App default starting points, labelled as such on the screen. Every number is the DM's to change. */
export const TRAP_TEMPLATES: Record<TrapTemplateKey, Template> = {
  pit: {
    name: 'Covered pit',
    shape: 'cell',
    radius: 35,
    detect: { skill: 'investigation', dc: 12, passive: true },
    trigger: 'enter',
    disarm: { skill: 'athletics', dc: 12, tool: null, showOdds: false },
    effect: {
      save: { ability: 'dex', dc: 12, onSuccess: 'none' },
      damage: [{ dice: '2d6', type: 'bludgeoning' }],
      conditions: ['prone'],
      text: 'A false floor gives way into a shallow pit.',
    },
    notes: 'App default starting point: edit it to fit.',
  },
  darts: {
    name: 'Dart trap',
    shape: 'cell',
    radius: 35,
    detect: { skill: 'perception', dc: 14, passive: true },
    trigger: 'enter',
    disarm: THIEVES_TOOLS,
    effect: {
      save: { ability: 'dex', dc: 13, onSuccess: 'half' },
      damage: [{ dice: '2d4', type: 'piercing' }],
      conditions: [],
      text: 'Darts fly from slits in the walls.',
    },
    notes: 'App default starting point: edit it to fit.',
  },
  net: {
    name: 'Falling net',
    shape: 'cell',
    radius: 35,
    detect: { skill: 'perception', dc: 12, passive: true },
    trigger: 'enter',
    disarm: { skill: 'sleightOfHand', dc: 12, tool: null, showOdds: false },
    effect: {
      save: { ability: 'dex', dc: 12, onSuccess: 'none' },
      damage: [],
      conditions: ['restrained'],
      text: 'A weighted net drops from above.',
    },
    notes: 'App default starting point: edit it to fit.',
  },
  ceiling: {
    name: 'Collapsing ceiling',
    shape: 'circle',
    radius: 70,
    detect: { skill: 'investigation', dc: 14, passive: true },
    trigger: 'enter',
    disarm: THIEVES_TOOLS,
    effect: {
      save: { ability: 'dex', dc: 14, onSuccess: 'half' },
      damage: [{ dice: '3d8', type: 'bludgeoning' }],
      conditions: ['prone'],
      text: 'Loose stones rain down from the ceiling.',
    },
    notes: 'App default starting point: edit it to fit.',
  },
  gas: {
    name: 'Poison gas vent',
    shape: 'circle',
    radius: 105,
    detect: { skill: 'perception', dc: 15, passive: true },
    trigger: 'enter',
    disarm: THIEVES_TOOLS,
    effect: {
      save: { ability: 'con', dc: 13, onSuccess: 'half' },
      damage: [{ dice: '2d6', type: 'poison' }],
      conditions: ['poisoned'],
      text: 'Green gas hisses from vents in the floor.',
    },
    notes: 'App default starting point: edit it to fit. Poisoned only on a failed save.',
  },
  alarm: {
    name: 'Alarm wire',
    shape: 'cell',
    radius: 35,
    detect: { skill: 'perception', dc: 11, passive: true },
    trigger: 'enter',
    disarm: { skill: 'sleightOfHand', dc: 10, tool: null, showOdds: true },
    effect: {
      save: null,
      damage: [],
      conditions: [],
      text: 'Bells ring further in: whoever is near knows someone is coming.',
    },
    notes: 'App default starting point: edit it to fit.',
  },
};

/** A template placed at a point (a polygon template starts as a square around it). */
export function trapFromTemplate(key: TrapTemplateKey, at: Point): TrapDraft {
  const t = TRAP_TEMPLATES[key];
  return {
    ...t,
    effect: { ...t.effect, damage: t.effect.damage.map(d => ({ ...d })), conditions: [...t.effect.conditions] },
    detect: { ...t.detect },
    disarm: t.disarm && { ...t.disarm },
    x: Math.round(at.x),
    y: Math.round(at.y),
    points: [],
  };
}

const ABILITIES: readonly Ability[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const isInt = (n: unknown, lo: number, hi: number) => Number.isInteger(n) && (n as number) >= lo && (n as number) <= hi;

/** What is wrong with a trap, in words, or [] when it can be saved. */
export function trapProblems(t: TrapDraft): string[] {
  const out: string[] = [];
  const name = t.name.trim();
  if (name.length < 1 || name.length > 60) out.push('Name the trap (up to 60 characters).');
  if (!TRAP_SHAPES.includes(t.shape)) out.push('Pick a shape.');
  if (!(t.x >= 0 && t.y >= 0)) out.push('Place the trap on the map.');
  if (t.shape !== 'polygon' && !(t.radius > 0 && t.radius <= 5000)) out.push('Give the trap a size.');
  if (t.shape === 'polygon' && (t.points.length < 3 || t.points.length > 40)) {
    out.push('An area needs 3 to 40 corners.');
  }
  if (!['perception', 'investigation'].includes(t.detect.skill))
    out.push('It is found with Perception or Investigation.');
  if (!isInt(t.detect.dc, 1, 30)) out.push('The DC to find it is a whole number from 1 to 30.');
  if (!TRAP_TRIGGERS.includes(t.trigger)) out.push('Pick what sets it off.');
  if (t.disarm) {
    const ok =
      (SKILL_KEYS as readonly string[]).includes(t.disarm.skill) || ABILITIES.includes(t.disarm.skill as Ability);
    if (!ok) out.push('Pick the check that disarms it.');
    if (!isInt(t.disarm.dc, 1, 30)) out.push('The DC to disarm it is a whole number from 1 to 30.');
    if (t.disarm.tool !== null && (t.disarm.tool.trim().length < 1 || t.disarm.tool.length > 60)) {
      out.push('Name the tool (up to 60 characters).');
    }
  }
  const e = t.effect;
  if (e.save) {
    if (!ABILITIES.includes(e.save.ability)) out.push('Pick the ability for the save.');
    if (!isInt(e.save.dc, 1, 30)) out.push('The save DC is a whole number from 1 to 30.');
    if (e.save.onSuccess !== 'none' && e.save.onSuccess !== 'half') out.push('Say what a successful save does.');
  }
  if (e.damage.length > 4) out.push('At most 4 kinds of damage.');
  for (const d of e.damage) {
    const dice = parseDice(d.dice);
    if (!dice || dice.count > 40 || dice.sides > 20 || dice.bonus < 0) {
      out.push(`"${d.dice}" is not damage dice like 2d6 or 1d10 + 2.`);
    }
    if (!DAMAGE_TYPES.includes(d.type)) out.push(`"${d.type}" is not a damage type.`);
  }
  for (const c of e.conditions) if (!CONDITIONS.includes(c)) out.push(`"${c}" is not a condition.`);
  if (e.text.length > 500) out.push('Keep the description to 500 characters.');
  if (t.notes.length > 1000) out.push('Keep the notes to 1,000 characters.');
  if (!e.save && e.damage.length === 0 && e.conditions.length === 0 && e.text.trim() === '') {
    out.push('Say what the trap does.');
  }
  return out;
}

function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function insidePolygon(p: Point, pts: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** How far a point is from a trap's area, in pixels: 0 inside it. The database's trap_distance_px matches this. */
export function trapDistance(area: TrapArea, p: Point): number {
  if (area.shape === 'circle') return Math.max(0, Math.hypot(p.x - area.x, p.y - area.y) - area.radius);
  if (area.shape === 'cell') {
    const dx = Math.max(0, Math.abs(p.x - area.x) - area.radius);
    const dy = Math.max(0, Math.abs(p.y - area.y) - area.radius);
    return Math.hypot(dx, dy);
  }
  const pts = area.points;
  if (pts.length < 3) return Infinity;
  if (insidePolygon(p, pts)) return 0;
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) best = Math.min(best, segmentDistance(p, pts[i], pts[(i + 1) % pts.length]));
  return best;
}

/**
 * Whether a point is near enough for a passive check: within TRAP_NOTICE_FT feet of the area, or inside it when the
 * map has no scale (app default).
 */
export function nearTrap(area: TrapArea, p: Point, ftPerPx: number | null): boolean {
  const d = trapDistance(area, p);
  return ftPerPx === null ? d === 0 : d * ftPerPx <= TRAP_NOTICE_FT;
}

/** A passive score notices the trap when the trap allows it and the score meets the DC. */
export const noticesPassively = (detect: TrapDetect, passive: number) => detect.passive && passive >= detect.dc;

export interface TrapRolledDamage {
  type: TrapDamageType;
  expression: string;
  rolls: number[];
  total: number;
}

/** Rolls the effect's damage once for everyone it reaches (app rule: an area's damage is rolled once). */
export function rollTrapDamage(effect: TrapEffect, randomInt: (sides: number) => number): TrapRolledDamage[] {
  return effect.damage.map(d => {
    const dice = parseDice(d.dice);
    if (!dice) throw new Error(`Not damage dice: "${d.dice}"`);
    const rolls = Array.from({ length: dice.count }, () => randomInt(dice.sides));
    return { type: d.type, expression: d.dice, rolls, total: rolls.reduce((n, r) => n + r, 0) + dice.bonus };
  });
}

export interface TrapHit {
  saved: boolean | null;
  damage: { type: TrapDamageType; amount: number }[];
  total: number;
  conditions: Condition[];
}

/**
 * What the trap does to one creature, given its save (null when the trap has none). A success halves the damage
 * (rounded down) or prevents it, and always prevents the conditions; with no save, everything lands.
 */
export function trapHit(effect: TrapEffect, rolled: readonly TrapRolledDamage[], saved: boolean | null): TrapHit {
  const factor = saved ? (effect.save?.onSuccess === 'half' ? 0.5 : 0) : 1;
  const damage = rolled.map(r => ({ type: r.type, amount: Math.floor(r.total * factor) }));
  return {
    saved,
    damage,
    total: damage.reduce((n, d) => n + d.amount, 0),
    conditions: saved ? [] : [...effect.conditions],
  };
}

/** The disarm check in words: "DC 15 Dexterity (Sleight of Hand) with Thieves' Tools" (without the DC for players). */
export function disarmText(
  d: Pick<TrapDisarm, 'skill' | 'tool'> & { dc?: number | null },
  labels: Record<string, string>,
) {
  const check = labels[d.skill] ?? d.skill;
  return `${d.dc ? `DC ${d.dc} ` : ''}${check}${d.tool ? ` with ${d.tool}` : ''}`;
}
