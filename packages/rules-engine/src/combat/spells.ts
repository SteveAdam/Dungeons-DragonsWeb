// P5-9: spells in combat. Areas of effect on the grid, the casting rules of a turn, and what a spell does to each
// target. Builds on spellcasting.ts (P2-5: slots, upcast dice, cantrip upgrades, save DC) and attack.ts (P5-3).
//
// From SRD 5.2.1:
// - "Spells": Casting Time ("Most spells require the Magic action to cast, but some spells require a Bonus Action, a
//   Reaction, or 1 minute or more") and "One Spell with a Spell Slot per Turn" ("On a turn, you can expend only one
//   spell slot to cast a spell").
// - The Rules Glossary's areas of effect:
//   - Sphere: extends from a point of origin outward in all directions; its size is the radius; the point of origin
//     is included.
//   - Cube: the point of origin is anywhere on a face; its size is the length of each side; the point of origin is
//     not included.
//   - Cone: extends from a point of origin in a chosen direction; its width at any point equals that point's distance
//     from the origin; its size is its length; the point of origin is not included.
//   - Line: extends from a point of origin in a straight path along its length, as wide as its width; the point of
//     origin is not included.
//   - Cylinder: the point of origin is the centre of its circular top or bottom; its size is the radius (and a
//     height); the point of origin is included.
//   - Emanation: extends from a creature in all directions; the creature is not included.
// The SRD gives no rule for which grid squares an area covers. Here a square is in the area when its centre is
// (see docs/p5-9-spells.md), and a creature is in it when any square of its space is.
//
// This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast
// LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons
// Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
import type { Ability } from '../core';
import type { Condition } from '../conditions';
import { CONDITIONS } from '../conditions';
import { addDice, cantripDamageDice } from '../spellcasting';
import type { AttackProfile } from './attack';
import { footprint } from './grid';
import type { DamageType } from './health';
import { DAMAGE_TYPES } from '../customContent';
import { takeAction, takeBonusAction, takeReaction } from './economy';
import type { CreatureSize, Square, TurnResources } from './types';

// THE SPELL --------------------------------------------------------------------------------------------------------

/** What combat needs from a spell record (packages/srd-data, spellSchema). */
export interface CombatSpell {
  id: string;
  name: string;
  level: number;
  castingTime: string;
  range: string;
  components: { v: boolean; s: boolean; m: boolean; materialText?: string };
  duration: string;
  concentration: boolean;
  text: string;
  mechanics?: {
    attack?: boolean;
    save?: { ability: Ability; onSuccess: 'none' | 'half' | 'other' };
    damage?: { dice: string; type: string; perSlotLevel?: string };
    healing?: { dice: string; addAbilityModifier: boolean; perSlotLevel?: string };
    cantripScaling?: boolean;
  };
}

/** Whether the screen and the function can run the spell, or it is only logged for the DM to resolve. */
export const hasMechanics = (spell: CombatSpell) =>
  !!(spell.mechanics?.attack || spell.mechanics?.save || spell.mechanics?.damage || spell.mechanics?.healing);

// AREAS OF EFFECT --------------------------------------------------------------------------------------------------

export type AreaShape = 'sphere' | 'cube' | 'cone' | 'line' | 'cylinder' | 'emanation';

export interface AreaTemplate {
  shape: AreaShape;
  /** Radius of a Sphere, Cylinder or Emanation; side of a Cube; length of a Cone or Line. In feet. */
  sizeFt: number;
  /** A Line's width in feet. */
  widthFt?: number;
  /** A Cylinder's height in feet (the grid is flat, so it is only shown). */
  heightFt?: number;
}

const SHAPE_WORDS: Record<string, AreaShape> = {
  Sphere: 'sphere',
  Cube: 'cube',
  Cone: 'cone',
  Line: 'line',
  Cylinder: 'cylinder',
  Emanation: 'emanation',
};

