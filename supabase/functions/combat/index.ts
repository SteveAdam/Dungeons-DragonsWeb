// P5-4: the combat Edge Function. The logic is in handler.ts; this file connects it to the database.
//
// P5-10: the end of a combat reads the official Party and awards XP through public.award_xp as the DM.
// It reads with the service role (the caller's token is checked first, and handler.ts decides what they may do),
// and writes only through public.combat_commit and public.roll_d20, which only the service role may execute.
// P5-9: spell slots are spent with the caller's own token (public.cast_spell checks they own the character, or are
// its DM), so the sheet's rules for slots and prepared spells apply as they do outside a fight.
import { createClient } from '@supabase/supabase-js';
import {
  handle,
  type CombatDeps,
  type CombatantRecord,
  type CombatRecord,
  type MonsterBlock,
  type Snapshot,
} from './handler.ts';
import {
  speciesSenses,
  type AmbientSetting,
  type BattleFeature,
  type CombatSpell,
} from '../_shared/rules-engine/index.ts';
import type { MemberRole } from '../roll/handler.ts';
import { logged } from '../_shared/log.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function orThrow<T>({ data, error }: { data: T; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data;
}

type Row = Record<string, unknown>;

/** A client that acts as the caller: row-level security and the database's own checks apply. */
const asCaller = (token: string) =>
  createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

const combatOf = (r: Row): CombatRecord => ({
  id: r.id as string,
  campaignId: r.campaign_id as string,
  mapId: (r.map_id as string | null) ?? null,
  name: r.name as string,
  status: r.status as CombatRecord['status'],
  round: r.round as number,
  turnIndex: r.turn_index as number,
  turnOrder: (r.turn_order as string[] | null) ?? [],
  marks: (r.marks as CombatRecord['marks']) ?? [],
  version: r.version as number,
  grid: r.grid as CombatRecord['grid'],
  settings: { showMonsterOdds: true, groupedInitiative: false, diagonalRule: 'chebyshev', ...(r.settings as object) },
  startedAt: (r.started_at as string | null) ?? null,
  endedAt: (r.ended_at as string | null) ?? null,
});

export const combatantOf = (r: Row): CombatantRecord => ({
  id: r.id as string,
  kind: r.kind as CombatantRecord['kind'],
  characterId: (r.character_id as string | null) ?? null,
  monsterRef: (r.monster_ref as string | null) ?? null,
  name: r.name as string,
  side: r.side as CombatantRecord['side'],
  size: r.size as CombatantRecord['size'],
  initiative: (r.initiative as number | null) ?? null,
  initiativeOrder: (r.initiative_order as number | null) ?? null,
  initBonus: r.init_bonus as number,
  dexScore: r.dex_score as number,
  x: (r.x as number | null) ?? null,
  y: (r.y as number | null) ?? null,
  hpCurrent: r.hp_current as number,
  hpMax: r.hp_max as number,
  hpTemp: r.hp_temp as number,
  ac: r.ac as number,
  speed: r.speed as number,
  conditions: (r.conditions as CombatantRecord['conditions']) ?? [],
  concentration: (r.concentration as CombatantRecord['concentration']) ?? null,
  deathSaves: (r.death_saves as CombatantRecord['deathSaves']) ?? null,
  resources: (r.resources as CombatantRecord['resources']) ?? {},
  hidden: r.hidden as boolean,
  defeated: r.defeated as boolean,
  removed: r.removed as boolean,
  ownerId: ((r.characters as { owner_id: string | null } | null)?.owner_id as string | null) ?? null,
});

/** The row combat_commit writes (the owner is not stored: it is read from the character). */
export const rowOf = (c: CombatantRecord): Row => ({
  id: c.id,
  kind: c.kind,
  character_id: c.characterId,
  monster_ref: c.monsterRef,
  name: c.name,
  side: c.side,
  size: c.size,
  initiative: c.initiative,
  initiative_order: c.initiativeOrder,
  init_bonus: c.initBonus,
  dex_score: c.dexScore,
  x: c.x,
  y: c.y,
  hp_current: c.hpCurrent,
  hp_max: c.hpMax,
  hp_temp: c.hpTemp,
  ac: c.ac,
  speed: c.speed,
  conditions: c.conditions,
  concentration: c.concentration,
  death_saves: c.deathSaves,
  resources: c.resources,
  hidden: c.hidden,
  defeated: c.defeated,
  removed: c.removed,
});

/** A fair 1..sides: whole bytes, with the top of the range thrown away so every face is equally likely. */
function randomInt(sides: number): number {
  const limit = Math.floor(0x100000000 / sides) * sides;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return (buf[0] % sides) + 1;
  }
}

