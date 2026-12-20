-- =====================================================================
-- 0035: class features with limited uses, and the DM's simple short rest.
--
--   * character_feature_uses: the uses each character has spent, by feature name ({"Rage": 1}). Nobody writes it
--     directly: use_feature and the rests do.
--   * feature_uses_max gives the character's level 1 to 3 class features with limited uses, how many, and what a
--     Short Rest gives back, from the class tables and feature texts of the SRD 5.2.1. Its reference is
--     limitedFeatures in packages/rules-engine/src/featureUses.ts; the two must agree.
--   * use_feature spends uses (owner or DM): one at a time, or several points from a pool (Lay On Hands, Focus
--     Points, Sorcery Points). Only the DM gives uses back, to undo a mistake.
--   * simple_short_rest (DM only, one character or the whole Party) gives back what each feature says a Short Rest
--     gives (one use of Rage, Second Wind, Channel Divinity, Wild Shape; all of Action Surge and Focus Points), a
--     Warlock's Pact Magic slots ("You regain all expended Pact Magic spell slots when you finish a Short or Long
--     Rest") and ends effects that last until a short rest. Spending Hit Point Dice comes with the full rest rules.
--   * simple_long_rest also gives back every feature use.
-- =====================================================================

alter table public.rest_events drop constraint rest_events_kind_check;
alter table public.rest_events add constraint rest_events_kind_check check (kind in ('short', 'long'));

create table public.character_feature_uses (
  character_id uuid primary key references public.characters (id) on delete cascade,
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  -- spent uses by feature name; a feature missing from it has spent none
  used jsonb not null default '{}' check (jsonb_typeof(used) = 'object'),
  updated_at timestamptz not null default now()
);
alter table public.character_feature_uses enable row level security;
create policy "read feature uses" on public.character_feature_uses for select to authenticated
  using (is_dm(campaign_id) or owns_character(character_id));
revoke insert, update, delete on public.character_feature_uses from anon, authenticated;

-- A number from a class table column at a level (null for "—" or a missing level).
create function public.class_column(p_class text, p_level int, p_column text) returns int
language sql stable security definer set search_path = public as $$
  select case when jsonb_typeof(l -> 'columns' -> p_column) = 'number' then (l -> 'columns' ->> p_column)::int end
    from srd_classes k, jsonb_array_elements(k.data -> 'levels') l
   where k.name = p_class and (l ->> 'level')::int = p_level
$$;

-- The class features with limited uses for a class at a level (levels above 3 count as 3). recovery is 'long'
-- (nothing back on a Short Rest), 'short-one' (one use back) or 'short-all' (all back); a Long Rest gives back all.
create function public.feature_uses_max(p_class text, p_level int, p_sheet jsonb)
returns table (name text, max int, recovery text, pool boolean)
language sql stable security definer set search_path = public as $$
  with lv as (select least(greatest(coalesce(p_level, 1), 1), 3) as n),
  cha as (
    select case when jsonb_typeof(p_sheet -> 'abilityScores' -> 'cha') = 'number'
                then (p_sheet -> 'abilityScores' ->> 'cha')::int else 10 end as score
  )
  select f.name, f.max, f.recovery, f.pool
    from lv, cha, lateral (values
      (1, 'Barbarian', 'Rage', class_column('Barbarian', lv.n, 'rages'), 'short-one', false),
      (2, 'Bard', 'Bardic Inspiration', greatest(1, floor((cha.score - 10) / 2.0)::int), 'long', false),
      (3, 'Cleric', 'Channel Divinity', class_column('Cleric', lv.n, 'channelDivinity'), 'short-one', false),
      (4, 'Druid', 'Wild Shape', class_column('Druid', lv.n, 'wildShape'), 'short-one', false),
      (5, 'Fighter', 'Second Wind', class_column('Fighter', lv.n, 'secondWind'), 'short-one', false),
      (6, 'Fighter', 'Action Surge', case when lv.n >= 2 then 1 else 0 end, 'short-all', false),
      (7, 'Monk', 'Monk’s Focus', class_column('Monk', lv.n, 'focusPoints'), 'short-all', true),
      (8, 'Monk', 'Uncanny Metabolism', case when lv.n >= 2 then 1 else 0 end, 'long', false),
      (9, 'Paladin', 'Lay On Hands', 5 * lv.n, 'long', true),
      (10, 'Paladin', 'Paladin’s Smite', case when lv.n >= 2 then 1 else 0 end, 'long', false),
      (11, 'Paladin', 'Channel Divinity', class_column('Paladin', lv.n, 'channelDivinity'), 'short-one', false),
      (12, 'Ranger', 'Favored Enemy', class_column('Ranger', lv.n, 'favoredEnemy'), 'long', false),
      (13, 'Sorcerer', 'Innate Sorcery', 2, 'long', false),
      (14, 'Sorcerer', 'Font of Magic', class_column('Sorcerer', lv.n, 'sorceryPoints'), 'long', true),
      (15, 'Warlock', 'Magical Cunning', case when lv.n >= 2 then 1 else 0 end, 'long', false),
      (16, 'Wizard', 'Arcane Recovery', 1, 'long', false)
    ) f (ord, cls, name, max, recovery, pool)
   where f.cls = p_class and coalesce(p_level, 0) >= 1 and f.max > 0
   order by f.ord
