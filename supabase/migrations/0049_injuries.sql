-- P6-8: injuries and cures (INJ-1..6, WPN-5). The DM applies an injury: a name, a body part, consequences from the
-- engine's vocabulary (rules-engine/src/injuries.ts) and the cures players may pursue, each visible, hinted or hidden.
-- No published injury table is used.
--
--   * injuries holds what the player may know of: the consequences and the visible and hinted cures. Players never
--     select it directly; get_my_injuries returns their own, with hinted cures cut down to the hint.
--   * injury_secrets holds the DM's notes and the hidden cures. Nobody but the DM ever reads it.
--   * injury_log is append-only: applied, cured, undone, offered, dismissed.
--   * injury_cure_offers are the DM's "Cure this injury?" prompts, raised by triggers when a matching spell is cast
--     in the campaign (app rule: any caster's cast counts; the DM confirms who it was for) or a linked path is
--     completed (a path cure naming the path, or the path's cure_injury reward naming the injury).
--   * injury_notices tell the player that an injury was applied, cured or undone, so their sheet refetches.

-- VALIDATION --------------------------------------------------------------------------------------

create function public.injury_consequence_valid(c jsonb) returns boolean
language sql immutable set search_path = public as $$
  select jsonb_typeof(c) = 'object' and case c ->> 'kind'
    when 'lock_items' then jsonb_typeof(c -> 'tags') = 'array' and jsonb_array_length(c -> 'tags') between 1 and 3
      and not exists (select 1 from jsonb_array_elements(c -> 'tags') t
                       where t #>> '{}' not in ('two_handed', 'shield', 'heavy_armour'))
    when 'disadvantage' then c ->> 'on' in ('check', 'attack', 'save')
      and coalesce(c ->> 'ability', 'str') in ('str', 'dex', 'con', 'int', 'wis', 'cha')
      and (c ->> 'skill' is null or c ->> 'on' = 'check')
      and coalesce(c ->> 'skill', 'athletics') in ('acrobatics', 'animalHandling', 'arcana', 'athletics',
        'deception', 'history', 'insight', 'intimidation', 'investigation', 'medicine', 'nature', 'perception',
        'performance', 'persuasion', 'religion', 'sleightOfHand', 'stealth', 'survival')
    when 'speed_penalty' then jsonb_typeof(c -> 'ft') = 'number' and (c ->> 'ft')::numeric between 5 and 60
      and (c ->> 'ft')::numeric % 5 = 0
    when 'ability_penalty' then c ->> 'stat' in ('str', 'dex', 'con', 'int', 'wis', 'cha')
      and jsonb_typeof(c -> 'amount') = 'number' and (c ->> 'amount')::numeric between 1 and 10
      and (c ->> 'amount')::numeric = trunc((c ->> 'amount')::numeric)
    when 'note' then char_length(btrim(coalesce(c ->> 'text', ''))) between 1 and 300
    else false
  end
$$;

create function public.injury_consequences_valid(cs jsonb) returns boolean
language sql immutable set search_path = public as $$
  select jsonb_typeof(cs) = 'array' and jsonb_array_length(cs) between 1 and 12
     and not exists (select 1 from jsonb_array_elements(cs) c where not injury_consequence_valid(c))
$$;

create function public.injury_cure_valid(c jsonb) returns boolean
language sql immutable set search_path = public as $$
  select jsonb_typeof(c) = 'object'
     and char_length(coalesce(c ->> 'id', '')) between 1 and 64
     and c ->> 'visibility' in ('hidden', 'hint', 'visible')
     and char_length(coalesce(c ->> 'hintText', '')) <= 300
     and char_length(coalesce(c ->> 'label', '')) <= 120
     and case c ->> 'kind'
       when 'spell' then char_length(btrim(coalesce(c ->> 'ref', ''))) between 1 and 120
       when 'path' then coalesce(c ->> 'pathId', '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       when 'item' then char_length(btrim(coalesce(c ->> 'itemRef', ''))) between 1 and 120
       when 'custom' then char_length(btrim(coalesce(c ->> 'text', ''))) between 1 and 300
       else false
     end
$$;

create function public.injury_cures_valid(cs jsonb) returns boolean
language sql immutable set search_path = public as $$
  select jsonb_typeof(cs) = 'array' and jsonb_array_length(cs) <= 12
     and not exists (select 1 from jsonb_array_elements(cs) c where not injury_cure_valid(c))
$$;

-- p_hidden: whether every cure must be hidden (injury_secrets) or none may be (injuries)
create function public.injury_cures_valid(cs jsonb, p_hidden boolean) returns boolean
language sql immutable set search_path = public as $$
  select injury_cures_valid(cs)
     and not exists (select 1 from jsonb_array_elements(cs) c where (c ->> 'visibility' = 'hidden') <> p_hidden)
$$;

-- TABLES ------------------------------------------------------------------------------------------

create table public.injuries (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  character_id uuid not null references public.characters (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  body_part text not null default '' check (char_length(body_part) <= 60),
  -- what happened, e.g. "after a critical bite in round 3"
  context text not null default '' check (char_length(context) <= 200),
  consequences jsonb not null check (injury_consequences_valid(consequences)),
  -- the visible and hinted cures; hidden ones live in injury_secrets
  cures jsonb not null default '[]' check (injury_cures_valid(cures, false)),
  status text not null default 'active' check (status in ('active', 'cured', 'undone')),
  cured_by_cure text,
  cured_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index injuries_character_idx on public.injuries (character_id, created_at);
create index injuries_campaign_idx on public.injuries (campaign_id, status);

create table public.injury_secrets (
  injury_id uuid primary key references public.injuries (id) on delete cascade,
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  dm_notes text not null default '' check (char_length(dm_notes) <= 4000),
  hidden_cures jsonb not null default '[]' check (injury_cures_valid(hidden_cures, true))
);

-- append-only: plain ids, and the 0017 trigger that refuses changes
create table public.injury_log (
  id bigint generated always as identity primary key,
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  injury_id uuid not null,
  character_id uuid not null,
  actor uuid default auth.uid(),
  action text not null check (action in ('applied', 'cured', 'undone', 'offered', 'dismissed')),
  details jsonb not null default '{}' check (jsonb_typeof(details) = 'object'),
  at timestamptz not null default now()
);
create index injury_log_injury_idx on public.injury_log (injury_id, id);
create trigger injury_log_append_only before update or delete on public.injury_log
  for each row execute function public.log_append_only();
create trigger injury_log_no_truncate before truncate on public.injury_log
  for each statement execute function public.path_audit_frozen();

create table public.injury_cure_offers (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  injury_id uuid not null references public.injuries (id) on delete cascade,
  cure_id text not null,
  source_kind text not null check (source_kind in ('spell', 'path')),
  source_id uuid not null,
  -- e.g. "Sera cast Regenerate"
  message text not null check (char_length(message) between 1 and 300),
  status text not null default 'open' check (status in ('open', 'accepted', 'dismissed')),
  created_at timestamptz not null default now(),
  unique (injury_id, source_kind, source_id)
);
create index injury_cure_offers_campaign_idx on public.injury_cure_offers (campaign_id, status, created_at);

create table public.injury_notices (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  character_id uuid not null references public.characters (id) on delete cascade,
  message text not null check (char_length(message) between 1 and 300),
  created_at timestamptz not null default now()
);
create index injury_notices_character_idx on public.injury_notices (character_id, created_at desc);

-- every row belongs to its character's (or injury's) campaign
create function public.injury_rows_campaign() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_table_name in ('injuries', 'injury_notices') then
    if new.campaign_id is distinct from character_campaign(new.character_id) then
      raise exception 'The character is not in that campaign' using errcode = '23514';
    end if;
  elsif new.campaign_id is distinct from (select campaign_id from injuries where id = new.injury_id) then
    raise exception 'The injury is not in that campaign' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger injuries_campaign before insert or update on public.injuries
  for each row execute function public.injury_rows_campaign();
create trigger injury_secrets_campaign before insert or update on public.injury_secrets
  for each row execute function public.injury_rows_campaign();
create trigger injury_cure_offers_campaign before insert or update on public.injury_cure_offers
  for each row execute function public.injury_rows_campaign();
create trigger injury_notices_campaign before insert or update on public.injury_notices
  for each row execute function public.injury_rows_campaign();

-- ACCESS ------------------------------------------------------------------------------------------

alter table public.injuries enable row level security;
alter table public.injury_secrets enable row level security;
alter table public.injury_log enable row level security;
alter table public.injury_cure_offers enable row level security;
alter table public.injury_notices enable row level security;
revoke insert, update, delete, truncate on public.injuries, public.injury_secrets, public.injury_log,
  public.injury_cure_offers, public.injury_notices from anon, authenticated;

create policy "dm reads injuries" on public.injuries for select to authenticated using (is_dm(campaign_id));
create policy "dm reads injury secrets" on public.injury_secrets for select to authenticated using (is_dm(campaign_id));
create policy "dm reads the injury log" on public.injury_log for select to authenticated using (is_dm(campaign_id));
create policy "dm reads cure offers" on public.injury_cure_offers for select to authenticated
  using (is_dm(campaign_id));
create policy "players read their injury notices" on public.injury_notices for select to authenticated
  using (owns_character(character_id));

alter publication supabase_realtime add table public.injuries, public.injury_cure_offers, public.injury_notices;

-- As in 0046, plus the injuries topic (the DM's tables and a player's notices; row level security decides the rows).
create or replace function public.realtime_can_read(p_topic text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  id_pattern constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  parts text[] := string_to_array(p_topic, ':');
begin
  if auth.uid() is null or p_topic is null then
    return false;
  end if;
  if p_topic ~ ('^(campaign|rolls|clock|rests|downtime|paths|injuries):' || id_pattern || '$') then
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

create function public.injury_log_write(i injuries, p_action text, p_details jsonb default '{}') returns void
language sql security definer set search_path = public as $$
  insert into injury_log (campaign_id, injury_id, character_id, action, details)
  values (i.campaign_id, i.id, i.character_id, p_action,
          jsonb_build_object('name', i.name, 'characterName', (select name from characters where id = i.character_id))
          || coalesce(p_details, '{}'))
$$;

create function public.injury_notice(i injuries, p_message text) returns void
language sql security definer set search_path = public as $$
  insert into injury_notices (campaign_id, character_id, message) values (i.campaign_id, i.character_id, left(p_message, 300))
$$;

-- Every cure of an injury, hidden ones included (for the DM and the triggers only).
create function public.injury_all_cures(p_injury uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select i.cures || coalesce((select s.hidden_cures from injury_secrets s where s.injury_id = i.id), '[]')
    from injuries i where i.id = p_injury
$$;

-- The injury, for the DM only.
create function public.injury_for_dm(p_injury uuid) returns public.injuries
language plpgsql stable security definer set search_path = public as $$
declare i injuries;
begin
  select * into i from injuries where id = p_injury;
  if i.id is null or not is_dm(i.campaign_id) then
    raise exception 'Only the DM can do that' using errcode = '42501';
  end if;
  return i;
end $$;

-- What a player may see of a cure: a visible one whole (a path cure with the path's name, owner and progress), a
-- hinted one as its hint and nothing more.
create function public.injury_player_cures(cs jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(case
           when c ->> 'visibility' = 'hint'
             then jsonb_build_object('id', c ->> 'id', 'visibility', 'hint',
                    'hintText', coalesce(nullif(btrim(c ->> 'hintText'), ''), 'There may be a way to mend this.'))
           when c ->> 'kind' = 'path'
             then c || coalesce((
                    select jsonb_build_object(
                             'pathName', p.name, 'pathStatus', p.status, 'pathCharacterId', p.character_id,
                             'pathCharacterName', ch.name,
                             'stepsDone', (select count(*) from path_steps s where s.path_id = p.id and not s.optional and s.state = 'done'),
                             'stepsTotal', (select count(*) from path_steps s where s.path_id = p.id and not s.optional))
                      from paths p join characters ch on ch.id = p.character_id
                     where p.id::text = c ->> 'pathId' and p.status <> 'requested'), '{}')
           else c end order by n), '[]')
    from jsonb_array_elements(cs) with ordinality x(c, n)
   where c ->> 'visibility' <> 'hidden'
$$;

-- FUNCTIONS ---------------------------------------------------------------------------------------

-- DM only. p_injury: { name, bodyPart, context, consequences, cures: [{ id?, kind, ..., visibility, hintText }], notes }.
-- Hidden cures go to injury_secrets; a cure without an id gets one.
create function public.apply_injury(p_character uuid, p_injury jsonb) returns public.injuries
language plpgsql security definer set search_path = public as $$
declare
  c uuid := character_campaign(p_character);
  cures jsonb;
  i injuries;
begin
  perform require_dm(c);
  if jsonb_typeof(p_injury) is distinct from 'object' then
    raise exception 'Describe the injury' using errcode = '22023';
  end if;
  if btrim(coalesce(p_injury ->> 'name', '')) = '' then
    raise exception 'Name the injury' using errcode = '22023';
  end if;
  if not injury_consequences_valid(coalesce(p_injury -> 'consequences', '[]')) then
    raise exception 'Pick at least one consequence from the list' using errcode = '22023';
  end if;
  if char_length(coalesce(p_injury ->> 'notes', '')) > 4000 then
    raise exception 'Keep the notes under 4,000 characters' using errcode = '22023';
  end if;
  select coalesce(jsonb_agg(case when coalesce(x ->> 'id', '') = '' then x || jsonb_build_object('id', gen_random_uuid()::text)
                                 else x end order by n), '[]')
    into cures
    from jsonb_array_elements(coalesce(p_injury -> 'cures', '[]')) with ordinality y(x, n);
  if not injury_cures_valid(cures) then
    raise exception 'One of the cures is incomplete' using errcode = '22023';
  end if;
  insert into injuries (campaign_id, character_id, name, body_part, context, consequences, cures)
  values (c, p_character, btrim(p_injury ->> 'name'), btrim(coalesce(p_injury ->> 'bodyPart', '')),
          btrim(coalesce(p_injury ->> 'context', '')), p_injury -> 'consequences',
          coalesce((select jsonb_agg(x) from jsonb_array_elements(cures) x where x ->> 'visibility' <> 'hidden'), '[]'))
  returning * into i;
  insert into injury_secrets (injury_id, campaign_id, dm_notes, hidden_cures)
  values (i.id, c, coalesce(p_injury ->> 'notes', ''),
          coalesce((select jsonb_agg(x) from jsonb_array_elements(cures) x where x ->> 'visibility' = 'hidden'), '[]'));
  perform injury_log_write(i, 'applied', jsonb_build_object('consequences', i.consequences, 'context', i.context));
  perform injury_notice(i, 'The DM noted an injury: ' || i.name);
  return i;
end $$;

-- DM only: cures an active injury, by one of its cures (or none: the DM's say-so), or by accepting a cure offer.
create function public.cure_injury(p_injury uuid, p_cure text default null, p_offer uuid default null,
                                   p_note text default '') returns public.injuries
language plpgsql security definer set search_path = public as $$
declare
  i injuries := injury_for_dm(p_injury);
  o injury_cure_offers;
  cure jsonb;
begin
  if i.status <> 'active' then
    raise exception 'Only an active injury can be cured (this one is %)', i.status using errcode = '22023';
  end if;
  if char_length(coalesce(p_note, '')) > 1000 then
    raise exception 'Keep the note under 1,000 characters' using errcode = '22023';
  end if;
  if p_offer is not null then
    select * into o from injury_cure_offers where id = p_offer and injury_id = i.id for update;
    if o.id is null or o.status <> 'open' then
      raise exception 'That prompt is no longer open' using errcode = '22023';
    end if;
    p_cure := coalesce(p_cure, o.cure_id);
    update injury_cure_offers set status = 'accepted' where id = o.id;
  end if;
  if p_cure is not null then
    select x into cure from jsonb_array_elements(injury_all_cures(i.id)) x where x ->> 'id' = p_cure;
    if cure is null then
      raise exception 'That is not one of this injury''s cures' using errcode = '22023';
    end if;
  end if;
  -- the injury's other open prompts are settled with it
  update injury_cure_offers set status = 'dismissed' where injury_id = i.id and status = 'open';
  update injuries set status = 'cured', cured_by_cure = p_cure, cured_at = now(), updated_at = now()
   where id = i.id returning * into i;
  perform injury_log_write(i, 'cured', jsonb_build_object('cure', cure, 'offerId', p_offer,
                                                           'note', btrim(coalesce(p_note, ''))));
  perform injury_notice(i, i.name || ' is mended');
  return i;
end $$;

-- DM only, from the log: undoes the injury's last change. A cure is undone (the injury is active again); an injury
-- still active is taken back as if never applied.
create function public.undo_injury(p_injury uuid, p_note text default '') returns public.injuries
language plpgsql security definer set search_path = public as $$
declare
  i injuries := injury_for_dm(p_injury);
  was text := i.status;
begin
  if i.status = 'undone' then
    raise exception 'This injury was already taken back' using errcode = '22023';
  end if;
  if char_length(coalesce(p_note, '')) > 1000 then
    raise exception 'Keep the note under 1,000 characters' using errcode = '22023';
  end if;
  update injuries
     set status = case when i.status = 'cured' then 'active' else 'undone' end,
         cured_by_cure = null, cured_at = null, updated_at = now()
   where id = i.id returning * into i;
  if i.status = 'undone' then
    update injury_cure_offers set status = 'dismissed' where injury_id = i.id and status = 'open';
  end if;
  perform injury_log_write(i, 'undone', jsonb_build_object('from', was, 'to', i.status,
                                                            'note', btrim(coalesce(p_note, ''))));
  perform injury_notice(i, case when i.status = 'active' then i.name || ' is not mended after all'
                                else 'The DM took back an injury: ' || i.name end);
  return i;
end $$;

-- DM only: sets a prompt aside without curing.
create function public.dismiss_cure_offer(p_offer uuid) returns public.injury_cure_offers
language plpgsql security definer set search_path = public as $$
declare o injury_cure_offers;
begin
  select * into o from injury_cure_offers where id = p_offer;
  if o.id is null or not is_dm(o.campaign_id) then
    raise exception 'Only the DM can do that' using errcode = '42501';
  end if;
  if o.status <> 'open' then
    raise exception 'That prompt is no longer open' using errcode = '22023';
  end if;
  update injury_cure_offers set status = 'dismissed' where id = o.id returning * into o;
  perform injury_log_write((select x from injuries x where x.id = o.injury_id), 'dismissed',
                           jsonb_build_object('offerId', o.id, 'message', o.message));
  return o;
end $$;

-- The character's injuries as their player sees them (the DM may look too): active and cured, with visible cures and
-- the hints of hinted ones. Hidden cures and the DM's notes are never returned.
create function public.get_my_injuries(p_character uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (owns_character(p_character) or is_dm(character_campaign(p_character))) then
    raise exception 'Only the character''s player or the DM can see its injuries' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', i.id, 'characterId', i.character_id, 'name', i.name, 'bodyPart', i.body_part,
             'context', i.context, 'consequences', i.consequences, 'cures', injury_player_cures(i.cures),
             'status', i.status, 'createdAt', i.created_at, 'curedAt', i.cured_at) order by i.created_at)
      from injuries i where i.character_id = p_character and i.status in ('active', 'cured')), '[]');
end $$;

-- DM only: the campaign's injuries (or one character's), with every cure, the notes and the open prompts.
create function public.get_injuries_dm(p_campaign uuid, p_character uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_dm(p_campaign);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', i.id, 'characterId', i.character_id, 'characterName', ch.name, 'name', i.name,
             'bodyPart', i.body_part, 'context', i.context, 'consequences', i.consequences,
             'cures', injury_all_cures(i.id), 'status', i.status, 'curedByCure', i.cured_by_cure,
             'createdAt', i.created_at, 'curedAt', i.cured_at,
             'notes', coalesce((select s.dm_notes from injury_secrets s where s.injury_id = i.id), ''),
             'offers', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'cureId', o.cure_id,
                                                  'sourceKind', o.source_kind, 'sourceId', o.source_id,
                                                  'message', o.message, 'createdAt', o.created_at)
                                                  order by o.created_at)
                                   from injury_cure_offers o where o.injury_id = i.id and o.status = 'open'), '[]'),
             'log', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'action', l.action, 'details', l.details,
                                                                  'at', l.at) order by l.id)
                                from injury_log l where l.injury_id = i.id), '[]'))
           order by i.created_at)
      from injuries i join characters ch on ch.id = i.character_id
     where i.campaign_id = p_campaign and (p_character is null or i.character_id = p_character)
       and i.status <> 'undone'), '[]');
