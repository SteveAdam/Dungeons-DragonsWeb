import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  canComplete,
  evaluateRequirements,
  goalKey,
  knownSpellsOf,
  rewardOps,
  standardUnlockLevel,
  stepBlockedBy,
  stepProgress,
  type Path,
  type PathCharacter,
  type PathStep,
  type RewardContext,
} from './paths';

// Class tables as the SRD's "first slot" column gives them (packages/srd-data checks them against the real data).
const FULL = { '1': 1, '2': 3, '3': 5, '4': 7, '5': 9, '6': 11, '7': 13, '8': 15, '9': 17 };
const classes = [
  { name: 'Cleric', firstSlotAt: FULL },
  { name: 'Wizard', firstSlotAt: FULL },
  { name: 'Paladin', firstSlotAt: { '1': 1, '2': 5, '3': 9, '4': 13, '5': 17 } },
];
const regenerate = { name: 'Regenerate', level: 7, classes: ['Bard', 'Cleric', 'Druid'] };
const bless = { name: 'Bless', level: 1, classes: ['Cleric', 'Paladin'] };

// a made-up cleric
const orla: PathCharacter = {
  className: 'Cleric',
  level: 13,
  abilityScores: { str: 10, dex: 12, con: 14, int: 10, wis: 18, cha: 11 },
  knownSpells: ['Bless', 'Guidance'],
  items: ['Silver holy symbol', 'mace'],
};

const step = (id: string, state: PathStep['state'], extra: Partial<PathStep> = {}): PathStep => ({
  id,
  order: 0,
  kind: 'dm_approval',
  params: {},
  state,
  dependsOn: [],
  ...extra,
});

const path = (over: Partial<Path> = {}): Path => ({
  id: 'p1',
  characterId: 'c1',
  name: 'The road to Regenerate',
  goal: { kind: 'spell', ref: 'Regenerate' },
  mode: 'standard',
  requirements: [],
  steps: [],
  reward: { kind: 'add_spell', params: { spell: 'Regenerate' } },
  status: 'active',
  ...over,
});

const ctx = (character: PathCharacter = orla): RewardContext => ({
  character,
  srdSpells: [regenerate, bless],
  classes,
  customSpells: ['Moonwell Mending'],
});

describe('standardUnlockLevel', () => {
  it('a Cleric reaches Regenerate at level 13', () => {
    expect(standardUnlockLevel(regenerate, 'Cleric', classes)).toBe(13);
  });
  it('null for a class not on the spell list, or with no slot of that level', () => {
    expect(standardUnlockLevel(regenerate, 'Wizard', classes)).toBeNull();
    expect(standardUnlockLevel({ level: 6, classes: ['Paladin'] }, 'Paladin', classes)).toBeNull();
  });
  it('a cantrip on the list is level 1; class names ignore case', () => {
    expect(standardUnlockLevel({ level: 0, classes: ['Cleric'] }, 'cleric', classes)).toBe(1);
  });
});

describe('evaluateRequirements', () => {
  it('reports each requirement with the actual value', () => {
    const results = evaluateRequirements(
      {
        requirements: [
          { kind: 'level_at_least', level: 13 },
          { kind: 'knows_spell', spell: 'bless' },
          { kind: 'ability_min', ability: 'wis', min: 19 },
          { kind: 'has_item', item: 'Mace' },
          { kind: 'class_is', className: 'Druid' },
        ],
      },
      orla,
    );
    expect(results.map(r => [r.met, r.actual])).toEqual([
      [true, 13],
      [true, true],
      [false, 18],
      [true, true],
      [false, 'Cleric'],
    ]);
  });
});

describe('steps and completion', () => {
  it('progress counts required steps only', () => {
    const p = path({ steps: [step('a', 'done'), step('b', 'revealed'), step('c', 'hidden', { optional: true })] });
    expect(stepProgress(p)).toEqual({ done: 1, total: 2, fraction: 0.5 });
    expect(stepProgress(path()).fraction).toBe(1);
  });

  it('a step is blocked by dependencies that are not done', () => {
    const p = path({
      steps: [step('a', 'done'), step('b', 'in_progress'), step('c', 'hidden', { dependsOn: ['a', 'b'] })],
    });
    expect(stepBlockedBy(p, 'c')).toEqual(['b']);
    expect(stepBlockedBy(p, 'a')).toEqual([]);
  });

  it('canComplete needs an open path, every required step done and the requirements met', () => {
    const ready = path({ steps: [step('a', 'done'), step('b', 'hidden', { optional: true })] });
    expect(canComplete(ready, orla)).toEqual({ ok: true, reasons: [] });
    const notYet = path({
      status: 'requested',
      steps: [step('a', 'revealed')],
      requirements: [{ kind: 'level_at_least', level: 15 }],
    });
    expect(canComplete(notYet, orla).reasons).toEqual([
      'The path is requested',
      '1 required step not done',
      'Requirement not met: level 15 or higher',
    ]);
  });
});

