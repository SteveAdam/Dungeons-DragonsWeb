import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '../lib/supabase';
import { fakeQuery } from '../test/fakeQuery';
import {
  createCampaign,
  deleteCampaign,
  getCampaign,
  getInviteCode,
  joinCampaign,
  listCampaigns,
  listDeletedCampaigns,
  listSettingChanges,
  restoreCampaign,
  rotateInviteCode,
  setCampaignSetting,
  subscribeToClock,
  transferCampaign,
} from './campaigns';
import { DEFAULT_SETTINGS } from '../lib/campaignSettings';
import { DataError } from './errors';

vi.mock('../lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn(), auth: { getSession: vi.fn() } } }));

const row = {
  id: 'c1',
  name: 'The Sunken Crown',
  rules_edition: '2024',
  next_session_at: null,
  game_seconds: 3600,
  created_at: '2026-10-18T10:00:00Z',
};
const from = (result: { data: unknown; error: unknown }) => {
  const q = fakeQuery(result);
  vi.mocked(supabase.from).mockReturnValueOnce(q as never);
  return q;
};

beforeEach(() => vi.clearAllMocks());

describe('listCampaigns', () => {
  it('maps rows to campaigns, with the optional feat setting (P2-10)', async () => {
    from({ data: [row, { ...row, id: 'c2', rules_edition: '2014', settings: { optionalFeats: true } }], error: null });
    expect(await listCampaigns()).toEqual([
      {
        id: 'c1',
        name: 'The Sunken Crown',
        rulesEdition: '2024',
        nextSessionAt: null,
        gameSeconds: 3600,
        settings: DEFAULT_SETTINGS,
        optionalFeats: false,
        prepareAfterRestOnly: true,
        daylight: { start: 6, end: 18 },
        shareGroupPositions: false,
        pingsEnabled: true,
        createdAt: '2026-10-18T10:00:00Z',
      },
      {
        id: 'c2',
        name: 'The Sunken Crown',
        rulesEdition: '2014',
        nextSessionAt: null,
        gameSeconds: 3600,
        settings: { ...DEFAULT_SETTINGS, optionalFeats: true },
        optionalFeats: true,
        prepareAfterRestOnly: true,
        daylight: { start: 6, end: 18 },
        shareGroupPositions: false,
        pingsEnabled: true,
        createdAt: '2026-10-18T10:00:00Z',
      },
    ]);
    expect(supabase.from).toHaveBeenCalledWith('campaigns');
  });
  it('reads the daylight hours (P3-2), falling back to 6 to 18 for missing or impossible hours', async () => {
    from({
      data: [
        { ...row, settings: { daylightStartHour: 5, daylightEndHour: 20 } },
        { ...row, id: 'c2', settings: { daylightStartHour: 25, daylightEndHour: 'dusk' } },
      ],
      error: null,
    });
    expect((await listCampaigns()).map(c => c.daylight)).toEqual([
      { start: 5, end: 20 },
      { start: 6, end: 18 },
    ]);
  });
  it('returns an empty list for no rows', async () => {
    from({ data: null, error: null });
    expect(await listCampaigns()).toEqual([]);
  });
  it('turns a dropped connection into a network error', async () => {
    from({ data: null, error: { message: 'TypeError: Failed to fetch' } });
    await expect(listCampaigns()).rejects.toMatchObject({ kind: 'network' });
  });
});

describe('getCampaign', () => {
  it('returns the campaign', async () => {
    from({ data: row, error: null });
    expect((await getCampaign('c1')).name).toBe('The Sunken Crown');
  });
  it('says not-found when nothing comes back (not a member, or it does not exist)', async () => {
    from({ data: null, error: null });
    await expect(getCampaign('nope')).rejects.toMatchObject({ kind: 'not-found' });
  });
});

describe('createCampaign', () => {
  it('trims the name and returns the new campaign', async () => {
    const q = from({ data: row, error: null });
    await createCampaign('  The Sunken Crown  ');
    expect(q.insert).toHaveBeenCalledWith({ name: 'The Sunken Crown' });
  });
  it.each(['', '   ', 'x'.repeat(121)])('rejects a bad name without calling the server: %j', async name => {
    await expect(createCampaign(name)).rejects.toMatchObject({ kind: 'validation' });
    expect(supabase.from).not.toHaveBeenCalled();
  });
});

describe('joinCampaign', () => {
  it('calls the join_campaign function with the trimmed code and returns the campaign id', async () => {
    vi.mocked(supabase.rpc).mockResolvedValueOnce({ data: 'c1', error: null } as never);
    expect(await joinCampaign('  7F3A9C21 ')).toBe('c1');
    expect(supabase.rpc).toHaveBeenCalledWith('join_campaign', { code: '7F3A9C21' });
  });
  it('maps a wrong code to a friendly error', async () => {
    vi.mocked(supabase.rpc).mockResolvedValueOnce({
      data: null,
      error: { code: 'P0001', message: 'Invalid invite code' },
    } as never);
    const error = await joinCampaign('WRONG').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DataError);
    expect(error).toMatchObject({ kind: 'invalid-code' });
  });
  it('asks for a code when it is empty, without calling the server', async () => {
    await expect(joinCampaign('  ')).rejects.toMatchObject({ kind: 'validation' });
    expect(supabase.rpc).not.toHaveBeenCalled();
  });
});