end $$;

-- The active injuries a path would mend (through a visible path cure), for the path's player and the DM: "Linked:
-- Tolin's path The Art of Mending shows this injury as a reason to pursue it."
create function public.get_path_injuries(p_path uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p paths;
begin
  select * into p from paths where id = p_path;
  if p.id is null or not (owns_character(p.character_id) or is_dm(p.campaign_id)) then
    raise exception 'Only the path''s player or the DM can see this' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('injuryId', i.id, 'name', i.name, 'characterId', i.character_id,
                                        'characterName', ch.name) order by i.created_at)
      from injuries i join characters ch on ch.id = i.character_id
     where i.campaign_id = p.campaign_id and i.status = 'active'
       and exists (select 1 from jsonb_array_elements(i.cures) x
                    where x ->> 'kind' = 'path' and x ->> 'pathId' = p.id::text and x ->> 'visibility' = 'visible')), '[]');
end $$;

-- CURE PROMPTS ------------------------------------------------------------------------------------

create function public.injury_offer(i injuries, p_cure text, p_kind text, p_source uuid, p_message text) returns void
language plpgsql security definer set search_path = public as $$
declare o injury_cure_offers;
begin
  insert into injury_cure_offers (campaign_id, injury_id, cure_id, source_kind, source_id, message)
  values (i.campaign_id, i.id, p_cure, p_kind, p_source, left(p_message, 300))
  on conflict (injury_id, source_kind, source_id) do nothing
  returning * into o;
  if o.id is not null then
    perform injury_log_write(i, 'offered', jsonb_build_object('offerId', o.id, 'cureId', p_cure, 'message', o.message));
  end if;
