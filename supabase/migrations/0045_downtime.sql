-- =====================================================================
-- 0045 (ticket P6-4, EXL-4, DYN-10): downtime periods and activities.
--
--   * downtime_periods: the DM opens one at a time per campaign, for a number of days. Opening it moves the game clock
--     forward by those days (through move_clock, as rests do in 0044), unless the DM chooses not to. When another
--     group has the spotlight or a combat is under way, the DM must acknowledge that first (downtime_clock_warnings).
--   * downtime_activities: what a character does with those days. A player proposes one for their own character; the
--     DM approves it, setting the days, the cost and an optional check. Approving charges the cost to the character's
--     wallet once, through move_coins, so the ledger records it ("Downtime: <title>") and a wallet that holds less is
--     refused. The player spends days on it; one character never spends more days than the period has.
--   * The check: when the days are done, the DM asks for it, which offers it to the character's owner as a P4-6 check
--     request (prompt "Downtime: <title>"). The roll Edge Function rolls it, with the DC and the odds setting from the
--     request. complete_activity stores the roll's result in the outcome, with the DM's note, an item made for the
--     character (create_item) and an effect put on them (apply_effect), each optional. Advancing an ability path is
--     P6-5's.
--   * Nobody writes either table directly: the functions below do, as security definer, and a spectator writes nothing
--     (plays_character and can_play, as T98 requires). Players read periods of their
--     campaigns and their own characters' activities; DMs read everything. Both tables are on the private realtime
--     topic downtime:<campaign>.
--
-- App rules (not in the SRD, which gives downtime numbers only for crafting; see packages/rules-engine downtime.ts):
--   * The cost is taken in the coins asked for, like the DM's "take coins": no change is made from other coins.
--   * Cancelling an approved activity gives no refund; the DM can give coins back through the wallet.
--   * Closing a period cancels the proposals still waiting. Approved activities can still be completed afterwards,
--     but no more days can be spent on them.
--   * The column the ticket calls "check" is skill_check here ("check" is an SQL keyword).
-- =====================================================================

-- PERIODS -------------------------------------------------------------------------------------

