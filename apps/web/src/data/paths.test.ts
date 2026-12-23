import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '../lib/supabase';
import { fakeQuery } from '../test/fakeQuery';
import { DataError } from './errors';
import {
  approveRequest,
  cancelPath,
  completePath,
  completeStep,
  createPath,
  declineRequest,
  deletePathTemplate,
  hideStep,
  listPathFeed,
  listPathNotices,
  listPathTemplates,
  markPathNoticesSeen,
  savePathTemplate,
  undoStep,
  listMyPaths,
  listPathAudit,
  listPathRequests,
  listPathsDm,
  requestPath,
  requestStepCheck,
  revealStep,
  subscribeToPaths,
  updatePath,
} from './paths';

vi.mock('../lib/supabase', () => ({
  supabase: { from: vi.fn(), rpc: vi.fn(), channel: vi.fn(), removeChannel: vi.fn() },
}));

const rpc = vi.mocked(supabase.rpc);
const ok = (data: unknown) => rpc.mockResolvedValueOnce({ data, error: null } as never);
const fail = (code: string, message: string) =>
  rpc.mockResolvedValueOnce({ data: null, error: { code, message } } as never);

// a made-up request
const REQUEST = {
  id: 'r1',
  campaign_id: 'c1',
  character_id: 'ch1',
  goal: { kind: 'spell', ref: 'Moonwell Mending' },
  reason: 'Orla dreams of the moonwell',
  status: 'pending',
  decision_note: '',
  decided_at: null,
  path_id: null,
  created_at: '2026-12-23T09:00:00Z',
};

beforeEach(() => vi.clearAllMocks());

describe('reading paths', () => {
  it('a player’s paths come from get_my_paths', async () => {
    ok([{ id: 'p1', name: 'The moonwell road', steps: [{ id: 's1', title: 'Find the moonwell', state: 'revealed' }] }]);
    const [p] = await listMyPaths('ch1');
    expect(rpc).toHaveBeenCalledWith('get_my_paths', { p_character: 'ch1' });
    expect(p.steps.map(s => s.title)).toEqual(['Find the moonwell']);
    ok(null);
    expect(await listMyPaths('ch1')).toEqual([]);
  });

  it('the DM’s view, for the campaign or one character', async () => {
    ok([{ id: 'p1', dmNotes: 'The hag is Orla’s aunt' }]);
    expect((await listPathsDm('c1'))[0].dmNotes).toBe('The hag is Orla’s aunt');
    expect(rpc).toHaveBeenLastCalledWith('get_paths_dm', { p_campaign: 'c1' });
    ok([]);
    await listPathsDm('c1', 'ch1');
    expect(rpc).toHaveBeenLastCalledWith('get_paths_dm', { p_campaign: 'c1', p_character: 'ch1' });
  });

  it('requests and the log are read from their tables', async () => {
    const q = fakeQuery({ data: [REQUEST], error: null });
    vi.mocked(supabase.from).mockReturnValueOnce(q as never);
    const [r] = await listPathRequests('c1');
    expect(supabase.from).toHaveBeenCalledWith('path_requests');
    expect(q.eq).toHaveBeenCalledWith('campaign_id', 'c1');
    expect(r).toMatchObject({ characterId: 'ch1', goal: { kind: 'spell' }, status: 'pending', pathId: null });

    const a = fakeQuery({
      data: [
        {
          id: 3,
          path_id: 'p1',
          request_id: null,
          character_id: 'ch1',
          actor: 'u1',
          action: 'completed',
          details: null,
          at: 'x',
        },
      ],
      error: null,
    });
    vi.mocked(supabase.from).mockReturnValueOnce(a as never);
    const [entry] = await listPathAudit('c1', 'p1');
    expect(a.eq).toHaveBeenCalledWith('path_id', 'p1');
    expect(entry).toMatchObject({ action: 'completed', pathId: 'p1', details: {} });
  });
});

