-- 0033: the notes spread, wiki links and session logs (P4-7; NOT-1 to NOT-5, ENT-6, CAL-3).
--
-- Design:
--   * Pages are documents of four kinds: note, quest, session, handout. Entities (NPCs, locations, items, factions,
--     lore) keep their own description in entity_pages. DM-only text never sits in a hidden field of a readable row:
--     it lives in page_secrets and entity_page_secrets, which players cannot read at all.
--   * [[Wiki links]] name a page or an entity (or, failing both, a pin). Page titles and entity names are unique
--     together within a campaign, ignoring case and surrounding spaces, so a name finds one thing.
--   * Links are parsed by the database when a body is saved, into content_links. A link keeps the name it was written
--     with, so it resolves later when a page or entity of that name appears or is renamed, and breaks when it goes.
--     Backlinks come from this table; a player reads a link only when both its ends are readable to them.

-- PAGES ------------------------------------------------------------------------------------------------------

-- the entity kinds moved to the codex in P2-1: any page still marked npc, location or item becomes a plain note
update public.pages set kind = 'note' where kind not in ('note', 'quest', 'session', 'handout');
alter table public.pages drop constraint pages_kind_check;
alter table public.pages add constraint pages_kind_check check (kind in ('note', 'quest', 'session', 'handout'));

-- who was at a session (character ids of this campaign)
alter table public.pages add column attendees uuid[] not null default '{}';

-- Titles become unique with entity names. Existing clashes are renamed with a number so nothing is lost.
do $$
declare r record;
declare n int;
declare candidate text;
begin
  for r in
    select p.id, p.campaign_id, btrim(p.title) as title
    from pages p
    where exists (select 1 from pages q where q.campaign_id = p.campaign_id and q.id < p.id
                  and lower(btrim(q.title)) = lower(btrim(p.title)))
       or exists (select 1 from entities e where e.campaign_id = p.campaign_id
                  and lower(btrim(e.name)) = lower(btrim(p.title)))
    order by p.created_at
  loop
    n := 2;
    loop
      candidate := left(r.title, 190) || ' (' || n || ')';
      exit when not exists (select 1 from pages where campaign_id = r.campaign_id and lower(btrim(title)) = lower(candidate))
            and not exists (select 1 from entities where campaign_id = r.campaign_id and lower(btrim(name)) = lower(candidate));
      n := n + 1;
    end loop;
    update pages set title = candidate where id = r.id;
  end loop;
end $$;

create unique index pages_campaign_title_key on public.pages (campaign_id, lower(btrim(title)));

-- DM-only text of a page: the "DM only" box at its foot
create table public.page_secrets (
  page_id uuid primary key references public.pages (id) on delete cascade,
  body text not null default '' check (char_length(body) <= 20000),
  updated_at timestamptz not null default now()
);

-- ENTITY PAGES -----------------------------------------------------------------------------------------------

create table public.entity_pages (
  entity_id uuid primary key references public.entities (id) on delete cascade,
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  body text not null default '' check (char_length(body) <= 100000),
  updated_at timestamptz not null default now()
);
create index entity_pages_campaign_idx on public.entity_pages (campaign_id);

create table public.entity_page_secrets (
  entity_id uuid primary key references public.entities (id) on delete cascade,
  body text not null default '' check (char_length(body) <= 20000),
  updated_at timestamptz not null default now()
);

-- an entity page is in its entity's campaign, whatever the insert said; its time moves on every change
create function public.entity_pages_fill() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.campaign_id := (select campaign_id from entities where id = new.entity_id);
  new.updated_at := now();
  return new;
end $$;
create trigger entity_pages_fill_trg before insert or update on public.entity_pages
  for each row execute function public.entity_pages_fill();

create function public.touch_updated_at() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end $$;
create trigger page_secrets_touch_trg before insert or update on public.page_secrets
  for each row execute function public.touch_updated_at();
create trigger entity_page_secrets_touch_trg before insert or update on public.entity_page_secrets
  for each row execute function public.touch_updated_at();

-- NAMES ------------------------------------------------------------------------------------------------------

create function public.name_key(t text) returns text
language sql immutable as $$ select lower(btrim(t)) $$;

