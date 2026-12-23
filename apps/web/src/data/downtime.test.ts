import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '../lib/supabase';
import { fakeQuery } from '../test/fakeQuery';
import {
  approveActivity,
  cancelActivity,
  clockWarnings,
  closePeriod,
  completeActivity,
  daysSpent,
  editActivity,
  linkActivityStep,
  listActivities,
  listPeriods,
  openPeriod,
  proposeActivity,
  requestActivityCheck,
  spendDays,
  subscribeToDowntime,
  toActivity,
} from './downtime';
import { DataError } from './errors';

vi.mock('../lib/supabase', () => ({
  supabase: { from: vi.fn(), rpc: vi.fn(), channel: vi.fn(), removeChannel: vi.fn() },
}));

const rpc = vi.mocked(supabase.rpc);
const ok = (data: unknown) => rpc.mockResolvedValueOnce({ data, error: null } as never);
const fail = (code: string, message: string) =>
  rpc.mockResolvedValueOnce({ data: null, error: { code, message } } as never);

const PERIOD = {
  id: 'p1',
  campaign_id: 'c1',
  name: 'Winter',
  days: 10,
  opened_at_seconds: '86400',
  clock_moved: true,
  status: 'open',
  created_at: '2026-12-23T09:00:00Z',
  closed_at: null,
};
const ACTIVITY = {
  id: 'a1',
  campaign_id: 'c1',
  period_id: 'p1',
  character_id: 'ch1',
  kind: 'training',
  title: 'Learn the lute',
  description: '',
  days_required: 7,
  days_done: 3,
  cost: { gp: 50 },
  status: 'in_progress',
  skill_check: { skill: 'performance', dc: 12, showOdds: true },
  outcome: null,
  linked_item_ref: null,
  check_request_id: null,
  created_at: '2026-12-23T10:00:00Z',
};

beforeEach(() => vi.clearAllMocks());

describe('P6-7: linking an activity to a path step', () => {
  it('links and unlinks, and reads the link back', async () => {
    vi.mocked(supabase.rpc).mockResolvedValueOnce({ data: { ...ACTIVITY, path_step_id: 's1' }, error: null } as never);
    expect((await linkActivityStep('a1', 's1')).pathStepId).toBe('s1');
    expect(supabase.rpc).toHaveBeenLastCalledWith('link_activity_step', { p_activity: 'a1', p_step: 's1' });
    vi.mocked(supabase.rpc).mockResolvedValueOnce({ data: ACTIVITY, error: null } as never);
    expect((await linkActivityStep('a1', null)).pathStepId).toBeNull();
    expect(supabase.rpc).toHaveBeenLastCalledWith('link_activity_step', { p_activity: 'a1', p_step: null });
  });
});

describe('reading downtime', () => {
  it('lists periods newest first, and activities of a period', async () => {
    const q = fakeQuery({ data: [PERIOD], error: null });
    vi.mocked(supabase.from).mockReturnValueOnce(q as never);
    const [p] = await listPeriods('c1');
    expect(supabase.from).toHaveBeenCalledWith('downtime_periods');
    expect(q.eq).toHaveBeenCalledWith('campaign_id', 'c1');
    expect(p).toMatchObject({ name: 'Winter', days: 10, openedAtSeconds: 86400, status: 'open' });
    const q2 = fakeQuery({ data: [ACTIVITY], error: null });
    vi.mocked(supabase.from).mockReturnValueOnce(q2 as never);
    const [a] = await listActivities('p1');
    expect(q2.eq).toHaveBeenCalledWith('period_id', 'p1');
    expect(a).toMatchObject({ daysDone: 3, cost: { gp: 50 }, check: { skill: 'performance', dc: 12, showOdds: true } });
  });

  it('tolerates odd JSON, and counts a character’s days', () => {
    const a = toActivity({ ...ACTIVITY, cost: { gp: 'lots', sp: 5 }, skill_check: 'x', kind: 'nap' });
    expect(a).toMatchObject({ cost: { sp: 5 }, check: null, kind: 'custom' });
    const b = toActivity({ ...ACTIVITY, id: 'a2', days_done: 4 });
    const c = toActivity({ ...ACTIVITY, id: 'a3', character_id: 'ch2', days_done: 9 });
    expect(daysSpent([a, b, c], 'ch1')).toBe(7);
  });

  it('reads an outcome with its check', () => {
    const done = toActivity({
      ...ACTIVITY,
      status: 'completed',
      outcome: {
        note: 'Well played',
        check: { requestId: 'r', rollId: 'x', skill: 'performance', dc: 12, total: 9, success: false },
        itemId: 'i',
        itemName: 'Lute',
      },
    });
    expect(done.outcome).toEqual({
      note: 'Well played',
      check: { requestId: 'r', rollId: 'x', skill: 'performance', dc: 12, total: 9, success: false },
      itemId: 'i',
      itemName: 'Lute',
    });
  });

  it('listens on downtime:<campaign> for both tables', () => {
    const channel = { on: vi.fn(), subscribe: vi.fn() };
    channel.on.mockReturnValue(channel);
    channel.subscribe.mockReturnValue(channel);
    vi.mocked(supabase.channel).mockReturnValue(channel as never);
    const stop = subscribeToDowntime('c1', () => undefined);
    expect(supabase.channel).toHaveBeenCalledWith('downtime:c1', { config: { private: true } });
    expect(channel.on.mock.calls.map(c => (c[1] as { table: string }).table)).toEqual([
      'downtime_periods',
      'downtime_activities',
    ]);
    stop();
    expect(supabase.removeChannel).toHaveBeenCalledWith(channel);
  });
});