/**
 * The area a spell's text describes: "a 20-foot-radius Sphere", "a 15-foot Cone", "a 100-foot-long, 5-foot-wide
 * Line", "a Line 60 feet long and 10 feet wide", "a 10-foot-radius, 40-foot-high Cylinder", "a Cylinder that is 10
 * feet tall with a 60-foot radius", "a 10-foot Emanation". Null when the text names none.
 */
export function spellArea(text: string): AreaTemplate | null {
  for (const sentence of text.split(/(?<=\.)\s+/)) {
    const m = /\b(Sphere|Cube|Cone|Line|Cylinder|Emanation)\b/.exec(sentence);
    if (!m) continue;
    const shape = SHAPE_WORDS[m[1]];
    const num = (re: RegExp) => {
      const x = re.exec(sentence);
      return x ? Number(x[1]) : undefined;
    };
    const radius = num(/(\d+)-foot[- ]radius/);
    const long = num(/(\d+)-foot-long/) ?? num(/(\d+) feet long/);
    const wide = num(/(\d+)-foot-wide/) ?? num(/(\d+) feet wide/);
    const high = num(/(\d+)-foot-(?:high|tall)/) ?? num(/(\d+) feet (?:high|tall)/);
    const before = new RegExp(`(\\d+)-foot ${m[1]}\\b`).exec(sentence);
    let area: AreaTemplate | null = null;
    switch (shape) {
      case 'line':
        if (long) area = { shape, sizeFt: long, widthFt: wide ?? 5 };
        break;
      case 'cylinder':
        if (radius) area = { shape, sizeFt: radius, ...(high ? { heightFt: high } : {}) };
        break;
      case 'sphere':
        if (radius ?? before) area = { shape, sizeFt: radius ?? Number(before![1]) };
        break;
      default:
        if (before) area = { shape, sizeFt: Number(before[1]) };
    }
    if (area) return area;
  }
  return null;
}

/** A point on the grid in squares: (0, 0) is the top left corner of square (0, 0), whose centre is (0.5, 0.5). */
export interface GridPoint {
  x: number;
  y: number;
}

/** Shapes whose point of origin is a point the caster chooses (the others start from the caster's space). */
export const POINT_SHAPES: readonly AreaShape[] = ['sphere', 'cylinder'];

const EPS = 1e-9;

/**
 * The squares an area covers, as "x,y" keys: those whose centre lies inside it. The origin is in squares (see
 * GridPoint); the direction is in degrees, 0 pointing right (east) and 90 down (south), and matters for a Cone, a
 * Line and a Cube. An Emanation needs the space of the creature it comes from, which it leaves out.
 */