const deps: CombatDeps = {
  async userFromToken(token) {
    const { data, error } = await admin.auth.getUser(token);
    return error ? null : (data.user?.id ?? null);
  },
  async roleIn(campaignId, userId) {
    return orThrow(await admin.rpc('member_role', { p_campaign: campaignId, p_user: userId })) as MemberRole | null;
  },
  async loadCombat(combatId) {
    const combat = orThrow(await admin.from('combats').select('*').eq('id', combatId).maybeSingle());
    if (!combat) return null;
    const rows = orThrow(
      await admin.from('combatants').select('*, characters(owner_id)').eq('combat_id', combatId),
    ) as Row[];
    const ids = rows.map(r => r.id as string);
    const secrets = ids.length
      ? (orThrow(
          await admin.from('combatant_secrets').select('combatant_id, stat_block').in('combatant_id', ids),
        ) as Row[])
      : [];
    // P5-8: the terrain and obstacles on the combat's map
    const mapId = (combat as Row).map_id as string | null;
    const features = mapId
      ? (orThrow(await admin.from('battle_features').select('kind, points, cover_level').eq('map_id', mapId)) as Row[])
      : [];
    // P6-10: the map's ambient light and its light sources
    const [mapRow, lightRows] = mapId
      ? await Promise.all([
          admin.from('maps').select('ambient_light').eq('id', mapId).maybeSingle(),
          admin.from('map_lights').select('x, y, bright_ft, dim_ft').eq('map_id', mapId),
        ])
      : [null, null];
    const map = mapRow ? (orThrow(mapRow) as Row | null) : null;
    const lights = lightRows ? (orThrow(lightRows) as Row[]) : [];
    return {
      combat: combatOf(combat as Row),
      combatants: rows.map(combatantOf),
      statBlocks: Object.fromEntries(secrets.map(s => [s.combatant_id as string, s.stat_block as MonsterBlock | null])),
      features: features.map(f => ({
        kind: f.kind as BattleFeature['kind'],
        points: f.points as BattleFeature['points'],
        cover: (f.cover_level as BattleFeature['cover']) ?? null,
      })),
      ...(map
        ? {
            light: {
              ambient: map.ambient_light as AmbientSetting,
              lights: lights.map(l => ({
                x: Number(l.x),
                y: Number(l.y),
                brightFt: Number(l.bright_ft),
                dimFt: Number(l.dim_ft),
              })),
            },
          }
        : {}),
    };
  },
  async findAction(combatId, key) {
    const row = orThrow(
      await admin.from('combat_actions').select('result').eq('combat_id', combatId).eq('key', key).maybeSingle(),
    );
    return row ? { result: row.result } : null;
  },
  async lastAction(combatId) {
    const row = orThrow(
      await admin
        .from('combat_actions')
        .select('key, action, before, undo_of, undone')
        .eq('combat_id', combatId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    );
    return row
      ? {
          key: row.key,
          action: row.action,
          before: row.before as Snapshot | null,
          undoOf: row.undo_of,
          undone: row.undone,
        }
      : null;
  },
  async commit(a) {
    // stored as the handler's own records, which undo_last hands back to this commit
    const before = a.before;
    const data = orThrow(
      await admin.rpc('combat_commit', {
        p_combat: a.combatId,
        p_campaign: a.campaignId,
        p_actor: a.actor,
        p_key: a.key,
        p_action: a.action,
        p_expected_version: a.expectedVersion,
        p_create: a.create,
        p_combat_patch: a.patch,
        p_combatants: a.combatants.map(rowOf),
        p_delete: a.remove,
        p_secrets: a.secrets,
        p_log: a.log,
        p_result: a.result,
        p_before: before,
        p_undo_of: a.undoOf,
      }),
    ) as { status: string; version?: number; result?: unknown };
    return data as Awaited<ReturnType<CombatDeps['commit']>>;
  },
  async speciesSenses(speciesName) {
    const row = orThrow(
      await admin.from('srd_species').select('data').eq('name', speciesName).maybeSingle(),
    ) as Row | null;
    return row ? speciesSenses(row.data as { traits?: { name: string; description: string }[] }) : {};
  },
  async trapCheckPoints({ actor, mapId, points, characterId, who }) {
    const hit = orThrow(
      await admin.rpc('trap_check_points', {
        p_actor: actor,
        p_map: mapId,
        p_points: points,
        p_character: characterId,
        p_who: who,
      }),
    );
    return (hit ?? []) as string[];
  },
  async loadCharacter(characterId) {
    const row = orThrow(
      await admin
        .from('characters')
        .select('id, campaign_id, owner_id, name, sheet, xp, level_applied, conditions, exhaustion')
        .eq('id', characterId)
        .maybeSingle(),
    );
    return row
      ? {
          id: row.id,
          campaignId: row.campaign_id,
          ownerId: row.owner_id,
          name: row.name,
          sheet: row.sheet,
          xp: row.xp,
          levelApplied: row.level_applied,
          conditions: row.conditions,
          exhaustion: row.exhaustion,
        }
      : null;
  },
  async loadEffects(characterId) {
    return (
      orThrow(
        await admin
          .from('effects')
          .select('id, name, source, stat, mode, value, duration, concentration')
          .eq('character_id', characterId),
      ) ?? []
    );
  },
  async loadItems(characterId) {
    const rows = orThrow(
      await admin
        .from('items')
        .select('entity_id, kind, definition, weight, quantity, requires_attunement, equipped, attuned, entities(name)')
        .eq('owner_type', 'character')
        .eq('owner_id', characterId),
    );
    return (rows ?? []).map(r => ({
      id: r.entity_id,
      name: (r.entities as unknown as { name: string } | null)?.name ?? 'Item',
      kind: r.kind,
      definition: r.definition,
      weight: r.weight === null ? null : Number(r.weight),
      quantity: r.quantity,
      requiresAttunement: r.requires_attunement,
      equipped: r.equipped,
      attuned: r.attuned,
    }));
  },
  async gameSeconds(campaignId) {
    const row = orThrow(await admin.from('campaigns').select('game_seconds').eq('id', campaignId).single());
    return Number(row?.game_seconds ?? 0);
  },
  async loadInjuries(characterId) {
    const rows = orThrow(
      await admin
        .from('injuries')
        .select('id, character_id, name, body_part, consequences, status')
        .eq('character_id', characterId)
        .eq('status', 'active'),
    );
    return (rows ?? []).map(r => ({
      id: r.id,
      characterId: r.character_id,
      name: r.name,
      bodyPart: r.body_part,
      consequences: r.consequences,
      cures: [],
      status: 'active' as const,
    }));
  },
  async itemRequirements(campaignId) {
    const row = orThrow(await admin.from('campaigns').select('settings').eq('id', campaignId).single());
    return (row?.settings as { itemStatRequirements?: unknown } | null)?.itemStatRequirements !== false;
  },
  async loadMonster(ref, campaignId) {
    const [source, key] = [ref.slice(0, ref.indexOf(':')), ref.slice(ref.indexOf(':') + 1)];
    if (source === 'srd') {
      const row = orThrow(await admin.from('srd_monsters').select('data').eq('id', key).maybeSingle());
      return (row?.data as MonsterBlock | undefined) ?? null;
    }
    const row = orThrow(
      await admin
        .from('custom_content')
        .select('name, definition')
        .eq('id', key)
        .eq('campaign_id', campaignId)
        .eq('kind', 'monster')
        .maybeSingle(),
    );
    if (!row) return null;
    const d = row.definition as Partial<MonsterBlock>;
    if (!d.abilityScores || typeof d.armourClass !== 'number' || typeof d.hitPoints !== 'number') return null;
    return { size: ['Medium'], ...d, name: row.name } as MonsterBlock;
  },
  async rollD20(args) {
    const { data, error } = await admin.rpc('roll_d20', args);
    return { data, error: error ? { code: error.code, message: error.message } : null };
  },
  async loadSpell(name) {
    const row = orThrow(await admin.from('srd_spells').select('data').eq('name', name).maybeSingle());
    return row ? (row.data as CombatSpell) : null;
  },
  async spendSpell(token, args) {
    const { error } = await asCaller(token).rpc('cast_spell', {
      p_character: args.characterId,
      p_spell: args.spell,
      p_slot_level: args.slotLevel,
    });
    return error ? { code: error.code, message: error.message } : null;
  },
  async breakConcentration(token, characterId) {
    const { error } = await asCaller(token).rpc('break_concentration', { p_character: characterId });
    if (error) throw new Error(error.message);
  },
  async party(campaignId) {
    const { data: party, error } = await admin
      .from('parties')
      .select('entity_id')
      .eq('campaign_id', campaignId)
      .eq('is_official', true)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!party) return { partyId: null, members: 0 };
    const { count, error: e2 } = await admin
      .from('party_members')
      .select('character_id', { count: 'exact', head: true })
      .eq('party_id', party.entity_id);
    if (e2) throw new Error(e2.message);
    return { partyId: party.entity_id as string, members: count ?? 0 };
  },
  async awardXp(token, args) {
    const { error } = await asCaller(token).rpc('award_xp', {
      p_target_type: 'party',
      p_target_id: args.partyId,
      p_amount: args.amount,
      p_source: 'encounter',
      p_note: args.note,
    });
    return error ? { message: error.message } : null;
  },
  randomInt,
  newId: () => crypto.randomUUID(),
  now: () => new Date().toISOString(),
};

Deno.serve(logged('combat', (req, log) => handle(req, { ...deps, log })));
