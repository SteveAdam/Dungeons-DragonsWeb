// P6-6: the words of the ability path screens, and the chain the graph draws. A node's state is always spelled out
// in words, never left to its colour.
import {
  requirementText,
  SKILLS,
  ABILITY_LABELS,
  type PathGoal,
  type PathRequirementResult,
  type PathReward,
  type PathStatus,
  type PathStepKind,
  type PathStepState,
  type RewardOp,
  type SkillKey,
  type Ability,
} from '@dnd-manager/rules-engine';
import type { PlayerPath, PlayerPathStep, PathRequestStatus, RewardResult } from '../../../data/paths';

export const STEP_KIND_NAMES: Record<PathStepKind, string> = {
  reach_level: 'Reach a level',
  know_spell: 'Know a spell',
  meet_npc: 'Meet someone',
  obtain_item: 'Obtain an item',
  visit_place: 'Visit a place',
  downtime_days: 'Downtime days',
  pass_check: 'Pass a check',
  complete_quest: 'Complete a quest',
  defeat_monster: 'Defeat a monster',
  dm_approval: 'DM approval',
};

/** P6-7: how a step of each kind gets done (the database triggers in 0048). */
export const STEP_AUTO: Record<PathStepKind, string> = {
  reach_level: 'Done by itself when the character’s new level is applied.',
  know_spell: 'Done by itself when the spell is added to the sheet.',
  meet_npc: 'Done by itself when you say a line as this NPC to the character’s group (the name must match).',
  obtain_item: 'Done by itself when an item of this name (or SRD id) becomes the character’s.',
  visit_place: 'Done by itself when the character’s group enters a region or map of this name.',
  downtime_days: 'Done by itself when a downtime activity linked to this step finishes with at least these days.',
  pass_check: 'Done by itself when the check you ask for is rolled and passed.',
  complete_quest: 'You tick this off yourself.',
  defeat_monster: 'You tick this off yourself (combat will do it later).',
  dm_approval: 'You tick this off yourself.',
};

export const STEP_STATE_NAMES: Record<PathStepState, string> = {
  hidden: 'Hidden',
  revealed: 'To do',
  in_progress: 'Under way',
  done: 'Done',
};

export const PATH_STATUS_NAMES: Record<PathStatus, string> = {
  requested: 'Draft',
  active: 'Under way',
  ready: 'Ready to complete',
  completed: 'Completed',
  cancelled: 'Ended',
};

export const REQUEST_STATUS_NAMES: Record<PathRequestStatus, string> = {
  pending: 'Waiting for the DM',
  approved: 'Approved',
  declined: 'Declined',
};

export const GOAL_KIND_NAMES: Record<PathGoal['kind'], string> = {
  spell: 'A spell',
  feature: 'A feature',
  item_use: 'The use of an item',
  custom: 'Something else',
};

export const REWARD_KIND_NAMES: Record<PathReward['kind'], string> = {
  add_spell: 'Add a spell',
  grant_feature: 'Grant a feature',
  apply_effect: 'A lasting effect',
  unlock_item: 'Unlock an item',
  cure_injury: 'Cure an injury',
  custom: 'Something else',
};

export const MODE_NAMES = { standard: 'Standard 5e', variant: 'DM variant' } as const;

const STAT_NAMES: Record<string, string> = {
  str: 'Strength',
  dex: 'Dexterity',
  con: 'Constitution',
  int: 'Intelligence',
  wis: 'Wisdom',
  cha: 'Charisma',
  ac: 'Armour class',
  speed: 'Speed',
};

/** A skill or ability key in words ("medicine" → "Medicine"). */
export function checkName(key: unknown): string {
  if (typeof key !== 'string') return 'a check';
  if (key in SKILLS) return SKILLS[key as SkillKey].label;
  if (key in ABILITY_LABELS) return ABILITY_LABELS[key as Ability].label;
  return key;
}

export const goalText = (goal: PathGoal) => goal.text?.trim() || goal.ref?.trim() || 'a goal';

/** A step's details in a few words, from its kind and params. */
export function stepDetail(step: Pick<PlayerPathStep, 'kind' | 'params'>): string {
  const p = step.params;
  const s = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
  switch (step.kind) {
    case 'reach_level':
      return p.level ? `Level ${s(p.level)}` : '';
    case 'know_spell':
      return s(p.spell);
    case 'meet_npc':
      return s(p.npc);
    case 'obtain_item':
      return s(p.item);
    case 'visit_place':
      return s(p.place);
    case 'downtime_days':
      return p.days ? `${s(p.days)} downtime days` : '';
    case 'pass_check':
      return p.skill ? `${checkName(p.skill)} check${p.dc ? `, DC ${s(p.dc)}` : ''}` : '';
    case 'complete_quest':
      return s(p.quest);
    case 'defeat_monster':
      return s(p.monster);
    case 'dm_approval':
      return '';
  }
}

