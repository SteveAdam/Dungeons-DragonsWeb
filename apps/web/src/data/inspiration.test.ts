import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '../lib/supabase';
import { fakeQuery } from '../test/fakeQuery';
import { listInspired, setInspiration } from './inspiration';

vi.mock('../lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn() } }));
beforeEach(() => vi.clearAllMocks());

describe('inspiration', () => {
  it('lists the characters that have it, by their sheet', async () => {
    const q = fakeQuery({ data: [{ id: 'ch1' }], error: null });
    vi.mocked(supabase.from).mockReturnValueOnce(q as never);
    expect(await listInspired('c1')).toEqual(['ch1']);
    expect(q.eq).toHaveBeenCalledWith('campaign_id', 'c1');
    expect(q.eq).toHaveBeenCalledWith('sheet->inspiration', 'true');
  });

  it('is set through the server, which checks for the DM', async () => {
    vi.mocked(supabase.rpc).mockResolvedValueOnce({ data: null, error: null } as never);
    await setInspiration('ch1', true);
    expect(supabase.rpc).toHaveBeenCalledWith('set_inspiration', { p_character: 'ch1', p_on: true });
  });

  it('passes a refusal on', async () => {
    vi.mocked(supabase.rpc).mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'no' } } as never);
    await expect(setInspiration('ch1', true)).rejects.toMatchObject({ kind: 'forbidden' });
  });
});
