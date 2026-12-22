import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '../lib/supabase';
import { fakeQuery } from '../test/fakeQuery';
import { DataError } from './errors';
import {
  approveRest,
  cancelRestRequest,
  completeRest,
  declineRest,
  interruptRest,
  listRestLog,
  listRestRequests,
  requestRest,
  RestWarning,
  submitHitDice,
  subscribeToRests,
  toRestLogEntry,
  toRestRequest,
} from './rest';

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: vi.fn(),
    functions: { invoke: vi.fn() },
    channel: vi.fn(),
    removeChannel: vi.fn(),
  },
}));

const invoke = vi.mocked(supabase.functions.invoke);
const bodies = () => invoke.mock.calls.map(c => (c[1] as { body: Record<string, unknown> }).body);
const ok = (data: object) => invoke.mockResolvedValueOnce({ data, error: null } as never);
const httpError = (status: number, body: object) =>
  invoke.mockResolvedValueOnce({
    data: null,
    error: { name: 'FunctionsHttpError', context: new Response(JSON.stringify(body), { status }) },
  } as never);

const ROW = {
  id: 'r1',
  campaign_id: 'c1',
  group_id: 'g1',
  character_id: null,
  kind: 'short',
  requested_by: 'u1',
  status: 'awaiting_choices',
  note: '',
  move_clock: true,
  members: ['ch1'],
  hit_dice_choices: { ch1: 2 },
  started_at_seconds: '360000',
  due_at: '2026-12-22T10:10:00Z',
  created_at: '2026-12-22T10:00:00Z',
  resolved_at: null,
};
const LOG = {
  id: 'l1',
  request_id: 'r1',
  group_name: 'The Lanterns',
  kind: 'long',
  started_at_seconds: '0',
  ended_at_seconds: '28800',
  clock_moved: true,
  clock_advanced_seconds: '28800',
  interrupted: false,
  character_ids: ['ch1'],
  results: { ch1: { name: 'Annet', benefit: 'long', hp: 30 } },
  encounter: null,
  created_at: '2026-12-22T11:00:00Z',
};

beforeEach(() => vi.clearAllMocks());

describe('reading rests', () => {
  it('lists the campaign’s requests, newest first, with numbers read as numbers', async () => {
    const q = fakeQuery({ data: [ROW], error: null });
    vi.mocked(supabase.from).mockReturnValueOnce(q as never);
    const [r] = await listRestRequests('c1');
    expect(supabase.from).toHaveBeenCalledWith('rest_requests');
    expect(q.eq).toHaveBeenCalledWith('campaign_id', 'c1');
    expect(q.order).toHaveBeenCalledWith('created_at', { ascending: false });
    expect(r).toMatchObject({
      id: 'r1',
      status: 'awaiting_choices',
      startedAtSeconds: 360000,
      hitDiceChoices: { ch1: 2 },
    });
  });

  it('lists the rest log', async () => {
    const q = fakeQuery({ data: [LOG], error: null });
    vi.mocked(supabase.from).mockReturnValueOnce(q as never);
    const [e] = await listRestLog('c1', 5);
    expect(supabase.from).toHaveBeenCalledWith('rest_log');
    expect(q.limit).toHaveBeenCalledWith(5);
    expect(e).toMatchObject({ kind: 'long', endedAtSeconds: 28800, clockAdvancedSeconds: 28800, encounter: null });
  });

  it('keeps only an encounter with results, and tolerates odd JSON', () => {
    expect(toRestLogEntry({ ...LOG, encounter: { results: [{ name: 'Wolf', count: 2 }] } }).encounter).toEqual({
      results: [{ name: 'Wolf', count: 2 }],
    });
    expect(toRestLogEntry({ ...LOG, encounter: { rollId: 'x' }, results: null }).results).toEqual({});
    expect(toRestRequest({ ...ROW, hit_dice_choices: null, members: null, started_at_seconds: null })).toMatchObject({
      hitDiceChoices: {},
      members: [],
      startedAtSeconds: null,
    });
  });

  it('listens for request changes on rests:<campaign> and stops listening', () => {
    const channel = { on: vi.fn(), subscribe: vi.fn() };
    channel.on.mockReturnValue(channel);
    channel.subscribe.mockReturnValue(channel);
    vi.mocked(supabase.channel).mockReturnValue(channel as never);
    const onChange = vi.fn();
    const stop = subscribeToRests('c1', onChange);
    expect(supabase.channel).toHaveBeenCalledWith('rests:c1', { config: { private: true } });
    expect(channel.on.mock.calls[0][1]).toEqual({
      event: '*',
      schema: 'public',
      table: 'rest_requests',
      filter: 'campaign_id=eq.c1',
    });
    (channel.on.mock.calls[0][2] as () => void)();
    expect(onChange).toHaveBeenCalled();
    stop();
    expect(supabase.removeChannel).toHaveBeenCalledWith(channel);
  });
});