export function cellsInTemplate(
  template: AreaTemplate,
  origin: GridPoint,
  directionDeg: number,
  grid: { squareFt: number },
  options: { board?: { cols: number; rows: number }; from?: { position: Square; size: CreatureSize } } = {},
): Set<string> {
  const sq = template.sizeFt / grid.squareFt;
  const rad = (directionDeg * Math.PI) / 180;
  const dir = { x: Math.cos(rad), y: Math.sin(rad) };
  const out = new Set<string>();
  // the squares worth looking at: a box around the origin as far as the area reaches
  const reach = Math.ceil(Math.max(sq, (template.widthFt ?? 0) / grid.squareFt) * 1.5) + 2;
  let own: Set<string> | null = null;
  let box = { x0: origin.x - reach, y0: origin.y - reach, x1: origin.x + reach, y1: origin.y + reach };
  if (template.shape === 'emanation') {
    if (!options.from) throw new RangeError('An Emanation needs the creature it comes from');
    const cells = footprint(options.from.position, options.from.size);
    own = new Set(cells.map(c => `${c.x},${c.y}`));
    const xs = cells.map(c => c.x);
    const ys = cells.map(c => c.y);
    box = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs) + 1, y1: Math.max(...ys) + 1 };
  }
  const cx0 = Math.floor(box.x0 - (template.shape === 'emanation' ? sq + 1 : 0));
  const cy0 = Math.floor(box.y0 - (template.shape === 'emanation' ? sq + 1 : 0));
  const cx1 = Math.ceil(box.x1 + (template.shape === 'emanation' ? sq + 1 : 0));
  const cy1 = Math.ceil(box.y1 + (template.shape === 'emanation' ? sq + 1 : 0));
  for (let x = cx0; x <= cx1; x++) {
    for (let y = cy0; y <= cy1; y++) {
      if (options.board && (x < 0 || y < 0 || x >= options.board.cols || y >= options.board.rows)) continue;
      const c = { x: x + 0.5, y: y + 0.5 };
      const v = { x: c.x - origin.x, y: c.y - origin.y };
      const along = v.x * dir.x + v.y * dir.y;
      const across = Math.abs(v.x * dir.y - v.y * dir.x);
      let inside = false;
      switch (template.shape) {
        case 'sphere':
        case 'cylinder':
          inside = Math.hypot(v.x, v.y) <= sq + EPS;
          break;
        case 'cone':
          // as wide as it is far from the origin: half of that on each side
          inside = along > EPS && along <= sq + EPS && across <= along / 2 + EPS;
          break;
        case 'line':
          inside =
            along > EPS && along <= sq + EPS && across <= (template.widthFt ?? grid.squareFt) / grid.squareFt / 2 + EPS;
          break;
        case 'cube':
          inside = along > EPS && along <= sq + EPS && across <= sq / 2 + EPS;
          break;
        case 'emanation': {
          // the distance from the creature's space to the square's centre
          const dx = Math.max(box.x0 - c.x, 0, c.x - box.x1);
          const dy = Math.max(box.y0 - c.y, 0, c.y - box.y1);
          inside = !own!.has(`${x},${y}`) && Math.hypot(dx, dy) <= sq + EPS;
          break;
        }
      }
      if (inside) out.add(`${x},${y}`);
    }
  }
  return out;
}

/** The creatures an area touches: any square of their space is in it. */
export function creaturesInArea<T extends { id: string; position: Square | null; size: CreatureSize }>(
  cells: ReadonlySet<string>,
  creatures: readonly T[],
): T[] {
  return creatures.filter(c => c.position && footprint(c.position, c.size).some(s => cells.has(`${s.x},${s.y}`)));
}

/** Snaps a point to the nearest grid intersection (where the corners of squares meet). */
export const snapToIntersection = (p: GridPoint): GridPoint => ({ x: Math.round(p.x), y: Math.round(p.y) });

// RANGE ------------------------------------------------------------------------------------------------------------

export type SpellRange =
  | { kind: 'self' }
  | { kind: 'touch' }
  | { kind: 'feet'; feet: number }
  /** Miles, Sight, Unlimited, Special: farther than any battle map. */
  | { kind: 'other' };

export function spellRange(range: string): SpellRange {
  const r = range.trim();
  if (/^self/i.test(r)) return { kind: 'self' };
  if (/^touch/i.test(r)) return { kind: 'touch' };
  const feet = /^(\d+)\s*feet$/i.exec(r);
  return feet ? { kind: 'feet', feet: Number(feet[1]) } : { kind: 'other' };
}

/** How far from the caster a target (or a point of origin) may be, in feet; Infinity when the map cannot limit it. */
export function rangeLimitFt(range: SpellRange, reachFt = 5): number {
  switch (range.kind) {
    case 'self':
      return 0;
    case 'touch':
      return reachFt;
    case 'feet':
      return range.feet;
    default:
      return Infinity;
  }
}

// CASTING ----------------------------------------------------------------------------------------------------------

export type CastingKind = 'action' | 'bonus' | 'reaction' | 'long';

/** "Action", "Action or Ritual", "Bonus Action, which you take…", "Reaction, which you take…", "1 minute"… */
export function castingKind(castingTime: string): CastingKind {
  const t = castingTime.trim();
  if (/^Action\b/.test(t)) return 'action';
  if (/^Bonus Action\b/.test(t)) return 'bonus';
  if (/^Reaction\b/.test(t)) return 'reaction';
  return 'long';
}

export interface CastingCheck {
  ok: boolean;
  error: string | null;
  resources: TurnResources;
}

