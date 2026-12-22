-- =====================================================================
-- 0043 (P6-2): class resources, a log of every use, and the features whose mechanics the server runs.
--
--   * srd_resources: the class features with limited uses, as in packages/srd-data/data/resources.json (loaded by
--     pnpm srd:import). feature_uses_max now reads it instead of its own list; the rules engine's limitedFeatures
--     keeps the same numbers (a test in srd-data checks they agree).
--   * feature_use_log (append-only): every use, every use given back and every DM adjustment, with what was rolled
--     and what it did. The owner and the DM read it; nobody writes it directly.
--   * use_resource spends uses and runs the feature's mechanics where they are encoded (SRD 5.2.1):
--       - Second Wind: "regain Hit Points equal to 1d10 plus your Fighter level";
--       - Uncanny Metabolism: "regain all expended Focus Points ... roll your Martial Arts die, and regain a number of
--         Hit Points equal to your Monk level plus the number rolled";
--       - Magical Cunning: "you regain expended Pact Magic spell slots but no more than a number equal to half your
--         maximum (round up)";
--       - Arcane Recovery: "When you finish a Short Rest, you can choose expended spell slots to recover. The spell
--         slots can have a combined level equal to no more than half your Wizard level (round up), and none of the
--         slots can be level 6 or higher." (once per Long Rest: its one use comes back only on a Long Rest).
--     Every other feature's use is logged and its effect applied by hand. Healing goes on the sheet; while the
--     character is in a combat that has not ended, the roll is logged but the healing is applied on the combat
--     screen (the combat's hit points are written back to the sheet when it ends).
--   * use_feature (0035) now goes through use_resource, so the sheet's old calls run the mechanics too; the DM's
--     negative amounts still give uses back, and are logged.
--   * adjust_resource (DM only) sets what is spent, with a note.
-- =====================================================================

-- SRD DATA --------------------------------------------------------------------------------

create table public.srd_resources (
  id text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  -- the class's name, as in srd_classes and the sheet's className
  class_name text not null,
  source text not null check (source = 'srd-5.2'),
  -- the whole record, as in packages/srd-data/data/resources.json
  data jsonb not null check (jsonb_typeof(data) = 'object' and data ->> 'id' = id),
  unique (class_name, name)
);
alter table public.srd_resources enable row level security;
create policy "signed-in users read srd resources" on public.srd_resources for select to authenticated using (true);
revoke insert, update, delete, truncate on public.srd_resources from anon, authenticated;

-- A resource's maximum for a class at a level (levels above 3 count as 3), from its maxUses.
create function public.resource_max(p_data jsonb, p_class text, p_level int, p_sheet jsonb) returns int
language sql stable security definer set search_path = public as $$
  select case
    when least(greatest(coalesce(p_level, 1), 1), 3) < (p_data ->> 'minLevel')::int then 0
    else coalesce(case p_data -> 'maxUses' ->> 'kind'
      when 'column' then class_column(p_class, least(greatest(coalesce(p_level, 1), 1), 3), p_data -> 'maxUses' ->> 'column')
      when 'fixed' then (p_data -> 'maxUses' ->> 'value')::int
      when 'abilityMod' then greatest(
        (p_data -> 'maxUses' ->> 'min')::int,
        floor((case when jsonb_typeof(p_sheet -> 'abilityScores' -> (p_data -> 'maxUses' ->> 'ability')) = 'number'
                    then (p_sheet -> 'abilityScores' ->> (p_data -> 'maxUses' ->> 'ability'))::int else 10 end - 10) / 2.0)::int)
      when 'perLevel' then (p_data -> 'maxUses' ->> 'multiplier')::int * least(greatest(coalesce(p_level, 1), 1), 3)
    end, 0)
  end
$$;

-- As in 0035, from srd_resources. recovery: 'long' (nothing back on a Short Rest), 'short-one' (one use back) or
-- 'short-all' (all back); a Long Rest gives back everything.
create or replace function public.feature_uses_max(p_class text, p_level int, p_sheet jsonb)
returns table (name text, max int, recovery text, pool boolean)
language sql stable security definer set search_path = public as $$
  select r.name, m.max,
         case when r.data ->> 'recharge' in ('short', 'short-or-long')
              then case when r.data ->> 'shortRestRegain' = 'one' then 'short-one' else 'short-all' end
              else 'long' end,
         (r.data ->> 'pool')::boolean
    from srd_resources r, lateral (select resource_max(r.data, p_class, p_level, p_sheet) as max) m
   where r.class_name = p_class and coalesce(p_level, 0) >= 1 and m.max > 0
   order by (r.data ->> 'order')::int
$$;

-- THE LOG ---------------------------------------------------------------------------------

create table public.feature_use_log (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  character_id uuid not null,
  feature text not null,
  -- 'use': spent; 'give_back': the DM gave uses back; 'adjust': the DM set what is spent
  kind text not null check (kind in ('use', 'give_back', 'adjust')),
  amount int not null,
  -- what is spent afterwards
  used_after int not null check (used_after >= 0),
  -- what was rolled and what it did: { roll, die, healed, applied, slots, regained, note }
  details jsonb not null default '{}' check (jsonb_typeof(details) = 'object'),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index feature_use_log_character_idx on public.feature_use_log (character_id, created_at desc);
create trigger feature_use_log_append_only_trg before update or delete on public.feature_use_log
  for each row execute function public.log_append_only();
alter table public.feature_use_log enable row level security;
create policy "read feature use log" on public.feature_use_log for select to authenticated
  using (is_dm(campaign_id) or owns_character(character_id));
revoke insert, update, delete, truncate on public.feature_use_log from anon, authenticated;

-- HELPERS ---------------------------------------------------------------------------------

-- Heals the character's sheet (capped at the maximum), unless it is in a combat that has not ended or has no hit
-- points on the sheet. Returns { healed, applied, hpBefore, hpAfter }.
create function public.heal_from_feature(p_character uuid, p_amount int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ch characters;
  cur int;
  top int;
begin
  select * into ch from characters where id = p_character for update;
  if exists (select 1 from combatants c join combats k on k.id = c.combat_id
              where c.character_id = p_character and k.status in ('setup', 'active')) then
    return jsonb_build_object('healed', p_amount, 'applied', false,
      'note', 'In combat: apply the healing on the combat screen');
  end if;
  if coalesce(jsonb_typeof(ch.sheet -> 'hp' -> 'current'), '') <> 'number'
     or coalesce(jsonb_typeof(ch.sheet -> 'hp' -> 'max'), '') <> 'number' then
    return jsonb_build_object('healed', p_amount, 'applied', false, 'note', 'This sheet has no hit points to heal');
  end if;
  cur := (ch.sheet -> 'hp' ->> 'current')::int;
  top := (ch.sheet -> 'hp' ->> 'max')::int;
  -- the one way through characters_guard for a player's sheet (as in 0017), only for this update
  perform set_config('app.sheet_write', 'on', true);
  update characters set sheet = jsonb_set(sheet, '{hp,current}', to_jsonb(least(top, cur + p_amount)))
   where id = p_character;
  perform set_config('app.sheet_write', '', true);
  return jsonb_build_object('healed', p_amount, 'applied', true, 'hpBefore', cur, 'hpAfter', least(top, cur + p_amount));
end $$;

-- Whether the character's latest rest was a Short Rest (Arcane Recovery is used "when you finish a Short Rest").
-- P6-3's rest flow keeps writing rest_events, so this stays the one place that decides it.
create function public.finished_short_rest_last(p_character uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select kind = 'short' from rest_events where character_id = p_character
                    order by created_at desc, id desc limit 1), false)
$$;

-- FUNCTIONS -------------------------------------------------------------------------------

-- Spends uses of a feature (owner or DM): one at a time, or p_amount points from a pool; then runs the feature's
-- mechanics where they are encoded (see the header). p_options: { "slots": [1, 1] } for Arcane Recovery (the levels
-- of the expended slots to recover). Returns { used, result }.
create function public.use_resource(p_character uuid, p_feature text, p_amount int default 1, p_options jsonb default '{}')
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  ch characters;
  f record;
  res srd_resources;
  st character_feature_uses;
  ss character_spell_state;
  spent int;
  next_used jsonb;
  details jsonb := '{}';
  roll int;
  sides int;
  slots int[];
  maxes int[];
  chosen int[];
  budget int;
  total int;
  l int;
  pact_level int;
  regained int;
begin
  perform require_owner_or_dm(p_character);
  select * into ch from characters where id = p_character for update;
  select * into f from feature_uses_max(ch.sheet ->> 'className', ch.level_applied, ch.sheet) m where m.name = p_feature;
  if f.name is null then
    raise exception '% has no limited uses for this character', coalesce(p_feature, 'That feature') using errcode = '22023';
  end if;
  if p_amount is null or p_amount < 1 then
    raise exception 'Spend at least one' using errcode = '22023';
  end if;
  if not f.pool and p_amount <> 1 then
    raise exception '% is used one at a time', p_feature using errcode = '22023';
  end if;
  st := feature_uses_for(p_character);
  spent := least(f.max, greatest(0, coalesce((st.used ->> p_feature)::int, 0)));
  if p_amount > f.max - spent then
    raise exception 'Not enough % left', p_feature using errcode = '22023';
  end if;
  next_used := st.used || jsonb_build_object(p_feature, spent + p_amount);
  select * into res from srd_resources where class_name = ch.sheet ->> 'className' and name = p_feature;

  case res.data ->> 'effect'
    when 'second_wind' then
      roll := roll_die(10);
      details := jsonb_build_object('roll', roll, 'die', 'd10', 'bonus', ch.level_applied)
                 || heal_from_feature(p_character, roll + ch.level_applied);

    when 'uncanny_metabolism' then
      select (regexp_match(lv -> 'columns' ->> 'martialArts', '^1d(\d+)$'))[1]::int into sides
        from srd_classes k, jsonb_array_elements(k.data -> 'levels') lv
       where k.name = ch.sheet ->> 'className' and (lv ->> 'level')::int = least(greatest(ch.level_applied, 1), 3);
      if sides is null then
        raise exception 'This class has no Martial Arts die' using errcode = '22023';
      end if;
      roll := roll_die(sides);
      next_used := next_used - 'Monk’s Focus';
      details := jsonb_build_object('roll', roll, 'die', 'd' || sides, 'bonus', ch.level_applied,
                                    'focusPointsBack', coalesce((st.used ->> 'Monk’s Focus')::int, 0))
                 || heal_from_feature(p_character, roll + ch.level_applied);

    when 'magical_cunning' then
      maxes := class_slots(ch.sheet ->> 'className', least(greatest(ch.level_applied, 1), 3));
      select i into pact_level from generate_subscripts(maxes, 1) i where maxes[i] > 0 limit 1;
      ss := spell_state_for(p_character);
      if pact_level is null then
        regained := 0;
      else
        regained := greatest(0, least(ss.slots_used[pact_level], ceil(maxes[pact_level] / 2.0)::int));
        slots := ss.slots_used;
        slots[pact_level] := slots[pact_level] - regained;
        update character_spell_state set slots_used = slots, updated_at = now() where character_id = p_character;
      end if;
      details := jsonb_build_object('regained', regained, 'slotLevel', pact_level);

    when 'arcane_recovery' then
      if not finished_short_rest_last(p_character) then
        raise exception 'Arcane Recovery is used when you finish a Short Rest' using errcode = '22023';
      end if;
      if coalesce(jsonb_typeof(p_options -> 'slots'), '') <> 'array' or jsonb_array_length(p_options -> 'slots') = 0 then
        raise exception 'Choose at least one expended spell slot to recover' using errcode = '22023';
      end if;
      if exists (select 1 from jsonb_array_elements(p_options -> 'slots') e
                  where jsonb_typeof(e) <> 'number' or (e #>> '{}')::numeric not in (1, 2, 3, 4, 5, 6, 7, 8, 9)) then
        raise exception 'Spell slots have levels 1 to 9' using errcode = '22023';
      end if;
      select array_agg((e #>> '{}')::int) into chosen from jsonb_array_elements(p_options -> 'slots') e;
      if exists (select 1 from unnest(chosen) c where c >= 6) then
        raise exception 'Arcane Recovery cannot recover a slot of level 6 or higher' using errcode = '22023';
      end if;
      budget := ceil(ch.level_applied / 2.0)::int;
      select sum(c) into total from unnest(chosen) c;
      if total > budget then
        raise exception 'Arcane Recovery recovers slots with a combined level of at most % (chosen: %)', budget, total
          using errcode = '22023';
      end if;
      ss := spell_state_for(p_character);
      slots := ss.slots_used;
      foreach l in array chosen loop
        if slots[l] < 1 then
          raise exception 'No level % spell slot is expended', l using errcode = '22023';
        end if;
        slots[l] := slots[l] - 1;
      end loop;
      update character_spell_state set slots_used = slots, updated_at = now() where character_id = p_character;
      details := jsonb_build_object('slots', to_jsonb(chosen));

    else
      details := jsonb_build_object('note', 'Logged: apply the effect by hand');
  end case;

  update character_feature_uses set used = next_used, updated_at = now() where character_id = p_character
  returning * into st;
  insert into feature_use_log (campaign_id, character_id, feature, kind, amount, used_after, details)
  values (ch.campaign_id, p_character, p_feature, 'use', p_amount, spent + p_amount, details);
  return jsonb_build_object('used', st.used, 'result', details);
end $$;

-- As in 0035: spends uses (now through use_resource, so encoded mechanics run), and the DM gives uses back with a
-- negative amount. Returns what is spent now.
create or replace function public.use_feature(p_character uuid, p_feature text, p_amount int default 1) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ch characters;
  f record;
  st character_feature_uses;
  spent int;
begin
  if p_amount is null or p_amount >= 0 then
    return use_resource(p_character, p_feature, coalesce(p_amount, 0)) -> 'used';
  end if;
  perform require_owner_or_dm(p_character);
  select * into ch from characters where id = p_character;
  select * into f from feature_uses_max(ch.sheet ->> 'className', ch.level_applied, ch.sheet) m where m.name = p_feature;
  if f.name is null then
    raise exception '% has no limited uses for this character', coalesce(p_feature, 'That feature') using errcode = '22023';
  end if;
  if not is_dm(ch.campaign_id) then
    raise exception 'Only the DM can give uses back' using errcode = '42501';
  end if;
  st := feature_uses_for(p_character);
  spent := greatest(0, least(f.max, greatest(0, coalesce((st.used ->> p_feature)::int, 0))) + p_amount);
  update character_feature_uses
     set used = case when spent = 0 then used - p_feature else used || jsonb_build_object(p_feature, spent) end,
         updated_at = now()
   where character_id = p_character
  returning * into st;
  insert into feature_use_log (campaign_id, character_id, feature, kind, amount, used_after)
  values (ch.campaign_id, p_character, p_feature, 'give_back', p_amount, spent);
  return st.used;
end $$;

-- DM only: sets how many uses (points, for a pool) of a feature are spent, from 0 to its maximum, with a note.
-- Returns what is spent now.
create function public.adjust_resource(p_character uuid, p_feature text, p_used int, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ch characters;
  f record;
  st character_feature_uses;
  before int;
begin
  perform require_dm(character_campaign(p_character));
  select * into ch from characters where id = p_character;
  select * into f from feature_uses_max(ch.sheet ->> 'className', ch.level_applied, ch.sheet) m where m.name = p_feature;
  if f.name is null then
    raise exception '% has no limited uses for this character', coalesce(p_feature, 'That feature') using errcode = '22023';
  end if;
  if p_used is null or p_used < 0 or p_used > f.max then
    raise exception '% has % uses: set 0 to % spent', p_feature, f.max, f.max using errcode = '22023';
  end if;
  if char_length(coalesce(p_note, '')) > 200 then
    raise exception 'Keep the note under 200 characters' using errcode = '22023';
  end if;
  st := feature_uses_for(p_character);
  before := least(f.max, greatest(0, coalesce((st.used ->> p_feature)::int, 0)));
  update character_feature_uses
     set used = case when p_used = 0 then used - p_feature else used || jsonb_build_object(p_feature, p_used) end,
         updated_at = now()
   where character_id = p_character
  returning * into st;
  insert into feature_use_log (campaign_id, character_id, feature, kind, amount, used_after, details)
  values (ch.campaign_id, p_character, p_feature, 'adjust', p_used - before, p_used,
          jsonb_strip_nulls(jsonb_build_object('before', before, 'note', nullif(btrim(p_note), ''))));
  return st.used;
end $$;

revoke execute on function
  public.resource_max(jsonb, text, int, jsonb), public.heal_from_feature(uuid, int),
  public.finished_short_rest_last(uuid), public.use_resource(uuid, text, int, jsonb),
  public.adjust_resource(uuid, text, int, text)
from public, anon, authenticated;
grant execute on function public.use_resource(uuid, text, int, jsonb), public.adjust_resource(uuid, text, int, text)
to authenticated;
