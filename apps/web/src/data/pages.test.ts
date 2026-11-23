import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '../lib/supabase';
import { fakeQuery } from '../test/fakeQuery';
import {
  appendToSession,
  cleanTags,
  createPage,
  listLinkTargets,
  PageConflict,
  savePage,
  saveEntityPage,
} from './pages';

vi.mock('../lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn(), auth: { getSession: vi.fn() } } }));

const from = (result: { data: unknown; error: unknown }) => {
  const q = fakeQuery(result);
  vi.mocked(supabase.from).mockReturnValueOnce(q as never);
  return q;
};
beforeEach(() => vi.clearAllMocks());

const row = {
  id: 'g1',
  campaign_id: 'c1',
  kind: 'session',
  title: 'The harbour burns',
  body: 'Fog.',
  tags: ['harbour'],
  visible_to_players: true,
  folder_id: null,
  session_no: 12,
  real_date: '2026-10-10',
  ingame_day: 40,
  ingame_date: null,
  attendees: ['ch1'],
  updated_at: '2026-11-23T10:00:00.123456+00:00',
};

describe('savePage: autosave with a conflict check', () => {
  it('saves only the version it was opened at', async () => {
    const q = from({ data: [{ ...row, body: 'Fog lifted.', updated_at: '2026-11-23T10:00:05+00:00' }], error: null });
    const saved = await savePage('g1', { body: 'Fog lifted.' }, row.updated_at);
    expect(q.update).toHaveBeenCalledWith({ body: 'Fog lifted.' });
    expect(q.eq).toHaveBeenCalledWith('id', 'g1');
    expect(q.eq).toHaveBeenCalledWith('updated_at', row.updated_at);
    expect(saved).toMatchObject({ body: 'Fog lifted.', sessionNo: 12, attendees: ['ch1'] });
  });

  it('when the page changed elsewhere, throws a conflict carrying the saved version', async () => {
    from({ data: [], error: null });
    from({ data: { title: 'The harbour burns', body: 'Theirs.', updated_at: 'later' }, error: null });
    const result = savePage('g1', { body: 'Mine.' }, row.updated_at);
    await expect(result).rejects.toBeInstanceOf(PageConflict);
    await expect(result).rejects.toMatchObject({ current: { body: 'Theirs.', updatedAt: 'later' } });
  });

  it('a title clash says what has the name', async () => {
    from({
      data: null,
      error: { code: '23505', message: 'An entity in this campaign is already called "Mira"' },
    });
    await expect(createPage('c1', { title: 'Mira' })).rejects.toMatchObject({
      kind: 'validation',
      message:
        'An entity in this campaign is already called "Mira". Page titles and entity names must differ, so a [[link]] finds one.',
    });
  });

  it('refuses an empty title before asking the server', async () => {
    await expect(savePage('g1', { title: '  ' }, 'x')).rejects.toMatchObject({ kind: 'validation' });
    expect(supabase.from).not.toHaveBeenCalled();
  });
});

describe('entity pages', () => {
  it('the first save creates the page; a later one checks the version', async () => {
    const insert = from({ data: [{ body: 'Pilot.', updated_at: 't1' }], error: null });
    expect(await saveEntityPage('e1', 'c1', 'Pilot.', null)).toEqual({ body: 'Pilot.', updatedAt: 't1' });
    expect(insert.insert).toHaveBeenCalledWith({ entity_id: 'e1', campaign_id: 'c1', body: 'Pilot.' });
    const update = from({ data: [{ body: 'Harbour pilot.', updated_at: 't2' }], error: null });
    await saveEntityPage('e1', 'c1', 'Harbour pilot.', 't1');
    expect(update.eq).toHaveBeenCalledWith('updated_at', 't1');
  });

  it('two first saves at once: the second meets a conflict, not an error', async () => {
    from({ data: null, error: { code: '23505', message: 'duplicate key' } });
    from({ data: { body: 'Theirs.', updated_at: 't9' }, error: null });
    await expect(saveEntityPage('e1', 'c1', 'Mine.', null)).rejects.toMatchObject({
      current: { body: 'Theirs.', updatedAt: 't9' },
    });
  });
});

describe('links and session logs', () => {
  it('reads link targets', async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({
      data: [{ name: 'Port Vellum', kind: 'pin', id: 'p1', subtype: 'location', map_id: 'm1' }],
      error: null,
    } as never);
    expect(await listLinkTargets('c1')).toEqual([
      { name: 'Port Vellum', kind: 'pin', id: 'p1', subtype: 'location', mapId: 'm1' },
    ]);
    expect(supabase.rpc).toHaveBeenCalledWith('link_targets', { p_campaign: 'c1' });
  });

  it('appends to a session log on the server', async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({ data: 't', error: null } as never);
    await appendToSession('g1', '  Mira: "Mind the roots."  ');
    expect(supabase.rpc).toHaveBeenCalledWith('append_to_session', { p_page: 'g1', p_text: 'Mira: "Mind the roots."' });
  });

  it('tags are trimmed, lower-cased and unique', () => {
    expect(cleanTags([' Harbour', 'act 2', 'harbour', ''])).toEqual(['harbour', 'act 2']);
  });
});
