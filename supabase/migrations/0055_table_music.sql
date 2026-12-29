-- Shared table music (P4-9 follow-up, 2026-12-29): the DM picks a YouTube video or playlist and every member's browser
-- plays it in a visible YouTube player, kept in step. No music passes through the app: this row only says what is
-- playing, whether it is playing, and where it was at a moment. One row per campaign; a DM sets or stops it through the
-- functions below, which tell the table at once. Members read it through get_table_music, with the database's clock,
-- so a browser can tell how far the music has gone since.

create table public.table_music (
  campaign_id uuid primary key references public.campaigns (id) on delete cascade,
  video_id text check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  playlist_id text check (playlist_id ~ '^[A-Za-z0-9_-]{2,64}$'),
  playlist_index int not null default 0 check (playlist_index between 0 and 199),
  label text check (char_length(label) between 1 and 120),
  playing boolean not null default false,
  -- seconds into the video at updated_at
  position double precision not null default 0 check (position >= 0 and position <= 43200),
  updated_at timestamptz not null default now(),
  updated_by uuid not null references auth.users (id),
  check (video_id is not null or playlist_id is not null)
);

alter table public.table_music enable row level security;
revoke all on public.table_music from anon;
revoke insert, update, delete, truncate on public.table_music from authenticated;

create policy "members read the table music" on public.table_music for select to authenticated
  using (is_member(campaign_id));

-- the row as the browser reads it; null when nothing is shared
create function public.table_music_json(m public.table_music) returns jsonb
language sql immutable set search_path = public as $$
  select case when m.campaign_id is null then null else jsonb_build_object(
    'videoId', m.video_id,
    'playlistId', m.playlist_id,
    'index', m.playlist_index,
    'label', m.label,
    'playing', m.playing,
    'position', m.position,
    'updatedAt', to_char(m.updated_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  ) end
$$;

-- tells everyone on the campaign channel what is playing now (null: the music stopped)
create function public.table_music_notify(c uuid, p_state jsonb) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  perform realtime.send(
    jsonb_build_object(
      'sender', auth.uid(),
      'senderRole', 'dm',
      'sentAt', to_char(clock_timestamp() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'data', jsonb_build_object('state', p_state)),
    'music', 'campaign:' || c, true);
end $$;

create function public.get_table_music(p_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  m public.table_music;
begin
  if auth.uid() is null or not is_member(p_campaign) then
    raise exception 'Only members of this campaign can hear its music' using errcode = '42501';
  end if;
  select * into m from table_music where campaign_id = p_campaign;
  return jsonb_build_object(
    'state', case when found then table_music_json(m) else null end,
    'serverNow', to_char(clock_timestamp() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
end $$;

create function public.set_table_music(
  p_campaign uuid,
  p_video text,
  p_playlist text,
  p_index int,
  p_label text,
  p_playing boolean,
  p_position double precision
) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  m public.table_music;
begin
  if auth.uid() is null or not is_dm(p_campaign) then
    raise exception 'Only a DM can choose the table music' using errcode = '42501';
  end if;
  insert into table_music as t (campaign_id, video_id, playlist_id, playlist_index, label, playing, position,
                                updated_at, updated_by)
  values (p_campaign, nullif(p_video, ''), nullif(p_playlist, ''), coalesce(p_index, 0), nullif(btrim(p_label), ''),
          coalesce(p_playing, false), greatest(coalesce(p_position, 0), 0), clock_timestamp(), auth.uid())
  on conflict (campaign_id) do update set
    video_id = excluded.video_id, playlist_id = excluded.playlist_id, playlist_index = excluded.playlist_index,
    label = excluded.label, playing = excluded.playing, position = excluded.position,
    updated_at = excluded.updated_at, updated_by = excluded.updated_by
  returning * into m;
  perform table_music_notify(p_campaign, table_music_json(m));
  return table_music_json(m);
end $$;

create function public.stop_table_music(p_campaign uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if auth.uid() is null or not is_dm(p_campaign) then
    raise exception 'Only a DM can stop the table music' using errcode = '42501';
  end if;
  delete from table_music where campaign_id = p_campaign;
  perform table_music_notify(p_campaign, null);
end $$;

-- GRANTS ------------------------------------------------------------------------------------------------

revoke execute on function
  public.table_music_json(public.table_music), public.table_music_notify(uuid, jsonb),
  public.get_table_music(uuid), public.set_table_music(uuid, text, text, int, text, boolean, double precision),
  public.stop_table_music(uuid)
  from public, anon, authenticated;
grant execute on function
  public.get_table_music(uuid), public.set_table_music(uuid, text, text, int, text, boolean, double precision),
  public.stop_table_music(uuid)
  to authenticated;