describe('the rest actions', () => {
  it('send each action to the rest function', async () => {
    ok({ request: ROW, started: true });
    ok({ request: ROW });
    ok({ request: ROW });
    ok({ request: ROW });
    ok({ request: ROW });
    ok({ request: ROW, waitingFor: ['Bo'] });
    ok({ log: LOG });
    ok({ log: LOG, encounter: { results: [] } });
    expect((await requestRest({ characterId: 'ch1' }, 'short', 'Camp')).started).toBe(true);
    await cancelRestRequest('r1');
    await declineRest('r1', 'Wolves');
    await approveRest({ requestId: 'r1' }, { moveClock: false, minutes: 5 });
    await approveRest({ startNow: true, kind: 'long', groupId: 'g1' }, { moveClock: true, acknowledgeWarnings: true });
    expect((await submitHitDice('r1', 'ch1', 2)).waitingFor).toEqual(['Bo']);
    expect((await completeRest('r1')).log?.kind).toBe('long');
    expect((await interruptRest('r1', 3, true)).encounter).toEqual({ results: [] });
    expect(invoke.mock.calls.every(c => c[0] === 'rest')).toBe(true);
    expect(bodies()).toEqual([
      { action: 'request_rest', kind: 'short', note: 'Camp', characterId: 'ch1' },
      { action: 'cancel_request', requestId: 'r1' },
      { action: 'decline_rest', requestId: 'r1', note: 'Wolves' },
      { action: 'approve_rest', requestId: 'r1', moveClock: false, minutes: 5 },
      {
        action: 'approve_rest',
        startNow: true,
        kind: 'long',
        groupId: 'g1',
        moveClock: true,
        acknowledgeWarnings: true,
      },
      { action: 'submit_hit_dice_choices', requestId: 'r1', characterId: 'ch1', dice: 2 },
      { action: 'complete_rest', requestId: 'r1' },
      { action: 'interrupt_rest', requestId: 'r1', hours: 3, rollEncounter: true },
    ]);
  });

  it('a warning to acknowledge becomes a RestWarning with the warnings', async () => {
    httpError(409, {
      error: 'Moving the clock now would cut across another group',
      warnings: ['The Others have the spotlight.'],
      needsAcknowledgement: true,
    });
    const e = await approveRest({ requestId: 'r1' }, { moveClock: true }).catch(x => x);
    expect(e).toBeInstanceOf(RestWarning);
    expect(e.warnings).toEqual(['The Others have the spotlight.']);
  });

  it('a refusal keeps the server’s words', async () => {
    httpError(409, { error: 'Bo is in a combat: a rest cannot start until the combat ends.' });
    const e = await requestRest({ groupId: 'g1' }, 'long').catch(x => x);
    expect(e).toBeInstanceOf(DataError);
    expect(e).not.toBeInstanceOf(RestWarning);
    expect(e.message).toBe('Bo is in a combat: a rest cannot start until the combat ends.');
  });
});