/**
 * Spends what casting the spell takes from the turn: the Magic action, a Bonus Action or the Reaction. A spell that
 * takes a minute or more cannot be cast in a round. "On a turn, you can expend only one spell slot to cast a spell":
 * slotSpentThisTurn says whether one already was.
 */
export function castingCost(
  resources: TurnResources,
  args: { castingTime: string; usesSlot: boolean; slotSpentThisTurn: boolean },
): CastingCheck {
  const no = (error: string): CastingCheck => ({ ok: false, error, resources });
  const kind = castingKind(args.castingTime);
  if (kind === 'long') return no('That spell takes longer than an action to cast. The DM can run it outside the turn.');
  if (args.usesSlot && args.slotSpentThisTurn) {
    return no('On a turn, you can expend only one spell slot to cast a spell.');
  }
  const spent =
    kind === 'action'
      ? takeAction(resources, { name: 'feature', label: 'Magic' })
      : kind === 'bonus'
        ? takeBonusAction(resources)
        : takeReaction(resources);
  return spent.ok ? { ok: true, error: null, resources: spent.resources } : no(spent.error!);
}

/** The components as the log shows them ("V, S, M (a pinch of soot)"). Whether the caster can speak is the DM's call. */
export function componentsText(c: CombatSpell['components']): string {
  const parts = [c.v && 'V', c.s && 'S', c.m && (c.materialText ? `M (${c.materialText})` : 'M')].filter(Boolean);
  return parts.join(', ');
}

// WHAT IT DOES -----------------------------------------------------------------------------------------------------

/** The damage and healing dice at the level cast: higher slots add dice, cantrips grow with the character's level. */
export function spellDice(
  spell: CombatSpell,
  slotLevel: number | null,
  characterLevel: number,
): { damage: string | null; healing: string | null } {
  const above = slotLevel !== null && spell.level > 0 ? Math.max(0, slotLevel - spell.level) : 0;
  const m = spell.mechanics;
  let damage: string | null = null;
  if (m?.damage) {
    damage = m.damage.perSlotLevel ? addDice(m.damage.dice, m.damage.perSlotLevel, above) : m.damage.dice;
    if (spell.level === 0 && m.cantripScaling && /^\d+d\d+$/.test(m.damage.dice)) {
      damage = cantripDamageDice(m.damage.dice, Math.min(20, Math.max(1, characterLevel)));
    }
  }
  const healing = m?.healing
    ? m.healing.perSlotLevel
      ? addDice(m.healing.dice, m.healing.perSlotLevel, above)
      : m.healing.dice
    : null;
  return { damage, healing };
}

const isDamageType = (t: string): t is DamageType => (DAMAGE_TYPES as readonly string[]).includes(t);

/** An attack spell as an attack profile: the spell attack bonus, the spell's dice and no modifier to the damage. */
export function spellAttackProfile(
  spell: CombatSpell,
  args: { attackBonus: number; abilityModifier: number; damageDice: string | null },
): AttackProfile {
  const melee = /\bmelee spell attack\b/i.test(spell.text);
  const range = spellRange(spell.range);
  const limit = range.kind === 'feet' ? range.feet : 5;
  const type = spell.mechanics?.damage?.type ?? 'force';
  return {
    name: spell.name,
    kind: melee ? 'melee' : 'ranged',
    attackBonus: args.attackBonus,
    abilityModifier: args.abilityModifier,
    damage: args.damageDice
      ? args.damageDice.split(' + ').map(dice => ({ dice, type: isDamageType(type) ? type : 'force', modifier: 0 }))
      : [],
    reachFt: melee ? Math.max(5, range.kind === 'feet' ? range.feet : 5) : 5,
    // a spell has one range: no long range
    range: melee ? null : { normal: limit, long: limit },
    mastery: null,
  };
}

