// P6-5: ability paths. A path is a character's road to a goal (a spell, a feature, the use of an item, or something
// the DM makes up): requirements the character must meet, steps the DM reveals and ticks off, and a reward the server
// applies when the DM completes the path. Pure: nothing here changes its inputs or applies anything.
//
// Standard mode follows the SRD: a spell is learned at the character level at which the class first has a slot of
// its level (the class table's "first slot" column, as in spellTier). Variant mode points at a DM's custom spell
// (P3-6), and skips the class and level rules.
import type { Ability } from './core';
import type { EffectMode, StatKey } from './effects';
import { spellFirstLevel, type TierClass, type TierSpell } from './spellTier';

export const PATH_GOAL_KINDS = ['spell', 'feature', 'item_use', 'custom'] as const;
export type PathGoalKind = (typeof PATH_GOAL_KINDS)[number];

export interface PathGoal {
  kind: PathGoalKind;
  /** What the goal points at: a spell's name, an item's id, a feature's name. */
  ref?: string;
  /** The goal in the player's or DM's words. */
  text?: string;
}

export type PathMode = 'standard' | 'variant';

export type PathRequirement =
  | { kind: 'level_at_least'; level: number }
  | { kind: 'knows_spell'; spell: string }
  | { kind: 'ability_min'; ability: Ability; min: number }
  /** An item the character carries, by name or SRD id. */
  | { kind: 'has_item'; item: string }
  | { kind: 'class_is'; className: string };
export type PathRequirementKind = PathRequirement['kind'];
export const PATH_REQUIREMENT_KINDS: readonly PathRequirementKind[] = [
  'level_at_least',
  'knows_spell',
  'ability_min',
  'has_item',
  'class_is',
];

export const PATH_STEP_KINDS = [
  'reach_level',
  'know_spell',
  'meet_npc',
  'obtain_item',
  'visit_place',
  'downtime_days',
  'pass_check',
  'complete_quest',
  'defeat_monster',
  'dm_approval',
] as const;
export type PathStepKind = (typeof PATH_STEP_KINDS)[number];

export const PATH_STEP_STATES = ['hidden', 'revealed', 'in_progress', 'done'] as const;
export type PathStepState = (typeof PATH_STEP_STATES)[number];

export interface PathStep {
  id: string;
  order: number;
  kind: PathStepKind;
  /** What the player sees, e.g. "Find the hermit of the Greywood". */
  title?: string;
  /** Kind-specific details, e.g. { level: 13 } for reach_level or { skill, dc } for pass_check. */
  params: Record<string, unknown>;
  state: PathStepState;
  /** Steps that must be done before this one can be. */
  dependsOn: string[];
  /** An optional step never holds up completion (app rule: steps are required unless marked optional). */
  optional?: boolean;
}

export const PATH_REWARD_KINDS = [
  'add_spell',
  'grant_feature',
  'apply_effect',
  'unlock_item',
  'cure_injury',
  'custom',
] as const;
export type PathRewardKind = (typeof PATH_REWARD_KINDS)[number];

export interface PathReward {
  kind: PathRewardKind;
  params: Record<string, unknown>;
}

export const PATH_STATUSES = ['requested', 'active', 'ready', 'completed', 'cancelled'] as const;
export type PathStatus = (typeof PATH_STATUSES)[number];

export interface Path {
  id: string;
  characterId: string;
  name: string;
  goal: PathGoal;
  mode: PathMode;
  requirements: PathRequirement[];
  steps: PathStep[];
  reward: PathReward;
  status: PathStatus;
}

/** What the requirements are checked against. */
export interface PathCharacter {
  className: string;
  level: number;
  /** Base scores, without effects. */
  abilityScores: Record<Ability, number>;
  /** Every spell the character can call on: cantrips, prepared, spellbook and spells granted by paths. */
  knownSpells: readonly string[];
  /** Names and SRD ids of the items the character carries. */
  items: readonly string[];
}

export interface PathRequirementResult {
  requirement: PathRequirement;
  met: boolean;
  /** What the character has: the level, the score, the class, or whether the spell or item is there. */
  actual: number | string | boolean;
}

