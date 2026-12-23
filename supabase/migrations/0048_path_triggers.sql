-- =====================================================================
-- 0048: path triggers from play events (P6-7, DYN-5, DYN-8).
--
-- The mechanism: database triggers. Every play event this ticket needs already ends in a row being written: an item
-- changes hands (items), a group moves (party_groups, through move_group), the DM says a line (dialogue_log), a
-- downtime activity completes (downtime_activities), a check is rolled (check_answers, through the roll Edge
-- Function), a level is applied (characters.level_applied, through apply-level-up), a spell is added (characters.
-- sheet). Some of those writes come from Edge Functions and some from SQL functions; a trigger on the row catches
-- all of them, in the same transaction, and cannot be forgotten by a later function that writes the same table.
--
--   * path_events: what happened to a character, append-only, recorded only while the character has an open path.
--     One row per (character, kind, source, source id): the same event is never recorded twice.
--   * path_event_matches: which event completed which step. An event completes a step once; after the DM undoes
--     that step, the same event never completes it again (a new event can).
--   * path_progress(character): completes every shown step (revealed or under way) whose steps-before are done and
--     whose event has happened since the path was written, repeating until nothing changes, so steps complete in
--     their dependency order whatever order the events came in. App rule: a hidden step waits until the DM reveals
--     it, then completes at once if its event already happened.
--   * It runs after each new event, and after each DM action that can open a step (the path log's created,
--     approved, opened, updated, step_revealed and step_completed rows).
--   * Each automatic completion is logged as step_completed with { auto: true, event }, which the DM's feed reads and
--     which sends the player a path notice (0047).
--   * defeat_monster is a new step kind, ticked off by the DM for now (the combat hook, P5-10, is pending).
-- =====================================================================

-- STEP KINDS ---------------------------------------------------------------------

alter table public.path_steps drop constraint path_steps_kind_check;
alter table public.path_steps add constraint path_steps_kind_check
  check (kind in ('reach_level', 'know_spell', 'meet_npc', 'obtain_item', 'visit_place', 'downtime_days',
                  'pass_check', 'complete_quest', 'defeat_monster', 'dm_approval'));

-- EVENTS -------------------------------------------------------------------------

create table public.path_events (
  id bigint generated always as identity primary key,
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  -- a plain id: the log outlives nothing, but a foreign key would rewrite the row
  character_id uuid not null,
  kind text not null check (kind in ('meet_npc', 'obtain_item', 'visit_place', 'downtime_days', 'pass_check',
                                     'reach_level', 'know_spell')),
  -- what a step can match, lower-cased: names and ids
  keys text[] not null default '{}',
  -- a level, a number of days, a roll's total
  value int,
  source text not null check (source in ('item', 'region', 'map', 'dialogue', 'downtime', 'check', 'level', 'spell')),
  source_id text not null,
  text text not null check (char_length(text) between 1 and 300),
  at timestamptz not null default now(),
  unique (character_id, kind, source, source_id)
);
create index path_events_character_idx on public.path_events (character_id, kind, id);
alter table public.path_events enable row level security;
revoke all on public.path_events from anon;
revoke insert, update, delete, truncate on public.path_events from authenticated;
create policy "dm reads path events" on public.path_events for select to authenticated using (is_dm(campaign_id));

create function public.path_events_frozen() returns trigger
language plpgsql set search_path = public as $$
begin
  -- the one way out: the campaign itself is being deleted
  if tg_op = 'DELETE' and not exists (select 1 from campaigns where id = old.campaign_id) then
    return old;
  end if;
  raise exception 'Path events cannot be changed' using errcode = '42501';
end $$;
create trigger path_events_frozen before update or delete on public.path_events
  for each row execute function public.path_events_frozen();

create table public.path_event_matches (
  step_id uuid not null references public.path_steps (id) on delete cascade,
  event_id bigint not null references public.path_events (id) on delete cascade,
  at timestamptz not null default now(),
  primary key (step_id, event_id)
);
alter table public.path_event_matches enable row level security;
revoke all on public.path_event_matches from anon, authenticated;

-- A downtime activity can count toward a downtime_days step.
alter table public.downtime_activities
  add column path_step_id uuid references public.path_steps (id) on delete set null;

-- MATCHING -----------------------------------------------------------------------

create function public.path_num(v text) returns numeric
language sql immutable as $$
  select case when v ~ '^\s*-?\d+(\.\d+)?\s*$' then v::numeric end
$$;

