import { describe, expect, it } from 'vitest';
import type { DmPath } from '../../../../data/paths';
import {
  applyTemplate,
  blankStep,
  draftForServer,
  formForGoal,
  formForPath,
  formProblems,
  templateFromForm,
} from './pathDraft';

describe('the DM’s path form', () => {
  it('a spell goal starts with the spell as the reward', () => {
    const form = formForGoal({ kind: 'spell', ref: 'Moonwell Mending' });
    expect(form).toMatchObject({
      name: 'Moonwell Mending',
      mode: 'standard',
      reward: { kind: 'add_spell', params: { spell: 'Moonwell Mending' } },
    });
    expect(formForGoal({ kind: 'feature', text: 'Speak with wolves' }).reward.kind).toBe('grant_feature');
  });

  it('new steps wait on the step before by place; saved ones by id', () => {
    const form = formForGoal({ kind: 'custom', text: 'A title in the Order' });
    form.steps = [
      { ...blankStep('visit_place'), title: 'Find the hall', revealed: true },
      { ...blankStep('dm_approval'), waitsOnPrevious: true },
    ];
    expect(draftForServer(form).steps).toEqual([
      { kind: 'visit_place', title: 'Find the hall', params: {}, state: 'revealed', dependsOn: [], optional: false },
      { kind: 'dm_approval', title: '', params: {}, state: 'hidden', dependsOn: ['#0'], optional: false },
    ]);
  });

  it('editing keeps ids, the states of steps under way, and the chain', () => {
    const path = {
      id: 'p1',
      characterId: 'ch1',
      name: 'The moonwell road',
      goal: { kind: 'spell', ref: 'Moonwell Mending' },
      mode: 'variant',
      status: 'active',
      reward: { kind: 'add_spell', params: { spell: 'Moonwell Mending' } },
      rewardResult: null,
      requestId: null,
      requirements: [{ requirement: { kind: 'level_at_least', level: 5 }, met: true, actual: 5 }],
      dmNotes: 'The hag is her aunt',
      hiddenDetails: {},
      createdAt: '',
      completedAt: null,
      steps: [
        {
          id: 'a',
          order: 0,
          kind: 'visit_place',
          title: 'Find it',
          params: {},
          state: 'done',
          optional: false,
          dependsOn: [],
          result: null,
          checkRequestId: null,
          doneAt: null,
        },
        {
          id: 'b',
          order: 1,
          kind: 'dm_approval',
          title: 'The price',
          params: {},
          state: 'hidden',
          optional: false,
          dependsOn: ['a'],
          result: null,
          checkRequestId: null,
          doneAt: null,
        },
      ],
    } as DmPath;
    const form = formForPath(path);
    expect(form.requirements).toEqual([{ kind: 'level_at_least', level: 5 }]);
    expect(draftForServer(form).steps).toEqual([
      { id: 'a', kind: 'visit_place', title: 'Find it', params: {}, state: 'done', dependsOn: [], optional: false },
      {
        id: 'b',
        kind: 'dm_approval',
        title: 'The price',
        params: {},
        state: 'hidden',
        dependsOn: ['a'],
        optional: false,
      },
    ]);
    expect(templateFromForm(form).steps?.[1]).toEqual({
      kind: 'dm_approval',
      title: 'The price',
      params: {},
      state: 'hidden',
      dependsOn: ['#0'],
      optional: false,
    });
    expect(templateFromForm(form)).not.toHaveProperty('dmNotes');
  });

  it('a template fills the shape, keeping the goal and the name', () => {
    const form = formForGoal({ kind: 'spell', ref: 'Regrowth' });
    const filled = applyTemplate(form, {
      id: 't1',
      name: 'Moonwell',
      definition: {
        mode: 'variant',
        steps: [
          { kind: 'visit_place', state: 'revealed' },
          { kind: 'dm_approval', dependsOn: ['#0'] },
        ],
      },
    });
    expect(filled.name).toBe('Regrowth');
    expect(filled.mode).toBe('variant');
    expect(filled.steps.map(s => [s.kind, s.revealed, s.waitsOnPrevious])).toEqual([
      ['visit_place', true, false],
      ['dm_approval', false, true],
    ]);
  });

  it('says what is missing', () => {
    const form = formForGoal({ kind: 'spell', ref: '' });
    form.steps = [blankStep('pass_check')];
    expect(formProblems(form)).toEqual([
      'Give the path a name.',
      'Say what the path is for.',
      'Name the spell the path gives.',
      'Step 1: a check needs a skill and a DC.',
    ]);
  });
});
