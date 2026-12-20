import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '../lib/supabase';
import { fakeQuery } from '../test/fakeQuery';
import { getFeatureUses, simpleShortRest, simpleShortRestParty, spendFeatureUses } from './features';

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