end $$;

-- A spell cast anywhere in the campaign matching a spell cure of an active injury raises a prompt for the DM.
create function public.injury_offer_from_cast() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  inj injuries;
  cure_id text;
  caster text := (select name from characters where id = new.character_id);
begin
  for inj in
    select i.* from injuries i
     where i.campaign_id = new.campaign_id and i.status = 'active'
       and exists (select 1 from jsonb_array_elements(injury_all_cures(i.id)) x
                    where x ->> 'kind' = 'spell' and lower(btrim(x ->> 'ref')) = lower(btrim(new.spell)))
     order by i.created_at
  loop
    select x ->> 'id' into cure_id from jsonb_array_elements(injury_all_cures(inj.id)) x
     where x ->> 'kind' = 'spell' and lower(btrim(x ->> 'ref')) = lower(btrim(new.spell)) limit 1;
    perform injury_offer(inj, cure_id, 'spell', new.id,
                         coalesce(caster, 'Someone') || ' cast ' || new.spell || '. Cure ' ||
                         (select name from characters where id = inj.character_id) || '''s ' || inj.name || '?');
  end loop;
  return new;
end $$;
create trigger injury_offer_from_cast after insert on public.spell_casts
  for each row execute function public.injury_offer_from_cast();

-- A completed path raises a prompt for the character's injuries it cures: a path cure naming the path, or the path's
-- cure_injury reward naming the injury.
create function public.injury_offer_from_path() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  inj injuries;
  cure_id text;
  owner_name text := (select name from characters where id = new.character_id);
begin
  -- a path cure may name anyone's path in the campaign (Tolin's path mends Brannoc's arm); a cure_injury reward names
  -- an injury of the path's own character
  for inj in
    select i.* from injuries i
     where i.campaign_id = new.campaign_id and i.status = 'active'
       and (exists (select 1 from jsonb_array_elements(injury_all_cures(i.id)) x
                     where x ->> 'kind' = 'path' and x ->> 'pathId' = new.id::text)
            or (i.character_id = new.character_id and new.reward ->> 'kind' = 'cure_injury'
                and lower(btrim(new.reward -> 'params' ->> 'injury')) = lower(i.name)))
     order by i.created_at
  loop
    cure_id := null;
    select x ->> 'id' into cure_id from jsonb_array_elements(injury_all_cures(inj.id)) x
     where x ->> 'kind' = 'path' and x ->> 'pathId' = new.id::text limit 1;
    -- a reward naming the injury, with no path cure: the path is added as a visible cure, then offered
    if cure_id is null then
      cure_id := 'path:' || new.id;
      update injuries set cures = cures || jsonb_build_array(jsonb_build_object(
               'id', cure_id, 'kind', 'path', 'pathId', new.id, 'visibility', 'visible', 'label', new.name))
       where id = inj.id returning * into inj;
    end if;
    perform injury_offer(inj, cure_id, 'path', new.id,
                         coalesce(owner_name, 'A character') || '''s path ' || new.name || ' is complete. Cure ' ||
                         (select name from characters where id = inj.character_id) || '''s ' || inj.name || '?');
  end loop;
  return new;
end $$;
create trigger injury_offer_from_path after update of status on public.paths
  for each row when (new.status = 'completed' and old.status is distinct from 'completed')
  execute function public.injury_offer_from_path();

-- GRANTS ------------------------------------------------------------------------------------------

revoke execute on function public.injury_log_write(injuries, text, jsonb), public.injury_notice(injuries, text),
  public.injury_all_cures(uuid), public.injury_offer(injuries, text, text, uuid, text),
  public.injury_offer_from_cast(), public.injury_offer_from_path(), public.injury_rows_campaign()
  from public, anon, authenticated;
revoke execute on function public.apply_injury(uuid, jsonb), public.cure_injury(uuid, text, uuid, text),
  public.undo_injury(uuid, text), public.dismiss_cure_offer(uuid), public.get_my_injuries(uuid),
  public.get_injuries_dm(uuid, uuid), public.injury_for_dm(uuid), public.get_path_injuries(uuid),
  public.injury_player_cures(jsonb) from public, anon;
grant execute on function public.apply_injury(uuid, jsonb), public.cure_injury(uuid, text, uuid, text),
  public.undo_injury(uuid, text), public.dismiss_cure_offer(uuid), public.get_my_injuries(uuid),
  public.get_injuries_dm(uuid, uuid), public.get_path_injuries(uuid) to authenticated;
