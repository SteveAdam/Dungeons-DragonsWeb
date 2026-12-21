-- =====================================================================
-- 0039 (ticket P5-4): combats, their combatants, the combat log, and idempotent actions.
--
-- Every change goes through the combat Edge Function, which works out the rules with the shared engine and hands
-- the result to combat_commit below, in one transaction: the version check (optimistic lock), the idempotency key,
-- the rows, the log entries, the mirror onto character sheets, and the broadcast.
--
-- Who reads what:
--   DMs           everything, directly or through get_combat_dm
--   players       nothing directly; get_combat_view gives a masked snapshot (spectators get the same)
--   service role  the Edge Function: combat_commit and plain reads
-- =====================================================================

create table public.combats (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  map_id uuid references public.maps (id) on delete set null,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  status text not null default 'setup' check (status in ('setup', 'active', 'ended')),
  round int not null default 0 check (round >= 0),
  turn_index int not null default 0 check (turn_index >= 0),
  -- combatant ids in initiative order, fixed when the combat starts (P5-1 sortInitiative)
  turn_order uuid[] not null default '{}',
  -- Weapon Mastery marks that outlast the attack (Sap, Slow, Vex), with the turn boundary that ends them
  marks jsonb not null default '[]' check (jsonb_typeof(marks) = 'array'),
  version int not null default 1 check (version >= 1),
  grid jsonb not null default '{"squareFt": 5, "pxPerSquare": 70}' check (jsonb_typeof(grid) = 'object'),
  settings jsonb not null default '{"showMonsterOdds": true, "groupedInitiative": false, "diagonalRule": "chebyshev"}'
    check (jsonb_typeof(settings) = 'object'),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  ended_at timestamptz
);
create index combats_campaign_idx on public.combats (campaign_id, created_at desc);

create table public.combatants (
  id uuid primary key default gen_random_uuid(),
  combat_id uuid not null references public.combats (id) on delete cascade,
  kind text not null check (kind in ('character', 'monster', 'npc')),
  character_id uuid references public.characters (id) on delete set null,
  -- 'srd:<id>' or 'custom:<uuid>'
  monster_ref text check (char_length(monster_ref) between 1 and 140),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  side text not null check (side in ('party', 'enemy', 'neutral')),
  size text not null default 'medium' check (size in ('tiny', 'small', 'medium', 'large', 'huge', 'gargantuan')),
  initiative int check (initiative between -20 and 60),
  -- the DM's order among tied combatants (lower first)
  initiative_order int,
  init_bonus int not null default 0 check (init_bonus between -20 and 40),
  dex_score int not null default 10 check (dex_score between 1 and 30),
  x int,
  y int,
  hp_current int not null check (hp_current >= 0),
  hp_max int not null check (hp_max >= 0),
  hp_temp int not null default 0 check (hp_temp >= 0),
  ac int not null check (ac between 0 and 40),
  speed int not null default 30 check (speed >= 0),
  conditions jsonb not null default '[]' check (jsonb_typeof(conditions) = 'array'),
  concentration jsonb check (concentration is null or jsonb_typeof(concentration) = 'object'),
  death_saves jsonb check (death_saves is null or jsonb_typeof(death_saves) = 'object'),
  -- the turn's action economy (P5-1 TurnResources)
  resources jsonb not null default '{}' check (jsonb_typeof(resources) = 'object'),
  hidden boolean not null default false,
  defeated boolean not null default false,
  removed boolean not null default false,
  check (hp_current <= hp_max)
);
create index combatants_combat_idx on public.combatants (combat_id);
create index combatants_character_idx on public.combatants (character_id) where character_id is not null;

create table public.combatant_secrets (
  combatant_id uuid primary key references public.combatants (id) on delete cascade,
  stat_block jsonb check (stat_block is null or jsonb_typeof(stat_block) = 'object'),
  notes text not null default '' check (char_length(notes) <= 4000)
);

