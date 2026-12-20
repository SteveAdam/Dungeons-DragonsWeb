-- P4-11: what the DM's action bar needs from the database.
--
--   set_inspiration  DM only: gives a character Inspiration or takes it back. One key of the sheet changes, in one
--                    statement, so it cannot overwrite a change to the rest of the sheet made at the same moment. The
--                    player is told with a toast.
--   request_pause    a DM pausing their own table is not held to the one-request-in-five-minutes limit, which is there
--                    to stop a player's button from becoming a nuisance. Everything else is as it was in 0031 and 0036
--                    (a spectator still cannot ask).

create function public.set_inspiration(p_character uuid, p_on boolean) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  c uuid := character_campaign(p_character);
  who characters;
begin
  perform require_dm(c);
  if p_on is null then
    raise exception 'Say whether the character has Inspiration' using errcode = '22023';
  end if;
  update characters set sheet = jsonb_set(sheet, '{inspiration}', to_jsonb(p_on))
   where id = p_character and (sheet -> 'inspiration') is distinct from to_jsonb(p_on)
  returning * into who;
  -- nothing changed, or nobody plays the character: nobody to tell
  if who.owner_id is null or who.owner_id = auth.uid() then
    return;
  end if;
  perform send_realtime_event(
    c, 'user', 'toast',
    jsonb_build_object('message', case when p_on then 'The DM gave ' || who.name || ' Inspiration.'
                                       else who.name || ' no longer has Inspiration.' end),
    who.owner_id);
end $$;

create or replace function public.request_pause(p_campaign uuid, p_anonymous boolean default false) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  me constant uuid := auth.uid();
  last timestamptz;
  who text;
  envelope jsonb;
begin
  if me is null or not can_play(p_campaign) then
    raise exception 'Only members of this campaign can ask for a pause' using errcode = '42501';
  end if;
  if not is_dm(p_campaign) then
    select last_request_at into last from safety_rate where user_id = me and campaign_id = p_campaign for update;
    if last is not null and last > now() - interval '5 minutes' then
      raise exception 'You asked for a pause a moment ago. The DM has been told.' using errcode = 'PT429';
    end if;
    insert into safety_rate (user_id, campaign_id, last_request_at) values (me, p_campaign, now())
      on conflict (user_id, campaign_id) do update set last_request_at = excluded.last_request_at;
  end if;

  insert into safety_events (campaign_id, kind, anonymous, user_id)
    values (p_campaign, 'pause_requested', coalesce(p_anonymous, false),
            case when coalesce(p_anonymous, false) then null else me end);

  if not coalesce(p_anonymous, false) then
    who := coalesce((select display_name from profiles where id = me), 'A player');
  end if;
  -- the sender is "the table" (the nil id), never the person; only the DMs' channel carries a name, and only when open
  envelope := jsonb_build_object(
    'sender', '00000000-0000-0000-0000-000000000000',
    'senderRole', 'player',
    'sentAt', to_char(clock_timestamp() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'data', jsonb_build_object('state', 'requested', 'name', null)
  );
  perform realtime.send(envelope, 'pause', 'campaign:' || p_campaign, true);
  perform realtime.send(jsonb_set(envelope, '{data,name}', coalesce(to_jsonb(who), 'null'::jsonb)), 'pause',
                        'dm:' || p_campaign, true);
end $$;

revoke execute on function public.set_inspiration(uuid, boolean) from public, anon, authenticated;
grant execute on function public.set_inspiration(uuid, boolean) to authenticated;
