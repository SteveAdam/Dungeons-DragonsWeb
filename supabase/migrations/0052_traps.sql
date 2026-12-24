-- P6-11: traps on a map.
--
--   * traps: where a trap is (image pixels), how it is found, what sets it off, how it is disarmed, and its state.
--     DM only. trap_secrets holds the effect and the DM's notes, also DM only.
--   * Players never read either table. get_traps_for_player returns the traps their group has found that are still
--     waiting (state 'detected'), with no effect, DC or notes.
--   * trap_detections: which group found which trap, and how (a passive score, a search, or the DM).
--   * trap_prompts: "Trap triggered: apply?" for the DM, and "Disarming failed: leave it or set it off?".
--   * trap_disarms links a player's disarm attempt to the check request it made (P4-6 check requests).
--   * trap_log: append-only, everything that happens to a trap and everything the DM does with one.
--
-- Rules (SRD 5.2.1 "Traps"): a trap goes off when a creature enters its area or touches it; it is found with a
-- Wisdom (Perception) or Intelligence (Investigation) check, a passive score meeting the DC noticing it; after it goes
-- off it is inert. App defaults: a passive check runs within 10 feet (inside the area when the map has no scale);
-- the DM resolves a triggered trap; a reset trap is armed again and forgotten by every group.

-- VALIDATION ------------------------------------------------------------------------------------------

-- { skill: perception | investigation, dc: 1-30, passive: boolean }
create function public.trap_detect_valid(d jsonb) returns boolean
language sql immutable set search_path = public as $$
  select jsonb_typeof(d) = 'object'
     and d ->> 'skill' in ('perception', 'investigation')
     and jsonb_typeof(d -> 'dc') = 'number' and (d ->> 'dc') ~ '^\d+$' and (d ->> 'dc')::int between 1 and 30
     and jsonb_typeof(d -> 'passive') = 'boolean'
$$;

-- { skill: a check key (P4-6), dc: 1-30, tool: null or a name, showOdds: boolean }
create function public.trap_disarm_valid(d jsonb) returns boolean
language sql immutable set search_path = public as $$
  select jsonb_typeof(d) = 'object'
     and dialogue_check_key_valid(d ->> 'skill')
     and jsonb_typeof(d -> 'dc') = 'number' and (d ->> 'dc') ~ '^\d+$' and (d ->> 'dc')::int between 1 and 30
     and (jsonb_typeof(d -> 'tool') = 'null' or (jsonb_typeof(d -> 'tool') = 'string'
                                                 and char_length(btrim(d ->> 'tool')) between 1 and 60))
     and jsonb_typeof(d -> 'showOdds') = 'boolean'
$$;

-- { save: null | { ability, dc, onSuccess: none | half }, damage: [{ dice: "2d6" or "1d10 + 2", type }] (at most 4),
--   conditions: SRD condition names, text: at most 500 characters }
create function public.trap_effect_valid(e jsonb) returns boolean
language plpgsql immutable set search_path = public as $$
declare
  part jsonb;