create table public.combat_log (
  id uuid primary key default gen_random_uuid(),
  combat_id uuid not null references public.combats (id) on delete cascade,
  seq int not null check (seq >= 1),
  kind text not null check (char_length(kind) between 1 and 40),
  payload jsonb not null default '{}' check (jsonb_typeof(payload) = 'object'),
  visibility text not null check (visibility in ('public', 'dm')),
  roll_id uuid references public.rolls (id) on delete set null,
  actor_user_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (combat_id, seq)
);

create table public.combat_actions (
  combat_id uuid not null references public.combats (id) on delete cascade,
  key text not null check (char_length(key) between 8 and 100),
  action text not null,
  result jsonb not null default '{}',
  -- what undo_last restores: the combat and the combatants as they were, and the combatants the action added
  before jsonb,
  undo_of text,
  undone boolean not null default false,
  actor_user_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (combat_id, key)
);
create index combat_actions_recent_idx on public.combat_actions (combat_id, created_at desc);

-- THE LOG IS APPEND-ONLY ----------------------------------------------------------
-- Rows go only when their combat has gone (the cascade from a deleted campaign or combat).
create function public.combat_log_append_only() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from combats where id = old.combat_id) then
    return old;
  end if;
  -- the roll a line points to can be removed with its campaign
  if tg_op = 'UPDATE' and old.roll_id is not null and new.roll_id is null
     and to_jsonb(new) - 'roll_id' = to_jsonb(old) - 'roll_id' then
    return new;
  end if;
  raise exception 'The combat log is append-only: entries cannot be changed or deleted';
end $$;
create trigger combat_log_append_only_trg before update or delete on public.combat_log
  for each row execute function public.combat_log_append_only();
create function public.combat_log_no_truncate() returns trigger
language plpgsql set search_path = public as $$
begin
  raise exception 'The combat log is append-only: entries cannot be changed or deleted';
end $$;
create trigger combat_log_no_truncate_trg before truncate on public.combat_log
  for each statement execute function public.combat_log_no_truncate();

-- ROW LEVEL SECURITY ---------------------------------------------------------------
create function public.combat_campaign(c uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select campaign_id from combats where id = c
$$;
create function public.combatant_campaign(c uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select co.campaign_id from combatants cb join combats co on co.id = cb.combat_id where cb.id = c
$$;

alter table public.combats enable row level security;
alter table public.combatants enable row level security;
alter table public.combatant_secrets enable row level security;
alter table public.combat_log enable row level security;
alter table public.combat_actions enable row level security;

create policy "dms run combats" on public.combats for all to authenticated
  using (is_dm(campaign_id)) with check (is_dm(campaign_id));
create policy "dms run combatants" on public.combatants for all to authenticated
  using (is_dm(combat_campaign(combat_id))) with check (is_dm(combat_campaign(combat_id)));
create policy "dms read and write secrets" on public.combatant_secrets for all to authenticated
  using (is_dm(combatant_campaign(combatant_id))) with check (is_dm(combatant_campaign(combatant_id)));
create policy "dms read the log" on public.combat_log for select to authenticated
  using (is_dm(combat_campaign(combat_id)));
create policy "dms add to the log" on public.combat_log for insert to authenticated
  with check (is_dm(combat_campaign(combat_id)) and actor_user_id = auth.uid());
create policy "dms read actions" on public.combat_actions for select to authenticated
  using (is_dm(combat_campaign(combat_id)));

revoke all on public.combats, public.combatants, public.combatant_secrets, public.combat_log, public.combat_actions
  from anon;
revoke update, delete, truncate on public.combat_log from authenticated;
revoke insert, update, delete, truncate on public.combat_actions from authenticated;

-- WHAT PLAYERS SEE ---------------------------------------------------------------
-- The engine's health bands (P5-2 healthBand), for monsters.
create function public.health_band(p_hp int, p_max int) returns text
language sql immutable set search_path = public as $$
  select case
    when p_hp <= 0 or p_max <= 0 then 'down'
    when p_hp >= p_max then 'unhurt'
    when p_hp * 2 > p_max then 'wounded'
    when p_hp * 4 > p_max then 'bloodied'
    else 'near_death'
  end
$$;

-- A masked snapshot for anyone in the campaign. Hidden and removed combatants are left out. Characters show their
-- numbers to the table (the party knows each other's hit points); the owner also sees armour class, speed and the
-- action economy. Monsters and NPCs show a health band only: never hit points, armour class, stat blocks or notes.
-- Only public log entries are included.
create function public.get_combat_view(p_combat uuid) returns jsonb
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
            'hp', cb.hp_current, 'hpMax', cb.hp_max, 'hpTemp', cb.hp_temp,
            'deathSaves', cb.death_saves, 'mine', ch.owner_id = me)
            || case when ch.owner_id = me then jsonb_build_object(
                 'ac', cb.ac, 'speed', cb.speed, 'concentration', cb.concentration, 'resources', cb.resources)
               else '{}'::jsonb end
          else jsonb_build_object('healthBand', health_band(cb.hp_current, cb.hp_max), 'mine', false)
        end as v
        from combatants cb left join characters ch on ch.id = cb.character_id
        where cb.combat_id = c.id and not cb.hidden and not cb.removed
      ) rows), '[]'::jsonb),
    'log', coalesce((
      select jsonb_agg(jsonb_build_object('seq', l.seq, 'kind', l.kind, 'payload', l.payload, 'createdAt', l.created_at)
                       order by l.seq)
      from (select * from combat_log where combat_id = c.id and visibility = 'public' order by seq desc limit 200) l
    ), '[]'::jsonb)
  );
