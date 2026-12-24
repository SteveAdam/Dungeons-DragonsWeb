import { trapFromTemplate } from '@dnd-manager/rules-engine/traps';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '../lib/supabase';
import { fakeQuery } from '../test/fakeQuery';
import {
  addTrap,
  checkTraps,
  listFoundTraps,
  listTrapPrompts,
  listTraps,
  requestDisarm,
  resetTrap,
  resolveTrap,
  updateTrap,
} from './traps';

vi.mock('../lib/supabase', () => ({
  supabase: { from: vi.fn(), rpc: vi.fn(), functions: { invoke: vi.fn() } },
}));

const from = (result: { data: unknown; error: unknown }) => {
  const q = fakeQuery(result);
  vi.mocked(supabase.from).mockReturnValueOnce(q as never);
  return q;
};
const invoke = vi.mocked(supabase.functions.invoke);
const rpc = vi.mocked(supabase.rpc);
beforeEach(() => vi.clearAllMocks());

// made-up fixtures
const darts = trapFromTemplate('darts', { x: 500.4, y: 499.6 });
const row = {
  id: 't1',
  map_id: 'm1',
  name: 'Dart trap',
  shape: 'cell',
  x: '500',
  y: 500,
  radius: 35,
  points: [],
  detect: darts.detect,
  trigger: 'enter',
  state: 'detected',
  disarm: darts.disarm,
  trap_secrets: { effect: darts.effect, notes: 'Behind the third flagstone' },
};

describe('traps (P6-11)', () => {
  it('reads the DM’s traps with their effect and notes', async () => {
    const q = from({ data: [row, { ...row, id: 't2', trap_secrets: null }], error: null });
    const traps = await listTraps('m1');
    expect(q.eq).toHaveBeenCalledWith('map_id', 'm1');
    expect(traps[0]).toMatchObject({ id: 't1', x: 500, state: 'detected', notes: 'Behind the third flagstone' });
    expect(traps[0].effect.damage).toEqual([{ dice: '2d4', type: 'piercing' }]);
    expect(traps[1].effect).toEqual({ save: null, damage: [], conditions: [], text: '' });
  });

  it('places a trap rounded to whole pixels, then writes its effect apart from it', async () => {
    const trap = from({ data: { id: 't9' }, error: null });
    const secret = from({ data: null, error: null });
    expect(await addTrap('c1', 'm1', { ...darts, name: ' Dart trap ' })).toBe('t9');
    expect(trap.insert).toHaveBeenCalledWith(
      expect.objectContaining({ campaign_id: 'c1', map_id: 'm1', name: 'Dart trap', x: 500, y: 500 }),
    );
    // the effect never rides on the trap row
    expect(trap.insert.mock.calls[0][0]).not.toHaveProperty('effect');
    expect(secret.insert).toHaveBeenCalledWith({
      trap_id: 't9',
      campaign_id: 'c1',
      effect: darts.effect,
      notes: darts.notes,
    });
  });

  it('takes the trap back if its effect cannot be saved', async () => {
    from({ data: { id: 't9' }, error: null });
    from({ data: null, error: { code: '23514', message: 'bad effect' } });
    const cleanup = from({ data: null, error: null });
    await expect(addTrap('c1', 'm1', darts)).rejects.toMatchObject({ kind: 'validation' });
    expect(cleanup.delete).toHaveBeenCalled();
    expect(cleanup.eq).toHaveBeenCalledWith('id', 't9');
  });

  it('refuses a trap the engine finds fault with, before asking the database', async () => {
    await expect(addTrap('c1', 'm1', { ...darts, name: '' })).rejects.toMatchObject({ kind: 'validation' });
    await expect(
      updateTrap('t1', { ...darts, effect: { ...darts.effect, damage: [{ dice: 'lots', type: 'piercing' }] } }),
    ).rejects.toMatchObject({ kind: 'validation' });
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('a change nobody may make is refused', async () => {
    from({ data: [], error: null });
    await expect(updateTrap('t1', darts)).rejects.toMatchObject({ kind: 'forbidden' });
  });

  it('reads open prompts with the trap’s name', async () => {
    const q = from({
      data: [
        {
          id: 'p1',
          trap_id: 't1',
          kind: 'trigger',
          group_id: 'g1',
          character_ids: ['c1'],
          reason: 'Scouts entered it',
          created_at: 'now',
          traps: { name: 'Dart trap' },
        },
      ],
      error: null,
    });
    const prompts = await listTrapPrompts('c1');
    expect(q.eq).toHaveBeenCalledWith('status', 'open');
    expect(prompts[0]).toMatchObject({ trapName: 'Dart trap', kind: 'trigger', characterIds: ['c1'] });
  });

  it('players read found traps through get_traps_for_player, and ask to disarm them', async () => {
    rpc.mockResolvedValueOnce({
      data: [
        {
          id: 't1',
          name: 'Dart trap',
          shape: 'cell',
          x: 500,
          y: 500,
          radius: 35,
          points: [{ x: 1, y: 2 }, 'junk'],
          disarm_check: 'sleightOfHand',
          disarm_tool: "Thieves' Tools",
        },
      ],
      error: null,
    } as never);
    const found = await listFoundTraps('m1');
    expect(rpc).toHaveBeenCalledWith('get_traps_for_player', { p_map: 'm1' });
    expect(found[0]).toMatchObject({ disarmCheck: 'sleightOfHand', points: [{ x: 1, y: 2 }] });
    rpc.mockResolvedValueOnce({ data: 'r1', error: null } as never);
    expect(await requestDisarm('t1', 'c1')).toBe('r1');
    rpc.mockResolvedValueOnce({ data: null, error: { code: '23505', message: 'Someone is already trying' } } as never);
    await expect(requestDisarm('t1', 'c1')).rejects.toMatchObject({ kind: 'validation' });
    rpc.mockResolvedValueOnce({ data: null, error: null } as never);
    await resetTrap('t1');
    expect(rpc).toHaveBeenLastCalledWith('reset_trap', { p_trap: 't1' });
  });

  it('applying a trap goes through the roll function, which rolls the saves', async () => {
    invoke.mockResolvedValueOnce({ data: { trap: 'Dart trap', rolled: [], results: [] }, error: null } as never);
    await resolveTrap('c1', 'p1', ['ch1']);
    expect(invoke).toHaveBeenCalledWith('roll', {
      body: { action: 'trap-resolve', campaignId: 'c1', promptId: 'p1', characterIds: ['ch1'] },
    });
  });

  it('after a group is placed, the roll function runs the passive check for traps', async () => {
    invoke.mockResolvedValueOnce({
      data: { detected: [{ id: 't1', name: 'Dart trap' }], triggered: [{ id: 't2', name: 'Covered pit' }] },
      error: null,
    } as never);
    expect(await checkTraps('c1', 'g1')).toEqual({ found: ['Dart trap'], triggered: ['Covered pit'] });
    expect(invoke).toHaveBeenCalledWith('roll', { body: { action: 'trap-check', campaignId: 'c1', groupId: 'g1' } });
  });
});
