-- =====================================================================
-- 0044 (P6-3): the rest flow. Players ask for a rest, the DM approves it, the rest moves the game clock, and the
-- rest Edge Function works out what each character gets with the rules engine (P6-1).
--
--   * rest_requests: one per rest, from the request to its end. A party group rests together; a character who is in
--     no group rests alone (app rule, so a campaign without groups can still rest). At most one open request
--     (pending, approved or awaiting_choices) per group and per lone character.
--   * rest_log (append-only): every finished or interrupted rest, with the game time it covered, whether it moved
--     the clock, and what each character got back.
--   * rest_finish (service role only, called by the rest Edge Function): ends a rest in one step. It moves the clock
--     (through move_clock, which advance_clock now uses too), writes the hit points, Hit Point Dice and Exhaustion
--     the engine worked out, gives back spell slots, feature uses and rest-length effects as the rest allows, opens
--     prepared spells after a Long Rest, and writes rest_events (which Arcane Recovery reads) and rest_log.
--   * The setting playersMayShortRestFreely (default off) lets a player start a short rest without the DM.
--
-- Players read their group's requests and the log rows that include their characters; DMs read everything. Nobody
-- writes either table directly: the Edge Function does, with the service role.
-- =====================================================================

-- SETTING ---------------------------------------------------------------------------------

create or replace function public.campaign_setting_ok(p_key text, p_value jsonb) returns boolean
language sql immutable set search_path = public as $$
  select case
    when p_key in ('milestoneLevelling', 'flanking', 'optionalFeats', 'encumbrance', 'autoJoinParty',
                   'shareGroupPositions', 'pingsEnabled', 'allowItemGifting', 'itemStatRequirements',
                   'prepareAfterRestOnly', 'playersMayShortRestFreely') then jsonb_typeof(p_value) = 'boolean'
    when p_key in ('daylightStartHour', 'daylightEndHour') then p_value::text ~ '^([0-9]|1[0-9]|2[0-3])$'
    when p_key = 'searchCooldownMinutes' then
      p_value::text ~ '^([0-9]|[1-9][0-9]{1,2}|1[0-3][0-9]{2}|14[0-3][0-9]|1440)$'
    when p_key = 'connectionBudget' then p_value::text ~ '^([5-9]|[1-9][0-9]|1[0-9]{2}|200)$'
    else false
  end
$$;

-- THE CLOCK -------------------------------------------------------------------------------

-- Moves a campaign's clock and logs why. No checks on who calls: only advance_clock (DM) and rest_finish (service
-- role) do.
create function public.move_clock(p_campaign uuid, p_seconds bigint, p_reason text) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  was bigint;
  now_at bigint;
begin
  if p_seconds is null or p_seconds < 1 or p_seconds > 31536000 then
    raise exception 'Advance the clock by between 1 second and 365 days' using errcode = '22023';
  end if;
  select game_seconds into was from campaigns where id = p_campaign for update;
  now_at := was + p_seconds;
  perform set_config('app.clock_move', 'on', true);
  update campaigns set game_seconds = now_at where id = p_campaign;
  perform set_config('app.clock_move', '', true);
  insert into game_clock_events (campaign_id, from_seconds, to_seconds, reason)
  values (p_campaign, was, now_at, left(btrim(coalesce(p_reason, '')), 200));
  return now_at;
end $$;

-- As in 0014, through move_clock.
create or replace function public.advance_clock(p_campaign uuid, p_seconds bigint, p_reason text default '')
returns bigint
language plpgsql security definer set search_path = public as $$
begin
  perform require_dm(p_campaign);
  return move_clock(p_campaign, p_seconds, p_reason);
end $$;

-- REQUESTS --------------------------------------------------------------------------------

