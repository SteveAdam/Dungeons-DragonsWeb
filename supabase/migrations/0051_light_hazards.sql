-- =====================================================================
-- 0051: light, vision and environmental hazards (P6-10).
--   * maps.ambient_light: the light of the whole map when no source reaches a spot. 'auto' follows the campaign clock
--     (day, dawn and dusk, night: the rules engine's ambientAt, whose hours are an app default). Existing maps keep
--     Bright Light, so nothing changes until the DM sets it.
--   * map_lights: light sources the DM places on a map (image pixels; Bright Light radius and the Dim Light band past
--     it, in feet, as the SRD's Torch is "20-foot radius and Dim Light for an additional 20 feet"). Anyone who can see
--     the map sees its lights; the DM writes them. The colour is a name the app turns into a theme colour.
--   * hazard_log: an append-only record of what a hazard did to a character (damage, Exhaustion, conditions), read by
--     the DM and the character's player.
--   * apply_hazard (service role, called by the roll Edge Function, which rolls the dice with the rules engine)
--     applies a hazard's damage and Exhaustion to a character in one locked step and logs it. A character in a fight
--     under way is refused: its hit points live on the combat screen until the fight ends.
-- =====================================================================

alter table public.maps
  add column ambient_light text not null default 'bright' check (ambient_light in ('bright', 'dim', 'dark', 'auto'));

-- LIGHTS ---------------------------------------------------------------------------------------------

create table public.map_lights (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  map_id uuid not null references public.maps (id) on delete cascade,
  x double precision not null check (x >= 0 and x <= 100000),
  y double precision not null check (y >= 0 and y <= 100000),
  bright_ft int not null check (bright_ft between 0 and 1000),
  dim_ft int not null check (dim_ft between 0 and 1000),
  label text not null check (char_length(btrim(label)) between 1 and 60),
  color text not null default 'flame' check (color in ('flame', 'moon', 'arcane', 'pale')),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint map_lights_sheds_light check (bright_ft + dim_ft > 0)
);
create index map_lights_map_idx on public.map_lights (map_id);

-- A light belongs to its map's campaign, whatever the insert says, and a map holds at most 200 lights.
create function public.map_lights_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select campaign_id into new.campaign_id from maps where id = new.map_id;
  if new.campaign_id is null then
    raise exception 'That map does not exist' using errcode = '23503';
  end if;
  if tg_op = 'INSERT' and (select count(*) from map_lights where map_id = new.map_id) >= 200 then
    raise exception 'A map holds at most 200 lights' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger map_lights_guard_trg before insert or update of map_id, campaign_id on public.map_lights
  for each row execute function public.map_lights_guard();
revoke execute on function public.map_lights_guard() from public, anon, authenticated;

alter table public.map_lights enable row level security;
-- the maps policy decides: whoever can read the map reads its lights
create policy "read lights of readable maps" on public.map_lights for select to authenticated
  using (exists (select 1 from maps m where m.id = map_id));
create policy "dm writes lights" on public.map_lights for all to authenticated
  using (is_dm(campaign_id)) with check (is_dm(campaign_id));

-- HAZARDS ---------------------------------------------------------------------------------------------

create table public.hazard_log (
  id bigint generated always as identity primary key,
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  -- no reference: the log outlives a deleted character
  character_id uuid not null,
  character_name text not null,
  hazard text not null check (hazard in ('fall', 'suffocation', 'cold', 'heat', 'thirst', 'hunger')),
  damage int not null default 0 check (damage >= 0),
  hp_before int not null,
  hp_after int not null,
  exhaustion_before int not null,
  exhaustion_after int not null,
  conditions_added text[] not null default '{}',
  details jsonb not null default '{}' check (jsonb_typeof(details) = 'object'),
  actor uuid,
  at timestamptz not null default now()
);
create index hazard_log_campaign_idx on public.hazard_log (campaign_id, id desc);
create trigger hazard_log_append_only before update or delete on public.hazard_log
  for each row execute function public.log_append_only();
create trigger hazard_log_no_truncate before truncate on public.hazard_log
  for each statement execute function public.path_audit_frozen();

alter table public.hazard_log enable row level security;
revoke insert, update, delete, truncate on public.hazard_log from anon, authenticated;
create policy "dm and the player read the hazard log" on public.hazard_log for select to authenticated
  using (is_dm(campaign_id) or owns_character(character_id));

-- Service role only: applies one hazard to one character for the DM (p_actor). Damage comes off temporary hit points
-- first and stops at 0 hit points; at 0 the character is Unconscious, and dies outright when the damage left over
-- reaches its hit point maximum (the SRD's massive damage). Exhaustion stops at 6, where the character dies.
create function public.apply_hazard(
  p_actor uuid, p_character uuid, p_hazard text, p_damage int, p_exhaustion int, p_conditions text[], p_details jsonb
) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  ch characters;
  hp int;
  temp int;
  hp_max int;
  absorbed int;
  new_hp int;
  new_ex int;
  added text[] := '{}';
  c text;
  dead boolean := false;
begin
  select * into ch from characters where id = p_character for update;
  if ch.id is null then
    raise exception 'That character does not exist' using errcode = '22023';
  end if;
  if not exists (select 1 from members where campaign_id = ch.campaign_id and user_id = p_actor and role = 'dm') then
    raise exception 'Only the DM can apply a hazard' using errcode = '42501';
  end if;
  if p_hazard not in ('fall', 'suffocation', 'cold', 'heat', 'thirst', 'hunger') then
    raise exception 'Unknown hazard %', p_hazard using errcode = '22023';
  end if;
  if coalesce(p_damage, -1) not between 0 and 1000 or coalesce(p_exhaustion, -1) not between 0 and 6 then
    raise exception 'Damage is 0 to 1,000 and Exhaustion 0 to 6 levels' using errcode = '22023';
  end if;
  if p_damage = 0 and p_exhaustion = 0 and cardinality(coalesce(p_conditions, '{}')) = 0 then
    raise exception 'The hazard does nothing to apply' using errcode = '22023';
  end if;
  if exists (select 1 from combatants cb join combats cm on cm.id = cb.combat_id
              where cb.character_id = p_character and cm.status = 'active') then
    raise exception '% is in a fight under way: apply it on the combat screen', ch.name using errcode = '22023';
  end if;

  hp := coalesce((ch.sheet #>> '{hp,current}')::int, 0);
  temp := coalesce((ch.sheet #>> '{hp,temp}')::int, 0);
  hp_max := coalesce((ch.sheet #>> '{hp,max}')::int, hp);
  absorbed := least(temp, p_damage);
  new_hp := greatest(0, hp - (p_damage - absorbed));
  if hp > 0 and new_hp = 0 and (p_damage - absorbed - hp) >= hp_max then
    dead := true;
  end if;
  new_ex := least(6, ch.exhaustion + p_exhaustion);
  if new_ex >= 6 then
    dead := true;
  end if;

  foreach c in array coalesce(p_conditions, '{}') || case when new_hp = 0 and hp > 0 then array['unconscious'] else '{}'::text[] end loop
    if c not in ('prone', 'unconscious') then
      raise exception 'A hazard adds only Prone or Unconscious' using errcode = '22023';
    end if;
    if not c = any (ch.conditions) and not c = any (added) then
      added := added || c;
    end if;
  end loop;

  update characters
     set sheet = jsonb_set(jsonb_set(sheet, '{hp,current}', to_jsonb(new_hp)), '{hp,temp}', to_jsonb(temp - absorbed)),
         exhaustion = new_ex,
         conditions = conditions || added
   where id = ch.id;

  insert into hazard_log (campaign_id, character_id, character_name, hazard, damage, hp_before, hp_after,
                          exhaustion_before, exhaustion_after, conditions_added, details, actor)
  values (ch.campaign_id, ch.id, ch.name, p_hazard, p_damage, hp, new_hp, ch.exhaustion, new_ex, added,
          coalesce(p_details, '{}') || jsonb_build_object('dead', dead), p_actor);

  return jsonb_build_object(
    'characterId', ch.id, 'name', ch.name, 'damage', p_damage, 'absorbed', absorbed,
    'hpBefore', hp, 'hpAfter', new_hp, 'exhaustionBefore', ch.exhaustion, 'exhaustionAfter', new_ex,
    'conditionsAdded', to_jsonb(added), 'dead', dead);
end $$;
revoke execute on function public.apply_hazard(uuid, uuid, text, int, int, text[], jsonb) from public, anon, authenticated;
grant execute on function public.apply_hazard(uuid, uuid, text, int, int, text[], jsonb) to service_role;
