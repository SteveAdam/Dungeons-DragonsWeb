import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '../lib/supabase';
import { fakeQuery } from '../test/fakeQuery';
import {
  adjustResource,
  getFeatureLog,
  getFeatureUses,
  simpleShortRest,
  simpleShortRestParty,
  spendFeatureUses,
  spendResource,
  toResult,
} from './features';

vi.mock('../lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn() } }));

const from = (result: { data: unknown; error: unknown }) => {
  const q = fakeQuery(result);
  vi.mocked(supabase.from).mockReturnValueOnce(q as never);
  return q;
};
const rpc = (result: { data: unknown; error: unknown }) =>
  vi.mocked(supabase.rpc).mockResolvedValueOnce(result as never);
beforeEach(() => vi.clearAllMocks());

describe('getFeatureUses', () => {
  it('reads the spent uses, keeping only positive whole counts', async () => {
    const q = from({ data: { used: { Rage: 1, 'Second Wind': 0, Odd: 'two' } }, error: null });
    expect(await getFeatureUses('ch1')).toEqual({ Rage: 1 });
    expect(supabase.from).toHaveBeenCalledWith('character_feature_uses');
    expect(q.eq).toHaveBeenCalledWith('character_id', 'ch1');
  });
  it('reads no row as nothing spent', async () => {
    from({ data: null, error: null });
    expect(await getFeatureUses('ch1')).toEqual({});
  });
  it('reports a failure', async () => {
    from({ data: null, error: { code: '42501', message: 'denied' } });
    await expect(getFeatureUses('ch1')).rejects.toMatchObject({ name: 'DataError' });
  });
});

describe('spendFeatureUses', () => {
  it('calls use_feature and returns what is spent now', async () => {
    rpc({ data: { 'Lay On Hands': 4 }, error: null });
    expect(await spendFeatureUses('ch1', 'Lay On Hands', 4)).toEqual({ 'Lay On Hands': 4 });
    expect(supabase.rpc).toHaveBeenCalledWith('use_feature', {
      p_character: 'ch1',
      p_feature: 'Lay On Hands',
      p_amount: 4,
    });
  });
  it('passes the function’s own message on a refusal', async () => {
    rpc({ data: null, error: { code: '22023', message: 'Not enough Rage left' } });
    await expect(spendFeatureUses('ch1', 'Rage')).rejects.toMatchObject({
      kind: 'validation',
      message: 'Not enough Rage left',
    });
  });
});

describe('the simple short rest', () => {
  it('rests one character', async () => {
    rpc({ data: { id: 'r1' }, error: null });
    await simpleShortRest('ch1');
    expect(supabase.rpc).toHaveBeenCalledWith('simple_short_rest', { p_character: 'ch1' });
  });
  it('rests the party and says how many rested', async () => {
    rpc({ data: 3, error: null });
    expect(await simpleShortRestParty('c1')).toBe(3);
    expect(supabase.rpc).toHaveBeenCalledWith('simple_short_rest_party', { p_campaign: 'c1' });
  });
});

describe('spendResource (P6-2)', () => {
  it('calls use_resource with the options and returns what is spent and what the use did', async () => {
    rpc({ data: { used: { 'Arcane Recovery': 1 }, result: { slots: [1, 1] } }, error: null });
    expect(await spendResource('ch1', 'Arcane Recovery', 1, { slots: [1, 1] })).toEqual({
      used: { 'Arcane Recovery': 1 },
      result: { slots: [1, 1] },
    });
    expect(supabase.rpc).toHaveBeenCalledWith('use_resource', {
      p_character: 'ch1',
      p_feature: 'Arcane Recovery',
      p_amount: 1,
      p_options: { slots: [1, 1] },
    });
  });
  it("passes the server's own refusal on as a validation error", async () => {
    rpc({ data: null, error: { code: '22023', message: 'Arcane Recovery is used when you finish a Short Rest' } });
    await expect(spendResource('ch1', 'Arcane Recovery', 1, { slots: [1] })).rejects.toMatchObject({
      kind: 'validation',
      message: 'Arcane Recovery is used when you finish a Short Rest',
    });
  });
});

describe('toResult', () => {
  it('keeps only the fields the sheet understands', () => {
    expect(
      toResult({ roll: 7, die: 'd10', bonus: 3, healed: 10, applied: true, extra: 'x', slots: [1, 'two'] }),
    ).toEqual({
      roll: 7,
      die: 'd10',
      bonus: 3,
      healed: 10,
      applied: true,
      slots: [1],
    });
    expect(toResult(null)).toEqual({});
    expect(toResult([1])).toEqual({});
  });
});

describe('adjustResource (P6-2)', () => {
  it('calls adjust_resource, with the note only when there is one', async () => {
    rpc({ data: { Rage: 1 }, error: null });
    expect(await adjustResource('ch1', 'Rage', 1)).toEqual({ Rage: 1 });
    expect(supabase.rpc).toHaveBeenCalledWith('adjust_resource', { p_character: 'ch1', p_feature: 'Rage', p_used: 1 });
    rpc({ data: {}, error: null });
    await adjustResource('ch1', 'Rage', 0, 'Misclick');
    expect(supabase.rpc).toHaveBeenLastCalledWith('adjust_resource', {
      p_character: 'ch1',
      p_feature: 'Rage',
      p_used: 0,
      p_note: 'Misclick',
    });
  });
});

describe('getFeatureLog (P6-2)', () => {
  it('reads the latest uses, newest first', async () => {
    const q = from({
      data: [
        {
          id: 'l1',
          feature: 'Second Wind',
          kind: 'use',
          amount: 1,
          used_after: 1,
          details: { roll: 4, healed: 7 },
          created_at: '2026-12-22T10:00:00Z',
        },
      ],
      error: null,
    });
    expect(await getFeatureLog('ch1')).toEqual([
      {
        id: 'l1',
        feature: 'Second Wind',
        kind: 'use',
        amount: 1,
        usedAfter: 1,
        result: { roll: 4, healed: 7 },
        createdAt: '2026-12-22T10:00:00Z',
      },
    ]);
    expect(supabase.from).toHaveBeenCalledWith('feature_use_log');
    expect(q.eq).toHaveBeenCalledWith('character_id', 'ch1');
    expect(q.order).toHaveBeenCalledWith('created_at', { ascending: false });
  });
});