create table public.rest_requests (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  -- the group that rests, or the lone character who rests (exactly one of them)
  group_id uuid references public.party_groups (id) on delete cascade,
  character_id uuid references public.characters (id) on delete cascade,
  kind text not null check (kind in ('short', 'long')),
  requested_by uuid not null,
  status text not null default 'pending' check (status in (
    'pending', 'approved', 'declined', 'cancelled', 'awaiting_choices', 'completed', 'interrupted')),
  note text not null default '' check (char_length(note) <= 200),
  -- the DM's choice when approving: false rests without moving the clock
  move_clock boolean not null default true,
  -- who rests: the group's members when the request was made, and again when the rest starts
  members uuid[] not null default '{}',
  -- a short rest: how many Hit Point Dice each character spends, by character id
  hit_dice_choices jsonb not null default '{}' check (jsonb_typeof(hit_dice_choices) = 'object'),
  -- the game clock when the rest started
  started_at_seconds bigint,
  -- when the rest ends by itself: a short rest once this passes even if choices are missing; a long rest at this time
  due_at timestamptz,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  check ((group_id is null) <> (character_id is null))
);
create index rest_requests_campaign_idx on public.rest_requests (campaign_id, created_at desc);
create unique index rest_requests_one_open_group_key on public.rest_requests (group_id)
  where group_id is not null and status in ('pending', 'approved', 'awaiting_choices');
create unique index rest_requests_one_open_character_key on public.rest_requests (character_id)
  where character_id is not null and status in ('pending', 'approved', 'awaiting_choices');

-- the group or character belongs to the request's campaign
create function public.rest_requests_check() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.group_id is not null and group_campaign(new.group_id) is distinct from new.campaign_id then
    raise exception 'That group is not in this campaign' using errcode = '22023';
  end if;
  if new.character_id is not null and character_campaign(new.character_id) is distinct from new.campaign_id then
    raise exception 'That character is not in this campaign' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger rest_requests_check_trg before insert or update on public.rest_requests
  for each row execute function public.rest_requests_check();

alter table public.rest_requests enable row level security;
create policy "read rest requests" on public.rest_requests for select to authenticated
  using (
    is_dm(campaign_id)
    or (group_id is not null and in_group(group_id))
    or (character_id is not null and owns_character(character_id))
    or exists (select 1 from unnest(members) m where owns_character(m))
  );
revoke insert, update, delete, truncate on public.rest_requests from anon, authenticated;

-- open screens hear a request change (row-level security decides who hears which), on the private topic
-- rests:<campaign>, which every member may listen on (as in 0026, plus that topic)
alter publication supabase_realtime add table public.rest_requests;