describe('getInviteCode', () => {
  it('returns the code for a DM', async () => {
    const q = from({ data: { invite_code: '7F3A9C21' }, error: null });
    expect(await getInviteCode('c1')).toBe('7F3A9C21');
    expect(supabase.from).toHaveBeenCalledWith('campaign_secrets');
    expect(q.eq).toHaveBeenCalledWith('campaign_id', 'c1');
  });
  it('returns null for anyone else, because the database returns no row', async () => {
    from({ data: null, error: null });
    expect(await getInviteCode('c1')).toBeNull();
  });
});

describe('campaign settings (P4-10)', () => {
  const rpc = (result: { data: unknown; error: unknown }) =>
    vi.mocked(supabase.rpc).mockReturnValueOnce(fakeQuery(result) as never);

  it('reads every setting with its default, and the owner', async () => {
    from({ data: { ...row, owner_id: 'u-dan', settings: { flanking: true, pingsEnabled: 'no' } }, error: null });
    const c = await getCampaign('c1');
    expect(c.ownerId).toBe('u-dan');
    expect(c.settings).toEqual({ ...DEFAULT_SETTINGS, flanking: true });
  });

  it('sends one setting, and never a value it cannot take', async () => {
    rpc({ data: null, error: null });
    await setCampaignSetting('c1', 'daylightEndHour', 20);
    expect(supabase.rpc).toHaveBeenCalledWith('set_campaign_setting', {
      p_campaign: 'c1',
      p_key: 'daylightEndHour',
      p_value: 20,
    });
    await expect(setCampaignSetting('c1', 'daylightEndHour', 24)).rejects.toMatchObject({ kind: 'validation' });
    expect(supabase.rpc).toHaveBeenCalledTimes(1);
  });

  it('lists the changes, newest first', async () => {
    const q = from({
      data: [{ id: 3, user_id: 'u1', key: 'flanking', old_value: null, new_value: true, created_at: 'now' }],
      error: null,
    });
    expect(await listSettingChanges('c1')).toEqual([
      { id: 3, userId: 'u1', key: 'flanking', oldValue: null, newValue: true, at: 'now' },
    ]);
    expect(q.order).toHaveBeenCalledWith('id', { ascending: false });
  });

  it('makes a new code, transfers, deletes, lists and restores through the database', async () => {
    rpc({ data: 'AAAA1111', error: null });
    expect(await rotateInviteCode('c1')).toBe('AAAA1111');
    rpc({ data: null, error: null });
    await transferCampaign('c1', 'u2');
    expect(supabase.rpc).toHaveBeenLastCalledWith('transfer_campaign', { p_campaign: 'c1', p_user: 'u2' });
    rpc({ data: null, error: null });
    await deleteCampaign('c1', 'Crown');
    expect(supabase.rpc).toHaveBeenLastCalledWith('delete_campaign', { p_campaign: 'c1', p_name: 'Crown' });
    rpc({ data: [{ id: 'c1', name: 'Crown', deleted_at: 'a', restore_until: 'b' }], error: null });
    expect(await listDeletedCampaigns()).toEqual([{ id: 'c1', name: 'Crown', restoreUntil: 'b' }]);
    rpc({ data: null, error: null });
    await restoreCampaign('c1');
    expect(supabase.rpc).toHaveBeenLastCalledWith('restore_campaign', { p_campaign: 'c1' });
  });

  it('passes on the database’s own words for what it refused', async () => {
    rpc({ data: null, error: { code: '22023', message: 'The name does not match' } });
    await expect(deleteCampaign('c1', 'Crwn')).rejects.toMatchObject({
      kind: 'validation',
      message: 'The name does not match.',
    });
  });

  it('hands on the time and the settings when the campaign’s row changes', () => {
    let changed: (payload: unknown) => void = () => {};
    const channel = {
      on: vi.fn((_kind: string, _filter: unknown, handler: typeof changed) => {
        changed = handler;
        return channel;
      }),
      subscribe: vi.fn(() => channel),
    };
    Object.assign(supabase, { channel: vi.fn(() => channel), removeChannel: vi.fn() });
    const onTime = vi.fn();
    const onSettings = vi.fn();
    subscribeToClock('c1', onTime, onSettings);
    changed({ new: { game_seconds: 60, settings: { allowItemGifting: false } } });
    expect(onTime).toHaveBeenCalledWith(60);
    expect(onSettings).toHaveBeenCalledWith({ ...DEFAULT_SETTINGS, allowItemGifting: false });
    // a row without its settings must not reset the rules to their defaults
    changed({ new: { game_seconds: 120 } });
    expect(onSettings).toHaveBeenCalledTimes(1);
  });
});