describe('changing paths', () => {
  it('a player asks for a path', async () => {
    ok(REQUEST);
    const r = await requestPath('ch1', { kind: 'spell', ref: 'Moonwell Mending' }, 'Orla dreams of the moonwell');
    expect(rpc).toHaveBeenCalledWith('request_path', {
      p_character: 'ch1',
      p_goal: { kind: 'spell', ref: 'Moonwell Mending' },
      p_reason: 'Orla dreams of the moonwell',
    });
    expect(r.id).toBe('r1');
  });

  it('keeps the server’s words: a second request, or a player approving', async () => {
    fail('23505', 'That path has already been asked for: wait for the DM');
    await expect(requestPath('ch1', { kind: 'spell', ref: 'x' })).rejects.toMatchObject({
      kind: 'validation',
      message: 'That path has already been asked for: wait for the DM',
    });
    fail('42501', 'Only the DM can do that');
    const err = await approveRequest('r1').catch(e => e);
    expect(err).toBeInstanceOf(DataError);
    expect(err.kind).toBe('forbidden');
  });

  it('the DM approves, declines, writes and changes paths', async () => {
    ok({ id: 'p1' });
    const steps = [{ kind: 'visit_place' as const, title: 'Find the moonwell', state: 'revealed' as const }];
    expect(await approveRequest('r1', { mode: 'variant', steps }, true)).toBe('p1');
    expect(rpc).toHaveBeenLastCalledWith('approve_request', {
      p_request: 'r1',
      p_path: { mode: 'variant', steps },
      p_draft: true,
    });
    ok(REQUEST);
    await declineRequest('r1', 'Not in this campaign');
    expect(rpc).toHaveBeenLastCalledWith('decline_request', { p_request: 'r1', p_note: 'Not in this campaign' });
    ok({ id: 'p2' });
    expect(await createPath('ch1', { kind: 'feature', text: 'Speak with wolves' })).toBe('p2');
    expect(rpc).toHaveBeenLastCalledWith('create_path', {
      p_character: 'ch1',
      p_goal: { kind: 'feature', text: 'Speak with wolves' },
      p_path: {},
      p_draft: false,
    });
    ok({ id: 'p2' });
    await updatePath('p2', { open: true, dmNotes: 'Wolves owe her' });
    expect(rpc).toHaveBeenLastCalledWith('update_path', {
      p_path: 'p2',
      p_changes: { open: true, dmNotes: 'Wolves owe her' },
    });
  });

  it('steps, completion and cancelling', async () => {
    ok({});
    await revealStep('s1');
    expect(rpc).toHaveBeenLastCalledWith('reveal_step', { p_step: 's1' });
    ok('req1');
    expect(await requestStepCheck('s2')).toBe('req1');
    ok({});
    await completeStep('s2', 'Passed', true);
    expect(rpc).toHaveBeenLastCalledWith('complete_step', { p_step: 's2', p_note: 'Passed', p_override: true });
    ok({ id: 'p1', reward_result: { kind: 'add_spell', note: '', spell: 'Moonwell Mending', source: 'custom' } });
    expect(await completePath('p1', 'The well answers')).toMatchObject({ spell: 'Moonwell Mending', source: 'custom' });
    fail('22023', 'Some required steps are not done');
    await expect(completePath('p1')).rejects.toMatchObject({ message: 'Some required steps are not done' });
    ok({});
    await cancelPath('p1', 'Abandoned');
    expect(rpc).toHaveBeenLastCalledWith('cancel_path', { p_path: 'p1', p_note: 'Abandoned' });
  });
});