create or replace function public.realtime_can_read(p_topic text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  id_pattern constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  parts text[] := string_to_array(p_topic, ':');
begin
  if auth.uid() is null or p_topic is null then
    return false;
  end if;
  if p_topic ~ ('^(campaign|rolls|clock|rests):' || id_pattern || '$') then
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

-- THE LOG ---------------------------------------------------------------------------------

-- No foreign keys to the request or the group: the log is append-only, and outlives both.
create table public.rest_log (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  request_id uuid,
  group_id uuid,
  -- the group's name at the time (a lone character's rest has none)
  group_name text,
  kind text not null check (kind in ('short', 'long')),
  started_at_seconds bigint not null,
  ended_at_seconds bigint not null check (ended_at_seconds >= started_at_seconds),
  clock_moved boolean not null,
  -- how far the clock moved (0 when it already stood past the rest's end, or did not move)
  clock_advanced_seconds bigint not null default 0 check (clock_advanced_seconds >= 0),
  interrupted boolean not null default false,
  character_ids uuid[] not null,
  -- by character id: { name, benefit: 'short' | 'long' | 'none', reason?, hpBefore, hp, healed, perDie, hitDiceSpent,
  -- hitDiceRestored, exhaustionBefore, exhaustion, tempLost, slotsRestored, resourcesRestored, effectsEnded,
  -- concentrationEnded }
  results jsonb not null check (jsonb_typeof(results) = 'object'),
  -- the random encounter rolled when the DM interrupted the rest, as roll_random_encounter returned it
  encounter jsonb,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index rest_log_campaign_idx on public.rest_log (campaign_id, created_at desc);
create index rest_log_characters_idx on public.rest_log using gin (character_ids);
create trigger rest_log_append_only_trg before update or delete on public.rest_log
  for each row execute function public.log_append_only();

alter table public.rest_log enable row level security;
create policy "read rest log" on public.rest_log for select to authenticated
  using (is_dm(campaign_id) or exists (select 1 from unnest(character_ids) m where owns_character(m)));
revoke insert, update, delete, truncate on public.rest_log from anon, authenticated;

-- FINISHING A REST ------------------------------------------------------------------------

-- Service role only (the rest Edge Function). Ends an approved rest: completed, or interrupted after
-- p_rested_seconds. p_results has one entry per character who gains something, keyed by character id, as the
-- rules engine worked it out: { benefit: 'short' | 'long' | 'none', hp, temp, hitDiceSpent, exhaustion, ... }.
-- Everything else in an entry is kept in the log as it is. Returns the log row.
create function public.rest_finish(
  p_request uuid, p_actor uuid, p_interrupted boolean, p_rested_seconds bigint, p_results jsonb,
  p_encounter jsonb default null
) returns public.rest_log
language plpgsql security definer set search_path = public as $$
declare
  r rest_requests;
  clock bigint;
  started bigint;
  ended bigint;
  advanced bigint := 0;
  k text;
  v jsonb;
  ch characters;
  benefit text;
  hp int;
  temp int;
  spent int;
  ex int;
  st character_spell_state;
  fu character_feature_uses;
  after_used jsonb;
  pact boolean;
  slots_back int;
  removed int;
  restored jsonb;
  out_results jsonb := '{}';
  result rest_log;
begin
  select * into r from rest_requests where id = p_request for update;
  if not found then
    raise exception 'We could not find that rest' using errcode = '22023';
  end if;
  if r.status not in ('approved', 'awaiting_choices') then
    raise exception 'This rest has already ended' using errcode = '22023';
  end if;
  if p_rested_seconds is null or p_rested_seconds < 0 or p_rested_seconds > 86400 then
    raise exception 'A rest lasts between 0 and 24 hours' using errcode = '22023';
  end if;
  if p_results is null or jsonb_typeof(p_results) <> 'object' then
    raise exception 'The results are an object' using errcode = '22023';
  end if;

  select game_seconds into clock from campaigns where id = r.campaign_id for update;
  started := coalesce(r.started_at_seconds, clock);
  ended := started + p_rested_seconds;
  if r.move_clock and ended > clock then
    advanced := ended - clock;
    perform move_clock(r.campaign_id, advanced,
                       case r.kind when 'short' then 'Short rest' else 'Long rest' end
                       || case when p_interrupted then ' (interrupted)' else '' end);
  end if;

  for k, v in select key, value from jsonb_each(p_results) loop
    if k !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or not (k::uuid = any (r.members)) then
      raise exception 'Only the characters who rested gain its benefits' using errcode = '22023';
    end if;
    benefit := v ->> 'benefit';
    if benefit is null or benefit not in ('short', 'long', 'none') then
      raise exception 'A rest gives short, long or no benefits' using errcode = '22023';
    end if;
    if benefit = 'long' and r.kind = 'short' then
      raise exception 'A Short Rest cannot give the benefits of a Long Rest' using errcode = '22023';
    end if;
    if benefit = 'none' then
      out_results := out_results || jsonb_build_object(k, v);
      continue;
    end if;

    select * into ch from characters where id = k::uuid for update;
    if coalesce(jsonb_typeof(v -> 'hp'), '') <> 'number' or coalesce(jsonb_typeof(v -> 'temp'), '') <> 'number'
       or coalesce(jsonb_typeof(v -> 'hitDiceSpent'), '') <> 'number'
       or coalesce(jsonb_typeof(v -> 'exhaustion'), '') <> 'number' then
      raise exception 'Each result needs hp, temp, hitDiceSpent and exhaustion' using errcode = '22023';
    end if;
    hp := (v ->> 'hp')::int;
    temp := (v ->> 'temp')::int;
    spent := (v ->> 'hitDiceSpent')::int;
    ex := (v ->> 'exhaustion')::int;
    if hp < 0 or hp > coalesce((ch.sheet -> 'hp' ->> 'max')::int, 0) or temp < 0
       or spent < 0 or spent > coalesce((ch.sheet -> 'hitDice' ->> 'total')::int, 0) or ex < 0 or ex > 6 then
      raise exception 'A result for % is out of range', ch.name using errcode = '22023';
    end if;

    -- hit points, Hit Point Dice and Exhaustion, as the rules engine worked them out
    perform set_config('app.sheet_write', 'on', true);
    update characters
       set sheet = jsonb_set(jsonb_set(jsonb_set(sheet, '{hp,current}', to_jsonb(hp)), '{hp,temp}', to_jsonb(temp)),
                             '{hitDice,spent}', to_jsonb(spent)),
           exhaustion = ex
     where id = ch.id;
    perform set_config('app.sheet_write', '', true);

    -- spell slots: all of them after a Long Rest; a Warlock's Pact Magic slots after a Short Rest
    st := spell_state_for(ch.id);
    pact := exists (select 1 from srd_classes cl, jsonb_array_elements(cl.data -> 'levels') l
                     where cl.name = ch.sheet ->> 'className' and l -> 'columns' ? 'slotLevel');
    slots_back := 0;
    if benefit = 'long' or pact then
      select coalesce(sum(u), 0) into slots_back from unnest(st.slots_used) u;
    end if;
    -- a Long Rest also ends Concentration and lets the character change prepared spells until they next save the
    -- list (P2-11's prepare_open)
    update character_spell_state
       set slots_used = case when benefit = 'long' or pact then array_fill(0, array[9]) else slots_used end,
           concentration = case when benefit = 'long' then null else concentration end,
           prepare_open = prepare_open or benefit = 'long',
           updated_at = now()
     where character_id = ch.id;

    -- feature uses: all after a Long Rest; what each feature's text gives back after a Short Rest
    fu := feature_uses_for(ch.id);
    after_used := case when benefit = 'long' then '{}'::jsonb
                       else feature_uses_after_short_rest(ch.id, fu.used) end;
    update character_feature_uses set used = after_used, updated_at = now() where character_id = ch.id;
    select coalesce(jsonb_agg(key order by key), '[]') into restored
      from jsonb_each_text(fu.used)
     where value::int > coalesce((after_used ->> key)::int, 0);

    -- effects that last until a rest ends
    delete from effects
     where character_id = ch.id and duration ->> 'kind' = 'rest'
       and (benefit = 'long' or duration ->> 'rest' = 'short');
    get diagnostics removed = row_count;

    insert into rest_events (campaign_id, character_id, kind, details)
    values (r.campaign_id, ch.id, benefit, jsonb_build_object('requestId', r.id, 'interrupted', p_interrupted));

    out_results := out_results || jsonb_build_object(k, v || jsonb_build_object(
      'slotsRestored', slots_back,
      'resourcesRestored', restored,
      'effectsEnded', removed,
      'concentrationEnded', case when benefit = 'long' then st.concentration ->> 'spell' end));
  end loop;

  insert into rest_log (campaign_id, request_id, group_id, group_name, kind, started_at_seconds, ended_at_seconds,
                        clock_moved, clock_advanced_seconds, interrupted, character_ids, results, encounter, created_by)
  values (r.campaign_id, r.id, r.group_id, (select name from party_groups where id = r.group_id), r.kind, started,
          ended, r.move_clock, advanced, p_interrupted, r.members, out_results, p_encounter, p_actor)
  returning * into result;

  update rest_requests
     set status = case when p_interrupted then 'interrupted' else 'completed' end, resolved_at = now()
   where id = r.id;
  return result;
end $$;

revoke execute on function public.move_clock(uuid, bigint, text) from public, anon, authenticated;
revoke execute on function public.rest_finish(uuid, uuid, boolean, bigint, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.rest_finish(uuid, uuid, boolean, bigint, jsonb, jsonb) to service_role;
