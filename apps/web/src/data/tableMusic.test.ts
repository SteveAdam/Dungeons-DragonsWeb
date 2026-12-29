import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '../lib/supabase';
import { getTableMusic, setTableMusic, stopTableMusic } from './tableMusic';

vi.mock('../lib/supabase', () => ({ supabase: { rpc: vi.fn() } }));
const rpc = vi.mocked(supabase.rpc);
beforeEach(() => vi.clearAllMocks());

// made-up fixtures
const state = {
  videoId: 'abcDEF12_-3',
  playlistId: null,
  index: 0,
  label: 'Tavern',
  playing: true,
  position: 12.5,
  updatedAt: '2026-12-29T12:00:00.000Z',
};
const answer = (data: unknown, error: unknown = null) => rpc.mockResolvedValueOnce({ data, error } as never);

describe('table music', () => {
  it('reads what is playing and how far the database clock is ahead', async () => {
    vi.spyOn(Date, 'now').mockReturnValueOnce(1000).mockReturnValueOnce(1200);
    answer({ state, serverNow: new Date(1600).toISOString() });
    const read = await getTableMusic('c1');
    expect(rpc).toHaveBeenCalledWith('get_table_music', { p_campaign: 'c1' });
    expect(read).toEqual({ state, skewMs: 500 });
    vi.restoreAllMocks();
  });

  it('reads silence', async () => {
    answer({ state: null, serverNow: new Date().toISOString() });
    expect((await getTableMusic('c1')).state).toBeNull();
  });

  it('refuses a state it does not understand', async () => {
    answer({ state: { ...state, videoId: 'nope' }, serverNow: new Date().toISOString() });
    await expect(getTableMusic('c1')).rejects.toThrow('could not be read');
  });

  it('sets the music, with empty strings for what is not chosen', async () => {
    answer(state);
    await setTableMusic('c1', {
      videoId: state.videoId,
      playlistId: null,
      index: 0,
      label: null,
      playing: true,
      position: -3,
    });
    expect(rpc).toHaveBeenCalledWith('set_table_music', {
      p_campaign: 'c1',
      p_video: state.videoId,
      p_playlist: '',
      p_index: 0,
      p_label: '',
      p_playing: true,
      p_position: 0,
    });
  });

  it('passes on a refusal', async () => {
    answer(null, { code: '42501', message: 'Only a DM can choose the table music' });
    await expect(stopTableMusic('c1')).rejects.toBeInstanceOf(Error);
    expect(rpc).toHaveBeenCalledWith('stop_table_music', { p_campaign: 'c1' });
  });
});