describe('rewardOps', () => {
  it('standard mode adds an SRD spell the class learns at this level', () => {
    expect(rewardOps(path(), ctx())).toEqual({
      ok: true,
      ops: [{ op: 'add_spell', spell: 'Regenerate', source: 'srd' }],
    });
  });

  it('standard mode refuses a spell the class cannot learn, or not yet', () => {
    const wizard = { ...orla, className: 'Wizard' };
    expect(rewardOps(path(), ctx(wizard))).toEqual({ ok: false, error: 'A Wizard cannot learn Regenerate' });
    expect(rewardOps(path(), ctx({ ...orla, level: 12 }))).toEqual({
      ok: false,
      error: 'A Cleric learns Regenerate at level 13; this one is level 12',
    });
    expect(rewardOps(path({ reward: { kind: 'add_spell', params: { spell: 'Bless' } } }), ctx())).toEqual({
      ok: false,
      error: 'The character already has Bless',
    });
  });

  it('variant mode adds a custom spell, whatever the class and level', () => {
    const p = path({ mode: 'variant', reward: { kind: 'add_spell', params: { spell: 'moonwell mending' } } });
    expect(rewardOps(p, ctx({ ...orla, className: 'Wizard', level: 1 }))).toEqual({
      ok: true,
      ops: [{ op: 'add_spell', spell: 'Moonwell Mending', source: 'custom' }],
    });
    const missing = path({ mode: 'variant' });
    expect(rewardOps(missing, ctx())).toEqual({
      ok: false,
      error: 'There is no custom spell called Regenerate in this campaign',
    });
  });

  it('checks the other rewards', () => {
    const r = (kind: Path['reward']['kind'], params: Record<string, unknown>) =>
      rewardOps(path({ reward: { kind, params } }), ctx());
    expect(r('apply_effect', { name: 'Blessed hide', stat: 'ac', value: 1 })).toEqual({
      ok: true,
      ops: [{ op: 'apply_effect', name: 'Blessed hide', stat: 'ac', mode: 'add', value: 1 }],
    });
    expect(r('apply_effect', { name: 'x', stat: 'luck', value: 1 }).ok).toBe(false);
    expect(r('apply_effect', { name: 'x', stat: 'str', value: 1.5 }).ok).toBe(false);
    expect(r('grant_feature', { name: 'Voice of the grove', text: 'Speak with plants at will' })).toEqual({
      ok: true,
      ops: [{ op: 'feature_note', name: 'Voice of the grove', text: 'Speak with plants at will' }],
    });
    expect(r('grant_feature', {}).ok).toBe(false);
    expect(r('unlock_item', { itemId: 'i1' })).toEqual({ ok: true, ops: [{ op: 'unlock_item', itemId: 'i1' }] });
    expect(r('cure_injury', { injury: 'Lost left eye' }).ok).toBe(true);
    expect(r('custom', { text: 'A title in the Order' })).toEqual({
      ok: true,
      ops: [{ op: 'note', text: 'A title in the Order' }],
    });
  });

  it('never adds a spell the character can already call on (property)', () => {
    fc.assert(
      fc.property(fc.constantFrom('Regenerate', 'Bless'), fc.integer({ min: 1, max: 20 }), (name, level) => {
        const character = { ...orla, level, knownSpells: [name] };
        const result = rewardOps(path({ reward: { kind: 'add_spell', params: { spell: name } } }), ctx(character));
        expect(result.ok).toBe(false);
      }),
    );
  });
});

describe('helpers', () => {
  it('knownSpellsOf joins the sheet lists without duplicates', () => {
    expect(
      knownSpellsOf({
        cantrips: ['Light'],
        prepared: ['Bless'],
        spellbook: ['Bless'],
        granted: [{ name: 'Regenerate' }],
      }),
    ).toEqual(['Light', 'Bless', 'Regenerate']);
    expect(knownSpellsOf()).toEqual([]);
  });
  it('goalKey ignores case and spacing', () => {
    expect(goalKey({ kind: 'spell', ref: ' Regenerate ' })).toBe('spell:regenerate');
    expect(goalKey({ kind: 'custom', text: 'Talk  to Wolves' })).toBe('custom:talk to wolves');
  });
});