-- A page title and an entity name never clash within a campaign. Both tables also have their own unique index; this
-- covers the pair, under a lock per campaign so two saves at once cannot both pass.
create function public.check_unique_name() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  c uuid := new.campaign_id;
  n text;
begin
  -- (a CASE naming new.title would fail on entities, which have no title: branch instead)
  if tg_table_name = 'pages' then n := new.title; else n := new.name; end if;
  perform pg_advisory_xact_lock(hashtext('names:' || c::text));
  if tg_table_name = 'pages' then
    if exists (select 1 from entities where campaign_id = c and name_key(name) = name_key(n)) then
      raise exception 'An entity in this campaign is already called "%"', btrim(n)
        using errcode = '23505', hint = 'Page titles and entity names must be different so a [[link]] finds one.';
    end if;
    if exists (select 1 from pages where campaign_id = c and id <> new.id and name_key(title) = name_key(n)) then
      raise exception 'A page in this campaign is already called "%"', btrim(n)
        using errcode = '23505', hint = 'Page titles and entity names must be different so a [[link]] finds one.';
    end if;
  else
    if exists (select 1 from pages where campaign_id = c and name_key(title) = name_key(n)) then
      raise exception 'A page in this campaign is already called "%"', btrim(n)
        using errcode = '23505', hint = 'Page titles and entity names must be different so a [[link]] finds one.';
    end if;
    if exists (select 1 from entities where campaign_id = c and id <> new.id and name_key(name) = name_key(n)) then
      raise exception 'An entity in this campaign is already called "%"', btrim(n)
        using errcode = '23505', hint = 'Page titles and entity names must be different so a [[link]] finds one.';
    end if;
  end if;
  return new;
end $$;
create trigger pages_unique_name_trg before insert or update of title, campaign_id on public.pages
  for each row execute function public.check_unique_name();
create trigger entities_unique_name_trg before insert or update of name, campaign_id on public.entities
  for each row execute function public.check_unique_name();

-- LINKS ------------------------------------------------------------------------------------------------------

create table public.content_links (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  source_kind text not null check (source_kind in ('page', 'entity')),
  source_id uuid not null,
  -- the name as written, trimmed and lower-cased
  target_name text not null check (char_length(target_name) between 1 and 200),
  target_kind text check (target_kind in ('page', 'entity', 'pin')),
  target_id uuid,
  unique (source_kind, source_id, target_name),
  check ((target_kind is null) = (target_id is null))
);
create index content_links_target_idx on public.content_links (target_id);
create index content_links_name_idx on public.content_links (campaign_id, target_name);

-- The names linked from a body: [[Name]] or [[Name|shown text]], on one line, with no brackets inside. In
-- "[[a [[b]] c]]" only [[b]] is a link. The same rule is in apps/web/src/lib/wikiLinks.ts.
create function public.link_names(body text) returns setof text
language sql immutable as $$
  select distinct name_key(m[1])
  from regexp_matches(coalesce(body, ''), '\[\[([^\[\]|\n]+)(\|[^\[\]\n]*)?\]\]', 'g') as m
  where char_length(name_key(m[1])) between 1 and 200
$$;

-- What a name finds in a campaign: a page, else an entity, else the one pin with that title (none if two share it).
create function public.resolve_link(p_campaign uuid, p_name text, out kind text, out id uuid)
language plpgsql stable security definer set search_path = public as $$
begin
  select 'page', p.id into kind, id from pages p where p.campaign_id = p_campaign and name_key(p.title) = p_name;
  if found then return; end if;
  select 'entity', e.id into kind, id from entities e where e.campaign_id = p_campaign and name_key(e.name) = p_name;
  if found then return; end if;
  if (select count(*) from pins pi join maps m on m.id = pi.map_id
      where m.campaign_id = p_campaign and name_key(pi.title) = p_name) = 1 then
    select 'pin', pi.id into kind, id from pins pi join maps m on m.id = pi.map_id
    where m.campaign_id = p_campaign and name_key(pi.title) = p_name;
  else
    kind := null;
    id := null;
  end if;
end $$;