begin
  if jsonb_typeof(e) <> 'object' or jsonb_typeof(e -> 'damage') <> 'array' or jsonb_typeof(e -> 'conditions') <> 'array'
     or jsonb_typeof(e -> 'text') <> 'string' or char_length(e ->> 'text') > 500
     or jsonb_array_length(e -> 'damage') > 4 or jsonb_array_length(e -> 'conditions') > 14 then
    return false;
  end if;
  if jsonb_typeof(e -> 'save') = 'object' then
    if not (e #>> '{save,ability}' in ('str', 'dex', 'con', 'int', 'wis', 'cha')
            and jsonb_typeof(e #> '{save,dc}') = 'number' and (e #>> '{save,dc}') ~ '^\d+$'
            and (e #>> '{save,dc}')::int between 1 and 30
            and e #>> '{save,onSuccess}' in ('none', 'half')) then
      return false;
    end if;
  elsif jsonb_typeof(e -> 'save') is distinct from 'null' then
    return false;
  end if;
  for part in select * from jsonb_array_elements(e -> 'damage') loop
    if jsonb_typeof(part) <> 'object'
       or coalesce(part ->> 'dice', '') !~ '^\s*([1-9]|[1-3][0-9]|40)d([1-9]|1[0-9]|20)(\s*\+\s*\d{1,3})?\s*$'
       or part ->> 'type' not in ('acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing',
                                  'poison', 'psychic', 'radiant', 'slashing', 'thunder') then
      return false;
    end if;
  end loop;
  for part in select * from jsonb_array_elements(e -> 'conditions') loop
    if part #>> '{}' not in ('blinded', 'charmed', 'deafened', 'frightened', 'grappled', 'incapacitated', 'invisible',
                              'paralyzed', 'petrified', 'poisoned', 'prone', 'restrained', 'stunned', 'unconscious') then
      return false;
    end if;
  end loop;
  return true;
end $$;

-- TABLES ------------------------------------------------------------------------------------------------

create table public.traps (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  map_id uuid not null references public.maps (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  shape text not null default 'cell' check (shape in ('cell', 'circle', 'polygon')),
  x double precision not null check (x >= 0),
  y double precision not null check (y >= 0),
  -- a circle's radius, or half a cell's side, in image pixels
  radius double precision not null default 35 check (radius > 0 and radius <= 5000),
  points jsonb not null default '[]' check (jsonb_typeof(points) = 'array' and jsonb_array_length(points) <= 40),
  detect jsonb not null check (trap_detect_valid(detect)),
  trigger text not null default 'enter' check (trigger in ('enter', 'touch', 'open', 'manual')),
  state text not null default 'armed' check (state in ('armed', 'detected', 'triggered', 'disarmed')),
  disarm jsonb check (disarm is null or trap_disarm_valid(disarm)),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint traps_polygon_points check (shape <> 'polygon' or jsonb_array_length(points) >= 3)
);
create index traps_map_idx on public.traps (map_id);

create table public.trap_secrets (
  trap_id uuid primary key references public.traps (id) on delete cascade,
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  effect jsonb not null check (trap_effect_valid(effect)),
  notes text not null default '' check (char_length(notes) <= 1000)
);

create table public.trap_detections (
  trap_id uuid not null references public.traps (id) on delete cascade,
  group_id uuid not null references public.party_groups (id) on delete cascade,
  how text not null check (how in ('passive', 'search', 'dm')),
  at timestamptz not null default now(),
  primary key (trap_id, group_id)
);

create table public.trap_prompts (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  trap_id uuid not null references public.traps (id) on delete cascade,
  kind text not null check (kind in ('trigger', 'disarm_failed')),
  -- who set it off or tried to disarm it: a group (moved into the area), characters, or no one (the DM's button)
  group_id uuid references public.party_groups (id) on delete set null,
  character_ids uuid[] not null default '{}',
  reason text not null check (char_length(reason) between 1 and 200),
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create index trap_prompts_campaign_idx on public.trap_prompts (campaign_id, status, created_at desc);
-- one open "triggered" prompt per trap at a time
create unique index trap_prompts_one_open on public.trap_prompts (trap_id) where status = 'open';

create table public.trap_disarms (
  request_id uuid primary key references public.check_requests (id) on delete cascade,
  trap_id uuid not null references public.traps (id) on delete cascade,
  character_id uuid not null references public.characters (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index trap_disarms_trap_idx on public.trap_disarms (trap_id);

create table public.trap_log (
  id bigint generated always as identity primary key,
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  -- no reference: the log outlives a deleted trap
  trap_id uuid not null,
  trap_name text not null,
  event text not null check (event in ('placed', 'changed', 'removed', 'duplicated', 'reset', 'detected', 'triggered',
                                       'applied', 'dismissed', 'disarm_tried', 'disarmed', 'disarm_failed')),
  character_id uuid,
  details jsonb not null default '{}' check (jsonb_typeof(details) = 'object'),
  actor uuid,
  at timestamptz not null default now()
);
create index trap_log_campaign_idx on public.trap_log (campaign_id, id desc);
create trigger trap_log_append_only before update or delete on public.trap_log
  for each row execute function public.log_append_only();
create trigger trap_log_no_truncate before truncate on public.trap_log
  for each statement execute function public.path_audit_frozen();

-- GUARDS AND THE LOG ------------------------------------------------------------------------------------

-- Writes one log row. Internal.
create function public.trap_log_event(t public.traps, p_event text, p_character uuid, p_details jsonb, p_actor uuid)
returns void
language sql volatile security definer set search_path = public as $$
  insert into trap_log (campaign_id, trap_id, trap_name, event, character_id, details, actor)
  values (t.campaign_id, t.id, t.name, p_event, p_character, coalesce(p_details, '{}'), p_actor)
$$;

-- A trap belongs to its map's campaign; it is placed armed; its state changes only through the functions below
-- (which set dnd.trap_state for their transaction); the DM's own edits are logged.
create function public.traps_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    -- not while the whole campaign is being deleted
    if exists (select 1 from campaigns where id = old.campaign_id) then
      perform trap_log_event(old, 'removed', null, '{}', auth.uid());
    end if;
    return old;
  end if;
  new.campaign_id := map_campaign(new.map_id);
  if new.campaign_id is null then
    raise exception 'That map does not exist' using errcode = '22023';
  end if;
  if tg_op = 'INSERT' then
    if coalesce(current_setting('dnd.trap_state', true), '') <> 'on' then
      new.state := 'armed';
    end if;
    if (select count(*) from traps where map_id = new.map_id) >= 200 then
      raise exception 'A map holds at most 200 traps' using errcode = '22023';
    end if;
    return new;
  end if;
  if new.map_id <> old.map_id then
    raise exception 'A trap stays on its map: place a new one instead' using errcode = '22023';
  end if;
  if new.state <> old.state and coalesce(current_setting('dnd.trap_state', true), '') <> 'on' then
    raise exception 'A trap''s state changes only by finding, setting off, disarming or resetting it'
      using errcode = '42501';
  end if;
  return new;
end $$;
create trigger traps_guard_trg before insert or update or delete on public.traps
  for each row execute function public.traps_guard();

create function public.traps_log_edits() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if coalesce(current_setting('dnd.trap_state', true), '') <> 'on' then
      perform trap_log_event(new, 'placed', null, jsonb_build_object('x', new.x, 'y', new.y), auth.uid());
    end if;
  elsif (to_jsonb(new) - 'state') is distinct from (to_jsonb(old) - 'state') then
    perform trap_log_event(new, 'changed', null, '{}', auth.uid());
  end if;
  return null;
end $$;
create trigger traps_log_edits_trg after insert or update on public.traps
  for each row execute function public.traps_log_edits();

create function public.trap_secrets_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  t traps;
begin
  select * into t from traps where id = new.trap_id;
  if t.id is null then
    raise exception 'That trap does not exist' using errcode = '22023';
  end if;
  new.campaign_id := t.campaign_id;
  if tg_op = 'UPDATE' and (new.effect is distinct from old.effect or new.notes is distinct from old.notes) then
    perform trap_log_event(t, 'changed', null, jsonb_build_object('what', 'effect'), auth.uid());
  end if;
  return new;
end $$;
create trigger trap_secrets_guard_trg before insert or update on public.trap_secrets
  for each row execute function public.trap_secrets_guard();

-- ROW LEVEL SECURITY: the DM only ------------------------------------------------------------------------

alter table public.traps enable row level security;
alter table public.trap_secrets enable row level security;
alter table public.trap_detections enable row level security;
alter table public.trap_prompts enable row level security;
alter table public.trap_disarms enable row level security;
alter table public.trap_log enable row level security;
revoke all on public.traps, public.trap_secrets, public.trap_detections, public.trap_prompts, public.trap_disarms,
  public.trap_log from anon;
revoke insert, update, delete, truncate on public.trap_detections, public.trap_prompts, public.trap_disarms,
  public.trap_log from authenticated;

create policy "dm reads and writes traps" on public.traps for all to authenticated
  using (is_dm(campaign_id)) with check (is_dm(campaign_id));
create policy "dm reads and writes trap secrets" on public.trap_secrets for all to authenticated
  using (is_dm(campaign_id)) with check (is_dm(campaign_id));
create policy "dm reads trap detections" on public.trap_detections for select to authenticated
  using (exists (select 1 from traps t where t.id = trap_id));
create policy "dm reads trap prompts" on public.trap_prompts for select to authenticated using (is_dm(campaign_id));
create policy "dm reads trap disarms" on public.trap_disarms for select to authenticated
  using (exists (select 1 from traps t where t.id = trap_id));
create policy "dm reads the trap log" on public.trap_log for select to authenticated using (is_dm(campaign_id));

-- GEOMETRY ----------------------------------------------------------------------------------------------

-- Feet per image pixel from the map's scale, or null when it has none.
create function public.map_ft_per_px(m uuid) returns double precision
language sql stable security definer set search_path = public as $$
  select (map_miles_per_px(m) * 5280)::double precision
$$;

-- How far a point is from a trap's area, in image pixels: 0 inside it. The rules engine's trapDistance matches this.
create function public.trap_distance_px(t public.traps, px double precision, py double precision)
returns double precision
language plpgsql immutable set search_path = public as $$
declare
  n int;
  i int;
  j int;
  x1 double precision; y1 double precision; x2 double precision; y2 double precision;
  inside boolean := false;
  best double precision := 'infinity';
  dx double precision; dy double precision; len double precision; f double precision;
begin
  if t.shape = 'circle' then
    return greatest(0, sqrt(power(px - t.x, 2) + power(py - t.y, 2)) - t.radius);
  elsif t.shape = 'cell' then
    return sqrt(power(greatest(0, abs(px - t.x) - t.radius), 2) + power(greatest(0, abs(py - t.y) - t.radius), 2));
  end if;
  n := jsonb_array_length(t.points);
  if n < 3 then
    return 'infinity';
  end if;
  j := n - 1;
  for i in 0 .. n - 1 loop
    x1 := (t.points -> i ->> 'x')::double precision; y1 := (t.points -> i ->> 'y')::double precision;
    x2 := (t.points -> j ->> 'x')::double precision; y2 := (t.points -> j ->> 'y')::double precision;
    if (y1 > py) <> (y2 > py) and px < (x2 - x1) * (py - y1) / (y2 - y1) + x1 then
      inside := not inside;
    end if;
    dx := x2 - x1; dy := y2 - y1; len := dx * dx + dy * dy;
    f := case when len = 0 then 0 else greatest(0, least(1, ((px - x1) * dx + (py - y1) * dy) / len)) end;
    best := least(best, sqrt(power(px - (x1 + f * dx), 2) + power(py - (y1 + f * dy), 2)));
    j := i;
  end loop;
  return case when inside then 0 else best end;
end $$;

-- Tells these users of the campaign that something about traps changed: the client refetches (no secrets ride along).
-- Internal: also called with the service role, so it sends to each user's topic directly (as 0041 does).
create function public.trap_notify(c uuid, p_users uuid[], p_event text, p_payload jsonb) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  u uuid;
begin
  foreach u in array coalesce(p_users, '{}') loop
    perform realtime.send(
      jsonb_build_object(
        'sender', coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'),
        'senderRole', 'dm',
        'sentAt', to_char(clock_timestamp() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'data', p_payload),
      p_event, 'user:' || c || ':' || u, true);
  end loop;
end $$;

-- the DM users of a campaign, to tell them of a prompt
create function public.campaign_dms(c uuid) returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(user_id), '{}') from members where campaign_id = c and role = 'dm'
$$;

-- Opens a "triggered" prompt for the DM unless one is open already. Internal; the caller has set dnd.trap_state.
create function public.trap_open_prompt(t public.traps, p_kind text, p_group uuid, p_characters uuid[], p_reason text,
                                        p_actor uuid)
returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  new_id uuid;
begin
  if exists (select 1 from trap_prompts where trap_id = t.id and status = 'open') then
    return null;
  end if;
  insert into trap_prompts (campaign_id, trap_id, kind, group_id, character_ids, reason)
  values (t.campaign_id, t.id, p_kind, p_group, coalesce(p_characters, '{}'), left(p_reason, 200))
  returning id into new_id;
  if p_kind = 'trigger' then
    perform trap_log_event(t, 'triggered', null, jsonb_build_object('reason', p_reason, 'groupId', p_group,
                                                                    'characterIds', to_jsonb(coalesce(p_characters, '{}'))), p_actor);
  end if;
  perform trap_notify(t.campaign_id, campaign_dms(t.campaign_id), 'traps_updated',
                       jsonb_build_object('promptId', new_id, 'trapId', t.id));
  return new_id;
end $$;

-- PLAYERS -----------------------------------------------------------------------------------------------

-- The traps on a map that one of the signed-in player's groups has found and that are still waiting: where they
-- are and how they might be disarmed. Never the effect, a DC or the DM's notes; nothing for a trap no group of theirs
-- found, or one that has gone off or been disarmed.
create function public.get_traps_for_player(p_map uuid)
returns table (id uuid, name text, shape text, x double precision, y double precision, radius double precision,
               points jsonb, disarm_check text, disarm_tool text)
language sql stable security definer set search_path = public as $$
  select t.id, t.name, t.shape, t.x, t.y, t.radius, t.points, t.disarm ->> 'skill', t.disarm ->> 'tool'
  from traps t
  join maps m on m.id = t.map_id
  where t.map_id = p_map
    and t.state = 'detected'
    and is_member(t.campaign_id)
    and (m.visible_to_players or is_dm(t.campaign_id))
    and exists (
      select 1 from trap_detections d
      join party_group_members pm on pm.group_id = d.group_id
      join characters ch on ch.id = pm.character_id
      where d.trap_id = t.id and ch.owner_id = auth.uid())
  order by t.created_at
$$;

-- A player tries to disarm a trap their character's group found: a check request (P4-6) for that character, with
-- the trap's DC, the odds shown only when the DM allows it. The answer, rolled through the roll function, disarms
-- the trap or asks the DM what the failure does. Returns the request's id.
create function public.request_disarm(p_trap uuid, p_character uuid) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  t traps;
  ch characters;
  req uuid;
begin
  select * into t from traps where id = p_trap for update;
  select * into ch from characters where id = p_character;
  if t.id is null or ch.id is null or ch.campaign_id <> t.campaign_id or not plays_character(p_character) then
    raise exception 'You can only disarm with your own character, in its campaign' using errcode = '42501';
  end if;
  if t.state <> 'detected' or not exists (
    select 1 from trap_detections d join party_group_members pm on pm.group_id = d.group_id
    where d.trap_id = t.id and pm.character_id = p_character) then
    raise exception 'Your group has not found a trap there' using errcode = '42501';
  end if;
  if t.disarm is null then
    raise exception 'That trap cannot be disarmed with a check: ask the DM' using errcode = '22023';
  end if;
  if exists (select 1 from trap_disarms td join check_requests r on r.id = td.request_id
              where td.trap_id = t.id and r.status = 'open') then
    raise exception 'Someone is already trying to disarm it' using errcode = '23505';
  end if;
  insert into check_requests (campaign_id, character_ids, skill_or_ability, kind, dc, mode, show_odds, prompt,
                              created_by)
  values (t.campaign_id, array[p_character], t.disarm ->> 'skill', 'check', (t.disarm ->> 'dc')::int, 'normal',
          (t.disarm ->> 'showOdds')::boolean,
          left(format('Disarm %s%s', t.name, coalesce(' with ' || (t.disarm ->> 'tool'), '')), 200), auth.uid())
  returning id into req;
  insert into trap_disarms (request_id, trap_id, character_id) values (req, t.id, p_character);
  perform trap_log_event(t, 'disarm_tried', p_character, jsonb_build_object('requestId', req), auth.uid());
  perform trap_notify(t.campaign_id, array[auth.uid()], 'check_offer', jsonb_build_object('requestId', req));
  return req;
end $$;

-- The answer to a disarm request: success disarms the trap; failure asks the DM whether it stays armed or goes off.
create function public.trap_disarm_answered() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  td trap_disarms;
  t traps;
  r rolls;
  ok boolean;
begin
  select * into td from trap_disarms where request_id = new.request_id;
  if td.request_id is null then
    return new;
  end if;
  select * into t from traps where id = td.trap_id for update;
  select * into r from rolls where id = new.roll_id;
  ok := coalesce(r.success, r.total >= r.target, false);
  update check_requests set status = 'closed' where id = new.request_id;
  perform set_config('dnd.trap_state', 'on', true);
  if t.state <> 'detected' then
    return new;
  end if;
  if ok then
    update traps set state = 'disarmed' where id = t.id;
    perform trap_log_event(t, 'disarmed', new.character_id, jsonb_build_object('total', r.total), r.rolled_by);
    perform trap_notify(t.campaign_id, campaign_dms(t.campaign_id), 'traps_updated', jsonb_build_object('trapId', t.id));
  else
    perform trap_log_event(t, 'disarm_failed', new.character_id, jsonb_build_object('total', r.total), r.rolled_by);
    perform trap_open_prompt(t, 'disarm_failed', null, array[new.character_id],
                             format('%s failed to disarm %s', (select name from characters where id = new.character_id),
                                    t.name), r.rolled_by);
  end if;
  return new;
end $$;
create trigger trap_disarm_answered after insert on public.check_answers
  for each row execute function public.trap_disarm_answered();

-- THE DM ------------------------------------------------------------------------------------------------

-- The DM sets a trap off by hand.
create function public.trigger_trap(p_trap uuid) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  t traps;
begin
  select * into t from traps where id = p_trap for update;
  if t.id is null or not is_dm(t.campaign_id) then
    raise exception 'Only the DM can do that' using errcode = '42501';
  end if;
  if t.state not in ('armed', 'detected') then
    raise exception 'That trap has already gone off or been disarmed: reset it first' using errcode = '22023';
  end if;
  if exists (select 1 from trap_prompts where trap_id = t.id and status = 'open') then
    raise exception 'That trap is already waiting for you' using errcode = '23505';
  end if;
  return trap_open_prompt(t, 'trigger', null, '{}', 'The DM set it off', auth.uid());
end $$;

-- After a failed disarm: leave the trap as it is, or set it off on the character who tried.
create function public.resolve_disarm_failure(p_prompt uuid, p_trigger boolean) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  p trap_prompts;
  t traps;
begin
  select * into p from trap_prompts where id = p_prompt for update;
  if p.id is null or not is_dm(p.campaign_id) then
    raise exception 'Only the DM can do that' using errcode = '42501';
  end if;
  if p.kind <> 'disarm_failed' or p.status <> 'open' then
    raise exception 'That is no longer waiting for you' using errcode = '22023';
  end if;
  update trap_prompts set status = case when p_trigger then 'resolved' else 'dismissed' end, closed_at = now()
   where id = p.id;
  select * into t from traps where id = p.trap_id;
  if not p_trigger then
    perform trap_log_event(t, 'dismissed', null, jsonb_build_object('promptId', p.id, 'left', 'armed'), auth.uid());
    return null;
  end if;
  return trap_open_prompt(t, 'trigger', null, p.character_ids, 'A failed disarm set it off', auth.uid());
end $$;

-- The DM lets a triggered prompt go without applying anything (the trap stays as it was).
create function public.dismiss_trap_prompt(p_prompt uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  p trap_prompts;
begin
  select * into p from trap_prompts where id = p_prompt for update;
  if p.id is null or not is_dm(p.campaign_id) then
    raise exception 'Only the DM can do that' using errcode = '42501';
  end if;
  if p.status <> 'open' then
    raise exception 'That is no longer waiting for you' using errcode = '22023';
  end if;
  update trap_prompts set status = 'dismissed', closed_at = now() where id = p.id;
  perform trap_log_event(t, 'dismissed', null, jsonb_build_object('promptId', p.id), auth.uid())
  from traps t where t.id = p.trap_id;
end $$;

-- Armed again, and forgotten by every group (app rule).
create function public.reset_trap(p_trap uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  t traps;
begin
  select * into t from traps where id = p_trap for update;
  if t.id is null or not is_dm(t.campaign_id) then
    raise exception 'Only the DM can do that' using errcode = '42501';
  end if;
  perform set_config('dnd.trap_state', 'on', true);
  update traps set state = 'armed' where id = t.id;
  delete from trap_detections where trap_id = t.id;
  update trap_prompts set status = 'dismissed', closed_at = now() where trap_id = t.id and status = 'open';
  perform trap_log_event(t, 'reset', null, jsonb_build_object('was', t.state), auth.uid());
  perform set_config('dnd.trap_state', '', true);
end $$;

-- A copy beside the original, armed, with the same effect. Returns the copy's id.
create function public.duplicate_trap(p_trap uuid) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  t traps;
  copy traps;
begin
  select * into t from traps where id = p_trap;
  if t.id is null or not is_dm(t.campaign_id) then
    raise exception 'Only the DM can do that' using errcode = '42501';
  end if;
  perform set_config('dnd.trap_state', 'on', true);
  insert into traps (campaign_id, map_id, name, shape, x, y, radius, points, detect, trigger, state, disarm)
  values (t.campaign_id, t.map_id, left(t.name || ' (copy)', 60), t.shape, t.x + 20, t.y + 20, t.radius,
          coalesce((select jsonb_agg(jsonb_build_object('x', (p ->> 'x')::double precision + 20,
                                                        'y', (p ->> 'y')::double precision + 20))
                    from jsonb_array_elements(t.points) p), '[]'),
          t.detect, t.trigger, 'armed', t.disarm)
  returning * into copy;
  insert into trap_secrets (trap_id, campaign_id, effect, notes)
  select copy.id, copy.campaign_id, effect, notes from trap_secrets where trap_id = t.id;
  perform trap_log_event(copy, 'duplicated', null, jsonb_build_object('from', t.id), auth.uid());
  perform set_config('dnd.trap_state', '', true);
  return copy.id;
end $$;

-- SERVICE ROLE (the roll and combat Edge Functions) -----------------------------------------------------

-- After the DM moves a group's token: each trap near it that the group's best passive score notices is found by
-- the group; a trap set off by entering, with the token inside its area, asks the DM. Returns what happened.
create function public.trap_check_group(p_actor uuid, p_group uuid, p_passives jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  g party_groups;
  t traps;
  ft double precision;
  dist double precision;
  found jsonb := '[]';
  triggered jsonb := '[]';
  members uuid[];
begin
  select * into g from party_groups where id = p_group;
  if g.id is null or not exists (select 1 from members where campaign_id = g.campaign_id and user_id = p_actor
                                                         and role = 'dm') then
    raise exception 'Only the DM can do that' using errcode = '42501';
  end if;
  if p_passives is null or jsonb_typeof(p_passives) <> 'object' then
    raise exception 'Passive scores are an object of skill to score' using errcode = '22023';
  end if;
  if g.map_id is null or g.x is null then
    return jsonb_build_object('detected', found, 'triggered', triggered);
  end if;
  ft := map_ft_per_px(g.map_id);
  select coalesce(array_agg(character_id), '{}') into members from party_group_members where group_id = g.id;
  perform set_config('dnd.trap_state', 'on', true);
  for t in select * from traps where map_id = g.map_id and state in ('armed', 'detected') order by created_at loop
    dist := trap_distance_px(t, g.x, g.y);
    if (case when ft is null then dist = 0 else dist * ft <= 10 end)
       and (t.detect ->> 'passive')::boolean
       and coalesce((p_passives ->> (t.detect ->> 'skill'))::int, 10) >= (t.detect ->> 'dc')::int
       and not exists (select 1 from trap_detections where trap_id = t.id and group_id = g.id) then
      insert into trap_detections (trap_id, group_id, how) values (t.id, g.id, 'passive');
      update traps set state = 'detected' where id = t.id and state = 'armed';
      perform trap_log_event(t, 'detected', null, jsonb_build_object('groupId', g.id, 'how', 'passive',
                                                                     'score', (p_passives ->> (t.detect ->> 'skill'))::int), p_actor);
      perform trap_notify(g.campaign_id, group_players(g.campaign_id, array[g.id]), 'traps_updated',
                           jsonb_build_object('mapId', g.map_id));
      found := found || jsonb_build_object('id', t.id, 'name', t.name);
    elsif dist = 0 and t.trigger = 'enter' then
      if trap_open_prompt(t, 'trigger', g.id, members, format('%s entered it', g.name), p_actor) is not null then
        triggered := triggered || jsonb_build_object('id', t.id, 'name', t.name);
      end if;
    end if;
  end loop;
  perform set_config('dnd.trap_state', '', true);
  return jsonb_build_object('detected', found, 'triggered', triggered);
end $$;

-- After a combat move: a trap set off by entering, with any square of the path (its centre in image pixels, given
-- as [{x, y}]) inside its area, asks the DM. Returns the names of the traps it set off.
create function public.trap_check_points(p_actor uuid, p_map uuid, p_points jsonb, p_character uuid, p_who text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  t traps;
  c uuid := map_campaign(p_map);
  hit jsonb := '[]';
begin
  if c is null or not exists (select 1 from members where campaign_id = c and user_id = p_actor) then
    raise exception 'Only members of this campaign can do that' using errcode = '42501';
  end if;
  if jsonb_typeof(p_points) <> 'array' or jsonb_array_length(p_points) > 60 then
    raise exception 'At most 60 points' using errcode = '22023';
  end if;
  perform set_config('dnd.trap_state', 'on', true);
  for t in select * from traps where map_id = p_map and state in ('armed', 'detected') and trigger = 'enter'
           order by created_at loop
    if exists (select 1 from jsonb_array_elements(p_points) pt
                where trap_distance_px(t, (pt ->> 'x')::double precision, (pt ->> 'y')::double precision) = 0)
       and trap_open_prompt(t, 'trigger', null, case when p_character is null then '{}' else array[p_character] end,
                            format('%s moved into it', coalesce(p_who, 'Someone')), p_actor) is not null then
      hit := hit || to_jsonb(t.name);
    end if;
  end loop;
  perform set_config('dnd.trap_state', '', true);
  return hit;
end $$;

-- What the roll function needs to resolve a prompt: the trap, its effect, and who is in it (the prompt's characters,
-- or the group's). The DM only.
create function public.trap_resolution_context(p_actor uuid, p_prompt uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  p trap_prompts;
  t traps;
  s trap_secrets;
begin
  select * into p from trap_prompts where id = p_prompt;
  if p.id is null or not exists (select 1 from members where campaign_id = p.campaign_id and user_id = p_actor
                                                         and role = 'dm') then
    raise exception 'Only the DM can do that' using errcode = '42501';
  end if;
  select * into t from traps where id = p.trap_id;
  select * into s from trap_secrets where trap_id = t.id;
  return jsonb_build_object(
    'promptId', p.id, 'kind', p.kind, 'status', p.status, 'campaignId', p.campaign_id,
    'trap', jsonb_build_object('id', t.id, 'name', t.name, 'state', t.state),
    'effect', coalesce(s.effect, '{"save": null, "damage": [], "conditions": [], "text": ""}'),
    'characterIds', to_jsonb(case when cardinality(p.character_ids) > 0 then p.character_ids
                                  else coalesce((select array_agg(character_id) from party_group_members
                                                  where group_id = p.group_id), '{}') end));
end $$;

-- Applies a triggered trap, already rolled by the roll function: for each character { characterId, damage (after any
-- save), conditions, save }. Damage comes off temporary hit points first and stops at 0 (Unconscious at 0, dead when
-- the rest reaches the hit point maximum). Logs each, then the trap has gone off and the prompt is resolved.
create function public.apply_trap(p_actor uuid, p_prompt uuid, p_results jsonb, p_rolled jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  p trap_prompts;
  t traps;
  res jsonb;
  ch characters;
  dmg int;
  hp int; tmp int; hp_max int; absorbed int; new_hp int;
  added text[];
  c text;
  dead boolean;
  out jsonb := '[]';
begin
  select * into p from trap_prompts where id = p_prompt for update;
  if p.id is null or not exists (select 1 from members where campaign_id = p.campaign_id and user_id = p_actor
                                                         and role = 'dm') then
    raise exception 'Only the DM can do that' using errcode = '42501';
  end if;
  if p.kind <> 'trigger' or p.status <> 'open' then
    raise exception 'That trap is no longer waiting for you' using errcode = '22023';
  end if;
  if jsonb_typeof(p_results) <> 'array' or jsonb_array_length(p_results) > 20 then
    raise exception 'At most 20 characters' using errcode = '22023';
  end if;
  select * into t from traps where id = p.trap_id for update;
  for res in select * from jsonb_array_elements(p_results) loop
    select * into ch from characters where id = (res ->> 'characterId')::uuid for update;
    if ch.id is null or ch.campaign_id <> p.campaign_id then
      raise exception 'That character is not in this campaign' using errcode = '22023';
    end if;
    if exists (select 1 from combatants cb join combats cm on cm.id = cb.combat_id
                where cb.character_id = ch.id and cm.status = 'active') then
      raise exception '% is in a fight under way: resolve the trap on the combat screen', ch.name using errcode = '22023';
    end if;
    dmg := coalesce((res ->> 'damage')::int, 0);
    if dmg not between 0 and 1000 then
      raise exception 'Damage is 0 to 1,000' using errcode = '22023';
    end if;
    hp := coalesce((ch.sheet #>> '{hp,current}')::int, 0);
    tmp := coalesce((ch.sheet #>> '{hp,temp}')::int, 0);
    hp_max := coalesce((ch.sheet #>> '{hp,max}')::int, hp);
    absorbed := least(tmp, dmg);
    new_hp := greatest(0, hp - (dmg - absorbed));
    dead := hp > 0 and new_hp = 0 and (dmg - absorbed - hp) >= hp_max;
    added := '{}';
    for c in select jsonb_array_elements_text(coalesce(res -> 'conditions', '[]'))
             union all select 'unconscious' where new_hp = 0 and hp > 0 loop
      if c not in ('blinded', 'charmed', 'deafened', 'frightened', 'grappled', 'incapacitated', 'invisible',
                   'paralyzed', 'petrified', 'poisoned', 'prone', 'restrained', 'stunned', 'unconscious') then
        raise exception '"%" is not a condition', c using errcode = '22023';
      end if;
      if not c = any (ch.conditions) and not c = any (added) then
        added := added || c;
      end if;
    end loop;
    update characters
       set sheet = jsonb_set(jsonb_set(sheet, '{hp,current}', to_jsonb(new_hp)), '{hp,temp}', to_jsonb(tmp - absorbed)),
           conditions = conditions || added
     where id = ch.id;
    perform trap_log_event(t, 'applied', ch.id, jsonb_build_object(
      'name', ch.name, 'damage', dmg, 'hpBefore', hp, 'hpAfter', new_hp, 'conditionsAdded', to_jsonb(added),
      'save', res -> 'save', 'dead', dead, 'rolled', coalesce(p_rolled, '[]')), p_actor);
    out := out || jsonb_build_object('characterId', ch.id, 'name', ch.name, 'damage', dmg, 'absorbed', absorbed,
                                     'hpBefore', hp, 'hpAfter', new_hp, 'conditionsAdded', to_jsonb(added),
                                     'save', res -> 'save', 'dead', dead);
  end loop;
  perform set_config('dnd.trap_state', 'on', true);
  update traps set state = 'triggered' where id = t.id;
  update trap_prompts set status = 'resolved', closed_at = now() where id = p.id;
  if jsonb_array_length(p_results) = 0 then
    perform trap_log_event(t, 'applied', null, jsonb_build_object('rolled', coalesce(p_rolled, '[]')), p_actor);
  end if;
  perform set_config('dnd.trap_state', '', true);
  return out;
end $$;

-- SEARCHING (P3-3) ALSO FINDS TRAPS ---------------------------------------------------------------------

-- As 0020, and an active search also finds each trap in the searched region (its middle inside the region's circle)
-- whose DC the roll meets, with the trap's own skill. Found traps are returned as { name, kind: 'trap' }.
create or replace function public.search_region(
  p_actor uuid, p_character uuid, p_bonus int, p_breakdown jsonb, p_mode text, p_bonuses jsonb
) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  ch record;
  g record;
  cooldown int;
  r public.rolls;
  e record;
  t traps;
  total int;
  found jsonb := '[]'::jsonb;
begin
  select id, campaign_id, owner_id into ch from characters where id = p_character;
  if ch.id is null then
    raise exception 'We could not find that character' using errcode = '42501';
  end if;
  if ch.owner_id is distinct from p_actor
     and not exists (select 1 from members where campaign_id = ch.campaign_id and user_id = p_actor and role = 'dm') then
    raise exception 'You can only search with your own character' using errcode = '42501';
  end if;
  select pg.id, pg.region_id, pg.campaign_id, pg.map_id into g
  from party_group_members pm join party_groups pg on pg.id = pm.group_id
  where pm.character_id = p_character;
  if g.region_id is null then
    raise exception 'Your group is not in a region the DM has placed it in' using errcode = '22023';
  end if;
  cooldown := coalesce(((select settings from campaigns where id = ch.campaign_id) ->> 'searchCooldownMinutes')::int, 10);
  if exists (
    select 1 from region_searches
    where character_id = p_character and region_id = g.region_id
      and created_at > now() - make_interval(mins => cooldown)
  ) then
    raise exception 'You searched here in the last % minutes. Give it a moment before you search again.', cooldown
      using errcode = 'PT429';
  end if;

  r := roll_d20(p_actor, ch.campaign_id, p_character, 'check', 'Search (Perception)', p_bonus, null, p_mode, false,
                p_breakdown);
  for e in
    select rc.id, rc.name, rc.kind, rc.discovery_dc, rc.discovery_skill from region_content rc
    where rc.region_id = g.region_id and rc.state in ('hidden', 'hinted') and rc.discovery_dc is not null
      and not exists (select 1 from content_discoveries d where d.content_id = rc.id and d.group_id = g.id)
    order by rc.sort_order, rc.created_at
  loop
    total := r.kept + coalesce((p_bonuses ->> e.discovery_skill)::int, p_bonus);
    if total >= e.discovery_dc and record_discovery(e.id, g.id, 'noticed') then
      found := found || jsonb_build_object('name', e.name, 'kind', e.kind);
    end if;
  end loop;
  -- P6-11: traps in the region
  perform set_config('dnd.trap_state', 'on', true);
  for t in
    select tr.* from traps tr join regions rg on rg.id = g.region_id and rg.map_id = tr.map_id
    where tr.state in ('armed', 'detected')
      and sqrt(power(tr.x - rg.cx, 2) + power(tr.y - rg.cy, 2)) <= rg.radius
      and not exists (select 1 from trap_detections d where d.trap_id = tr.id and d.group_id = g.id)
    order by tr.created_at
  loop
    total := r.kept + coalesce((p_bonuses ->> (t.detect ->> 'skill'))::int, p_bonus);
    if total >= (t.detect ->> 'dc')::int then
      insert into trap_detections (trap_id, group_id, how) values (t.id, g.id, 'search');
      update traps set state = 'detected' where id = t.id and state = 'armed';
      perform trap_log_event(t, 'detected', p_character, jsonb_build_object('groupId', g.id, 'how', 'search',
                                                                            'total', total), p_actor);
      perform trap_notify(g.campaign_id, group_players(g.campaign_id, array[g.id]), 'traps_updated',
                           jsonb_build_object('mapId', t.map_id));
      found := found || jsonb_build_object('name', t.name, 'kind', 'trap');
    end if;
  end loop;
  perform set_config('dnd.trap_state', '', true);
  insert into region_searches (campaign_id, character_id, region_id, group_id, roll_id, found)
  values (ch.campaign_id, p_character, g.region_id, g.id, r.id, jsonb_array_length(found));
  return jsonb_build_object('roll', to_jsonb(r), 'found', found);
end $$;

-- GRANTS ------------------------------------------------------------------------------------------------

revoke execute on function
  public.trap_log_event(public.traps, text, uuid, jsonb, uuid), public.traps_guard(), public.traps_log_edits(),
  public.trap_secrets_guard(), public.trap_open_prompt(public.traps, text, uuid, uuid[], text, uuid),
  public.trap_disarm_answered(), public.campaign_dms(uuid), public.trap_notify(uuid, uuid[], text, jsonb),
  public.trap_check_group(uuid, uuid, jsonb),
  public.trap_check_points(uuid, uuid, jsonb, uuid, text),
  public.trap_resolution_context(uuid, uuid), public.apply_trap(uuid, uuid, jsonb, jsonb),
  public.get_traps_for_player(uuid), public.request_disarm(uuid, uuid), public.trigger_trap(uuid),
  public.resolve_disarm_failure(uuid, boolean), public.dismiss_trap_prompt(uuid), public.reset_trap(uuid),
  public.duplicate_trap(uuid), public.map_ft_per_px(uuid),
  public.trap_distance_px(public.traps, double precision, double precision)
  from public, anon, authenticated;
grant execute on function
  public.get_traps_for_player(uuid), public.request_disarm(uuid, uuid), public.trigger_trap(uuid),
  public.resolve_disarm_failure(uuid, boolean), public.dismiss_trap_prompt(uuid), public.reset_trap(uuid),
  public.duplicate_trap(uuid)
  to authenticated;
grant execute on function
  public.trap_check_group(uuid, uuid, jsonb),
  public.trap_check_points(uuid, uuid, jsonb, uuid, text),
  public.trap_resolution_context(uuid, uuid), public.apply_trap(uuid, uuid, jsonb, jsonb),
  public.map_ft_per_px(uuid), public.trap_distance_px(public.traps, double precision, double precision)
  to service_role;