describe('the downtime functions', () => {
  it('send each action to its database function', async () => {
    ok(['The Others have the spotlight.']);
    ok(PERIOD);
    ok({ ...PERIOD, status: 'closed' });
    ok(ACTIVITY);
    ok(ACTIVITY);
    ok(ACTIVITY);
    ok(ACTIVITY);
    ok('r1');
    ok(ACTIVITY);
    ok(ACTIVITY);
    expect(await clockWarnings('c1')).toEqual(['The Others have the spotlight.']);
    await openPeriod({ campaignId: 'c1', name: 'Winter', days: 10, moveClock: true, acknowledge: true });
    expect((await closePeriod('p1')).status).toBe('closed');
    await proposeActivity({
      periodId: 'p1',
      characterId: 'ch1',
      kind: 'crafting',
      title: 'Craft',
      description: '',
      days: 5,
      linkedItemRef: 'w:x',
    });
    const terms = { title: 'T', description: 'D', days: 7, check: { skill: 'arcana', dc: 10, showOdds: false } };
    await approveActivity('a1', terms, { gp: 50 });
    await editActivity('a1', { ...terms, check: null });
    await spendDays('a1', 2);
    expect(await requestActivityCheck('a1')).toBe('r1');
    await completeActivity('a1', { note: 'Done', effect: { name: 'Calloused', stat: 'con', value: 1 } });
    await cancelActivity('a1');
    expect(rpc.mock.calls).toEqual([
      ['downtime_clock_warnings', { p_campaign: 'c1' }],
      ['open_period', { p_campaign: 'c1', p_name: 'Winter', p_days: 10, p_move_clock: true, p_acknowledge: true }],
      ['close_period', { p_period: 'p1' }],
      [
        'propose_activity',
        {
          p_period: 'p1',
          p_character: 'ch1',
          p_kind: 'crafting',
          p_title: 'Craft',
          p_description: '',
          p_days: 5,
          p_linked_item_ref: 'w:x',
        },
      ],
      [
        'approve_activity',
        { p_activity: 'a1', p_days: 7, p_cost: { gp: 50 }, p_check: terms.check, p_title: 'T', p_description: 'D' },
      ],
      ['edit_activity', { p_activity: 'a1', p_title: 'T', p_description: 'D', p_days: 7, p_check: null }],
      ['spend_days', { p_activity: 'a1', p_days: 2 }],
      ['request_activity_check', { p_activity: 'a1' }],
      [
        'complete_activity',
        {
          p_activity: 'a1',
          p_note: 'Done',
          p_effect: { name: 'Calloused', stat: 'con', value: 1, mode: 'add', duration: { kind: 'permanent' } },
        },
      ],
      ['cancel_activity', { p_activity: 'a1' }],
    ]);
  });

  it('keeps the database’s own words for refusals', async () => {
    fail('22023', 'Only 3 days of downtime left for this character');
    fail('42501', 'You can only propose activities for your own characters');
    const a = await spendDays('a1', 4).catch(e => e);
    expect(a).toBeInstanceOf(DataError);
    expect(a.message).toBe('Only 3 days of downtime left for this character');
    const b = await proposeActivity({
      periodId: 'p1',
      characterId: 'ch2',
      kind: 'work',
      title: 'x',
      description: '',
      days: 1,
    }).catch(e => e);
    expect(b.kind).toBe('forbidden');
    expect(b.message).toBe('You can only propose activities for your own characters');
  });
});