-- rewrite the links of one source from its body
create function public.refresh_links(p_campaign uuid, p_kind text, p_source uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from content_links l
  where l.source_kind = p_kind and l.source_id = p_source
    and l.target_name not in (select link_names(p_body));
  insert into content_links (campaign_id, source_kind, source_id, target_name, target_kind, target_id)
  select p_campaign, p_kind, p_source, n, r.kind, r.id
  from link_names(p_body) n, resolve_link(p_campaign, n) r
  on conflict (source_kind, source_id, target_name)
  do update set target_kind = excluded.target_kind, target_id = excluded.target_id;
end $$;

-- re-resolve every link in a campaign written with one of these names
create function public.reresolve_links(p_campaign uuid, p_names text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  update content_links l
  set (target_kind, target_id) = (select r.kind, r.id from resolve_link(p_campaign, l.target_name) r)
  where l.campaign_id = p_campaign and l.target_name = any (p_names);
end $$;

-- a page's or entity page's body was saved
create function public.links_from_body() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'pages' then
    perform refresh_links(new.campaign_id, 'page', new.id, new.body);
  else
    perform refresh_links(new.campaign_id, 'entity', new.entity_id, new.body);
  end if;
  return null;
end $$;
create trigger pages_links_trg after insert or update of body on public.pages
  for each row execute function public.links_from_body();
create trigger entity_pages_links_trg after insert or update of body on public.entity_pages
  for each row execute function public.links_from_body();

-- a source went: its links go with it
create function public.links_drop_source() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'pages' then
    delete from content_links where source_kind = 'page' and source_id = old.id;
  else
    delete from content_links where source_kind = 'entity' and source_id = old.entity_id;
  end if;
  return null;
end $$;
create trigger pages_links_drop_trg after delete on public.pages
  for each row execute function public.links_drop_source();
create trigger entity_pages_links_drop_trg after delete on public.entity_pages
  for each row execute function public.links_drop_source();

-- a target appeared, was renamed or went: links naming it find their new target (or none)
create function public.links_follow_names() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  c uuid;
  names text[] := '{}';
begin
  if tg_table_name = 'pins' then
    c := map_campaign(coalesce(new.map_id, old.map_id));
    if tg_op <> 'INSERT' then names := names || name_key(old.title); end if;
    if tg_op <> 'DELETE' then names := names || name_key(new.title); end if;
  elsif tg_table_name = 'pages' then
    c := coalesce(new.campaign_id, old.campaign_id);
    if tg_op <> 'INSERT' then names := names || name_key(old.title); end if;
    if tg_op <> 'DELETE' then names := names || name_key(new.title); end if;
  else
    c := coalesce(new.campaign_id, old.campaign_id);
    if tg_op <> 'INSERT' then names := names || name_key(old.name); end if;
    if tg_op <> 'DELETE' then names := names || name_key(new.name); end if;
  end if;
  if c is not null then perform reresolve_links(c, names); end if;
  return null;
end $$;
create trigger pages_links_names_trg after insert or delete or update of title on public.pages
  for each row execute function public.links_follow_names();
create trigger entities_links_names_trg after insert or delete or update of name on public.entities
  for each row execute function public.links_follow_names();
create trigger pins_links_names_trg after insert or delete or update of title on public.pins
  for each row execute function public.links_follow_names();

-- the existing bodies get their links now
select refresh_links(campaign_id, 'page', id, body) from public.pages where body like '%[[%';

-- READING ----------------------------------------------------------------------------------------------------

create function public.page_campaign(p uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select campaign_id from pages where id = p
$$;

-- can the caller read this end of a link?
create function public.link_end_readable(p_kind text, p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case p_kind
    when 'page' then exists (select 1 from pages where id = p_id and (is_dm(campaign_id) or (is_member(campaign_id) and visible_to_players)))
    when 'entity' then exists (select 1 from entities where id = p_id and (is_dm(campaign_id) or (is_member(campaign_id) and visible_to_players)))
    when 'pin' then exists (select 1 from pins where id = p_id and (is_dm(map_campaign(map_id)) or (is_member(map_campaign(map_id)) and pin_is_revealed(id))))
    else false
  end
$$;

-- Every name a [[link]] can find, for the link picker and the renderer: the caller's readable pages and entities,
-- and pins whose title is theirs alone (not a page's or entity's, not shared with another pin). Players get only
-- what they can read, so a link to something hidden reads as plain text.
create function public.link_targets(p_campaign uuid)
returns table (name text, kind text, id uuid, subtype text, map_id uuid)
language sql stable security definer set search_path = public as $$
  select p.title, 'page', p.id, p.kind, null::uuid
  from pages p
  where p.campaign_id = p_campaign and (is_dm(p_campaign) or (is_member(p_campaign) and p.visible_to_players))
  union all
  select e.name, 'entity', e.id, e.type::text, null::uuid
  from entities e
  where e.campaign_id = p_campaign and (is_dm(p_campaign) or (is_member(p_campaign) and e.visible_to_players))
  union all
  select pi.title, 'pin', pi.id, pi.type, pi.map_id
  from pins pi join maps m on m.id = pi.map_id
  where m.campaign_id = p_campaign
    and (is_dm(p_campaign) or (is_member(p_campaign) and pin_is_revealed(pi.id)))
    and not exists (select 1 from pages where campaign_id = p_campaign and name_key(title) = name_key(pi.title))
    and not exists (select 1 from entities where campaign_id = p_campaign and name_key(name) = name_key(pi.title))
    and (select count(*) from pins p2 join maps m2 on m2.id = p2.map_id
         where m2.campaign_id = p_campaign and name_key(p2.title) = name_key(pi.title)) = 1
$$;

-- Session logs: the DM appends a quoted block (a dialogue line, a ledger entry) to the end of a session page,
-- in one statement, so it cannot race the editor's autosave into losing either.
create function public.append_to_session(p_page uuid, p_text text) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  c uuid := page_campaign(p_page);
  quoted text;
  at timestamptz;
begin
  if c is null or not is_dm(c) then
    raise exception 'Only the DM adds to a session log' using errcode = '42501';
  end if;
  if (select kind from pages where id = p_page) <> 'session' then
    raise exception 'That page is not a session log' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_text, ''))) = 0 or char_length(p_text) > 4000 then
    raise exception 'Add 1 to 4000 characters' using errcode = '22023';
  end if;
  quoted := (select string_agg('> ' || line, E'\n') from regexp_split_to_table(btrim(p_text), E'\r?\n') as line);
  update pages
  set body = case when btrim(body) = '' then quoted else rtrim(body, E' \n') || E'\n\n' || quoted end
  where id = p_page
  returning updated_at into at;
  return at;
end $$;

-- ROW LEVEL SECURITY -----------------------------------------------------------------------------------------

alter table public.page_secrets enable row level security;
alter table public.entity_pages enable row level security;
alter table public.entity_page_secrets enable row level security;
alter table public.content_links enable row level security;

create policy "dm only page secrets" on public.page_secrets for all to authenticated
  using (is_dm(page_campaign(page_id))) with check (is_dm(page_campaign(page_id)));

create policy "read entity pages" on public.entity_pages for select to authenticated
  using (is_dm(campaign_id) or (is_member(campaign_id) and entity_visible(entity_id)));
create policy "dm writes entity pages" on public.entity_pages for all to authenticated
  using (is_dm(entity_campaign(entity_id))) with check (is_dm(entity_campaign(entity_id)));

create policy "dm only entity page secrets" on public.entity_page_secrets for all to authenticated
  using (is_dm(entity_campaign(entity_id))) with check (is_dm(entity_campaign(entity_id)));

-- links are written only by the triggers above; a member reads one when both its ends are readable to them
create policy "read readable links" on public.content_links for select to authenticated
  using (is_dm(campaign_id)
         or (is_member(campaign_id)
             and link_end_readable(source_kind, source_id)
             and target_id is not null and link_end_readable(target_kind, target_id)));

grant select, insert, update, delete on public.page_secrets, public.entity_pages, public.entity_page_secrets
  to authenticated;
grant select on public.content_links to authenticated;

revoke execute on function public.refresh_links(uuid, text, uuid, text) from public, anon, authenticated;
revoke execute on function public.reresolve_links(uuid, text[]) from public, anon, authenticated;
revoke execute on function public.resolve_link(uuid, text) from public, anon, authenticated;
revoke execute on function public.link_targets(uuid) from public, anon;
grant execute on function public.link_targets(uuid) to authenticated;
revoke execute on function public.append_to_session(uuid, text) from public, anon;
grant execute on function public.append_to_session(uuid, text) to authenticated;
