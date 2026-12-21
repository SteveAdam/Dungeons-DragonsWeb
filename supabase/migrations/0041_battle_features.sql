-- P5-8: terrain and obstacles drawn on a battle map. Difficult terrain is a polygon; an obstacle is a polygon or a
-- line (two points) with the cover it gives. Points are in the map image's pixels, like pins and regions.
-- The DM writes them; members read the features of maps they can read (the same rule as the map itself). The combat
-- function reads them with the service role to price movement, block paths and work out cover.

create table public.battle_features (
  id uuid primary key default gen_random_uuid(),
  map_id uuid not null references public.maps (id) on delete cascade,
  kind text not null check (kind in ('difficult_terrain', 'obstacle')),
  points jsonb not null,
  cover_level text check (cover_level in ('half', 'three_quarters', 'total')),
  label text not null default '' check (char_length(label) <= 80),
  created_at timestamptz not null default now(),
  -- obstacles give cover; terrain does not
  constraint battle_features_cover check ((kind = 'obstacle') = (cover_level is not null)),
  -- a polygon of 3 to 200 points, or for an obstacle a line of 2
  constraint battle_features_points check (
    jsonb_typeof(points) = 'array'
    and jsonb_array_length(points) <= 200
    and jsonb_array_length(points) >= case when kind = 'obstacle' then 2 else 3 end
  )
);

create index battle_features_map_idx on public.battle_features (map_id);

-- every point is { x, y } with numbers inside the map image
create function public.battle_features_check_points() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  w integer;
  h integer;
begin
  select width, height into w, h from maps where id = new.map_id;
  if exists (
    select 1 from jsonb_array_elements(new.points) p
    where jsonb_typeof(p) <> 'object'
       or jsonb_typeof(p -> 'x') <> 'number' or jsonb_typeof(p -> 'y') <> 'number'
       or (p ->> 'x')::numeric < 0 or (p ->> 'y')::numeric < 0
       or (p ->> 'x')::numeric > w or (p ->> 'y')::numeric > h
  ) then
    raise exception 'Each point must be { x, y } inside the map' using errcode = '22023';
  end if;
  return new;
end $$;

create trigger battle_features_check_points_trg before insert or update of points, map_id on public.battle_features
  for each row execute function public.battle_features_check_points();

-- clients refetch when the DM changes a map's features (no data rides along)
create function public.battle_features_broadcast() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  m uuid := coalesce(new.map_id, old.map_id);
begin
  perform realtime.send(
    jsonb_build_object(
      'sender', coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'),
      'senderRole', 'dm',
      'sentAt', to_char(clock_timestamp() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'data', jsonb_build_object('mapId', m)),
    'features_updated', 'campaign:' || map_campaign(m), true);
  return null;
end $$;

create trigger battle_features_broadcast_trg after insert or update or delete on public.battle_features
  for each row execute function public.battle_features_broadcast();

alter table public.battle_features enable row level security;

create policy "read battle features" on public.battle_features for select to authenticated
  using (is_dm(map_campaign(map_id)) or (is_member(map_campaign(map_id)) and map_is_revealed(map_id)));
create policy "dm writes battle features" on public.battle_features for all to authenticated
  using (is_dm(map_campaign(map_id))) with check (is_dm(map_campaign(map_id)));

revoke execute on function public.battle_features_check_points(), public.battle_features_broadcast()
  from public, anon, authenticated;
