-- 0034: the relationship web (P4-8; REL-1 to REL-4).
--
--   * Entities get tags, so the web (and the codex) can be filtered by them.
--   * graph_positions keeps where the DM placed a node and whether it is pinned there. Everyone's first layout uses
--     the pinned positions; fcose lays out the rest. A player reads the positions of visible entities only, so a
--     hidden entity's id never reaches them this way either.
--   * reveal_in_web shows a hidden entity or relationship to the players and tells everyone connected, so it appears
--     on their web as it happens. The announcement is sent by the database, not trusted to the client.

alter table public.entities add column tags text[] not null default '{}'
  check (cardinality(tags) <= 20 and array_position(tags, '') is null);

create table public.graph_positions (
  entity_id uuid primary key references public.entities (id) on delete cascade,
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  x double precision not null check (x between -100000 and 100000),
  y double precision not null check (y between -100000 and 100000),
  pinned boolean not null default true,
  updated_at timestamptz not null default now()
);
create index graph_positions_campaign_idx on public.graph_positions (campaign_id);

-- a position is in its entity's campaign, whatever the insert said
create function public.graph_positions_fill() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.campaign_id := (select campaign_id from entities where id = new.entity_id);
  new.updated_at := now();
  return new;
end $$;
create trigger graph_positions_fill_trg before insert or update on public.graph_positions
  for each row execute function public.graph_positions_fill();

alter table public.graph_positions enable row level security;
create policy "read visible positions" on public.graph_positions for select to authenticated
  using (is_dm(campaign_id) or (is_member(campaign_id) and entity_visible(entity_id)));
create policy "dm writes positions" on public.graph_positions for all to authenticated
  using (is_dm(entity_campaign(entity_id))) with check (is_dm(entity_campaign(entity_id)));
grant select, insert, update, delete on public.graph_positions to authenticated;

-- DM only: show a hidden entity or relationship to the players, and announce it on the campaign channel.
-- Returns false when it was already showing (nothing announced).
create function public.reveal_in_web(p_kind text, p_id uuid) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare
  c uuid;
  changed boolean;
begin
  if p_kind = 'entity' then
    c := entity_campaign(p_id);
  elsif p_kind = 'link' then
    c := (select campaign_id from entity_links where id = p_id);
  else
    raise exception 'Reveal an entity or a link' using errcode = '22023';
  end if;
  if c is null or not is_dm(c) then
    raise exception 'Only the DM reveals' using errcode = '42501';
  end if;
  if p_kind = 'entity' then
    update entities set visible_to_players = true where id = p_id and not visible_to_players;
  else
    update entity_links set hidden = false where id = p_id and hidden;
  end if;
  changed := found;
  if changed then
    perform send_realtime_event(c, 'campaign', 'reveal', jsonb_build_object('kind', p_kind, 'id', p_id));
  end if;
  return changed;
end $$;

revoke execute on function public.reveal_in_web(text, uuid) from public, anon;
grant execute on function public.reveal_in_web(text, uuid) to authenticated;