$$;

-- The feature uses row, made the first time it is needed.
create function public.feature_uses_for(p_character uuid) returns public.character_feature_uses
language plpgsql security definer set search_path = public as $$
declare s character_feature_uses;
begin
  insert into character_feature_uses (character_id, campaign_id)
  values (p_character, character_campaign(p_character))
  on conflict (character_id) do nothing;
  select * into s from character_feature_uses where character_id = p_character for update;
  return s;
end $$;

-- What is spent after a Short Rest, for a character's features (features it no longer has are dropped).
create function public.feature_uses_after_short_rest(p_character uuid, p_used jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(f.name, f.after) filter (where f.after > 0), '{}')
    from (
      select m.name,
             case m.recovery
               when 'short-all' then 0
               when 'short-one' then greatest(0, least(m.max, coalesce((p_used ->> m.name)::int, 0)) - 1)
               else least(m.max, greatest(0, coalesce((p_used ->> m.name)::int, 0)))
             end as after
        from characters c, feature_uses_max(c.sheet ->> 'className', c.level_applied, c.sheet) m
       where c.id = p_character
    ) f
$$;

-- Spends uses of a feature: one at a time, or p_amount points from a pool. The owner or the DM spends; only the DM
-- gives uses back (a negative p_amount), never below none spent. Returns what is spent now.
create function public.use_feature(p_character uuid, p_feature text, p_amount int default 1) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ch characters;
  f record;
  st character_feature_uses;
  spent int;
begin
  perform require_owner_or_dm(p_character);
  select * into ch from characters where id = p_character;
  select * into f from feature_uses_max(ch.sheet ->> 'className', ch.level_applied, ch.sheet) m where m.name = p_feature;
  if f.name is null then
    raise exception '% has no limited uses for this character', coalesce(p_feature, 'That feature') using errcode = '22023';
  end if;
  if p_amount is null or p_amount = 0 then
    raise exception 'Spend at least one' using errcode = '22023';
  end if;
  st := feature_uses_for(p_character);
  spent := least(f.max, greatest(0, coalesce((st.used ->> p_feature)::int, 0)));
  if p_amount < 0 then
    if not is_dm(ch.campaign_id) then
      raise exception 'Only the DM can give uses back' using errcode = '42501';
    end if;
    spent := greatest(0, spent + p_amount);
  else
    if not f.pool and p_amount <> 1 then
      raise exception '% is used one at a time', p_feature using errcode = '22023';
    end if;
    if p_amount > f.max - spent then
      raise exception 'Not enough % left', p_feature using errcode = '22023';
    end if;
    spent := spent + p_amount;
  end if;
  update character_feature_uses
     set used = case when spent = 0 then used - p_feature else used || jsonb_build_object(p_feature, spent) end,
         updated_at = now()
   where character_id = p_character
  returning * into st;
  return st.used;
end $$;

