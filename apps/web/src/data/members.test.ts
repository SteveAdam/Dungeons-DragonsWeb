import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '../lib/supabase';
import { fakeQuery } from '../test/fakeQuery';
import { getMyRole, listMembers, markSeen, removeMember, setMemberRole } from './members';

vi.mock('../lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn(), auth: { getSession: vi.fn() } } }));

const from = (result: { data: unknown; error: unknown }) => {
  const q = fakeQuery(result);
  vi.mocked(supabase.from).mockReturnValueOnce(q as never);
  return q;
};
beforeEach(() => vi.clearAllMocks());

describe('listMembers', () => {
  const rows = [
    { user_id: 'u-player2', role: 'player', joined_at: '2026-10-18T12:00:00Z' },
    { user_id: 'u-dm', role: 'dm', joined_at: '2026-10-18T10:00:00Z' },
    { user_id: 'u-player1', role: 'player', joined_at: '2026-10-18T11:00:00Z' },
  ];
  const profiles = [
    { id: 'u-dm', display_name: 'Dungeon Dan', avatar_url: 'https://cdn.example/dan.png' },
    { id: 'u-player1', display_name: '  ', avatar_url: null },
  ];

  it('joins members with their profiles and puts the DM first, then by join time', async () => {
    from({ data: rows, error: null });
    const profileQuery = from({ data: profiles, error: null });
    const members = await listMembers('c1');
    expect(members.map(m => m.userId)).toEqual(['u-dm', 'u-player1', 'u-player2']);
    expect(members[0]).toMatchObject({
      role: 'dm',
      displayName: 'Dungeon Dan',
      avatarUrl: 'https://cdn.example/dan.png',
    });
    expect(profileQuery.in).toHaveBeenCalledWith('id', ['u-player2', 'u-dm', 'u-player1']);
  });
  it('falls back to "Adventurer" when there is no usable name', async () => {
    from({ data: rows, error: null });
    from({ data: profiles, error: null });
    const members = await listMembers('c1');
    expect(members.find(m => m.userId === 'u-player1')?.displayName).toBe('Adventurer');
    expect(members.find(m => m.userId === 'u-player2')?.displayName).toBe('Adventurer');
  });
  it('returns an empty list without asking for profiles when there are no members', async () => {
    from({ data: [], error: null });
    expect(await listMembers('c1')).toEqual([]);
    expect(supabase.from).toHaveBeenCalledTimes(1);
  });
  it('reports a failure of either query', async () => {
    from({ data: null, error: { message: 'Failed to fetch' } });
    await expect(listMembers('c1')).rejects.toMatchObject({ kind: 'network' });
    from({ data: rows, error: null });
    from({ data: null, error: { message: 'Failed to fetch' } });
    await expect(listMembers('c1')).rejects.toMatchObject({ kind: 'network' });
  });
});

describe('getMyRole', () => {
  const signedIn = () =>
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: { user: { id: 'u1' } } } } as never);

  it('returns my role', async () => {
    signedIn();
    const q = from({ data: { role: 'dm' }, error: null });
    expect(await getMyRole('c1')).toBe('dm');
    expect(q.eq).toHaveBeenCalledWith('user_id', 'u1');
  });
  it('returns null when I am not a member', async () => {
    signedIn();
    from({ data: null, error: null });
    expect(await getMyRole('c1')).toBeNull();
  });
  it('fails clearly when signed out', async () => {
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: null } } as never);
    await expect(getMyRole('c1')).rejects.toMatchObject({ kind: 'signed-out' });
  });
});

describe('removeMember', () => {
  it('deletes the membership row and checks one row went', async () => {
    const q = from({ data: [{ user_id: 'u-pia' }], error: null });
    await removeMember('c1', 'u-pia');
    expect(supabase.from).toHaveBeenCalledWith('members');
    expect(q.delete).toHaveBeenCalled();
    expect(q.eq).toHaveBeenCalledWith('campaign_id', 'c1');
    expect(q.eq).toHaveBeenCalledWith('user_id', 'u-pia');
  });
  it('treats "nothing deleted" as not allowed (row level security hides rows)', async () => {
    from({ data: [], error: null });
    await expect(removeMember('c1', 'u-pia')).rejects.toMatchObject({ kind: 'forbidden' });
  });
  it('explains the last-DM rule in plain words', async () => {
    from({ data: null, error: { code: 'P0001', message: 'A campaign must keep at least one DM' } });
    await expect(removeMember('c1', 'u-dm')).rejects.toMatchObject({
      kind: 'validation',
      message: 'A campaign must keep at least one DM.',
    });
  });
});

describe('spectators and last seen (P4-10)', () => {
  it('reads the role and the time, with spectators after players', async () => {
    from({
      data: [
        { user_id: 'u-sam', role: 'spectator', joined_at: '2026-01-01', last_seen_at: null },
        { user_id: 'u-pia', role: 'player', joined_at: '2026-01-02', last_seen_at: '2026-02-01' },
      ],
      error: null,
    });
    from({ data: [], error: null });
    expect((await listMembers('c1')).map(m => [m.userId, m.role, m.lastSeenAt])).toEqual([
      ['u-pia', 'player', '2026-02-01'],
      ['u-sam', 'spectator', null],
    ]);
  });

  it('says what to do when the owner is removed', async () => {
    from({ data: null, error: { code: 'P0001', message: 'The owner stays a DM: transfer the campaign first' } });
    await expect(removeMember('c1', 'u-dm')).rejects.toMatchObject({
      message: 'The owner cannot be removed. Transfer the campaign first.',
    });
  });

  it('changes a role and marks me as seen through the database', async () => {
    vi.mocked(supabase.rpc).mockReturnValue(fakeQuery({ data: null, error: null }) as never);
    await setMemberRole('c1', 'u-pia', 'spectator');
    expect(supabase.rpc).toHaveBeenCalledWith('set_member_role', {
      p_campaign: 'c1',
      p_user: 'u-pia',
      p_role: 'spectator',
    });
    await markSeen('c1');
    expect(supabase.rpc).toHaveBeenCalledWith('mark_seen', { p_campaign: 'c1' });
  });
});