/** A step's title, or its kind when it has none. */
export const stepTitle = (step: Pick<PlayerPathStep, 'kind' | 'title'>) =>
  step.title.trim() || STEP_KIND_NAMES[step.kind];

/** A requirement result in words, with what the character has. */
export function requirementLine(r: PathRequirementResult): { text: string; actual: string; met: boolean } {
  const req = r.requirement;
  const actual =
    req.kind === 'level_at_least'
      ? `You are level ${String(r.actual)}`
      : req.kind === 'ability_min'
        ? `You have ${String(r.actual)}`
        : req.kind === 'class_is'
          ? `You are a ${String(r.actual)}`
          : r.met
            ? req.kind === 'knows_spell'
              ? 'Known'
              : 'Carried'
            : req.kind === 'knows_spell'
              ? 'Not known yet'
              : 'Not carried';
  const text = requirementText(req);
  return { text: text.charAt(0).toUpperCase() + text.slice(1), actual, met: r.met };
}

/** What completing a path will do, in words (the DM's confirmation). */
export function rewardOpText(op: RewardOp): string {
  switch (op.op) {
    case 'add_spell':
      return `Adds ${op.spell} to the sheet (${op.source === 'srd' ? 'SRD spell' : 'custom spell'}), always prepared.`;
    case 'feature_note':
      return `Adds the feature ${op.name} to the sheet.`;
    case 'apply_effect':
      return `Puts a lasting effect on the character: ${op.name} (${STAT_NAMES[op.stat] ?? op.stat} ${
        op.mode === 'add'
          ? op.value < 0
            ? op.value
            : `+${op.value}`
          : op.mode === 'set'
            ? `set to ${op.value}`
            : `at least ${op.value}`
      }).`;
    case 'unlock_item':
      return 'Clears the item’s requirements, so the character can use it.';
    case 'cure_injury':
      return `Records the cure of ${op.injury} (injuries arrive with a later update).`;
    case 'note':
      return op.text ? `Records: ${op.text}` : 'Records the path as complete.';
  }
}

/** What completing the path did, in words. */
export function rewardResultText(r: RewardResult | null): string {
  if (!r) return '';
  if (r.spell) return `Learned ${r.spell}.`;
  if (r.featureName) return `Gained ${r.featureName}.`;
  if (r.effectName) return `Gained a lasting effect: ${r.effectName}.`;
  if (r.itemName) return `Can now use ${r.itemName}.`;
  if (r.injury) return `Cured: ${r.injury}.`;
  return r.text || r.note || 'Completed.';
}

export type ChainNodeKind = 'learned' | 'locked' | 'quest' | 'done' | 'goal';

export interface ChainNode {
  id: string;
  label: string;
  kind: ChainNodeKind;
  /** The node's state in words: "Learned", "Locked", "2 of 4 steps", "Goal". */
  state: string;
  /** What is drawn inside the node: a tick, a number, a lock. */
  mark: string;
}

/**
 * The chain the graph draws: learned prerequisites (spells the path needs), the quest (its steps, as one node), and
 * the goal. Only what the reader may see goes in: a player's path holds the revealed steps alone.
 */
export function chainNodes(path: Pick<PlayerPath, 'goal' | 'requirements' | 'steps' | 'status'>): ChainNode[] {
  const nodes: ChainNode[] = [];
  path.requirements.forEach((r, i) => {
    if (r.requirement.kind !== 'knows_spell') return;
    nodes.push({
      id: `req-${i}`,
      label: r.requirement.spell,
      kind: r.met ? 'learned' : 'locked',
      state: r.met ? 'Learned' : 'Locked',
      mark: r.met ? '✓' : '🔒',
    });
  });
  const required = path.steps.filter(s => !s.optional && s.state !== 'hidden');
  if (required.length > 0) {
    const done = required.filter(s => s.state === 'done').length;
    const all = done === required.length;
    nodes.push({
      id: 'quest',
      label: 'Quest',
      kind: all ? 'done' : 'quest',
      state: all ? 'Quest done' : `${done} of ${required.length} steps`,
      mark: all ? '✓' : String(done),
    });
  }
  nodes.push({
    id: 'goal',
    label: goalText(path.goal),
    kind: 'goal',
    state: path.status === 'completed' ? 'Goal reached' : 'Goal',
    mark: path.status === 'completed' ? '✓' : '',
  });
  return nodes;
}
