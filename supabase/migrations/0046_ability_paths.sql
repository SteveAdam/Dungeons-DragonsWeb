-- P6-5: ability paths. A character's road to a goal: requirements, steps the DM reveals and ticks off, and a reward
-- the server applies when the DM completes the path (rules-engine/src/paths.ts has the same rules, for the screens).
--
-- Players ask for a path (path_requests); the DM approves it (making the path, or a draft) or writes one directly.
-- Players never read the path tables: get_my_paths gives them their paths with the revealed steps only, never the
-- hidden ones, the secrets or the DM's notes. Completing a path is the DM's alone, and every change is written to
-- path_audit, which nobody can change or delete.
--
-- Standard mode follows the SRD: a spell reward must be on the class's list, and the character must have reached the
-- level at which the class first has a slot of the spell's level (srd_classes.firstSlotAt). Variant mode points at a
-- custom spell of the campaign (P3-6) and skips those rules.
--
-- Check steps reuse P4-6's check requests (request_step_check), as downtime does.
--
-- App rules (not in the SRD):
--   * A spell reward goes on the sheet's spells.granted list: always prepared, outside the prepared limit. Casting
--     granted spells from the sheet comes with the screens (P6-6).
--   * A feature reward is a note on the sheet (pathFeatures); an effect reward is a permanent effect.
--   * unlock_item clears the item's requirements; cure_injury is recorded for P6-7 (injuries) to act on.
--   * Steps are required unless marked optional. A path is 'ready' once every required step is done.
--   * A draft (status 'requested') is the DM's alone until it is opened; players see their request as approved.

-- VALIDATION --------------------------------------------------------------------------------------

create function public.path_goal_valid(g jsonb) returns boolean
language sql immutable set search_path = public as $$
  select coalesce(jsonb_typeof(g) = 'object'
    and g ->> 'kind' in ('spell', 'feature', 'item_use', 'custom')
    and char_length(btrim(coalesce(g ->> 'ref', '') || coalesce(g ->> 'text', ''))) > 0
    and char_length(coalesce(g ->> 'ref', '')) <= 200
    and char_length(coalesce(g ->> 'text', '')) <= 200, false)
$$;

-- one pending request per goal: the kind and the ref (or the text), case and spaces aside (goalKey in the engine)
create function public.path_goal_key(g jsonb) returns text
language sql immutable set search_path = public as $$
  select (g ->> 'kind') || ':' || regexp_replace(lower(btrim(coalesce(g ->> 'ref', g ->> 'text', ''))), '\s+', ' ', 'g')
$$;

create function public.path_requirements_valid(r jsonb) returns boolean
language sql immutable set search_path = public as $$
  select coalesce(jsonb_typeof(r) = 'array' and jsonb_array_length(r) <= 20 and not exists (
    select 1 from jsonb_array_elements(r) x
     where jsonb_typeof(x) <> 'object' or not case x ->> 'kind'
       when 'level_at_least' then jsonb_typeof(x -> 'level') = 'number' and (x ->> 'level')::numeric between 1 and 20
                                  and (x ->> 'level')::numeric = trunc((x ->> 'level')::numeric)
       when 'knows_spell' then char_length(btrim(coalesce(x ->> 'spell', ''))) between 1 and 120
       when 'ability_min' then x ->> 'ability' in ('str', 'dex', 'con', 'int', 'wis', 'cha')
                               and jsonb_typeof(x -> 'min') = 'number' and (x ->> 'min')::numeric between 1 and 30
                               and (x ->> 'min')::numeric = trunc((x ->> 'min')::numeric)
       when 'has_item' then char_length(btrim(coalesce(x ->> 'item', ''))) between 1 and 120
       when 'class_is' then char_length(btrim(coalesce(x ->> 'className', ''))) between 1 and 60
       else false end), false)
$$;

create function public.path_reward_valid(r jsonb) returns boolean
language sql immutable set search_path = public as $$
  select coalesce(jsonb_typeof(r) = 'object'
    and r ->> 'kind' in ('add_spell', 'grant_feature', 'apply_effect', 'unlock_item', 'cure_injury', 'custom')
    and jsonb_typeof(coalesce(r -> 'params', '{}')) = 'object', false)
$$;

-- TABLES ------------------------------------------------------------------------------------------