create table public.downtime_periods (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  days int not null check (days between 1 and 365),
  -- the game clock when the period opened (before it moved)
  opened_at_seconds bigint not null,
  clock_moved boolean not null default true,
  status text not null default 'open' check (status in ('open', 'closed')),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create unique index downtime_periods_one_open on public.downtime_periods (campaign_id) where status = 'open';
create index downtime_periods_campaign_idx on public.downtime_periods (campaign_id, created_at desc);

-- ACTIVITIES ----------------------------------------------------------------------------------

create table public.downtime_activities (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  period_id uuid not null references public.downtime_periods (id) on delete cascade,
  character_id uuid not null references public.characters (id) on delete cascade,
  kind text not null check (kind in ('training', 'crafting', 'research', 'work', 'custom')),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 1000),
  days_required int not null check (days_required between 1 and 365),
  days_done int not null default 0 check (days_done >= 0 and days_done <= days_required),
  -- coins: {} for nothing, or {"gp": 50}; what was charged when approved
  cost jsonb not null default '{}' check (jsonb_typeof(cost) = 'object'),
  status text not null default 'proposed'
    check (status in ('proposed', 'approved', 'in_progress', 'completed', 'cancelled')),
  -- { skill, dc, showOdds } or null
  skill_check jsonb check (skill_check is null or jsonb_typeof(skill_check) = 'object'),
  -- { note, check?: { requestId, rollId, skill, dc, total, success }, itemId?, itemName?, effectId?, effectName? }
  outcome jsonb check (outcome is null or jsonb_typeof(outcome) = 'object'),
  -- what the work is about, e.g. the SRD item being crafted ("w:longsword", "a:chain-mail") or a name
  linked_item_ref text check (char_length(linked_item_ref) <= 120),
  check_request_id uuid references public.check_requests (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  completed_at timestamptz
);
create index downtime_activities_period_idx on public.downtime_activities (period_id);
create index downtime_activities_character_idx on public.downtime_activities (character_id);

-- an activity is for a character of the period's campaign
create function public.downtime_activities_check() returns trigger
language plpgsql set search_path = public as $$
begin
  if (select campaign_id from downtime_periods where id = new.period_id) is distinct from new.campaign_id then
    raise exception 'That downtime period is not in this campaign' using errcode = '22023';
  end if;
  if character_campaign(new.character_id) is distinct from new.campaign_id then
    raise exception 'That character is not in this campaign' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger downtime_activities_check_trg before insert or update on public.downtime_activities
  for each row execute function public.downtime_activities_check();

-- ROW LEVEL SECURITY --------------------------------------------------------------------------

alter table public.downtime_periods enable row level security;
alter table public.downtime_activities enable row level security;
revoke all on public.downtime_periods, public.downtime_activities from anon;
revoke insert, update, delete on public.downtime_periods, public.downtime_activities from authenticated;

create policy "read downtime periods" on public.downtime_periods for select to authenticated
  using (is_member(campaign_id));
create policy "read downtime activities" on public.downtime_activities for select to authenticated
  using (is_dm(campaign_id) or owns_character(character_id));

alter publication supabase_realtime add table public.downtime_periods, public.downtime_activities;

-- As in 0044, plus the downtime topic.
create or replace function public.realtime_can_read(p_topic text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  id_pattern constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  parts text[] := string_to_array(p_topic, ':');
begin
  if auth.uid() is null or p_topic is null then
    return false;
  end if;
  if p_topic ~ ('^(campaign|rolls|clock|rests|downtime):' || id_pattern || '$') then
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

-- HELPERS -------------------------------------------------------------------------------------

-- DM only: what moving the whole campaign's clock now would cut across (P6-3's warning, for every group).
create function public.downtime_clock_warnings(p_campaign uuid) returns text[]
language plpgsql stable security definer set search_path = public as $$
declare
  notes text[] := '{}';
  spot text;
  c record;
begin
  perform require_dm(p_campaign);
  select coalesce(g.name, 'A group') into spot
    from campaign_spotlight s left join party_groups g on g.id = s.group_id
   where s.campaign_id = p_campaign and s.group_id is not null;
  if spot is not null then
    notes := notes || (spot || ' has the spotlight.');
  end if;
  for c in select name from combats where campaign_id = p_campaign and status in ('setup', 'active') order by created_at loop
    notes := notes || format('The combat “%s” is under way.', c.name);
  end loop;
  return notes;
end $$;

-- {} or checked coins (coins_of refuses anything else, and an all-zero purse, which here means "free")
create function public.downtime_cost(p_cost jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
declare
  k record;
begin
  if p_cost is null or p_cost = '{}'::jsonb then
    return '{}';
  end if;
  if jsonb_typeof(p_cost) = 'object' and not exists (
    select 1 from jsonb_each(p_cost) e where jsonb_typeof(e.value) <> 'number' or (e.value)::text::numeric <> 0
  ) then
    return '{}';
  end if;
  select * into k from coins_of(p_cost);
  return jsonb_strip_nulls(jsonb_build_object(
    'cp', nullif(k.cp, 0), 'sp', nullif(k.sp, 0), 'gp', nullif(k.gp, 0), 'pp', nullif(k.pp, 0)));
end $$;

-- null, or a checked { skill, dc, showOdds }
create function public.downtime_check(p_check jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
begin
  if p_check is null or jsonb_typeof(p_check) = 'null' then
    return null;
  end if;
  if jsonb_typeof(p_check) <> 'object' or not dialogue_check_key_valid(p_check ->> 'skill') then
    raise exception 'Choose a skill or an ability for the check' using errcode = '22023';
  end if;
  if jsonb_typeof(p_check -> 'dc') <> 'number' or (p_check ->> 'dc')::numeric <> floor((p_check ->> 'dc')::numeric)
     or (p_check ->> 'dc')::int not between 1 and 30 then
    raise exception 'The DC is a whole number from 1 to 30' using errcode = '22023';
  end if;
  return jsonb_build_object('skill', p_check ->> 'skill', 'dc', (p_check ->> 'dc')::int,
                            'showOdds', coalesce((p_check ->> 'showOdds')::boolean, true));
end $$;

-- the activity, locked, and who may act on it
create function public.downtime_activity_for(p_activity uuid, p_dm_only boolean) returns public.downtime_activities
language plpgsql security definer set search_path = public as $$
declare
  a downtime_activities;
begin
  select * into a from downtime_activities where id = p_activity for update;
  if a.id is null or not (is_dm(a.campaign_id) or (not p_dm_only and plays_character(a.character_id))) then
    if a.id is not null and is_member(a.campaign_id) then
      raise exception 'Only the DM can do that' using errcode = '42501';
    end if;
    raise exception 'There is no such activity' using errcode = 'P0002';
  end if;
  return a;
end $$;

-- PERIODS -------------------------------------------------------------------------------------

-- DM only. Moves the clock by the period's days ("Downtime: <name>") unless p_move_clock is false. With other groups
-- busy (downtime_clock_warnings), moving the clock needs p_acknowledge.
create function public.open_period(
  p_campaign uuid, p_name text, p_days int, p_move_clock boolean default true, p_acknowledge boolean default false
) returns public.downtime_periods
language plpgsql security definer set search_path = public as $$
declare
  warnings text[];
  was bigint;
  result downtime_periods;
begin
  perform require_dm(p_campaign);
  if p_days is null or p_days not between 1 and 365 then
    raise exception 'A downtime period lasts from 1 to 365 days' using errcode = '22023';
  end if;
  if exists (select 1 from downtime_periods where campaign_id = p_campaign and status = 'open') then
    raise exception 'Close the open downtime period first' using errcode = '23505';
  end if;
  if coalesce(p_move_clock, true) and not coalesce(p_acknowledge, false) then
    warnings := downtime_clock_warnings(p_campaign);
    if cardinality(warnings) > 0 then
      raise exception 'Moving the clock now cuts across other groups: %', array_to_string(warnings, ' ')
        using errcode = '55000';
    end if;
  end if;
  select game_seconds into was from campaigns where id = p_campaign for update;
  insert into downtime_periods (campaign_id, name, days, opened_at_seconds, clock_moved)
  values (p_campaign, btrim(coalesce(nullif(btrim(p_name), ''), 'Downtime')), p_days, was,
          coalesce(p_move_clock, true))
  returning * into result;
  if result.clock_moved then
    perform move_clock(p_campaign, p_days::bigint * 86400, 'Downtime: ' || result.name);
  end if;
  return result;
end $$;

-- DM only. Proposals still waiting are cancelled.
create function public.close_period(p_period uuid) returns public.downtime_periods
language plpgsql security definer set search_path = public as $$
declare
  result downtime_periods;
begin
  select * into result from downtime_periods where id = p_period for update;
  if result.id is null then
    raise exception 'There is no such downtime period' using errcode = 'P0002';
  end if;
  perform require_dm(result.campaign_id);
  if result.status = 'closed' then
    raise exception 'That downtime period is already closed' using errcode = '22023';
  end if;
  update downtime_activities set status = 'cancelled' where period_id = p_period and status = 'proposed';
  update downtime_periods set status = 'closed', closed_at = now() where id = p_period returning * into result;
  return result;
end $$;

-- ACTIVITIES ----------------------------------------------------------------------------------

-- A player for their own character, or the DM for any. The days asked for are a proposal; the DM sets them.
create function public.propose_activity(
  p_period uuid, p_character uuid, p_kind text, p_title text, p_description text default '',
  p_days int default 1, p_linked_item_ref text default null
) returns public.downtime_activities
language plpgsql security definer set search_path = public as $$
declare
  p downtime_periods;
  result downtime_activities;
begin
  select * into p from downtime_periods where id = p_period;
  if p.id is null or not can_play(p.campaign_id) then
    raise exception 'There is no such downtime period' using errcode = 'P0002';
  end if;
  if not (is_dm(p.campaign_id) or plays_character(p_character)) then
    raise exception 'You can only propose activities for your own characters' using errcode = '42501';
  end if;
  if p.status <> 'open' then
    raise exception 'That downtime period is closed' using errcode = '22023';
  end if;
  if p_days is null or p_days < 1 or p_days > p.days then
    raise exception 'Propose from 1 to % days (the length of the period)', p.days using errcode = '22023';
  end if;
  insert into downtime_activities (campaign_id, period_id, character_id, kind, title, description, days_required,
                                   linked_item_ref)
  values (p.campaign_id, p_period, p_character, p_kind, btrim(coalesce(p_title, '')), btrim(coalesce(p_description, '')),
          p_days, nullif(btrim(coalesce(p_linked_item_ref, '')), ''))
  returning * into result;
  return result;
end $$;

-- DM only. Sets the days, the cost and the check (and may retitle it), and charges the cost to the character's
-- wallet, once: only a proposed activity can be approved.
create function public.approve_activity(
  p_activity uuid, p_days int, p_cost jsonb default '{}', p_check jsonb default null,
  p_title text default null, p_description text default null
) returns public.downtime_activities
language plpgsql security definer set search_path = public as $$
declare
  a downtime_activities := downtime_activity_for(p_activity, true);
  period_days int := (select days from downtime_periods where id = a.period_id);
  v_cost jsonb := downtime_cost(p_cost);
  v_title text := btrim(coalesce(nullif(btrim(p_title), ''), a.title));
  result downtime_activities;
begin
  if a.status <> 'proposed' then
    raise exception 'Only a proposed activity can be approved' using errcode = '22023';
  end if;
  if p_days is null or p_days < 1 or p_days > period_days then
    raise exception 'Set from 1 to % days (the length of the period)', period_days using errcode = '22023';
  end if;
  if v_cost <> '{}'::jsonb then
    perform move_coins('character', a.character_id, coalesce((v_cost ->> 'cp')::int, 0),
                       coalesce((v_cost ->> 'sp')::int, 0), coalesce((v_cost ->> 'gp')::int, 0),
                       coalesce((v_cost ->> 'pp')::int, 0), -1, 'other', 'Downtime: ' || v_title);
  end if;
  update downtime_activities
     set status = 'approved', days_required = p_days, cost = v_cost, skill_check = downtime_check(p_check),
         title = v_title,
         description = coalesce(btrim(p_description), description), approved_at = now()
   where id = p_activity
  returning * into result;
  return result;
end $$;

-- DM only: changes an activity not yet finished. The cost is fixed once approved; the check, until it is asked for.
create function public.edit_activity(
  p_activity uuid, p_title text, p_description text, p_days int, p_check jsonb default null
) returns public.downtime_activities
language plpgsql security definer set search_path = public as $$
declare
  a downtime_activities := downtime_activity_for(p_activity, true);
  period_days int := (select days from downtime_periods where id = a.period_id);
  result downtime_activities;
begin
  if a.status in ('completed', 'cancelled') then
    raise exception 'That activity is finished' using errcode = '22023';
  end if;
  if p_days is null or p_days < greatest(1, a.days_done) or p_days > period_days then
    raise exception 'Set from % to % days', greatest(1, a.days_done), period_days using errcode = '22023';
  end if;
  if a.check_request_id is not null and downtime_check(p_check) is distinct from a.skill_check then
    raise exception 'The check has already been asked for' using errcode = '22023';
  end if;
  update downtime_activities
     set title = btrim(coalesce(nullif(btrim(p_title), ''), title)), description = btrim(coalesce(p_description, '')),
         days_required = p_days, skill_check = downtime_check(p_check)
   where id = p_activity
  returning * into result;
  return result;
end $$;

-- The owner (or the DM) spends days of the open period on an approved activity. One character spends no more days
-- in a period than it has, across all their activities.
create function public.spend_days(p_activity uuid, p_days int) returns public.downtime_activities
language plpgsql security definer set search_path = public as $$
declare
  a downtime_activities := downtime_activity_for(p_activity, false);
  p downtime_periods;
  allocated int;
  result downtime_activities;
begin
  -- one spend at a time in a period, so two at once cannot both fit
  select * into p from downtime_periods where id = a.period_id for update;
  if a.status not in ('approved', 'in_progress') then
    raise exception 'Days can only be spent on an approved activity' using errcode = '22023';
  end if;
  if p.status <> 'open' then
    raise exception 'That downtime period is closed' using errcode = '22023';
  end if;
  if p_days is null or p_days < 1 then
    raise exception 'Spend at least one day' using errcode = '22023';
  end if;
  if a.days_done + p_days > a.days_required then
    raise exception 'That is more days than the activity needs (% left)', a.days_required - a.days_done
      using errcode = '22023';
  end if;
  select coalesce(sum(days_done), 0) into allocated
    from downtime_activities where period_id = a.period_id and character_id = a.character_id;
  if allocated + p_days > p.days then
    raise exception 'Only % days of downtime left for this character', p.days - allocated using errcode = '22023';
  end if;
  update downtime_activities set days_done = days_done + p_days, status = 'in_progress'
   where id = p_activity returning * into result;
  return result;
end $$;

-- DM only: once the days are done, offers the activity's check to the character's owner (a P4-6 check request).
create function public.request_activity_check(p_activity uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  a downtime_activities := downtime_activity_for(p_activity, true);
  request uuid;
begin
  if a.skill_check is null then
    raise exception 'That activity has no check' using errcode = '22023';
  end if;
  if a.status not in ('approved', 'in_progress') then
    raise exception 'That activity is not under way' using errcode = '22023';
  end if;
  if a.days_done < a.days_required then
    raise exception 'The days are not done yet (% left)', a.days_required - a.days_done using errcode = '22023';
  end if;
  if a.check_request_id is not null then
    raise exception 'The check has already been asked for' using errcode = '23505';
  end if;
  request := offer_check(a.campaign_id, array[a.character_id], a.skill_check ->> 'skill', 'check',
                         (a.skill_check ->> 'dc')::int, 'normal', null, (a.skill_check ->> 'showOdds')::boolean,
                         left('Downtime: ' || a.title, 200));
  update downtime_activities set check_request_id = request where id = p_activity;
  return request;
end $$;

-- DM only: finishes an activity whose days are done, with its check's result when it has one, a note, and
-- optionally an item for the character (p_item: { name, kind, definition, quantity, weight, valueCp, srdRef }) and
-- an effect on them (p_effect: { name, stat, mode, value, duration }).
create function public.complete_activity(
  p_activity uuid, p_note text default '', p_item jsonb default null, p_effect jsonb default null
) returns public.downtime_activities
language plpgsql security definer set search_path = public as $$
declare
  a downtime_activities := downtime_activity_for(p_activity, true);
  r rolls;
  out jsonb;
  made items;
  applied effects;
  result downtime_activities;
begin
  if a.status not in ('approved', 'in_progress') then
    raise exception 'That activity is not under way' using errcode = '22023';
  end if;
  if a.days_done < a.days_required then
    raise exception 'The days are not done yet (% left)', a.days_required - a.days_done using errcode = '22023';
  end if;
  if char_length(coalesce(p_note, '')) > 1000 then
    raise exception 'Keep the note under 1,000 characters' using errcode = '22023';
  end if;
  out := jsonb_build_object('note', btrim(coalesce(p_note, '')));
  if a.skill_check is not null then
    if a.check_request_id is null then
      raise exception 'Ask for the check first' using errcode = '22023';
    end if;
    select ro.* into r
      from check_answers ans join rolls ro on ro.id = ans.roll_id
     where ans.request_id = a.check_request_id and ans.character_id = a.character_id;
    if r.id is null then
      raise exception 'Waiting for the check to be rolled' using errcode = '22023';
    end if;
    update check_requests set status = 'closed' where id = a.check_request_id;
    out := out || jsonb_build_object('check', jsonb_build_object(
      'requestId', a.check_request_id, 'rollId', r.id, 'skill', a.skill_check ->> 'skill',
      'dc', (a.skill_check ->> 'dc')::int, 'total', r.total, 'success', coalesce(r.success, r.total >= r.target)));
  end if;
  if p_item is not null and jsonb_typeof(p_item) = 'object' then
    made := create_item(a.campaign_id, p_item ->> 'name', coalesce(p_item ->> 'kind', 'gear'),
                        coalesce(p_item -> 'definition', '{}'), 'character', a.character_id,
                        coalesce((p_item ->> 'quantity')::int, 1), (p_item ->> 'weight')::numeric,
                        coalesce((p_item ->> 'valueCp')::int, 0), null, false, false, p_item ->> 'srdRef');
    out := out || jsonb_build_object('itemId', made.entity_id, 'itemName', (select name from entities where id = made.entity_id));
  end if;
  if p_effect is not null and jsonb_typeof(p_effect) = 'object' then
    applied := apply_effect(a.character_id, p_effect ->> 'name', left('Downtime: ' || a.title, 120),
                            p_effect ->> 'stat', coalesce(p_effect ->> 'mode', 'add'), (p_effect ->> 'value')::int,
                            coalesce(p_effect -> 'duration', '{"kind": "permanent"}'));
    out := out || jsonb_build_object('effectId', applied.id, 'effectName', applied.name);
  end if;
  update downtime_activities set status = 'completed', outcome = out, completed_at = now()
   where id = p_activity returning * into result;
  return result;
end $$;

-- The owner while it is proposed; the DM until it is finished. No refund (app rule).
create function public.cancel_activity(p_activity uuid) returns public.downtime_activities
language plpgsql security definer set search_path = public as $$
declare
  a downtime_activities := downtime_activity_for(p_activity, false);
  result downtime_activities;
begin
  if a.status in ('completed', 'cancelled') then
    raise exception 'That activity is finished' using errcode = '22023';
  end if;
  if not is_dm(a.campaign_id) and a.status <> 'proposed' then
    raise exception 'Only the DM can cancel an approved activity' using errcode = '42501';
  end if;
  if a.check_request_id is not null then
    update check_requests set status = 'closed' where id = a.check_request_id;
  end if;
  update downtime_activities set status = 'cancelled' where id = p_activity returning * into result;
  return result;
end $$;

-- GRANTS --------------------------------------------------------------------------------------

revoke execute on function
  public.downtime_activities_check(), public.downtime_cost(jsonb), public.downtime_check(jsonb),
  public.downtime_activity_for(uuid, boolean),
  public.downtime_clock_warnings(uuid), public.open_period(uuid, text, int, boolean, boolean),
  public.close_period(uuid), public.propose_activity(uuid, uuid, text, text, text, int, text),
  public.approve_activity(uuid, int, jsonb, jsonb, text, text), public.edit_activity(uuid, text, text, int, jsonb),
  public.spend_days(uuid, int), public.request_activity_check(uuid),
  public.complete_activity(uuid, text, jsonb, jsonb), public.cancel_activity(uuid)
from public, anon, authenticated;

grant execute on function
  public.downtime_clock_warnings(uuid), public.open_period(uuid, text, int, boolean, boolean),
  public.close_period(uuid), public.propose_activity(uuid, uuid, text, text, text, int, text),
  public.approve_activity(uuid, int, jsonb, jsonb, text, text), public.edit_activity(uuid, text, text, int, jsonb),
  public.spend_days(uuid, int), public.request_activity_check(uuid),
  public.complete_activity(uuid, text, jsonb, jsonb), public.cancel_activity(uuid)
to authenticated;