-- DM only: the simple short rest for one character (see the header for what it restores).
create function public.simple_short_rest(p_character uuid) returns public.rest_events
language plpgsql security definer set search_path = public as $$
declare
  ch characters;
  fu character_feature_uses;
  st character_spell_state;
  pact boolean;
  removed int;
  result rest_events;
begin
  perform require_dm(character_campaign(p_character));
  select * into ch from characters where id = p_character for update;
  fu := feature_uses_for(p_character);
  update character_feature_uses
     set used = feature_uses_after_short_rest(p_character, fu.used), updated_at = now()
   where character_id = p_character;
  -- Pact Magic slots come back on a Short Rest; every Warlock slot is a Pact Magic slot
  pact := exists (select 1 from srd_classes k, jsonb_array_elements(k.data -> 'levels') l
                   where k.name = ch.sheet ->> 'className' and l -> 'columns' ? 'slotLevel');
  st := spell_state_for(p_character);
  if pact then
    update character_spell_state set slots_used = array_fill(0, array[9]), updated_at = now()
     where character_id = p_character;
  end if;
  delete from effects
   where character_id = p_character and duration ->> 'kind' = 'rest' and duration ->> 'rest' = 'short';
  get diagnostics removed = row_count;
  insert into rest_events (campaign_id, character_id, kind, details)
  values (ch.campaign_id, p_character, 'short', jsonb_build_object(
    'featureUsesBefore', fu.used,
    'pactSlotsUsedBefore', case when pact then to_jsonb(st.slots_used) end,
    'effectsEnded', removed))
  returning * into result;
  return result;
end $$;

-- DM only: the simple short rest for every member of the official Party. Returns how many rested.
create function public.simple_short_rest_party(p_campaign uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  m uuid;
  n int := 0;
begin
  perform require_dm(p_campaign);
  for m in select character_id from party_members where party_id = official_party(p_campaign) loop
    perform simple_short_rest(m);
    n := n + 1;
  end loop;
  return n;
end $$;

-- As in 0017, and every feature use comes back.
create or replace function public.simple_long_rest(p_character uuid) returns public.rest_events
language plpgsql security definer set search_path = public as $$
declare
  ch characters;
  st character_spell_state;
  fu character_feature_uses;
  removed int;
  result rest_events;
begin
  perform require_dm(character_campaign(p_character));
  select * into ch from characters where id = p_character for update;
  st := spell_state_for(p_character);
  fu := feature_uses_for(p_character);
  update characters
     set sheet = jsonb_set(jsonb_set(sheet, '{hp,current}', coalesce(sheet -> 'hp' -> 'max', '1')),
                           '{hitDice,spent}', '0'),
         exhaustion = greatest(0, exhaustion - 1)
   where id = p_character and sheet ? 'hp' and sheet ? 'hitDice';
  update character_spell_state
     set slots_used = array_fill(0, array[9]), concentration = null, prepare_open = true, updated_at = now()
   where character_id = p_character;
  update character_feature_uses set used = '{}', updated_at = now() where character_id = p_character;
  delete from effects where character_id = p_character and duration ->> 'kind' = 'rest';
  get diagnostics removed = row_count;
  insert into rest_events (campaign_id, character_id, kind, details)
  values (ch.campaign_id, p_character, 'long', jsonb_build_object(
    'hpBefore', ch.sheet -> 'hp' -> 'current', 'hitDiceSpentBefore', ch.sheet -> 'hitDice' -> 'spent',
    'exhaustionBefore', ch.exhaustion, 'slotsUsedBefore', to_jsonb(st.slots_used),
    'concentrationEnded', st.concentration ->> 'spell', 'effectsEnded', removed,
    'featureUsesBefore', fu.used))
  returning * into result;
  return result;
end $$;

revoke execute on function
  public.class_column(text, int, text), public.feature_uses_max(text, int, jsonb), public.feature_uses_for(uuid),
  public.feature_uses_after_short_rest(uuid, jsonb), public.use_feature(uuid, text, int),
  public.simple_short_rest(uuid), public.simple_short_rest_party(uuid)
from public, anon, authenticated;
grant execute on function
  public.use_feature(uuid, text, int), public.simple_short_rest(uuid), public.simple_short_rest_party(uuid)
to authenticated;