create table public.path_requests (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  character_id uuid not null references public.characters (id) on delete cascade,
  goal jsonb not null check (path_goal_valid(goal)),
  goal_key text not null,
  reason text not null default '' check (char_length(reason) <= 1000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  decision_note text not null default '' check (char_length(decision_note) <= 1000),
  path_id uuid,
  requested_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index path_requests_one_pending on public.path_requests (character_id, goal_key) where status = 'pending';
create index path_requests_campaign_idx on public.path_requests (campaign_id, created_at desc);

create table public.paths (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  character_id uuid not null references public.characters (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  goal jsonb not null check (path_goal_valid(goal)),
  mode text not null default 'standard' check (mode in ('standard', 'variant')),
  requirements jsonb not null default '[]' check (path_requirements_valid(requirements)),
  reward jsonb not null check (path_reward_valid(reward)),
  status text not null default 'active' check (status in ('requested', 'active', 'ready', 'completed', 'cancelled')),
  request_id uuid references public.path_requests (id) on delete set null,
  -- what completing it did: { spell?, featureName?, effectId?, itemId?, injury?, note }
  reward_result jsonb,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  completed_by uuid references auth.users (id) on delete set null
);
create index paths_character_idx on public.paths (character_id, created_at);
create index paths_campaign_idx on public.paths (campaign_id, status);
alter table public.path_requests
  add constraint path_requests_path_fk foreign key (path_id) references public.paths (id) on delete set null;

create table public.path_steps (
  id uuid primary key default gen_random_uuid(),
  path_id uuid not null references public.paths (id) on delete cascade,
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  position int not null default 0 check (position between 0 and 999),
  kind text not null check (kind in ('reach_level', 'know_spell', 'meet_npc', 'obtain_item', 'visit_place',
                                     'downtime_days', 'pass_check', 'complete_quest', 'dm_approval')),
  title text not null default '' check (char_length(title) <= 200),
  params jsonb not null default '{}' check (jsonb_typeof(params) = 'object'),
  state text not null default 'hidden' check (state in ('hidden', 'revealed', 'in_progress', 'done')),
  depends_on uuid[] not null default '{}' check (cardinality(depends_on) <= 20),
  optional boolean not null default false,
  check_request_id uuid references public.check_requests (id) on delete set null,
  -- { note, check?: { requestId, rollId, total, dc, success } }
  result jsonb,
  done_at timestamptz,
  done_by uuid references auth.users (id) on delete set null
);
create index path_steps_path_idx on public.path_steps (path_id, position);

create table public.path_secrets (
  path_id uuid primary key references public.paths (id) on delete cascade,
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  dm_notes text not null default '' check (char_length(dm_notes) <= 4000),
  hidden_details jsonb not null default '{}' check (jsonb_typeof(hidden_details) = 'object'),
  updated_at timestamptz not null default now()
);

-- append-only: plain ids (no foreign keys that would rewrite a row), and a trigger that refuses changes
create table public.path_audit (
  id bigint generated always as identity primary key,
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  path_id uuid,
  request_id uuid,
  character_id uuid not null,
  actor uuid default auth.uid(),
  action text not null check (action in ('requested', 'approved', 'declined', 'created', 'updated', 'step_revealed',
                                         'step_check', 'step_completed', 'opened', 'completed', 'cancelled')),
  details jsonb not null default '{}' check (jsonb_typeof(details) = 'object'),
  at timestamptz not null default now()
);
create index path_audit_campaign_idx on public.path_audit (campaign_id, at desc);
create index path_audit_path_idx on public.path_audit (path_id, at);

create function public.path_audit_frozen() returns trigger
language plpgsql set search_path = public as $$
begin
  -- the one way out: the campaign itself is being deleted (the cascade removes its log with it)
  if tg_op = 'DELETE' and not exists (select 1 from campaigns where id = old.campaign_id) then
    return old;
  end if;
  raise exception 'The path log cannot be changed' using errcode = '42501';
end $$;
create trigger path_audit_frozen before update or delete on public.path_audit
  for each row execute function public.path_audit_frozen();
create trigger path_audit_no_truncate before truncate on public.path_audit
  for each statement execute function public.path_audit_frozen();

-- every row belongs to its character's (or path's) campaign
create function public.path_rows_campaign() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_table_name in ('paths', 'path_requests') then
    if new.campaign_id is distinct from character_campaign(new.character_id) then
      raise exception 'The character is not in that campaign' using errcode = '23514';
    end if;
  elsif new.campaign_id is distinct from (select campaign_id from paths where id = new.path_id) then
    raise exception 'The path is not in that campaign' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger path_requests_campaign before insert or update on public.path_requests
  for each row execute function public.path_rows_campaign();
create trigger paths_campaign before insert or update on public.paths
  for each row execute function public.path_rows_campaign();
create trigger path_steps_campaign before insert or update on public.path_steps
  for each row execute function public.path_rows_campaign();
create trigger path_secrets_campaign before insert or update on public.path_secrets
  for each row execute function public.path_rows_campaign();

-- ACCESS ------------------------------------------------------------------------------------------

alter table public.path_requests enable row level security;
alter table public.paths enable row level security;
alter table public.path_steps enable row level security;
alter table public.path_secrets enable row level security;
alter table public.path_audit enable row level security;
revoke insert, update, delete, truncate on public.path_requests, public.paths, public.path_steps, public.path_secrets,
  public.path_audit from anon, authenticated;

create policy "read path requests" on public.path_requests for select to authenticated
  using (is_dm(campaign_id) or owns_character(character_id));
create policy "dm reads paths" on public.paths for select to authenticated using (is_dm(campaign_id));
create policy "dm reads path steps" on public.path_steps for select to authenticated using (is_dm(campaign_id));
create policy "dm reads path secrets" on public.path_secrets for select to authenticated using (is_dm(campaign_id));
create policy "dm reads the path log" on public.path_audit for select to authenticated using (is_dm(campaign_id));

-- the DM's screens follow every table; a player's follow their own requests (get_my_paths is refetched on those)
alter publication supabase_realtime add table public.path_requests, public.paths, public.path_steps;

-- As in 0045, plus the paths topic.
create or replace function public.realtime_can_read(p_topic text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  id_pattern constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  parts text[] := string_to_array(p_topic, ':');
begin
  if auth.uid() is null or p_topic is null then
    return false;
  end if;
  if p_topic ~ ('^(campaign|rolls|clock|rests|downtime|paths):' || id_pattern || '$') then
    return is_member(parts[2]::uuid);
  elsif p_topic ~ ('^dm:' || id_pattern || '$') then
    return is_dm(parts[2]::uuid);
  elsif p_topic ~ ('^user:' || id_pattern || ':' || id_pattern || '$') then
    return is_dm(parts[2]::uuid) or (parts[3]::uuid = auth.uid() and is_member(parts[2]::uuid));
  elsif p_topic ~ ('^discoveries:' || id_pattern || '$') then
    return exists (select 1 from party_groups g where g.id = parts[2]::uuid and is_member(g.campaign_id));
  end if;
  return false;
end $$;

-- HELPERS -----------------------------------------------------------------------------------------

create function public.path_log(
  p_campaign uuid, p_path uuid, p_request uuid, p_character uuid, p_action text, p_details jsonb default '{}'
) returns void
language sql security definer set search_path = public as $$
  insert into path_audit (campaign_id, path_id, request_id, character_id, action, details)
  values (p_campaign, p_path, p_request, p_character, p_action, coalesce(p_details, '{}'))
$$;

-- What the requirements are checked against (PathCharacter in the engine): class, applied level, base scores, every
-- spell the character can call on, and the names and SRD ids of what they carry.
create function public.path_character_facts(p_character uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'className', coalesce(c.sheet ->> 'className', ''),
    'level', c.level_applied,
    'abilityScores', coalesce(c.sheet -> 'abilityScores', '{}'),
    'knownSpells', (
      select coalesce(jsonb_agg(distinct s), '[]') from (
        select jsonb_array_elements_text(coalesce(c.sheet -> 'spells' -> 'cantrips', '[]')) s
        union select jsonb_array_elements_text(coalesce(c.sheet -> 'spells' -> 'prepared', '[]'))
        union select jsonb_array_elements_text(coalesce(c.sheet -> 'spells' -> 'spellbook', '[]'))
        union select g ->> 'name' from jsonb_array_elements(coalesce(c.sheet -> 'spells' -> 'granted', '[]')) g
      ) k where s is not null),
    'items', (
      select coalesce(jsonb_agg(distinct n), '[]') from (
        select e.name n from items i join entities e on e.id = i.entity_id
         where i.owner_type = 'character' and i.owner_id = c.id
        union select i.srd_ref from items i where i.owner_type = 'character' and i.owner_id = c.id
      ) k where n is not null))
  from characters c where c.id = p_character
$$;

-- Each requirement, met or not, with the actual value (evaluateRequirements in the engine).
create function public.path_requirement_results(p_requirements jsonb, p_facts jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
declare
  r jsonb;
  results jsonb := '[]';
  actual jsonb;
  met boolean;
begin
  for r in select x from jsonb_array_elements(coalesce(p_requirements, '[]')) x loop
    case r ->> 'kind'
      when 'level_at_least' then
        actual := to_jsonb(coalesce((p_facts ->> 'level')::int, 0));
        met := actual::int >= (r ->> 'level')::int;
      when 'knows_spell' then
        met := exists (select 1 from jsonb_array_elements_text(p_facts -> 'knownSpells') s
                        where lower(btrim(s)) = lower(btrim(r ->> 'spell')));
        actual := to_jsonb(met);
      when 'ability_min' then
        actual := to_jsonb(coalesce((p_facts -> 'abilityScores' ->> (r ->> 'ability'))::int, 0));
        met := actual::int >= (r ->> 'min')::int;
      when 'has_item' then
        met := exists (select 1 from jsonb_array_elements_text(p_facts -> 'items') s
                        where lower(btrim(s)) = lower(btrim(r ->> 'item')));
        actual := to_jsonb(met);
      when 'class_is' then
        actual := to_jsonb(p_facts ->> 'className');
        met := lower(btrim(p_facts ->> 'className')) = lower(btrim(r ->> 'className'));
      else
        actual := 'null';
        met := false;
    end case;
    results := results || jsonb_build_array(jsonb_build_object('requirement', r, 'met', met, 'actual', actual));
  end loop;
  return results;
end $$;

-- The path, locked, for the DM.
create function public.path_for_dm(p_path uuid) returns public.paths
language plpgsql security definer set search_path = public as $$
declare p paths;
begin
  select * into p from paths where id = p_path for update;
  if p.id is null then
    raise exception 'There is no such path' using errcode = 'P0002';
  end if;
  perform require_dm(p.campaign_id);
  return p;
end $$;

-- 'ready' once every required step is done; back to 'active' when one is not.
create function public.path_refresh_status(p_path uuid) returns void
language sql security definer set search_path = public as $$
  update paths p
     set status = case when exists (select 1 from path_steps s where s.path_id = p.id and not s.optional
                                                              and s.state <> 'done')
                       then 'active' else 'ready' end,
         updated_at = now()
   where p.id = p_path and p.status in ('active', 'ready')
$$;

-- Replaces a path's steps with the given list: a step with a known id is updated, one without an id is added, and
-- the path's other steps are removed. depends_on may name steps by id or, for new steps, by their 0-based index in
-- the list ("#2"). A done step keeps its state.
create function public.path_save_steps(p_path paths, p_steps jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  s jsonb;
  i int := 0;
  ids uuid[] := '{}';
  sid uuid;
  deps uuid[];
begin
  if p_steps is null then
    return;
  end if;
  if jsonb_typeof(p_steps) <> 'array' or jsonb_array_length(p_steps) > 50 then
    raise exception 'Steps are a list of at most 50' using errcode = '22023';
  end if;
  -- first pass: ids for every step, so dependencies can point forwards
  for s in select x from jsonb_array_elements(p_steps) x loop
    sid := nullif(s ->> 'id', '')::uuid;
    if sid is not null and not exists (select 1 from path_steps where id = sid and path_id = p_path.id) then
      raise exception 'That step is not on this path' using errcode = '22023';
    end if;
    ids := ids || coalesce(sid, gen_random_uuid());
  end loop;
  delete from path_steps where path_id = p_path.id and id <> all (ids);
  for s in select x from jsonb_array_elements(p_steps) x loop
    i := i + 1;
    select coalesce(array_agg(case when d like '#%' then ids[(substr(d, 2))::int + 1] else d::uuid end), '{}')
      into deps from jsonb_array_elements_text(coalesce(s -> 'dependsOn', '[]')) d;
    if ids[i] = any (deps) or exists (select 1 from unnest(deps) d where d is null or d <> all (ids)) then
      raise exception 'A step can only wait on other steps of this path' using errcode = '22023';
    end if;
    insert into path_steps (id, path_id, campaign_id, position, kind, title, params, state, depends_on, optional)
    values (ids[i], p_path.id, p_path.campaign_id, i - 1, s ->> 'kind', btrim(coalesce(s ->> 'title', '')),
            coalesce(s -> 'params', '{}'), coalesce(s ->> 'state', 'hidden'), deps,
            coalesce((s ->> 'optional')::boolean, false))
    on conflict (id) do update
       set position = excluded.position, kind = excluded.kind, title = excluded.title, params = excluded.params,
           state = case when path_steps.state = 'done' then 'done' else excluded.state end,
           depends_on = excluded.depends_on, optional = excluded.optional;
  end loop;
end $$;

-- Writes a new path for a character from { name, mode, requirements, reward, steps, dmNotes, hiddenDetails }.
create function public.path_insert(
  p_character uuid, p_goal jsonb, p_path jsonb, p_draft boolean, p_request uuid
) returns public.paths
language plpgsql security definer set search_path = public as $$
declare
  p paths;
  def jsonb := coalesce(p_path, '{}');
begin
  if jsonb_typeof(def) <> 'object' then
    raise exception 'The path is an object' using errcode = '22023';
  end if;
  insert into paths (campaign_id, character_id, name, goal, mode, requirements, reward, status, request_id)
  values (character_campaign(p_character), p_character,
          btrim(coalesce(def ->> 'name', p_goal ->> 'text', p_goal ->> 'ref', '')),
          p_goal, coalesce(def ->> 'mode', 'standard'), coalesce(def -> 'requirements', '[]'),
          coalesce(def -> 'reward',
                   case when p_goal ->> 'kind' = 'spell'
                        then jsonb_build_object('kind', 'add_spell', 'params', jsonb_build_object('spell', p_goal ->> 'ref'))
                        else jsonb_build_object('kind', 'custom', 'params', jsonb_build_object('text', coalesce(p_goal ->> 'text', '')))
                   end),
          case when coalesce(p_draft, false) then 'requested' else 'active' end, p_request)
  returning * into p;
  perform path_save_steps(p, def -> 'steps');
  insert into path_secrets (path_id, campaign_id, dm_notes, hidden_details)
  values (p.id, p.campaign_id, coalesce(def ->> 'dmNotes', ''), coalesce(def -> 'hiddenDetails', '{}'));
  perform path_refresh_status(p.id);
  select * into p from paths where id = p.id;
  return p;
end $$;

-- READING -----------------------------------------------------------------------------------------

-- A player's view of one path: the revealed steps only, dependencies on hidden steps left out, no secrets.
create function public.path_player_view(p paths) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p.id, 'characterId', p.character_id, 'name', p.name, 'goal', p.goal, 'mode', p.mode,
    'status', p.status, 'reward', p.reward, 'rewardResult', p.reward_result,
    'requirements', path_requirement_results(p.requirements, path_character_facts(p.character_id)),
    'createdAt', p.created_at, 'completedAt', p.completed_at,
    'steps', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', s.id, 'order', s.position, 'kind', s.kind, 'title', s.title, 'params', s.params,
               'state', s.state, 'optional', s.optional, 'result', s.result,
               'dependsOn', coalesce((select jsonb_agg(d) from unnest(s.depends_on) d
                                       where exists (select 1 from path_steps v where v.id = d and v.state <> 'hidden')),
                                     '[]'))
             order by s.position)
        from path_steps s where s.path_id = p.id and s.state <> 'hidden'), '[]'))
