import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '../lib/supabase';
import { DataError } from './errors';
import {
  applyInjury,
  cureInjury,
  dismissCureOffer,
  engineInjury,
  listInjuriesDm,
  listMyInjuries,
  listPathInjuries,
  subscribeToInjuries,
  undoInjury,
  type PlayerInjury,
} from './injuries';

vi.mock('../lib/supabase', () => ({
  supabase: { from: vi.fn(), rpc: vi.fn(), channel: vi.fn(), removeChannel: vi.fn() },
}));

const rpc = vi.mocked(supabase.rpc);
const ok = (data: unknown) => rpc.mockResolvedValueOnce({ data, error: null } as never);
const fail = (code: string, message: string) =>
  rpc.mockResolvedValueOnce({ data: null, error: { code, message } } as never);

// a made-up injury
const ARM: PlayerInjury = {
  id: 'i1',
  characterId: 'ch1',
  name: 'Lost left arm',
  bodyPart: 'Arm',
  context: '',
  consequences: [{ kind: 'lock_items', tags: ['shield'] }],
  cures: [{ id: 'h', visibility: 'hint', hintText: 'Ask Tolin' }],
  status: 'active',
  createdAt: '',
  curedAt: null,
};

beforeEach(() => vi.clearAllMocks());

describe('injuries (P6-8)', () => {
  it('a player’s injuries come from get_my_injuries; the DM’s from get_injuries_dm', async () => {
    ok([ARM]);
    expect(await listMyInjuries('ch1')).toEqual([ARM]);
    expect(rpc).toHaveBeenCalledWith('get_my_injuries', { p_character: 'ch1' });
    ok([]);
    await listInjuriesDm('c1', 'ch1');
    expect(rpc).toHaveBeenLastCalledWith('get_injuries_dm', { p_campaign: 'c1', p_character: 'ch1' });
    ok(null);
    expect(await listInjuriesDm('c1')).toEqual([]);
    expect(rpc).toHaveBeenLastCalledWith('get_injuries_dm', { p_campaign: 'c1' });
    ok([{ injuryId: 'i1', name: 'Lost left arm', characterId: 'ch1', characterName: 'Brannoc' }]);
    expect((await listPathInjuries('p1'))[0].name).toBe('Lost left arm');
    expect(rpc).toHaveBeenLastCalledWith('get_path_injuries', { p_path: 'p1' });
  });

  it('turns an injury into the engine’s shape, without its cures', () => {
    expect(engineInjury(ARM)).toEqual({
      id: 'i1',
      characterId: 'ch1',
      name: 'Lost left arm',
      bodyPart: 'Arm',
      consequences: ARM.consequences,
      cures: [],
      status: 'active',
    });
  });

  it('applies, cures, undoes and dismisses through the database functions', async () => {
    ok({ id: 'i2' });
    const draft = { name: 'Lost left arm', bodyPart: 'Arm', consequences: ARM.consequences, cures: [] };
    expect(await applyInjury('ch1', draft)).toBe('i2');
    expect(rpc).toHaveBeenLastCalledWith('apply_injury', { p_character: 'ch1', p_injury: draft });
    ok({});
    await cureInjury('i1', { offerId: 'o1' });
    expect(rpc).toHaveBeenLastCalledWith('cure_injury', { p_injury: 'i1', p_offer: 'o1' });
    ok({});
    await cureInjury('i1', { cureId: 'c1', note: 'Regrown' });
    expect(rpc).toHaveBeenLastCalledWith('cure_injury', { p_injury: 'i1', p_cure: 'c1', p_note: 'Regrown' });
    ok({});
    await undoInjury('i1');
    expect(rpc).toHaveBeenLastCalledWith('undo_injury', { p_injury: 'i1' });
    ok({});
    await dismissCureOffer('o1');
    expect(rpc).toHaveBeenLastCalledWith('dismiss_cure_offer', { p_offer: 'o1' });
  });

  it('keeps the server’s words: forbidden and validation errors', async () => {
    fail('42501', 'Only the DM can do that');
    await expect(cureInjury('i1')).rejects.toEqual(new DataError('forbidden', 'Only the DM can do that'));
    fail('22023', 'Pick at least one consequence from the list');
    await expect(applyInjury('ch1', { name: 'x', bodyPart: '', consequences: [], cures: [] })).rejects.toMatchObject({
      kind: 'validation',
    });
  });

  it('follows the injury tables, the prompts and the notices on the injuries channel', () => {
    const channel = { on: vi.fn(), subscribe: vi.fn() };
    channel.on.mockReturnValue(channel);
    channel.subscribe.mockReturnValue(channel);
    vi.mocked(supabase.channel).mockReturnValue(channel as never);
    const onChange = vi.fn();
    const onNotice = vi.fn();
    const onOffer = vi.fn();
    const stop = subscribeToInjuries('c1', onChange, onNotice, onOffer);
    expect(supabase.channel).toHaveBeenCalledWith('injuries:c1', { config: { private: true } });
    expect(channel.on.mock.calls.map(c => (c[1] as { table: string }).table)).toEqual([
      'injuries',
      'injury_cure_offers',
      'injury_notices',
    ]);
    (channel.on.mock.calls[1][2] as (p: unknown) => void)({
      eventType: 'INSERT',
      new: { message: 'Cure it?', status: 'open' },
    });
    expect(onOffer).toHaveBeenCalledWith('Cure it?');
    (channel.on.mock.calls[2][2] as (p: unknown) => void)({ new: { character_id: 'ch1', message: 'Mended' } });
    expect(onNotice).toHaveBeenCalledWith({ characterId: 'ch1', message: 'Mended' });
    expect(onChange).toHaveBeenCalledTimes(2);
    stop();
    expect(supabase.removeChannel).toHaveBeenCalledWith(channel);
  });
});
