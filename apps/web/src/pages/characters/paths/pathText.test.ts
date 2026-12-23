import { describe, expect, it } from 'vitest';
import type { PlayerPath } from '../../../data/paths';
import { PATH_STEP_KINDS } from '@dnd-manager/rules-engine';
import {
  chainNodes,
  STEP_AUTO,
  STEP_KIND_NAMES,
  requirementLine,
  rewardOpText,
  rewardResultText,
  stepDetail,
  stepTitle,
} from './pathText';

// a made-up path, as get_my_paths gives it (revealed steps only)
const path = (over: Partial<PlayerPath> = {}): Pick<PlayerPath, 'goal' | 'requirements' | 'steps' | 'status'> => ({
  goal: { kind: 'spell', ref: 'Moonwell Mending' },
  status: 'active',
  requirements: [
    { requirement: { kind: 'knows_spell', spell: 'Bless' }, met: true, actual: true },
    { requirement: { kind: 'knows_spell', spell: 'Greater Mending' }, met: false, actual: false },
    { requirement: { kind: 'level_at_least', level: 13 }, met: false, actual: 5 },
  ],
  steps: [
    {
      id: 's1',
      order: 0,
      kind: 'visit_place',
      title: 'Find the moonwell',
      params: {},
      state: 'done',
      optional: false,
      dependsOn: [],
      result: null,
    },
    {
      id: 's2',
      order: 1,
      kind: 'pass_check',
      title: '',
      params: { skill: 'medicine', dc: 18 },
      state: 'revealed',
      optional: false,
      dependsOn: [],
      result: null,
    },
    {
      id: 's3',
      order: 2,
      kind: 'meet_npc',
      title: 'An aside',
      params: {},
      state: 'revealed',
      optional: true,
      dependsOn: [],
      result: null,
    },
  ],
  ...over,
});

describe('chainNodes', () => {
  it('learned and locked prerequisites, the quest with its count, and the goal, each with its state in words', () => {
    expect(chainNodes(path()).map(n => [n.label, n.kind, n.state, n.mark])).toEqual([
      ['Bless', 'learned', 'Learned', '✓'],
      ['Greater Mending', 'locked', 'Locked', '🔒'],
      ['Quest', 'quest', '1 of 2 steps', '1'],
      ['Moonwell Mending', 'goal', 'Goal', ''],
    ]);
  });

  it('a finished quest and a completed path', () => {
    const done = path({
      status: 'completed',
      requirements: [],
      steps: path().steps.map(s => ({ ...s, state: 'done' as const })),
    });
    expect(chainNodes(done).map(n => n.state)).toEqual(['Quest done', 'Goal reached']);
  });

  it('a path without steps is prerequisites and the goal', () => {
    expect(chainNodes(path({ steps: [] })).map(n => n.id)).toEqual(['req-0', 'req-1', 'goal']);
  });
});

describe('words', () => {
  it('requirements say what the character has', () => {
    expect(requirementLine(path().requirements[2])).toEqual({
      text: 'Level 13 or higher',
      actual: 'You are level 5',
      met: false,
    });
    expect(requirementLine(path().requirements[1]).actual).toBe('Not known yet');
  });

  it('steps: a title, or the kind; details from the params', () => {
    expect(stepTitle(path().steps[1])).toBe('Pass a check');
    expect(stepDetail(path().steps[1])).toBe('Medicine check, DC 18');
    expect(stepDetail({ kind: 'downtime_days', params: { days: 10 } })).toBe('10 downtime days');
  });

  it('reward operations and results', () => {
    expect(rewardOpText({ op: 'add_spell', spell: 'Moonwell Mending', source: 'custom' })).toBe(
      'Adds Moonwell Mending to the sheet (custom spell), always prepared.',
    );
    expect(rewardOpText({ op: 'apply_effect', name: 'Blessed hide', stat: 'ac', mode: 'add', value: 1 })).toBe(
      'Puts a lasting effect on the character: Blessed hide (Armour class +1).',
    );
    expect(rewardResultText({ kind: 'add_spell', note: '', spell: 'Moonwell Mending' })).toBe(
      'Learned Moonwell Mending.',
    );
    expect(rewardResultText(null)).toBe('');
  });
});

describe('P6-7: how steps get done', () => {
  it('every step kind says whether play completes it or the DM does', () => {
    for (const k of PATH_STEP_KINDS) {
      expect(STEP_KIND_NAMES[k]).toBeTruthy();
      expect(STEP_AUTO[k]).toMatch(/^(Done by itself when|You tick this off yourself)/);
    }
    expect(STEP_AUTO.defeat_monster).toBe('You tick this off yourself (combat will do it later).');
    expect(stepDetail({ kind: 'defeat_monster', params: { monster: 'The bog hag' } })).toBe('The bog hag');
  });
});