$$;

-- The character's paths as their player sees them (the DM may look too). Drafts are left out.
create function public.get_my_paths(p_character uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (owns_character(p_character) or is_dm(character_campaign(p_character))) then
    raise exception 'Only the character''s player or the DM can see its paths' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(path_player_view(p) order by p.created_at)
                     from paths p where p.character_id = p_character and p.status <> 'requested'), '[]');
end $$;

-- DM only: every path of the campaign (or one character), with all steps, the secrets and the requirement results.
create function public.get_paths_dm(p_campaign uuid, p_character uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_dm(p_campaign);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', p.id, 'characterId', p.character_id, 'name', p.name, 'goal', p.goal, 'mode', p.mode,
             'status', p.status, 'reward', p.reward, 'rewardResult', p.reward_result, 'requestId', p.request_id,
             'requirements', path_requirement_results(p.requirements, path_character_facts(p.character_id)),
             'createdAt', p.created_at, 'completedAt', p.completed_at,
             'dmNotes', coalesce(sec.dm_notes, ''), 'hiddenDetails', coalesce(sec.hidden_details, '{}'),
             'steps', coalesce((
               select jsonb_agg(jsonb_build_object(
                        'id', s.id, 'order', s.position, 'kind', s.kind, 'title', s.title, 'params', s.params,
                        'state', s.state, 'optional', s.optional, 'dependsOn', to_jsonb(s.depends_on),
                        'checkRequestId', s.check_request_id, 'result', s.result, 'doneAt', s.done_at)
                      order by s.position)
                 from path_steps s where s.path_id = p.id), '[]'))
           order by p.created_at)
      from paths p left join path_secrets sec on sec.path_id = p.id
     where p.campaign_id = p_campaign and (p_character is null or p.character_id = p_character)), '[]');
