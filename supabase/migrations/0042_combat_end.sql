-- P5-10: the downed flow, the end of a combat, and the history of combats.
--
-- 1. combat_commit mirrors the characters onto their sheets on the commit that ends the combat too (end_combat sends
--    every character), so the final hit points, temporary hit points, conditions and death state are kept.
-- 2. get_combat_view gives a character's death saves (the pips) only to its player. Other players see its hit points
--    (0: down) and the log, which says only that a save was made. A past combat is readable by the DM and by
--    players who had a character in it.
-- 3. list_combats: the DM's list of the campaign's combats; for a player, the combats their characters were in.
-- Everything else is as 0039_combat.sql and 0040_combat_view_rolls.sql made it.

create or replace function public.combat_commit(
  p_combat uuid,
  p_campaign uuid,
  p_actor uuid,
  p_key text,
  p_action text,
  p_expected_version int,
  p_create jsonb default null,
  p_combat_patch jsonb default '{}',
  p_combatants jsonb default '[]',
  p_delete uuid[] default '{}',
  p_secrets jsonb default '[]',
  p_log jsonb default '[]',
  p_result jsonb default '{}',
  p_before jsonb default null,
  p_undo_of text default null
) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  stored jsonb;
  current_version int;
  new_version int;
  inserted int;
  c combats;
  next_seq int;