-- Does this event complete this step? Names compare without case or outer spaces.
create function public.path_step_matches(
  p_kind text, p_params jsonb, p_step uuid, p_check uuid, p_keys text[], p_value int
) returns boolean
language sql immutable set search_path = public as $$
  select coalesce(case p_kind
    when 'reach_level' then p_value >= coalesce(path_num(p_params ->> 'level'), 1)
    when 'know_spell' then lower(btrim(p_params ->> 'spell')) = any (p_keys)
    when 'meet_npc' then lower(btrim(p_params ->> 'npc')) = any (p_keys) or lower(p_params ->> 'npcId') = any (p_keys)
    when 'obtain_item' then lower(btrim(p_params ->> 'item')) = any (p_keys)
    when 'visit_place' then lower(btrim(p_params ->> 'place')) = any (p_keys)
    when 'downtime_days' then p_step::text = any (p_keys) and coalesce(p_value, 0) >= coalesce(path_num(p_params ->> 'days'), 0)
    when 'pass_check' then p_check::text = any (p_keys)
  end, false)
$$;

-- Every spell on a sheet: cantrips, prepared, spellbook and those paths granted.
create function public.path_known_spells(p_sheet jsonb) returns text[]
language sql immutable as $$
  select coalesce(array_agg(distinct s), '{}') from (
    select jsonb_array_elements_text(case when jsonb_typeof(p_sheet -> 'spells' -> 'cantrips') = 'array' then p_sheet -> 'spells' -> 'cantrips' else '[]' end) s
    union select jsonb_array_elements_text(case when jsonb_typeof(p_sheet -> 'spells' -> 'prepared') = 'array' then p_sheet -> 'spells' -> 'prepared' else '[]' end)
    union select jsonb_array_elements_text(case when jsonb_typeof(p_sheet -> 'spells' -> 'spellbook') = 'array' then p_sheet -> 'spells' -> 'spellbook' else '[]' end)
    union select g ->> 'name' from jsonb_array_elements(case when jsonb_typeof(p_sheet -> 'spells' -> 'granted') = 'array' then p_sheet -> 'spells' -> 'granted' else '[]' end) g
  ) k where nullif(btrim(s), '') is not null
$$;

-- PROGRESS -----------------------------------------------------------------------

