-- =====================================================================
-- 0050: travel planner and travel days (P6-9).
--   * A map's scale is still maps.scale_width and scale_unit (0006); map_miles_per_px gives it per pixel, so no second
--     scale column is kept. The calibration tool on the map writes scale_width.
--   * travel_routes: a DM's route on a map (points in image pixels), its pace and travel hours a day, and, once a party
--     group sets out on it, the group and the day reached. A player reads a route only when it is their group's and
--     the DM has turned "Share route" on. The DM writes routes only through the functions below.
--   * travel_route_days: an append-only record of each travel day (miles, clock, encounters, finds), DM only.
--   * travel_day (service role, called by the roll Edge Function, which plans the day with the rules engine) moves
--     the clock, takes the group through each region of the day (so path steps and finds follow), rolls each region's
--     random encounters (P3-2), reveals what the group's passive scores notice (P3-3) and stops the group for the night.
--   * roll_random_encounter and move_group keep their behaviour; their bodies move into encounter_roll_core and
--     passive_reveals so a travel day can use them for the DM.
-- =====================================================================

-- SCALE ---------------------------------------------------------------------------------------------

-- Miles per image pixel, or null while the map has no scale.
create function public.map_miles_per_px(m uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select case when scale_width is null then null
              when scale_unit = 'mi' then scale_width / width
              else scale_width / 5280.0 / width end
  from maps where id = m
$$;

-- The region of a map a point is in: the smallest one drawn around it (the rules engine's regionAt), or null.
create function public.travel_region_at(p_map uuid, p_x double precision, p_y double precision) returns uuid
language sql stable security definer set search_path = public as $$
  select id from regions
   where map_id = p_map and sqrt(power(p_x - cx, 2) + power(p_y - cy, 2)) <= radius
   order by radius, created_at limit 1
$$;

-- 2 to 200 points, each { x, y } with numbers of zero or more
create function public.travel_points_valid(p jsonb) returns boolean
language sql immutable set search_path = public as $$
  select coalesce(jsonb_typeof(p) = 'array' and jsonb_array_length(p) between 2 and 200
    and not exists (
      select 1 from jsonb_array_elements(p) e
       where jsonb_typeof(e) <> 'object' or jsonb_typeof(e -> 'x') <> 'number' or jsonb_typeof(e -> 'y') <> 'number'
          or (e ->> 'x')::numeric < 0 or (e ->> 'y')::numeric < 0
    ), false)
$$;

-- TABLES ----------------------------------------------------------------------------------------------

create table public.travel_routes (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  map_id uuid not null references public.maps (id) on delete cascade,
  group_id uuid references public.party_groups (id) on delete set null,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  points jsonb not null check (public.travel_points_valid(points)),
  pace text not null default 'normal' check (pace in ('slow', 'normal', 'fast')),
  hours_per_day int not null default 8 check (hours_per_day between 1 and 24),
  status text not null default 'planned' check (status in ('planned', 'active', 'finished')),
  day_index int not null default 0 check (day_index >= 0),
  share_route boolean not null default false,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- a journey under way has its group
  constraint travel_routes_active_group check (status <> 'active' or group_id is not null)
);
create index travel_routes_map_idx on public.travel_routes (map_id, created_at);
create index travel_routes_group_idx on public.travel_routes (group_id);
-- one journey under way per group
create unique index travel_routes_one_active on public.travel_routes (group_id) where status = 'active';

create table public.travel_route_days (
  id uuid primary key default gen_random_uuid(),
  route_id uuid not null references public.travel_routes (id) on delete cascade,
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  day_index int not null check (day_index >= 0),
  from_mile numeric not null check (from_mile >= 0),
  to_mile numeric not null check (to_mile >= from_mile),
  clock_from bigint not null,
  clock_to bigint not null,
  results jsonb not null default '{}' check (jsonb_typeof(results) = 'object'),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  unique (route_id, day_index)
);
-- append-only, but the days of a route the DM deletes (delete_route) go with it
create function public.travel_days_append_only() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' and (current_setting('app.travel_delete', true) = 'on'
                           or not exists (select 1 from campaigns where id = old.campaign_id)) then
    return old;
  end if;
  raise exception 'This log is append-only: entries cannot be changed or deleted';
end $$;
create trigger travel_route_days_append_only_trg before update or delete on public.travel_route_days
  for each row execute function public.travel_days_append_only();
create trigger travel_route_days_no_truncate before truncate on public.travel_route_days
  for each statement execute function public.path_audit_frozen();

-- ACCESS ----------------------------------------------------------------------------------------------

alter table public.travel_routes enable row level security;
alter table public.travel_route_days enable row level security;
revoke insert, update, delete, truncate on public.travel_routes, public.travel_route_days from anon, authenticated;

create policy "read travel routes" on public.travel_routes for select to authenticated
  using (is_dm(campaign_id) or (share_route and group_id is not null and in_group(group_id)));
create policy "dm reads travel days" on public.travel_route_days for select to authenticated
  using (is_dm(campaign_id));

-- SHARED BODIES ---------------------------------------------------------------------------------------

-- As roll_random_encounter (0019) did, for a DM already checked by the caller.
create function public.encounter_roll_core(p_region uuid, p_actor uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  c uuid := region_campaign(p_region);
  secs bigint;
  st jsonb;
  h int;
  day boolean;
  e record;
  n int;
  results jsonb := '[]'::jsonb;
  roll_id uuid;
begin
  select game_seconds, settings into secs, st from campaigns where id = c;
  h := ((secs / 3600) % 24)::int;
  day := is_daytime(h, coalesce((st ->> 'daylightStartHour')::int, 6), coalesce((st ->> 'daylightEndHour')::int, 18));
  for e in
    select id, name, monster_ref, spawn_rule from region_content
    where region_id = p_region and kind = 'creature' order by sort_order, created_at
  loop
    n := evaluate_spawn(e.spawn_rule, day);
    if n > 0 then
      results := results || jsonb_build_object('contentId', e.id, 'name', e.name, 'monsterRef', e.monster_ref, 'count', n);
    end if;
  end loop;
  insert into encounter_rolls (campaign_id, region_id, region_name, rolled_by, game_seconds, hour, is_day, results)
  values (c, p_region, (select name from regions where id = p_region), p_actor, secs, h, day, results)
  returning id into roll_id;
  return jsonb_build_object('rollId', roll_id, 'hour', h, 'isDay', day, 'results', results);
end $$;

create or replace function public.roll_random_encounter(p_region uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  c uuid := region_campaign(p_region);
begin
  if c is null then
    raise exception 'We could not find that region' using errcode = '42501';
  end if;
  perform require_dm(c);
  return encounter_roll_core(p_region, auth.uid());
end $$;

-- As move_group (0022) did on arrival: what the group notices in a region, by its passive scores. Names revealed.
create function public.passive_reveals(p_group uuid, p_region uuid, p_passives jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  e record;
  revealed jsonb := '[]'::jsonb;
begin
  for e in
    select id, name, state, discovery_dc, discovery_skill from region_content where region_id = p_region
    order by sort_order, created_at
  loop
    if e.state in ('noticed', 'found') then
      if record_discovery(e.id, p_group, e.state) then
        revealed := revealed || to_jsonb(e.name);
      end if;
    elsif e.discovery_dc is not null
          and coalesce((p_passives ->> e.discovery_skill)::int, (p_passives ->> 'perception')::int, 10) >= e.discovery_dc then
      if record_discovery(e.id, p_group, 'noticed') then
        revealed := revealed || to_jsonb(e.name);
      end if;
    end if;
  end loop;
  return revealed;
end $$;

create or replace function public.move_group(p_actor uuid, p_group uuid, p_map uuid, p_region uuid, p_passives jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c uuid := group_campaign(p_group);
begin
  if c is null or not exists (select 1 from members where campaign_id = c and user_id = p_actor and role = 'dm') then
    raise exception 'Only the DM can do that' using errcode = '42501';
  end if;
  if p_passives is null or jsonb_typeof(p_passives) <> 'object' then
    raise exception 'Passive scores are an object of skill to score' using errcode = '22023';
  end if;
  update party_groups set map_id = p_map, region_id = p_region where id = p_group;
  if p_region is null then
    return '[]'::jsonb;
  end if;
  return passive_reveals(p_group, p_region, p_passives);
end $$;

-- ROUTES ----------------------------------------------------------------------------------------------

-- DM only: a new route (p_route null) or changes to a planned one. Returns its id.
create function public.save_route(
  p_route uuid, p_map uuid, p_name text, p_points jsonb, p_pace text, p_hours int, p_group uuid default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  c uuid := map_campaign(p_map);
  r travel_routes;
begin
  perform require_dm(c);
  if map_miles_per_px(p_map) is null then
    raise exception 'Set the map''s scale before planning a route' using errcode = '22023';
  end if;
  if p_group is not null and group_campaign(p_group) is distinct from c then
    raise exception 'That group is not in this campaign' using errcode = '22023';
  end if;
  if p_route is null then
    insert into travel_routes (campaign_id, map_id, group_id, name, points, pace, hours_per_day, created_by)
    values (c, p_map, p_group, btrim(coalesce(p_name, '')), p_points, p_pace, p_hours, auth.uid())
    returning * into r;
    return r.id;
  end if;
  select * into r from travel_routes where id = p_route for update;
  if r.id is null or r.campaign_id <> c or r.map_id <> p_map then
    raise exception 'We could not find that route' using errcode = '42501';
  end if;
  if r.status <> 'planned' then
    raise exception 'A journey under way or finished cannot be redrawn' using errcode = '22023';
  end if;
  update travel_routes set name = btrim(coalesce(p_name, '')), points = p_points, pace = p_pace,
         hours_per_day = p_hours, group_id = p_group, updated_at = now()
   where id = p_route;
  return p_route;
end $$;

create function public.travel_route_for_dm(p_route uuid) returns travel_routes
language plpgsql security definer set search_path = public as $$
declare
  r travel_routes;
begin
  select * into r from travel_routes where id = p_route for update;
  if r.id is null then
    raise exception 'We could not find that route' using errcode = '42501';
  end if;
  perform require_dm(r.campaign_id);
  return r;
end $$;

-- DM only: a route that is not under way is deleted (its travel days go with it).
create function public.delete_route(p_route uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r travel_routes := travel_route_for_dm(p_route);
begin
  if r.status = 'active' then
    raise exception 'End the journey before deleting its route' using errcode = '22023';
  end if;
  perform set_config('app.travel_delete', 'on', true);
  delete from travel_routes where id = p_route;
end $$;

-- DM only: whether the group's players see the route and how far along it they are.
create function public.set_route_shared(p_route uuid, p_shared boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  r travel_routes := travel_route_for_dm(p_route);
begin
  update travel_routes set share_route = coalesce(p_shared, false), updated_at = now() where id = r.id;
end $$;

-- DM only: a group sets out on a planned route. The group goes to the route's start.
create function public.start_journey(p_route uuid, p_group uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r travel_routes := travel_route_for_dm(p_route);
  px double precision := (r.points -> 0 ->> 'x')::double precision;
  py double precision := (r.points -> 0 ->> 'y')::double precision;
begin
  if r.status <> 'planned' then
    raise exception 'That journey has already set out' using errcode = '22023';
  end if;
  if p_group is null or group_campaign(p_group) is distinct from r.campaign_id then
    raise exception 'Choose a group in this campaign' using errcode = '22023';
  end if;
  if exists (select 1 from travel_routes where group_id = p_group and status = 'active') then
    raise exception 'That group is already on a journey' using errcode = '22023';
  end if;
  update travel_routes set status = 'active', group_id = p_group, day_index = 0, updated_at = now() where id = r.id;
  update party_groups set map_id = r.map_id, region_id = travel_region_at(r.map_id, px, py), x = px, y = py
   where id = p_group;
end $$;

-- DM only: a journey ends where the group is (arrived, or turned back).
create function public.end_journey(p_route uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r travel_routes := travel_route_for_dm(p_route);
begin
  if r.status <> 'active' then
    raise exception 'That journey is not under way' using errcode = '22023';
  end if;
  update travel_routes set status = 'finished', updated_at = now() where id = r.id;
end $$;

-- Service role (the roll Edge Function): one travel day, planned by the rules engine. p_regions are the regions the
-- day passes through, in order; p_point is where the group stops. Returns
-- { dayIndex, arrived, clock, regions: [{ id, name }], encounters: [{ regionId, regionName, results }], revealed }.
create function public.travel_day(
  p_actor uuid, p_route uuid, p_day int, p_from_mile numeric, p_to_mile numeric, p_point jsonb, p_regions uuid[],
  p_seconds bigint, p_passives jsonb, p_last boolean
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r travel_routes;
  was bigint;
  now_at bigint;
  reg record;
  roll jsonb;
  encounters jsonb := '[]'::jsonb;
  revealed jsonb := '[]'::jsonb;
  crossed jsonb := '[]'::jsonb;
  px double precision := (p_point ->> 'x')::double precision;
  py double precision := (p_point ->> 'y')::double precision;
  results jsonb;
begin
  select * into r from travel_routes where id = p_route for update;
  if r.id is null
     or not exists (select 1 from members where campaign_id = r.campaign_id and user_id = p_actor and role = 'dm') then
    raise exception 'Only the DM can do that' using errcode = '42501';
  end if;
  if r.status <> 'active' then
    raise exception 'That journey is not under way' using errcode = '22023';
  end if;
  if p_day is distinct from r.day_index then
    raise exception 'That day has already been travelled' using errcode = '40001';
  end if;
  if px is null or py is null or px < 0 or py < 0 then
    raise exception 'The stop must be a point on the map' using errcode = '22023';
  end if;
  if p_passives is null or jsonb_typeof(p_passives) <> 'object' then
    raise exception 'Passive scores are an object of skill to score' using errcode = '22023';
  end if;
  select game_seconds into was from campaigns where id = r.campaign_id;
  now_at := was;
  if coalesce(p_seconds, 0) > 0 then
    now_at := move_clock(r.campaign_id, p_seconds, left(format('Travel: %s, day %s', r.name, p_day + 1), 200));
  end if;
  -- through each region of the day, in order: path steps (0048), finds and encounters follow
  for reg in
    select g.id, g.name, t.ord from unnest(coalesce(p_regions, '{}')) with ordinality t(id, ord)
      join regions g on g.id = t.id and g.map_id = r.map_id
     order by t.ord
  loop
    crossed := crossed || jsonb_build_object('id', reg.id, 'name', reg.name);
    update party_groups set map_id = r.map_id, region_id = reg.id where id = r.group_id;
    revealed := revealed || passive_reveals(r.group_id, reg.id, p_passives);
    roll := encounter_roll_core(reg.id, p_actor);
    encounters := encounters || jsonb_build_object('regionId', reg.id, 'regionName', reg.name, 'rollId', roll -> 'rollId',
                                                   'isDay', roll -> 'isDay', 'results', roll -> 'results');
  end loop;
  update party_groups set map_id = r.map_id, region_id = travel_region_at(r.map_id, px, py), x = px, y = py
   where id = r.group_id;
  update travel_routes set day_index = r.day_index + 1, status = case when p_last then 'finished' else 'active' end,
         updated_at = now()
   where id = r.id;
  results := jsonb_build_object('regions', crossed, 'encounters', encounters, 'revealed', revealed, 'stop', p_point);
  insert into travel_route_days (route_id, campaign_id, day_index, from_mile, to_mile, clock_from, clock_to, results,
                                 created_by)
  values (r.id, r.campaign_id, p_day, greatest(p_from_mile, 0), greatest(p_to_mile, greatest(p_from_mile, 0)), was,
          now_at, results, p_actor);
  return results || jsonb_build_object('dayIndex', p_day, 'arrived', p_last, 'clock', now_at);
end $$;

-- GRANTS ----------------------------------------------------------------------------------------------

revoke execute on function public.map_miles_per_px(uuid), public.travel_region_at(uuid, double precision, double precision),
  public.travel_points_valid(jsonb), public.travel_days_append_only(), public.encounter_roll_core(uuid, uuid), public.passive_reveals(uuid, uuid, jsonb),
  public.travel_route_for_dm(uuid), public.save_route(uuid, uuid, text, jsonb, text, int, uuid),
  public.delete_route(uuid), public.set_route_shared(uuid, boolean), public.start_journey(uuid, uuid),
  public.end_journey(uuid),
  public.travel_day(uuid, uuid, int, numeric, numeric, jsonb, uuid[], bigint, jsonb, boolean)
  from public, anon, authenticated;
grant execute on function public.map_miles_per_px(uuid), public.travel_points_valid(jsonb),
  public.save_route(uuid, uuid, text, jsonb, text, int, uuid), public.delete_route(uuid),
  public.set_route_shared(uuid, boolean), public.start_journey(uuid, uuid), public.end_journey(uuid)
  to authenticated;
grant execute on function public.travel_day(uuid, uuid, int, numeric, numeric, jsonb, uuid[], bigint, jsonb, boolean),
  public.map_miles_per_px(uuid), public.travel_region_at(uuid, double precision, double precision)
  to service_role;