/** The character's spells from the sheet's lists, without duplicates. */
export function knownSpellsOf(spells?: {
  cantrips?: readonly string[];
  prepared?: readonly string[];
  spellbook?: readonly string[];
  granted?: readonly { name: string }[];
}): string[] {
  if (!spells) return [];
  const all = [
    ...(spells.cantrips ?? []),
    ...(spells.prepared ?? []),
    ...(spells.spellbook ?? []),
    ...(spells.granted ?? []).map(g => g.name),
  ];
  return [...new Set(all)];
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Each requirement, met or not, with what the character actually has. */
export function evaluateRequirements(
  path: Pick<Path, 'requirements'>,
  character: PathCharacter,
): PathRequirementResult[] {
  return path.requirements.map((requirement): PathRequirementResult => {
    switch (requirement.kind) {
      case 'level_at_least':
        return { requirement, met: character.level >= requirement.level, actual: character.level };
      case 'knows_spell': {
        const has = character.knownSpells.some(s => same(s, requirement.spell));
        return { requirement, met: has, actual: has };
      }
      case 'ability_min': {
        const score = character.abilityScores[requirement.ability];
        return { requirement, met: score >= requirement.min, actual: score };
      }
      case 'has_item': {
        const has = character.items.some(i => same(i, requirement.item));
        return { requirement, met: has, actual: has };
      }
      case 'class_is':
        return {
          requirement,
          met: same(character.className, requirement.className),
          actual: character.className,
        };
    }
  });
}

/**
 * The character level at which a class first learns a spell under the SRD rules: the level of its first slot of the
 * spell's level, read from the class table. 1 for a cantrip on the class's list; null when the spell is not on the
 * class's list, or the class never has a slot of that level (a Warlock's 6th-level spells come from Mystic Arcanum).
 */
export function standardUnlockLevel(spell: TierSpell, className: string, classes: readonly TierClass[]): number | null {
  if (!spell.classes.some(c => same(c, className))) return null;
  const cls = classes.find(c => same(c.name, className));
  if (!cls) return null;
  return spellFirstLevel({ level: spell.level, classes: [cls.name] }, [cls]);
}

export interface StepProgress {
  done: number;
  /** Required steps only. */
  total: number;
  /** done / total, 1 when the path has no required steps. */
  fraction: number;
}

/** How far along the required steps are. */
export function stepProgress(path: Pick<Path, 'steps'>): StepProgress {
  const required = path.steps.filter(s => !s.optional);
  const done = required.filter(s => s.state === 'done').length;
  return { done, total: required.length, fraction: required.length === 0 ? 1 : done / required.length };
}

/** The steps a step waits on that are not done yet (unknown ids count as not done). */
export function stepBlockedBy(path: Pick<Path, 'steps'>, stepId: string): string[] {
  const step = path.steps.find(s => s.id === stepId);
  if (!step) return [];
  return step.dependsOn.filter(id => path.steps.find(s => s.id === id)?.state !== 'done');
}

export interface CompletionCheck {
  ok: boolean;
  /** Why not, in words for the DM. */
  reasons: string[];
}

const OPEN_PATH: readonly PathStatus[] = ['active', 'ready'];

/** Can the DM complete the path: it is open, every required step is done, and the requirements are met. */
export function canComplete(path: Path, character: PathCharacter): CompletionCheck {
  const reasons: string[] = [];
  if (!OPEN_PATH.includes(path.status)) reasons.push(`The path is ${path.status}`);
  const open = path.steps.filter(s => !s.optional && s.state !== 'done');
  if (open.length > 0) reasons.push(`${open.length} required step${open.length === 1 ? '' : 's'} not done`);
  for (const r of evaluateRequirements(path, character)) {
    if (!r.met) reasons.push(`Requirement not met: ${requirementText(r.requirement)}`);
  }
  return { ok: reasons.length === 0, reasons };
}

/** A requirement in words. */
export function requirementText(r: PathRequirement): string {
  switch (r.kind) {
    case 'level_at_least':
      return `level ${r.level} or higher`;
    case 'knows_spell':
      return `knows ${r.spell}`;
    case 'ability_min':
      return `${r.ability.toUpperCase()} ${r.min} or higher`;
    case 'has_item':
      return `carries ${r.item}`;
    case 'class_is':
      return `is a ${r.className}`;
  }
}

/** The operations completing a path performs, for the server to apply. */
export type RewardOp =
  /** Adds the spell to the sheet's granted list: always prepared, outside the prepared limit (app rule). */
  | { op: 'add_spell'; spell: string; source: 'srd' | 'custom' }
  | { op: 'feature_note'; name: string; text: string }
  /** A permanent effect. */
  | { op: 'apply_effect'; name: string; stat: StatKey; mode: EffectMode; value: number }
  /** Clears an item's requirements, so the character can use it. */
  | { op: 'unlock_item'; itemId: string }
  /** Recorded now; P6-7 (injuries) acts on it. */
  | { op: 'cure_injury'; injury: string }
  | { op: 'note'; text: string };

export interface RewardContext {
  character: PathCharacter;
  /** SRD spells by name (at least the one the reward names). */
  srdSpells: readonly (TierSpell & { name: string })[];
  classes: readonly TierClass[];
  /** The campaign's custom spells, by name (variant mode). */
  customSpells: readonly string[];
}

export type RewardOpsResult = { ok: true; ops: RewardOp[] } | { ok: false; error: string };

const STATS: readonly StatKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha', 'ac', 'speed'];
const MODES: readonly EffectMode[] = ['add', 'set', 'set_at_least'];
const text = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

/** Checks the reward and turns it into operations, without applying them. */
export function rewardOps(path: Pick<Path, 'mode' | 'reward'>, ctx: RewardContext): RewardOpsResult {
  const p = path.reward.params;
  switch (path.reward.kind) {
    case 'add_spell': {
      const name = text(p.spell);
      if (!name) return { ok: false, error: 'Name the spell to add' };
      if (ctx.character.knownSpells.some(s => same(s, name))) {
        return { ok: false, error: `The character already has ${name}` };
      }
      if (path.mode === 'variant') {
        const custom = ctx.customSpells.find(s => same(s, name));
        if (!custom) return { ok: false, error: `There is no custom spell called ${name} in this campaign` };
        return { ok: true, ops: [{ op: 'add_spell', spell: custom, source: 'custom' }] };
      }
      const spell = ctx.srdSpells.find(s => same(s.name, name));
      if (!spell) return { ok: false, error: `There is no SRD spell called ${name}` };
      const at = standardUnlockLevel(spell, ctx.character.className, ctx.classes);
      if (at === null) return { ok: false, error: `A ${ctx.character.className} cannot learn ${spell.name}` };
      if (ctx.character.level < at) {
        return {
          ok: false,
          error: `A ${ctx.character.className} learns ${spell.name} at level ${at}; this one is level ${ctx.character.level}`,
        };
      }
      return { ok: true, ops: [{ op: 'add_spell', spell: spell.name, source: 'srd' }] };
    }
    case 'grant_feature': {
      const name = text(p.name);
      if (!name) return { ok: false, error: 'Name the feature' };
      return { ok: true, ops: [{ op: 'feature_note', name, text: text(p.text) ?? '' }] };
    }
    case 'apply_effect': {
      const name = text(p.name);
      const stat = p.stat as StatKey;
      const mode = (p.mode ?? 'add') as EffectMode;
      const value = p.value;
      if (!name) return { ok: false, error: 'Name the effect' };
      if (!STATS.includes(stat)) return { ok: false, error: 'Pick the stat the effect changes' };
      if (!MODES.includes(mode)) return { ok: false, error: 'Pick how the effect changes the stat' };
      if (typeof value !== 'number' || !Number.isInteger(value) || Math.abs(value) > 100) {
        return { ok: false, error: 'The effect value is a whole number from -100 to 100' };
      }
      return { ok: true, ops: [{ op: 'apply_effect', name, stat, mode, value }] };
    }
    case 'unlock_item': {
      const itemId = text(p.itemId);
      if (!itemId) return { ok: false, error: 'Pick the item to unlock' };
      return { ok: true, ops: [{ op: 'unlock_item', itemId }] };
    }
    case 'cure_injury': {
      const injury = text(p.injury);
      if (!injury) return { ok: false, error: 'Name the injury to cure' };
      return { ok: true, ops: [{ op: 'cure_injury', injury }] };
    }
    case 'custom':
      return { ok: true, ops: [{ op: 'note', text: text(p.text) ?? '' }] };
  }
}

/** The key that keeps one pending request per goal: the kind and the ref, or the text, case and spaces aside. */
export function goalKey(goal: PathGoal): string {
  const what = (goal.ref ?? goal.text ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  return `${goal.kind}:${what}`;
}
