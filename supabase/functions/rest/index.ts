// P6-3: the rest Edge Function. The logic is in handler.ts; this file connects it to the database.
//
// It reads with the service role (the caller's token is checked first, and handler.ts decides what they may do). It
// writes rest_requests directly with the service role (players and DMs cannot), and ends a rest through
// public.rest_finish, which only the service role may execute. The random encounter roll is made with the caller's
// own token: public.roll_random_encounter checks they are the DM.
import { createClient } from '@supabase/supabase-js';
import { handle, type RestDeps, type RestRequest } from './handler.ts';
import { logged } from '../_shared/log.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const asCaller = (token: string) =>
  createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

function orThrow<T>({ data, error }: { data: T; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data;
}

type Row = Record<string, unknown>;

const requestOf = (r: Row): RestRequest => ({
  id: r.id as string,
  campaignId: r.campaign_id as string,
  groupId: (r.group_id as string | null) ?? null,
  characterId: (r.character_id as string | null) ?? null,
  kind: r.kind as RestRequest['kind'],
  requestedBy: r.requested_by as string,
  status: r.status as RestRequest['status'],
  note: (r.note as string) ?? '',
  moveClock: r.move_clock as boolean,
  members: (r.members as string[] | null) ?? [],
  hitDiceChoices: (r.hit_dice_choices as Record<string, number> | null) ?? {},
  startedAtSeconds: r.started_at_seconds === null ? null : Number(r.started_at_seconds),
  dueAt: (r.due_at as string | null) ?? null,
  createdAt: r.created_at as string,
});

const UNDER_WAY_COMBAT = ['setup', 'active'];

/** A fair 1..sides: whole bytes, with the top of the range thrown away so every face is equally likely. */
function randomInt(sides: number): number {
  const limit = Math.floor(0x100000000 / sides) * sides;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return (buf[0] % sides) + 1;
  }
}

const deps: RestDeps = {
  async userFromToken(token) {
    const { data, error } = await admin.auth.getUser(token);
    return error ? null : (data.user?.id ?? null);
  },
  async roleIn(campaignId, userId) {
    return orThrow(await admin.rpc('member_role', { p_campaign: campaignId, p_user: userId })) as
      'dm' | 'player' | 'spectator' | null;
  },
  async loadGroup(groupId) {
    const row = orThrow(
      await admin
        .from('party_groups')
        .select('id, campaign_id, name, region_id, party_group_members(character_id)')
        .eq('id', groupId)
        .maybeSingle(),
    ) as Row | null;
    return row
      ? {
          id: row.id as string,
          campaignId: row.campaign_id as string,
          name: row.name as string,
          regionId: (row.region_id as string | null) ?? null,
          memberIds: ((row.party_group_members as { character_id: string }[] | null) ?? []).map(m => m.character_id),
        }
      : null;
  },
  async groupOf(characterId) {
    const row = orThrow(
      await admin.from('party_group_members').select('group_id').eq('character_id', characterId).maybeSingle(),
    ) as { group_id: string } | null;
    return row?.group_id ?? null;
  },
  async loadCharacters(ids) {
    if (ids.length === 0) return [];
    const rows = orThrow(
      await admin.from('characters').select('id, campaign_id, owner_id, name, sheet, exhaustion').in('id', ids),
    ) as Row[];
    return rows.map(r => ({
      id: r.id as string,
      campaignId: r.campaign_id as string,
      ownerId: (r.owner_id as string | null) ?? null,
      name: r.name as string,
      sheet: r.sheet,
      exhaustion: (r.exhaustion as number) ?? 0,
    }));
  },
  async loadRequest(id) {
    const row = orThrow(await admin.from('rest_requests').select('*').eq('id', id).maybeSingle()) as Row | null;
    return row ? requestOf(row) : null;
  },
  async inCombat(characterIds) {
    if (characterIds.length === 0) return [];
    const rows = orThrow(
      await admin
        .from('combatants')
        .select('character_id, removed, combats!inner(status)')
        .in('character_id', characterIds)
        .in('combats.status', UNDER_WAY_COMBAT),
    ) as { character_id: string; removed: boolean }[];
    return [...new Set(rows.filter(r => !r.removed).map(r => r.character_id))];
  },
  async busyElsewhere(campaignId, groupId, characterIds) {
    const notes: string[] = [];
    const spot = orThrow(
      await admin
        .from('campaign_spotlight')
        .select('group_id, party_groups(name)')
        .eq('campaign_id', campaignId)
        .maybeSingle(),
    ) as { group_id: string | null; party_groups: { name: string } | null } | null;
    if (spot?.group_id && spot.group_id !== groupId) {
      notes.push(`${spot.party_groups?.name ?? 'Another group'} has the spotlight.`);
    }
    const combats = orThrow(
      await admin
        .from('combats')
        .select('name, combatants(character_id)')
        .eq('campaign_id', campaignId)
        .in('status', UNDER_WAY_COMBAT),
    ) as { name: string; combatants: { character_id: string | null }[] | null }[];
    for (const c of combats) {
      const ours = (c.combatants ?? []).some(x => x.character_id && characterIds.includes(x.character_id));
      if (!ours) notes.push(`The combat “${c.name}” is under way.`);
    }
    return notes;
  },
  async gameSeconds(campaignId) {
    const row = orThrow(await admin.from('campaigns').select('game_seconds').eq('id', campaignId).single()) as {
      game_seconds: number | string;
    };
    return Number(row.game_seconds);
  },
  async lastLongRests(characterIds) {
    if (characterIds.length === 0) return {};
    const rows = orThrow(
      await admin
        .from('rest_log')
        .select('character_ids, ended_at_seconds, results')
        .eq('kind', 'long')
        .eq('interrupted', false)
        .overlaps('character_ids', characterIds),
    ) as {
      character_ids: string[];
      ended_at_seconds: number | string;
      results: Record<string, { benefit?: string }>;
    }[];
    const last: Record<string, number> = {};
    for (const r of rows) {
      for (const id of r.character_ids) {
        if (!characterIds.includes(id) || r.results?.[id]?.benefit !== 'long') continue;
        last[id] = Math.max(last[id] ?? -Infinity, Number(r.ended_at_seconds));
      }
    }
    return last;
  },
  async shortRestsFree(campaignId) {
    const row = orThrow(await admin.from('campaigns').select('settings').eq('id', campaignId).single()) as {
      settings: { playersMayShortRestFreely?: unknown } | null;
    };
    return row.settings?.playersMayShortRestFreely === true;
  },
  async insertRequest(row) {
    const { data, error } = await admin.from('rest_requests').insert(row).select('*').single();
    return {
      data: data ? requestOf(data as Row) : null,
      error: error ? { code: error.code, message: error.message } : null,
    };
  },
  async updateRequest(id, from, patch) {
    const row = orThrow(
      await admin.from('rest_requests').update(patch).eq('id', id).in('status', from).select('*').maybeSingle(),
    ) as Row | null;
    return row ? requestOf(row) : null;
  },
  async finish(args) {
    const { data, error } = await admin.rpc('rest_finish', args);
    return { data, error: error ? { code: error.code, message: error.message } : null };
  },
  async rollEncounter(token, regionId) {
    const { data, error } = await asCaller(token).rpc('roll_random_encounter', { p_region: regionId });
    return { data, error: error ? { code: error.code, message: error.message } : null };
  },
  randomInt,
  now: () => new Date(),
};

Deno.serve(logged('rest', (req, log) => handle(req, { ...deps, log })));