create function public.path_progress(p_character uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  s record;
  e path_events;
  r rolls;
  res jsonb;
  changed boolean := true;
  n int := 0;
begin
  -- the completions below write the log, whose trigger would call this again
  if current_setting('app.path_progress', true) = 'on' then
    return 0;
  end if;
  perform set_config('app.path_progress', 'on', true);
  while changed loop
    changed := false;
    for s in
      select st.id, st.path_id, st.kind, st.title, st.params, st.check_request_id,
             p.campaign_id, p.name as path_name, p.created_at as path_created, c.name as character_name
        from path_steps st
        join paths p on p.id = st.path_id
        join characters c on c.id = p.character_id
       where p.character_id = p_character and p.status in ('active', 'ready')
         and st.state in ('revealed', 'in_progress')
         and st.kind in ('reach_level', 'know_spell', 'meet_npc', 'obtain_item', 'visit_place', 'downtime_days',
                         'pass_check')
         and not exists (select 1 from path_steps d where d.id = any (st.depends_on) and d.state <> 'done')
       order by p.created_at, st.position
    loop
      select ev.* into e from path_events ev
       where ev.character_id = p_character and ev.kind = s.kind and ev.at >= s.path_created
         and not exists (select 1 from path_event_matches m where m.step_id = s.id and m.event_id = ev.id)
         and path_step_matches(s.kind, s.params, s.id, s.check_request_id, ev.keys, ev.value)
       order by ev.id
       limit 1;
      continue when e.id is null;
      res := jsonb_build_object('note', '', 'auto', true,
                                'event', jsonb_build_object('id', e.id, 'kind', e.kind, 'text', e.text, 'at', e.at));
      if s.kind = 'pass_check' then
        select ro.* into r from check_answers ans join rolls ro on ro.id = ans.roll_id
         where ans.request_id = s.check_request_id and ans.character_id = p_character;
        res := res || jsonb_build_object('check', jsonb_build_object(
          'requestId', s.check_request_id, 'rollId', r.id, 'total', r.total, 'dc', r.target, 'success', true));
        update check_requests set status = 'closed' where id = s.check_request_id and status = 'open';
      end if;
      update path_steps set state = 'done', result = res, done_at = now(), done_by = null where id = s.id;
      insert into path_event_matches (step_id, event_id) values (s.id, e.id);
      perform path_refresh_status(s.path_id);
      perform path_log(s.campaign_id, s.path_id, null, p_character, 'step_completed',
                       jsonb_build_object('stepId', s.id, 'title', s.title, 'pathName', s.path_name,
                                          'characterName', s.character_name) || res);
      n := n + 1;
      changed := true;
    end loop;
  end loop;
  perform set_config('app.path_progress', '', true);
  return n;
end $$;

-- Records an event for a character with an open path (drafts included), once; then moves their paths on.
create function public.path_record_event(
  p_campaign uuid, p_character uuid, p_kind text, p_keys text[], p_value int, p_source text, p_source_id text,
  p_text text
) returns void
language plpgsql security definer set search_path = public as $$
declare eid bigint;
begin
  if p_character is null
     or not exists (select 1 from paths where character_id = p_character and status in ('requested', 'active', 'ready')) then
    return;
  end if;
  insert into path_events (campaign_id, character_id, kind, keys, value, source, source_id, text)
  values (p_campaign, p_character, p_kind,
          coalesce((select array_agg(distinct lower(btrim(k))) from unnest(p_keys) k where nullif(btrim(k), '') is not null), '{}'),
          p_value, p_source, p_source_id, left(p_text, 300))
  on conflict (character_id, kind, source, source_id) do nothing
  returning id into eid;
  if eid is not null then
    perform path_progress(p_character);
  end if;
end $$;

-- after a DM action that can open a step
create function public.path_progress_after_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.path_id is not null
     and new.action in ('created', 'approved', 'opened', 'updated', 'step_revealed', 'step_completed') then
    perform path_progress(new.character_id);
  end if;
  return new;
end $$;
create trigger path_progress_after_log after insert on public.path_audit
  for each row execute function public.path_progress_after_log();

-- THE EVENTS ---------------------------------------------------------------------

-- obtain_item: an item becomes the character's (made for them, given, a transfer accepted, loot handed out)
create function public.path_event_from_item() returns trigger
language plpgsql security definer set search_path = public as $$
declare nm text;
begin
  if new.owner_type <> 'character' or new.owner_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.owner_type = new.owner_type and old.owner_id is not distinct from new.owner_id then
    return new;
  end if;
  select name into nm from entities where id = new.entity_id;
  perform path_record_event(new.campaign_id, new.owner_id, 'obtain_item', array[nm, new.srd_ref], null, 'item',
                            new.entity_id::text, format('Came to own %s', coalesce(nm, new.srd_ref, 'an item')));
  return new;
end $$;
create trigger path_event_from_item after insert or update of owner_type, owner_id on public.items
  for each row execute function public.path_event_from_item();

-- visit_place: the character's party group enters a region or a map (move_group, P3-3)
create function public.path_event_from_group_move() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  rname text;
  mname text;
  ch uuid;
begin
  if (new.region_id is not distinct from old.region_id and new.map_id is not distinct from old.map_id)
     or (new.region_id is null and new.map_id is null) then
    return new;
  end if;
  select name into rname from regions where id = new.region_id;
  select name into mname from maps where id = new.map_id;
  for ch in select character_id from party_group_members where group_id = new.id loop
    perform path_record_event(new.campaign_id, ch, 'visit_place',
                              array[rname, mname, new.region_id::text, new.map_id::text], null,
                              case when new.region_id is not null then 'region' else 'map' end,
                              coalesce(new.region_id, new.map_id)::text, format('Entered %s', coalesce(rname, mname)));
  end loop;
  return new;
end $$;
create trigger path_event_from_group_move after update of region_id, map_id on public.party_groups
  for each row execute function public.path_event_from_group_move();

-- meet_npc: the DM says a line as the NPC to the character's group (P4-6)
create function public.path_event_from_dialogue() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  nm text;
  ch uuid;
begin
  select name into nm from entities where id = new.npc_entity_id;
  for ch in select distinct character_id from party_group_members where group_id = any (new.group_ids) loop
    perform path_record_event(new.campaign_id, ch, 'meet_npc', array[nm, new.npc_entity_id::text], null, 'dialogue',
                              new.id::text, format('Heard %s speak', coalesce(nm, 'someone')));
  end loop;
  return new;
end $$;
create trigger path_event_from_dialogue after insert on public.dialogue_log
  for each row execute function public.path_event_from_dialogue();

-- downtime_days: a downtime activity linked to the step completes (P6-4)
create function public.path_event_from_downtime() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'completed' and old.status <> 'completed' and new.path_step_id is not null then
    perform path_record_event(new.campaign_id, new.character_id, 'downtime_days', array[new.path_step_id::text],
                              new.days_done, 'downtime', new.id::text,
                              format('Finished %s (%s days)', new.title, new.days_done));
  end if;
  return new;
end $$;
create trigger path_event_from_downtime after update of status on public.downtime_activities
  for each row execute function public.path_event_from_downtime();

-- pass_check: a check step's check is rolled through the server and passes
create function public.path_event_from_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r rolls;
  camp uuid;
begin
  if not exists (select 1 from path_steps s join paths p on p.id = s.path_id
                  where s.check_request_id = new.request_id and p.character_id = new.character_id) then
    return new;
  end if;
  select * into r from rolls where id = new.roll_id;
  if not coalesce(r.success, r.total >= r.target, false) then
    return new;
  end if;
  select campaign_id into camp from check_requests where id = new.request_id;
  perform path_record_event(camp, new.character_id, 'pass_check', array[new.request_id::text], r.total, 'check',
                            new.request_id::text, format('Passed the check (%s against DC %s)', r.total, r.target));
  return new;
end $$;
create trigger path_event_from_check after insert on public.check_answers
  for each row execute function public.path_event_from_check();

-- reach_level: level_applied goes up (P2-10); know_spell: a spell is added to the sheet
create function public.path_event_from_character() returns trigger
language plpgsql security definer set search_path = public as $$
declare sp text;
begin
  if new.level_applied > old.level_applied then
    perform path_record_event(new.campaign_id, new.id, 'reach_level', '{}', new.level_applied, 'level',
                              new.level_applied::text, format('Reached level %s', new.level_applied));
  end if;
  if (new.sheet -> 'spells') is distinct from (old.sheet -> 'spells') then
    for sp in
      select k from unnest(path_known_spells(new.sheet)) k
       where not exists (select 1 from unnest(path_known_spells(old.sheet)) o where lower(btrim(o)) = lower(btrim(k)))
    loop
      perform path_record_event(new.campaign_id, new.id, 'know_spell', array[sp], null, 'spell', lower(btrim(sp)),
                                format('Learned %s', sp));
    end loop;
  end if;
  return new;
end $$;
create trigger path_event_from_character after update of level_applied, sheet on public.characters
  for each row execute function public.path_event_from_character();

-- LINKING DOWNTIME ---------------------------------------------------------------

-- The character's player or the DM says which downtime_days step an activity counts toward (null to unlink). A
-- player can only pick a step they can see.
create function public.link_activity_step(p_activity uuid, p_step uuid) returns public.downtime_activities
language plpgsql security definer set search_path = public as $$
declare
  a downtime_activities;
  ok boolean;
begin
  select * into a from downtime_activities where id = p_activity for update;
  if a.id is null then
    raise exception 'There is no such activity' using errcode = 'P0002';
  end if;
  if not (is_dm(a.campaign_id) or plays_character(a.character_id)) then
    raise exception 'Only the character''s player or the DM can do that' using errcode = '42501';
  end if;
  if a.status in ('completed', 'cancelled') then
    raise exception 'That activity is finished' using errcode = '22023';
  end if;
  if p_step is not null then
    select true into ok from path_steps s join paths p on p.id = s.path_id
     where s.id = p_step and p.character_id = a.character_id and s.kind = 'downtime_days'
       and s.state in ('revealed', 'in_progress', case when is_dm(a.campaign_id) then 'hidden' end)
       and p.status in ('active', 'ready');
    if ok is null then
      raise exception 'Pick a downtime step, not yet done, on one of this character''s paths' using errcode = '22023';
    end if;
  end if;
  update downtime_activities set path_step_id = p_step where id = p_activity returning * into a;
  return a;
end $$;

-- GRANTS -------------------------------------------------------------------------

revoke execute on function
  public.path_progress(uuid),
  public.path_record_event(uuid, uuid, text, text[], int, text, text, text),
  public.path_step_matches(text, jsonb, uuid, uuid, text[], int),
  public.path_known_spells(jsonb),
  public.path_num(text),
  public.link_activity_step(uuid, uuid)
from public, anon;
revoke execute on function
  public.path_progress(uuid),
  public.path_record_event(uuid, uuid, text, text[], int, text, text, text)
from authenticated;
grant execute on function public.link_activity_step(uuid, uuid) to authenticated;