end $$;

-- REQUESTS ----------------------------------------------------------------------------------------

-- A player asks for a path for their own character (the DM may ask on a character's behalf too).
create function public.request_path(p_character uuid, p_goal jsonb, p_reason text default '') returns public.path_requests
language plpgsql security definer set search_path = public as $$
declare
  c uuid := character_campaign(p_character);
  r path_requests;
begin
  if c is null or not (plays_character(p_character) or is_dm(c)) then
    raise exception 'Only the character''s player or the DM can ask for a path' using errcode = '42501';
  end if;
  if not path_goal_valid(p_goal) then
    raise exception 'Say what the path is for: a kind (spell, feature, item_use or custom) and what it is'
      using errcode = '22023';
  end if;
  if char_length(coalesce(p_reason, '')) > 1000 then
    raise exception 'Keep the reason under 1,000 characters' using errcode = '22023';
  end if;
  if exists (select 1 from path_requests where character_id = p_character and goal_key = path_goal_key(p_goal)
                                           and status = 'pending') then
    raise exception 'That path has already been asked for: wait for the DM' using errcode = '23505';
  end if;
  insert into path_requests (campaign_id, character_id, goal, goal_key, reason)
  values (c, p_character, p_goal, path_goal_key(p_goal), btrim(coalesce(p_reason, '')))
  returning * into r;
  perform path_log(c, null, r.id, p_character, 'requested', jsonb_build_object('goal', p_goal));
  return r;
end $$;

-- DM only: approves a request, writing its path (p_path as for create_path); a draft stays hidden from the player.
create function public.approve_request(p_request uuid, p_path jsonb default null, p_draft boolean default false)
returns public.paths
language plpgsql security definer set search_path = public as $$
declare
  r path_requests;
  p paths;
begin
  select * into r from path_requests where id = p_request for update;
  if r.id is null then
    raise exception 'There is no such request' using errcode = 'P0002';
  end if;
  perform require_dm(r.campaign_id);
  if r.status <> 'pending' then
    raise exception 'That request has already been decided' using errcode = '22023';
  end if;
  p := path_insert(r.character_id, r.goal, p_path, p_draft, r.id);
  update path_requests set status = 'approved', decided_by = auth.uid(), decided_at = now(), path_id = p.id
   where id = p_request;
  perform path_log(r.campaign_id, p.id, r.id, r.character_id, 'approved',
                   jsonb_build_object('mode', p.mode, 'draft', coalesce(p_draft, false)));
  return p;
end $$;

-- DM only: turns a request down, with a note for the player.
create function public.decline_request(p_request uuid, p_note text default '') returns public.path_requests
language plpgsql security definer set search_path = public as $$
declare r path_requests;
begin
  select * into r from path_requests where id = p_request for update;
  if r.id is null then
    raise exception 'There is no such request' using errcode = 'P0002';
  end if;
  perform require_dm(r.campaign_id);
  if r.status <> 'pending' then
    raise exception 'That request has already been decided' using errcode = '22023';
  end if;
  if char_length(coalesce(p_note, '')) > 1000 then
    raise exception 'Keep the note under 1,000 characters' using errcode = '22023';
  end if;
  update path_requests
     set status = 'declined', decided_by = auth.uid(), decided_at = now(), decision_note = btrim(coalesce(p_note, ''))
   where id = p_request returning * into r;
  perform path_log(r.campaign_id, null, r.id, r.character_id, 'declined', jsonb_build_object('note', r.decision_note));
  return r;
end $$;

-- PATHS -------------------------------------------------------------------------------------------

-- DM only: writes a path straight away. p_path: { name, mode, requirements, reward, steps, dmNotes, hiddenDetails }.
create function public.create_path(p_character uuid, p_goal jsonb, p_path jsonb, p_draft boolean default false)
returns public.paths
language plpgsql security definer set search_path = public as $$
declare p paths;
begin
  perform require_dm(character_campaign(p_character));
  if not path_goal_valid(p_goal) then
    raise exception 'Say what the path is for: a kind (spell, feature, item_use or custom) and what it is'
      using errcode = '22023';
  end if;
  p := path_insert(p_character, p_goal, p_path, p_draft, null);
  perform path_log(p.campaign_id, p.id, null, p.character_id, 'created',
                   jsonb_build_object('mode', p.mode, 'draft', coalesce(p_draft, false)));
  return p;
end $$;

-- DM only: changes a path. Any of { name, goal, mode, requirements, reward, steps, dmNotes, hiddenDetails, open }
-- ("open": true makes a draft active). A finished path cannot change.
create function public.update_path(p_path uuid, p_changes jsonb) returns public.paths
language plpgsql security definer set search_path = public as $$
declare
  p paths := path_for_dm(p_path);
  ch jsonb := coalesce(p_changes, '{}');
begin
  if p.status in ('completed', 'cancelled') then
    raise exception 'That path is finished' using errcode = '22023';
  end if;
  if jsonb_typeof(ch) <> 'object' then
    raise exception 'The changes are an object' using errcode = '22023';
  end if;
  update paths
     set name = coalesce(btrim(ch ->> 'name'), name),
         goal = coalesce(ch -> 'goal', goal),
         mode = coalesce(ch ->> 'mode', mode),
         requirements = coalesce(ch -> 'requirements', requirements),
         reward = coalesce(ch -> 'reward', reward),
         status = case when status = 'requested' and coalesce((ch ->> 'open')::boolean, false) then 'active'
                       else status end,
         updated_at = now()
   where id = p_path returning * into p;
  perform path_save_steps(p, ch -> 'steps');
  if ch ? 'dmNotes' or ch ? 'hiddenDetails' then
    update path_secrets
       set dm_notes = coalesce(ch ->> 'dmNotes', dm_notes), hidden_details = coalesce(ch -> 'hiddenDetails', hidden_details),
           updated_at = now()
     where path_id = p_path;
  end if;
  perform path_refresh_status(p_path);
  select * into p from paths where id = p_path;
  perform path_log(p.campaign_id, p.id, null, p.character_id,
                   case when coalesce((ch ->> 'open')::boolean, false) then 'opened' else 'updated' end,
                   jsonb_build_object('fields', (select coalesce(jsonb_agg(k), '[]') from jsonb_object_keys(ch) k)));
  return p;
end $$;

-- DM only: shows a hidden step to the player.
create function public.reveal_step(p_step uuid) returns public.path_steps
language plpgsql security definer set search_path = public as $$
declare
  s path_steps;
  p paths;
begin
  select * into s from path_steps where id = p_step;
  if s.id is null then
    raise exception 'There is no such step' using errcode = 'P0002';
  end if;
  p := path_for_dm(s.path_id);
  if s.state <> 'hidden' then
    raise exception 'That step is already showing' using errcode = '22023';
  end if;
  update path_steps set state = 'revealed' where id = p_step returning * into s;
  perform path_log(p.campaign_id, p.id, null, p.character_id, 'step_revealed',
                   jsonb_build_object('stepId', s.id, 'title', s.title));
  return s;
end $$;

-- DM only: asks the character's player for a pass_check step's check (P4-6), from its params { skill, dc, showOdds }.
create function public.request_step_check(p_step uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  s path_steps;
  p paths;
  request uuid;
begin
  select * into s from path_steps where id = p_step for update;
  if s.id is null then
    raise exception 'There is no such step' using errcode = 'P0002';
  end if;
  p := path_for_dm(s.path_id);
  if s.kind <> 'pass_check' then
    raise exception 'Only a check step has a check' using errcode = '22023';
  end if;
  if s.state = 'done' then
    raise exception 'That step is done' using errcode = '22023';
  end if;
  if s.check_request_id is not null then
    raise exception 'The check has already been asked for' using errcode = '23505';
  end if;
  if not dialogue_check_key_valid(s.params ->> 'skill') or jsonb_typeof(s.params -> 'dc') <> 'number'
     or (s.params ->> 'dc')::numeric not between 1 and 30 then
    raise exception 'Give the step a skill and a DC from 1 to 30 first' using errcode = '22023';
  end if;
  request := offer_check(p.campaign_id, array[p.character_id], s.params ->> 'skill', 'check',
                         (s.params ->> 'dc')::int, 'normal', null, coalesce((s.params ->> 'showOdds')::boolean, true),
                         left('Path: ' || p.name || coalesce(': ' || nullif(s.title, ''), ''), 200));
  -- asking for the check shows the step: the player sees the request anyway
  update path_steps set check_request_id = request, state = 'in_progress' where id = p_step;
  perform path_log(p.campaign_id, p.id, null, p.character_id, 'step_check',
                   jsonb_build_object('stepId', s.id, 'requestId', request));
  return request;
end $$;

-- DM only: ticks a step off, once the steps it waits on are done. A check step needs its check rolled, and passed
-- unless the DM overrides (p_override). The path turns 'ready' when every required step is done.
create function public.complete_step(p_step uuid, p_note text default '', p_override boolean default false)
returns public.path_steps
language plpgsql security definer set search_path = public as $$
declare
  s path_steps;
  p paths;
  r rolls;
  res jsonb;
  passed boolean;
begin
  select * into s from path_steps where id = p_step for update;
  if s.id is null then
    raise exception 'There is no such step' using errcode = 'P0002';
  end if;
  p := path_for_dm(s.path_id);
  if p.status not in ('requested', 'active', 'ready') then
    raise exception 'That path is finished' using errcode = '22023';
  end if;
  if s.state = 'done' then
    raise exception 'That step is already done' using errcode = '22023';
  end if;
  if exists (select 1 from path_steps d where d.id = any (s.depends_on) and d.state <> 'done') then
    raise exception 'Finish the steps this one waits on first' using errcode = '22023';
  end if;
  if char_length(coalesce(p_note, '')) > 1000 then
    raise exception 'Keep the note under 1,000 characters' using errcode = '22023';
  end if;
  res := jsonb_build_object('note', btrim(coalesce(p_note, '')));
  if s.kind = 'pass_check' and not coalesce(p_override, false) then
    if s.check_request_id is null then
      raise exception 'Ask for the check first' using errcode = '22023';
    end if;
    select ro.* into r from check_answers ans join rolls ro on ro.id = ans.roll_id
     where ans.request_id = s.check_request_id and ans.character_id = p.character_id;
    if r.id is null then
      raise exception 'Waiting for the check to be rolled' using errcode = '22023';
    end if;
    passed := coalesce(r.success, r.total >= r.target);
    if not passed then
      raise exception 'The check failed (% against DC %): ask again, or override', r.total, r.target
        using errcode = '22023';
    end if;
    update check_requests set status = 'closed' where id = s.check_request_id;
    res := res || jsonb_build_object('check', jsonb_build_object(
      'requestId', s.check_request_id, 'rollId', r.id, 'total', r.total, 'dc', r.target, 'success', passed));
  elsif coalesce(p_override, false) then
    res := res || jsonb_build_object('override', true);
  end if;
  update path_steps set state = 'done', result = res, done_at = now(), done_by = auth.uid()
   where id = p_step returning * into s;
  perform path_refresh_status(p.id);
  perform path_log(p.campaign_id, p.id, null, p.character_id, 'step_completed',
                   jsonb_build_object('stepId', s.id, 'title', s.title) || res);
  return s;
end $$;

-- DM only: completes the path and applies its reward (rewardOps in the engine), all or nothing.
create function public.complete_path(p_path uuid, p_note text default '') returns public.paths
language plpgsql security definer set search_path = public as $$
declare
  p paths := path_for_dm(p_path);
  ch characters;
  facts jsonb;
  unmet jsonb;
  params jsonb;
  spell_name text;
  sp jsonb;
  lvl int;
  unlock_at int;
  cls_name text;
  out jsonb;
  applied effects;
  it items;
begin
  if p.status not in ('active', 'ready') then
    raise exception 'Only an open path can be completed (this one is %)', p.status using errcode = '22023';
  end if;
  if exists (select 1 from path_steps where path_id = p.id and not optional and state <> 'done') then
    raise exception 'Some required steps are not done' using errcode = '22023';
  end if;
  if char_length(coalesce(p_note, '')) > 1000 then
    raise exception 'Keep the note under 1,000 characters' using errcode = '22023';
  end if;
  select * into ch from characters where id = p.character_id for update;
  facts := path_character_facts(p.character_id);
  select jsonb_agg(x -> 'requirement') into unmet
    from jsonb_array_elements(path_requirement_results(p.requirements, facts)) x where not (x ->> 'met')::boolean;
  if unmet is not null then
    raise exception 'Requirements not met: %', unmet using errcode = '22023';
  end if;
  params := coalesce(p.reward -> 'params', '{}');
  out := jsonb_build_object('kind', p.reward ->> 'kind', 'note', btrim(coalesce(p_note, '')));
  case p.reward ->> 'kind'
    when 'add_spell' then
      spell_name := btrim(coalesce(params ->> 'spell', ''));
      if spell_name = '' then
        raise exception 'Name the spell to add' using errcode = '22023';
      end if;
      if exists (select 1 from jsonb_array_elements_text(facts -> 'knownSpells') s where lower(s) = lower(spell_name)) then
        raise exception 'The character already has %', spell_name using errcode = '22023';
      end if;
      if p.mode = 'variant' then
        select name into spell_name from custom_content
         where campaign_id = p.campaign_id and kind = 'spell' and lower(name) = lower(spell_name);
        if not found then
          raise exception 'There is no custom spell called % in this campaign', btrim(params ->> 'spell')
            using errcode = '22023';
        end if;
      else
        select name, data into spell_name, sp from srd_spells where lower(name) = lower(spell_name);
        if sp is null then
          raise exception 'There is no SRD spell called %', btrim(params ->> 'spell') using errcode = '22023';
        end if;
        cls_name := ch.sheet ->> 'className';
        lvl := (sp ->> 'level')::int;
        if not exists (select 1 from jsonb_array_elements_text(sp -> 'classes') k where lower(k) = lower(cls_name)) then
          raise exception 'A % cannot learn %', coalesce(cls_name, 'character'), spell_name using errcode = '22023';
        end if;
        select case when lvl = 0 then 1 else (data -> 'firstSlotAt' ->> lvl::text)::int end into unlock_at
          from srd_classes where lower(name) = lower(cls_name);
        if unlock_at is null then
          raise exception 'A % cannot learn %', cls_name, spell_name using errcode = '22023';
        end if;
        if ch.level_applied < unlock_at then
          raise exception 'A % learns % at level %; this one is level %', cls_name, spell_name, unlock_at, ch.level_applied
            using errcode = '22023';
        end if;
      end if;
      update characters
         set sheet = jsonb_set(sheet, '{spells}',
               coalesce(sheet -> 'spells', '{"cantrips": [], "prepared": []}')
               || jsonb_build_object('granted', coalesce(sheet -> 'spells' -> 'granted', '[]')
                    || jsonb_build_array(jsonb_build_object(
                         'name', spell_name, 'source', case when p.mode = 'variant' then 'custom' else 'srd' end,
                         'pathId', p.id))))
       where id = ch.id;
      out := out || jsonb_build_object('spell', spell_name, 'source', case when p.mode = 'variant' then 'custom' else 'srd' end);
    when 'grant_feature' then
      if btrim(coalesce(params ->> 'name', '')) = '' then
        raise exception 'Name the feature' using errcode = '22023';
      end if;
      update characters
         set sheet = sheet || jsonb_build_object('pathFeatures', coalesce(sheet -> 'pathFeatures', '[]')
               || jsonb_build_array(jsonb_build_object('name', btrim(params ->> 'name'),
                                                       'text', btrim(coalesce(params ->> 'text', '')), 'pathId', p.id)))
       where id = ch.id;
      out := out || jsonb_build_object('featureName', btrim(params ->> 'name'));
    when 'apply_effect' then
      applied := apply_effect(p.character_id, params ->> 'name', left('Path: ' || p.name, 120), params ->> 'stat',
                              coalesce(params ->> 'mode', 'add'), (params ->> 'value')::int, '{"kind": "permanent"}');
      out := out || jsonb_build_object('effectId', applied.id, 'effectName', applied.name);
    when 'unlock_item' then
      select i.* into it from items i
       where i.entity_id = nullif(params ->> 'itemId', '')::uuid and i.campaign_id = p.campaign_id for update;
      if it.entity_id is null then
        raise exception 'Pick an item of this campaign to unlock' using errcode = '22023';
      end if;
      update items set definition = definition || '{"requirements": []}' where entity_id = it.entity_id;
      out := out || jsonb_build_object('itemId', it.entity_id,
                                       'itemName', (select name from entities where id = it.entity_id),
                                       'clearedRequirements', coalesce(it.definition -> 'requirements', '[]'));
    when 'cure_injury' then
      if btrim(coalesce(params ->> 'injury', '')) = '' then
        raise exception 'Name the injury to cure' using errcode = '22023';
      end if;
      out := out || jsonb_build_object('injury', btrim(params ->> 'injury'));
    else
      out := out || jsonb_build_object('text', btrim(coalesce(params ->> 'text', '')));
  end case;
  update paths set status = 'completed', reward_result = out, completed_at = now(), completed_by = auth.uid(),
                   updated_at = now()
   where id = p.id returning * into p;
  perform path_log(p.campaign_id, p.id, null, p.character_id, 'completed', out);
  return p;
end $$;

-- DM only: abandons a path, with a note.
create function public.cancel_path(p_path uuid, p_note text default '') returns public.paths
language plpgsql security definer set search_path = public as $$
declare p paths := path_for_dm(p_path);
begin
  if p.status in ('completed', 'cancelled') then
    raise exception 'That path is finished' using errcode = '22023';
  end if;
  update paths set status = 'cancelled', updated_at = now() where id = p_path returning * into p;
  update check_requests set status = 'closed'
   where id in (select check_request_id from path_steps where path_id = p_path and check_request_id is not null);
  perform path_log(p.campaign_id, p.id, null, p.character_id, 'cancelled',
                   jsonb_build_object('note', btrim(left(coalesce(p_note, ''), 1000))));
  return p;
end $$;

-- GRANTS ------------------------------------------------------------------------------------------

revoke execute on function
  public.path_goal_valid(jsonb), public.path_goal_key(jsonb), public.path_requirements_valid(jsonb),
  public.path_reward_valid(jsonb), public.path_audit_frozen(), public.path_rows_campaign(),
  public.path_log(uuid, uuid, uuid, uuid, text, jsonb), public.path_character_facts(uuid),
  public.path_requirement_results(jsonb, jsonb), public.path_for_dm(uuid), public.path_refresh_status(uuid),
  public.path_save_steps(public.paths, jsonb), public.path_insert(uuid, jsonb, jsonb, boolean, uuid),
  public.path_player_view(public.paths),
  public.get_my_paths(uuid), public.get_paths_dm(uuid, uuid), public.request_path(uuid, jsonb, text),
  public.approve_request(uuid, jsonb, boolean), public.decline_request(uuid, text),
  public.create_path(uuid, jsonb, jsonb, boolean), public.update_path(uuid, jsonb), public.reveal_step(uuid),
  public.request_step_check(uuid), public.complete_step(uuid, text, boolean), public.complete_path(uuid, text),
  public.cancel_path(uuid, text)
from public, anon, authenticated;
-- the validators run inside table checks, for every role
grant execute on function public.path_goal_valid(jsonb), public.path_requirements_valid(jsonb),
  public.path_reward_valid(jsonb), public.path_goal_key(jsonb) to authenticated;
grant execute on function
  public.get_my_paths(uuid), public.get_paths_dm(uuid, uuid), public.request_path(uuid, jsonb, text),
  public.approve_request(uuid, jsonb, boolean), public.decline_request(uuid, text),
  public.create_path(uuid, jsonb, jsonb, boolean), public.update_path(uuid, jsonb), public.reveal_step(uuid),
  public.request_step_check(uuid), public.complete_step(uuid, text, boolean), public.complete_path(uuid, text),
  public.cancel_path(uuid, text)
to authenticated;