describe('P6-6 additions', () => {
  it('hides and undoes steps', async () => {
    ok({});
    await hideStep('s1');
    expect(rpc).toHaveBeenLastCalledWith('hide_step', { p_step: 's1' });
    ok({});
    await undoStep('s1');
    expect(rpc).toHaveBeenLastCalledWith('undo_step', { p_step: 's1' });
  });

  it('templates: list, save, delete', async () => {
    const q = fakeQuery({ data: [{ id: 't1', name: 'Moonwell', definition: null }], error: null });
    vi.mocked(supabase.from).mockReturnValueOnce(q as never);
    expect(await listPathTemplates('c1')).toEqual([{ id: 't1', name: 'Moonwell', definition: {} }]);
    expect(supabase.from).toHaveBeenCalledWith('path_templates');
    ok({});
    await savePathTemplate('c1', 'Moonwell', { mode: 'variant' });
    expect(rpc).toHaveBeenLastCalledWith('save_path_template', {
      p_campaign: 'c1',
      p_name: 'Moonwell',
      p_definition: { mode: 'variant' },
    });
    ok(null);
    await deletePathTemplate('t1');
    expect(rpc).toHaveBeenLastCalledWith('delete_path_template', { p_template: 't1' });
  });

  it('notices: list and mark seen', async () => {
    const q = fakeQuery({
      data: [
        {
          id: 'n1',
          character_id: 'ch1',
          path_id: 'p1',
          kind: 'step_revealed',
          message: 'A new step on The moonwell road: Pay the price.',
          created_at: 'x',
          seen_at: null,
        },
      ],
      error: null,
    });
    vi.mocked(supabase.from).mockReturnValueOnce(q as never);
    const [n] = await listPathNotices('ch1');
    expect(q.eq).toHaveBeenCalledWith('character_id', 'ch1');
    expect(n).toMatchObject({ kind: 'step_revealed', seen: false, pathId: 'p1' });
    ok(1);
    await markPathNoticesSeen('ch1');
    expect(rpc).toHaveBeenLastCalledWith('mark_path_notices_seen', { p_character: 'ch1' });
  });
});

describe('P6-7: the automatic progress feed', () => {
  it('reads the automatic completions from the path log, newest first', async () => {
    const q = fakeQuery({
      data: [
        {
          id: 7,
          character_id: 'ch1',
          path_id: 'p1',
          details: {
            auto: true,
            title: 'Reach the wood',
            pathName: 'The moonwell road',
            characterName: 'Ada',
            event: { id: 3, kind: 'visit_place', text: 'Entered the Mourning Wood', at: 'x' },
          },
          at: '2026-12-23T10:00:00Z',
        },
      ],
      error: null,
    });
    vi.mocked(supabase.from).mockReturnValueOnce(q as never);
    expect(await listPathFeed('c1')).toEqual([
      {
        id: 7,
        characterId: 'ch1',
        characterName: 'Ada',
        pathId: 'p1',
        pathName: 'The moonwell road',
        stepTitle: 'Reach the wood',
        eventText: 'Entered the Mourning Wood',
        at: '2026-12-23T10:00:00Z',
      },
    ]);
    expect(supabase.from).toHaveBeenCalledWith('path_audit');
    expect(q.eq).toHaveBeenCalledWith('campaign_id', 'c1');
    expect(q.eq).toHaveBeenCalledWith('action', 'step_completed');
    expect(q.filter).toHaveBeenCalledWith('details->>auto', 'eq', 'true');
  });
});

describe('live updates', () => {
  it('listens on paths:<campaign> to the three tables', () => {
    const channel = { on: vi.fn(), subscribe: vi.fn() };
    channel.on.mockReturnValue(channel);
    channel.subscribe.mockReturnValue(channel);
    vi.mocked(supabase.channel).mockReturnValue(channel as never);
    const onChange = vi.fn();
    const stop = subscribeToPaths('c1', onChange);
    expect(supabase.channel).toHaveBeenCalledWith('paths:c1', { config: { private: true } });
    expect(channel.on.mock.calls.map(c => (c[1] as { table: string }).table)).toEqual([
      'path_requests',
      'paths',
      'path_steps',
      'path_notices',
    ]);
    (channel.on.mock.calls[0][2] as () => void)();
    expect(onChange).toHaveBeenCalledTimes(1);
    const onNotice = vi.fn();
    subscribeToPaths('c1', onChange, onNotice);
    (channel.on.mock.calls[7][2] as (p: unknown) => void)({ new: { character_id: 'ch1', message: 'Path complete.' } });
    expect(onNotice).toHaveBeenCalledWith({ characterId: 'ch1', message: 'Path complete.' });
    stop();
    expect(supabase.removeChannel).toHaveBeenCalledWith(channel);
  });
});