begin
  if p_key is null or char_length(p_key) not between 8 and 100 then
    raise exception 'An idempotency key of 8 to 100 characters is needed' using errcode = '22023';
  end if;
  select result into stored from combat_actions where combat_id = p_combat and key = p_key;
  if found then
    return jsonb_build_object('status', 'duplicate', 'result', stored,
                              'version', (select version from combats where id = p_combat));
  end if;

  if p_create is not null then
    insert into combats (id, campaign_id, map_id, name, grid, settings, created_by)
    values (p_combat, p_campaign, nullif(p_create ->> 'map_id', '')::uuid, p_create ->> 'name',
            coalesce(p_create -> 'grid', '{"squareFt": 5, "pxPerSquare": 70}'),
            coalesce(p_create -> 'settings',
                     '{"showMonsterOdds": true, "groupedInitiative": false, "diagonalRule": "chebyshev"}'),
            p_actor)
    on conflict (id) do nothing;
    get diagnostics inserted = row_count;
    if inserted = 0 then
      return jsonb_build_object('status', 'conflict');
    end if;
    new_version := 1;
  else
    select version into current_version from combats where id = p_combat and campaign_id = p_campaign for update;
    if not found then
      return jsonb_build_object('status', 'missing');
    end if;
    if current_version <> p_expected_version then
      return jsonb_build_object('status', 'conflict', 'version', current_version);
    end if;
    update combats set
      name = coalesce(p_combat_patch ->> 'name', name),
      status = coalesce(p_combat_patch ->> 'status', status),
      round = coalesce((p_combat_patch ->> 'round')::int, round),
      turn_index = coalesce((p_combat_patch ->> 'turn_index')::int, turn_index),
      turn_order = coalesce((select array_agg(e::uuid) from jsonb_array_elements_text(p_combat_patch -> 'turn_order') e),
                            case when p_combat_patch ? 'turn_order' then '{}'::uuid[] end, turn_order),
      marks = coalesce(p_combat_patch -> 'marks', marks),
      settings = coalesce(p_combat_patch -> 'settings', settings),
      started_at = case when p_combat_patch ? 'started_at' then (p_combat_patch ->> 'started_at')::timestamptz else started_at end,
      ended_at = case when p_combat_patch ? 'ended_at' then (p_combat_patch ->> 'ended_at')::timestamptz else ended_at end,
      version = version + 1
    where id = p_combat
    returning version into new_version;
  end if;

  insert into combatants as t (id, combat_id, kind, character_id, monster_ref, name, side, size, initiative,
                               initiative_order, init_bonus, dex_score, x, y, hp_current, hp_max, hp_temp, ac, speed,
                               conditions, concentration, death_saves, resources, hidden, defeated, removed)
  select r.id, p_combat, r.kind, r.character_id, r.monster_ref, r.name, r.side, r.size, r.initiative,
         r.initiative_order, coalesce(r.init_bonus, 0), coalesce(r.dex_score, 10), r.x, r.y, r.hp_current, r.hp_max,
         coalesce(r.hp_temp, 0), r.ac, coalesce(r.speed, 30), coalesce(r.conditions, '[]'), r.concentration,
         r.death_saves, coalesce(r.resources, '{}'), coalesce(r.hidden, false), coalesce(r.defeated, false),
         coalesce(r.removed, false)
  from jsonb_populate_recordset(null::combatants, p_combatants) r
  on conflict (id) do update set
    name = excluded.name, side = excluded.side, size = excluded.size, initiative = excluded.initiative,
    initiative_order = excluded.initiative_order, init_bonus = excluded.init_bonus, dex_score = excluded.dex_score,
    x = excluded.x, y = excluded.y, hp_current = excluded.hp_current, hp_max = excluded.hp_max,
    hp_temp = excluded.hp_temp, ac = excluded.ac, speed = excluded.speed, conditions = excluded.conditions,
    concentration = excluded.concentration, death_saves = excluded.death_saves, resources = excluded.resources,
    hidden = excluded.hidden, defeated = excluded.defeated, removed = excluded.removed
  where t.combat_id = p_combat;

  delete from combatants where combat_id = p_combat and id = any(coalesce(p_delete, '{}'));

  insert into combatant_secrets (combatant_id, stat_block, notes)
  select (s ->> 'combatant_id')::uuid, s -> 'stat_block', coalesce(s ->> 'notes', '')
  from jsonb_array_elements(p_secrets) s
  where exists (select 1 from combatants where id = (s ->> 'combatant_id')::uuid and combat_id = p_combat)
  on conflict (combatant_id) do update set stat_block = excluded.stat_block, notes = excluded.notes;

  select coalesce(max(seq), 0) into next_seq from combat_log where combat_id = p_combat;
  insert into combat_log (combat_id, seq, kind, payload, visibility, roll_id, actor_user_id)
  select p_combat, next_seq + e.n, e.v ->> 'kind', coalesce(e.v -> 'payload', '{}'), coalesce(e.v ->> 'visibility', 'dm'),
         nullif(e.v ->> 'roll_id', '')::uuid, p_actor
  from jsonb_array_elements(p_log) with ordinality as e(v, n);

  insert into combat_actions (combat_id, key, action, result, before, undo_of, actor_user_id)
  values (p_combat, p_key, p_action, coalesce(p_result, '{}'), p_before, p_undo_of, p_actor);
  if p_undo_of is not null then
    update combat_actions set undone = true where combat_id = p_combat and key = p_undo_of;
  end if;

  -- while the combat runs, a character's hit points, conditions and death saves follow its combatant; P5-10: and on
  -- the commit that ends it (end_combat sends every character), so the sheets keep the final numbers
  select * into c from combats where id = p_combat;
  if c.status = 'active' or (c.status = 'ended' and p_action = 'end_combat') then
    update characters ch set
      sheet = jsonb_set(jsonb_set(jsonb_set(ch.sheet, '{hp}', coalesce(ch.sheet -> 'hp', '{}'), true),
                                  '{hp,current}', to_jsonb(cb.hp_current)),
                        '{hp,temp}', to_jsonb(cb.hp_temp))
              || jsonb_build_object('deathSaves', cb.death_saves),
      conditions = array(
        select e.x from jsonb_array_elements_text(cb.conditions) as e(x)
        where e.x in ('blinded', 'charmed', 'deafened', 'frightened', 'grappled', 'incapacitated', 'invisible',
                      'paralyzed', 'petrified', 'poisoned', 'prone', 'restrained', 'stunned', 'unconscious'))
    from combatants cb
    where cb.combat_id = p_combat and cb.character_id = ch.id
      and cb.id in (select (r ->> 'id')::uuid from jsonb_array_elements(p_combatants) r);
  end if;

  -- data never rides along: clients refetch through get_combat_view or get_combat_dm
  perform realtime.send(
    jsonb_build_object(
      'sender', '00000000-0000-0000-0000-000000000000',
      'senderRole', 'dm',
      'sentAt', to_char(clock_timestamp() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'data', jsonb_build_object('combatId', p_combat, 'version', new_version)),
    'combat_updated', 'campaign:' || p_campaign, true);

  return jsonb_build_object('status', 'ok', 'version', new_version, 'result', p_result);
end $$;

create or replace function public.get_combat_view(p_combat uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  c combats;
  me constant uuid := auth.uid();
  current_id uuid;
begin
  select * into c from combats where id = p_combat;
  if c.id is null or me is null or not is_member(c.campaign_id) then
    raise exception 'No such combat' using errcode = '42501';
  end if;
  -- P5-10: a past combat is history: a player reads it only if one of their characters fought in it
  if c.status = 'ended' and not is_dm(c.campaign_id) and not exists (
    select 1 from combatants cb join characters ch on ch.id = cb.character_id
    where cb.combat_id = c.id and ch.owner_id = me and not cb.hidden
  ) then
    raise exception 'No such combat' using errcode = '42501';
  end if;
  current_id := case when c.status = 'active' then c.turn_order[c.turn_index + 1] end;
  return jsonb_build_object(
    'combat', jsonb_build_object(
      'id', c.id, 'name', c.name, 'status', c.status, 'round', c.round, 'version', c.version, 'mapId', c.map_id,
      'grid', c.grid,
      'settings', jsonb_build_object(
        'showMonsterOdds', coalesce((c.settings ->> 'showMonsterOdds')::boolean, true),
        'diagonalRule', coalesce(c.settings ->> 'diagonalRule', 'chebyshev')),
      -- a hidden combatant's turn shows as nobody's
      'currentCombatantId', (select cb.id from combatants cb where cb.id = current_id and not cb.hidden)),
    'combatants', coalesce((
      select jsonb_agg(v order by v ->> 'orderIndex', v ->> 'name')
      from (
        select jsonb_build_object(
          'id', cb.id, 'kind', cb.kind, 'name', cb.name, 'side', cb.side, 'size', cb.size,
          'x', cb.x, 'y', cb.y, 'initiative', cb.initiative,
          'orderIndex', lpad(coalesce(array_position(c.turn_order, cb.id), 9999)::text, 4, '0'),
          'conditions', cb.conditions, 'defeated', cb.defeated, 'characterId', cb.character_id
        ) || case
          when cb.kind = 'character' then jsonb_build_object(
            'hp', cb.hp_current, 'hpMax', cb.hp_max, 'hpTemp', cb.hp_temp, 'mine', ch.owner_id = me)
            -- P5-10: the death save pips are for the character's player (and the DM's view); others see it is down
            || case when ch.owner_id = me then jsonb_build_object(
                 'ac', cb.ac, 'speed', cb.speed, 'concentration', cb.concentration, 'resources', cb.resources,
                 'deathSaves', cb.death_saves)
               else '{}'::jsonb end
          else jsonb_build_object('healthBand', health_band(cb.hp_current, cb.hp_max), 'mine', false)
        end as v
        from combatants cb left join characters ch on ch.id = cb.character_id
        where cb.combat_id = c.id and not cb.hidden and not cb.removed
      ) rows), '[]'::jsonb),
    'log', coalesce((
      select jsonb_agg(jsonb_build_object('seq', l.seq, 'kind', l.kind, 'payload', l.payload, 'createdAt', l.created_at,
                                          -- P5-6: the dice of a roll anyone may see; never its label (it may name a
                                          -- hidden combatant) and never a hidden roll
                                          'roll', (select jsonb_build_object('dice', r.dice, 'kept', r.kept,
                                                                             'bonus', r.bonus, 'total', r.total,
                                                                             'mode', r.mode)
                                                   from rolls r where r.id = l.roll_id and not r.hidden))
                       order by l.seq)
      from (select * from combat_log where combat_id = c.id and visibility = 'public' order by seq desc limit 200) l
    ), '[]'::jsonb)
  );
end $$;

create function public.list_combats(p_campaign uuid) returns table (
  id uuid, name text, status text, round int, started_at timestamptz, ended_at timestamptz, created_at timestamptz
)
language plpgsql stable security definer set search_path = public as $$
declare
  me constant uuid := auth.uid();
begin
  if me is null or not is_member(p_campaign) then
    raise exception 'No such campaign' using errcode = '42501';
  end if;
  return query
    select c.id, c.name, c.status, c.round, c.started_at, c.ended_at, c.created_at
    from combats c
    where c.campaign_id = p_campaign
      and (is_dm(p_campaign) or exists (
        select 1 from combatants cb join characters ch on ch.id = cb.character_id
        where cb.combat_id = c.id and ch.owner_id = me and not cb.hidden))
    order by coalesce(c.ended_at, c.started_at, c.created_at) desc;
end $$;

revoke execute on function public.list_combats(uuid) from public, anon;
grant execute on function public.list_combats(uuid) to authenticated;