end $$;

-- Everything, for the DM screen.
create function public.get_combat_dm(p_combat uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c combats;
begin
  select * into c from combats where id = p_combat;
  if c.id is null or not is_dm(c.campaign_id) then
    raise exception 'Only the DM can see this' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'combat', to_jsonb(c),
    'combatants', coalesce((
      select jsonb_agg(to_jsonb(cb) || jsonb_build_object('statBlock', s.stat_block, 'notes', coalesce(s.notes, ''))
                       order by coalesce(array_position(c.turn_order, cb.id), 9999), cb.name)
      from combatants cb left join combatant_secrets s on s.combatant_id = cb.id where cb.combat_id = c.id), '[]'::jsonb),
    'log', coalesce((
      select jsonb_agg(to_jsonb(l) order by l.seq)
      from (select * from combat_log where combat_id = c.id order by seq desc limit 500) l), '[]'::jsonb),
    'canUndo', exists (
      select 1 from (select * from combat_actions where combat_id = c.id order by created_at desc limit 1) a
      where a.undo_of is null and not a.undone and a.before is not null)
  );
end $$;

-- THE EDGE FUNCTION'S ONE WRITE ----------------------------------------------------
-- Applies one action of the combat function. Returns { status, version, result }:
--   duplicate  the key was used before: result is the stored result, nothing is written
--   conflict   the version is not the expected one (the function answers 409 and the client refetches)
--   missing    no such combat in that campaign
--   ok         written; the version went up by one and the campaign channel heard about it
create function public.combat_commit(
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

  -- while the combat runs, a character's hit points, conditions and death saves follow its combatant
  select * into c from combats where id = p_combat;
  if c.status = 'active' then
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

revoke execute on function public.combat_log_append_only(), public.combat_log_no_truncate() from public, anon, authenticated;
revoke execute on function public.combat_campaign(uuid), public.combatant_campaign(uuid) from public, anon;
grant execute on function public.combat_campaign(uuid), public.combatant_campaign(uuid) to authenticated;
revoke execute on function public.get_combat_view(uuid), public.get_combat_dm(uuid) from public, anon;
grant execute on function public.get_combat_view(uuid), public.get_combat_dm(uuid) to authenticated;
revoke execute on function public.combat_commit(uuid, uuid, uuid, text, text, int, jsonb, jsonb, jsonb, uuid[], jsonb,
                                                jsonb, jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function public.combat_commit(uuid, uuid, uuid, text, text, int, jsonb, jsonb, jsonb, uuid[], jsonb,
                                               jsonb, jsonb, jsonb, text) to service_role;
grant select on public.combats, public.combatants, public.combatant_secrets, public.combat_log, public.combat_actions
  to service_role;