/** The condition a failed save gives, when the text says so plainly, and how it ends. */
export interface SpellCondition {
  condition: Condition;
  /** "At the end of each of its turns, the target repeats the save": a success ends it. */
  repeatSave: boolean;
  /** Rounds from the spell's duration ("Concentration, up to 1 minute" is 10); null when nothing times it. */
  rounds: number | null;
  /** "…until the end of your next turn": it ends when the caster's next turn ends. */
  untilCasterNextTurnEnd: boolean;
}

/** "1 minute" is 10 rounds, "1 hour" 600; Instantaneous and the rest are null. */
export function durationRounds(duration: string): number | null {
  const m = /(\d+)\s*(round|minute|hour)s?/i.exec(duration);
  if (!m) return null;
  const n = Number(m[1]);
  return m[2].toLowerCase() === 'round' ? n : m[2].toLowerCase() === 'minute' ? n * 10 : n * 600;
}

const CONDITION_WORD = new RegExp(`\\b(${CONDITIONS.map(c => c[0].toUpperCase() + c.slice(1)).join('|')}) condition`);

/**
 * The condition of a save spell: the first sentence that talks of a failed save (or of succeeding on the save "or"
 * having the condition) and names "the <Condition> condition". Spells that say it otherwise are left to the DM.
 */
export function spellCondition(spell: CombatSpell): SpellCondition | null {
  if (!spell.mechanics?.save) return null;
  for (const sentence of spell.text.split(/(?<=\.)\s+/)) {
    // "On a failed save, … has the X condition", or "must succeed on a … saving throw or have the X condition"
    if (!/fail/i.test(sentence) && !/succeed on [^.]*saving throw or (?:have|has) the/i.test(sentence)) continue;
    const m = CONDITION_WORD.exec(sentence);
    if (!m) continue;
    return {
      condition: m[1].toLowerCase() as Condition,
      repeatSave: /end of each of its turns[^.]*repeats the save/i.test(spell.text),
      rounds: durationRounds(spell.duration),
      untilCasterNextTurnEnd: /until the end of your next turn/i.test(sentence),
    };
  }
  return null;
}

export interface SpellTargetSave {
  id: string;
  /** The save's total, or null when the target is out of the spell's reach (Total Cover). */
  total: number | null;
  /** A condition makes the save fail whatever the roll (Paralyzed and Dexterity, say). */
  autoFail?: boolean;
}

export interface SpellOutcome {
  id: string;
  /** Null for a spell with no save. */
  saved: boolean | null;
  damage: number;
  healing: number;
  condition: Condition | null;
  /** Behind Total Cover: the spell cannot reach it. */
  unreached: boolean;
}

/**
 * What a save or healing spell does to each target, from the rolls: damage is rolled once for all targets; each
 * target saves against the caster's DC. A failure takes it all (and the condition); a success takes half when the
 * spell says so ("half as much damage on a successful one"), otherwise none. Healing adds the spellcasting ability
 * modifier when the spell says so. Damage before resistances: the function applies those per target.
 */
export function resolveSpell(input: {
  spell: CombatSpell;
  saveDc: number;
  abilityModifier: number;
  targets: readonly SpellTargetSave[];
  rolled: { damage?: number; healing?: number };
}): SpellOutcome[] {
  const m = input.spell.mechanics;
  const condition = spellCondition(input.spell)?.condition ?? null;
  const healing = m?.healing
    ? Math.max(0, (input.rolled.healing ?? 0) + (m.healing.addAbilityModifier ? input.abilityModifier : 0))
    : 0;
  return input.targets.map(t => {
    if (m?.save && t.total === null) {
      return { id: t.id, saved: null, damage: 0, healing: 0, condition: null, unreached: true };
    }
    const saved = m?.save ? !t.autoFail && (t.total ?? 0) >= input.saveDc : null;
    const full = Math.max(0, input.rolled.damage ?? 0);
    const damage = !m?.damage ? 0 : saved ? (m.save?.onSuccess === 'half' ? Math.floor(full / 2) : 0) : full;
    return {
      id: t.id,
      saved,
      damage,
      healing,
      condition: saved === false ? condition : null,
      unreached: false,
    };
  });
}
