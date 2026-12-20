-- P4-10: campaign settings and members.
--   * spectators: members who read what players read and write nothing;
--   * a removed member's characters stay, with no owner, for the DM to hand on;
--   * every change to campaigns.settings is checked and logged (settings_log), whichever way it is made;
--   * rotating the invite code, transferring ownership, and deleting a campaign with 24 hours to restore it.

-- 1. COLUMNS ------------------------------------------------------------------------------------------------------
alter table public.members drop constraint members_role_check;
alter table public.members add constraint members_role_check check (role in ('dm', 'player', 'spectator'));
-- written by mark_seen when someone opens the campaign live (P4-1 presence itself is not stored anywhere)
alter table public.members add column last_seen_at timestamptz;
alter table public.campaigns add column deleted_at timestamptz;
alter table public.characters alter column owner_id drop not null;

-- 2. WHO MAY READ, WHO MAY WRITE ----------------------------------------------------------------------------------
-- A deleted campaign has no members as far as any policy is concerned, so nothing in it can be read or changed.
create or replace function public.is_member(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members m join campaigns ca on ca.id = m.campaign_id
                 where m.campaign_id = c and m.user_id = auth.uid() and ca.deleted_at is null)
$$;

create or replace function public.is_dm(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members m join campaigns ca on ca.id = m.campaign_id
                 where m.campaign_id = c and m.user_id = auth.uid() and m.role = 'dm' and ca.deleted_at is null)
$$;

/* A member who may change things: the DM or a player, never a spectator. Every write that is not the DM's alone asks
   this (or plays_character); is_member and owns_character are for reading only. */
create function public.can_play(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members m join campaigns ca on ca.id = m.campaign_id
                 where m.campaign_id = c and m.user_id = auth.uid() and m.role in ('dm', 'player')
                   and ca.deleted_at is null)
$$;

-- reading: your own character, while you are in its campaign
create or replace function public.owns_character(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from characters where id = c and owner_id = auth.uid() and is_member(campaign_id))
$$;

-- writing: the same, but not for a spectator (a player turned spectator keeps their characters, to look at)
create function public.plays_character(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from characters where id = c and owner_id = auth.uid() and can_play(campaign_id))
$$;

create or replace function public.in_group(g uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from party_group_members pm join characters ch on ch.id = pm.character_id
    where pm.group_id = g and ch.owner_id = auth.uid() and is_member(ch.campaign_id)
  )
$$;

/* The role of any user, for the Edge Functions: they act with the service role, so auth.uid() is not set. Null for a
   stranger and for everyone in a deleted campaign. */
create function public.member_role(p_campaign uuid, p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select m.role from members m join campaigns ca on ca.id = m.campaign_id
  where m.campaign_id = p_campaign and m.user_id = p_user and ca.deleted_at is null
$$;

-- 3. WRITE POLICIES A PLAYER CAN PASS -----------------------------------------------------------------------------
-- (every other write policy already asks is_dm)
drop policy "owners and DMs write details" on public.character_details;
create policy "owners and DMs write details" on public.character_details for insert to authenticated
  with check ((is_dm(campaign_id) or plays_character(character_id)) and character_campaign(character_id) = campaign_id);
drop policy "owners and DMs update details" on public.character_details;
create policy "owners and DMs update details" on public.character_details for update to authenticated
  using (is_dm(campaign_id) or plays_character(character_id))
  with check (is_dm(campaign_id) or plays_character(character_id));

drop policy "own drafts" on public.character_drafts;
create policy "own drafts" on public.character_drafts for all to authenticated
  using (user_id = auth.uid() and can_play(campaign_id))
  with check (user_id = auth.uid() and can_play(campaign_id));

drop policy "owners and DMs edit characters" on public.characters;
create policy "owners and DMs edit characters" on public.characters for update to authenticated
  using ((owner_id = auth.uid() and can_play(campaign_id)) or is_dm(campaign_id))
  with check ((owner_id = auth.uid() and can_play(campaign_id)) or is_dm(campaign_id));
drop policy "owners and DMs delete characters" on public.characters;
create policy "owners and DMs delete characters" on public.characters for delete to authenticated
  using ((owner_id = auth.uid() and can_play(campaign_id)) or is_dm(campaign_id));

drop policy "write as yourself" on public.messages;
create policy "write as yourself" on public.messages for insert to authenticated
  with check (sender_id = auth.uid()
              and (is_dm(campaign_id) or (player_id = auth.uid() and kind = 'message' and can_play(campaign_id))));

drop policy "remove own private notes" on public.player_notes;
create policy "remove own private notes" on public.player_notes for delete to authenticated
  using (user_id = auth.uid() and can_play(campaign_id));

-- a removed member reads nothing any more, not even rows that name them
drop policy "read own shares or dm" on public.handout_shares;
create policy "read own shares or dm" on public.handout_shares for select to authenticated
  using ((user_id = auth.uid() and is_member(handout_campaign(handout_id))) or is_dm(handout_campaign(handout_id)));
drop policy "read own or dm mutes" on public.ping_mutes;
create policy "read own or dm mutes" on public.ping_mutes for select to authenticated
  using ((user_id = auth.uid() and is_member(campaign_id)) or is_dm(campaign_id));

-- 4. FUNCTIONS A PLAYER CAN WRITE THROUGH -------------------------------------------------------------------------
/* These functions are security definer, so the policies above do not reach them. Each keeps its body; only the check
   changes. The replacement is made in the function as it stands, and the migration stops if the text is not there. */
create function pg_temp.swap(fn text, old_text text, new_text text) returns void language plpgsql as $$
declare
  f record;
  def text;
  n int := 0;
begin
  for f in select oid from pg_proc where proname = fn and pronamespace = 'public'::regnamespace loop
    def := pg_get_functiondef(f.oid);
    if position(old_text in def) = 0 then
      raise exception '0036: % does not contain "%"', fn, old_text;
    end if;
    execute replace(def, old_text, new_text);
    n := n + 1;
  end loop;
  if n <> 1 then
    raise exception '0036: expected one function %, found %', fn, n;
  end if;
end $$;

do $$
declare
  fn text;
begin
  -- your own character: only while you play
  foreach fn in array array['require_owner_or_dm', 'set_item_worn', 'offer_transfer', 'accept_transfer',
                            'decline_transfer', 'cancel_transfer', 'deposit_to_party'] loop
    perform pg_temp.swap(fn, 'owns_character(', 'plays_character(');
  end loop;
  -- anything else a member may do
  foreach fn in array array['roll_ability_scores', 'send_message', 'mark_thread_read', 'request_pause', 'can_ping',
                            'send_realtime_event'] loop
    perform pg_temp.swap(fn, 'is_member(p_campaign)', 'can_play(p_campaign)');
  end loop;

  /* An unowned character makes "owner_id = me" null, and "not (null or false)" is null too: the check would let
     anyone through. These ask plays_character or owns_character, which are never null. */
  perform pg_temp.swap('roll_hit_die', 'ch.owner_id = me or', 'plays_character(p_character) or');
  perform pg_temp.swap('get_here', 'ch.owner_id = auth.uid() or', 'owns_character(p_character) or');

  -- called by the Edge Functions for p_actor
  perform pg_temp.swap('roll_d20',
    'if not exists (select 1 from members where campaign_id = p_campaign and user_id = p_actor) then',
    'if coalesce(member_role(p_campaign, p_actor), '''') not in (''dm'', ''player'') then');
  perform pg_temp.swap('create_character_from_wizard',
    'not exists (select 1 from members where campaign_id = p_campaign and user_id = p_actor)',
    'coalesce(member_role(p_campaign, p_actor), '''') not in (''dm'', ''player'')');
  perform pg_temp.swap('apply_level_up_from_function',
    'ch.owner_id = p_actor or exists (',
    '(ch.owner_id = p_actor and member_role(ch.campaign_id, p_actor) in (''dm'', ''player'')) is true or exists (');

  -- spectators are shown what "everyone" is shown; a group's handouts and lines reach a spectator whose character is
  -- in the group
  perform pg_temp.swap('show_handout', 'from members m where m.campaign_id = c and m.role = ''player''',
                       'from members m where m.campaign_id = c and m.role <> ''dm''');
  perform pg_temp.swap('show_handout', 'm.user_id = ch.owner_id and m.role = ''player''',
                       'm.user_id = ch.owner_id and m.role <> ''dm''');
  perform pg_temp.swap('group_players', 'm.role = ''player''', 'm.role <> ''dm''');
  -- nobody to tell when a character has no owner
  perform pg_temp.swap('offer_check', 'select coalesce(array_agg(distinct owner_id), ''{}'')',
                       'select coalesce(array_agg(distinct owner_id) filter (where owner_id is not null), ''{}'')');

  -- the "players can give items to each other" rule; the DM always can
  perform pg_temp.swap('offer_transfer', '  if it.bound then',
    '  if not is_dm(it.campaign_id)
     and (select settings ->> ''allowItemGifting'' from campaigns where id = it.campaign_id) = ''false'' then
    raise exception ''The DM has turned off giving items to each other in this campaign'' using errcode = ''22023'';
  end if;
  if it.bound then');
end $$;

-- a spectator opens handouts without leaving a "seen" mark
create or replace function public.mark_handout_seen(p_handout uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update handout_shares set seen_at = coalesce(seen_at, now())
    where handout_id = p_handout and user_id = auth.uid() and can_play(handout_campaign(handout_id));
  return found;
end $$;

create or replace function public.join_campaign(code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  cid uuid;
begin
  if uid is null then
    raise exception 'Sign in first';
  end if;
  select s.campaign_id into cid from campaign_secrets s join campaigns c on c.id = s.campaign_id
   where s.invite_code = upper(trim(code)) and c.deleted_at is null;
  if cid is null then
    raise exception 'Invalid invite code';
  end if;
  insert into members (campaign_id, user_id, role) values (cid, uid, 'player')
  on conflict (campaign_id, user_id) do nothing;
  return cid;
end $$;

-- 5. MEMBERS ------------------------------------------------------------------------------------------------------
/* Tells one person's open screens (or, with no person, everybody's) that what they may see has changed. The app reads
   everything again, and the database decides what it gets. */
create function public.announce_access(p_campaign uuid, p_user uuid, p_change text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform realtime.send(jsonb_build_object(
    'sender', coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'),
    'senderRole', 'dm',
    'sentAt', to_char(clock_timestamp() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'data', jsonb_build_object('change', p_change)
  ), 'access',
  case when p_user is null then 'campaign:' || p_campaign else 'user:' || p_campaign || ':' || p_user end, true);
end $$;

create or replace function public.members_keep_a_dm() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.role <> 'dm' or (tg_op = 'UPDATE' and new.role = 'dm') then
    return coalesce(new, old);
  end if;
  if not exists (select 1 from campaigns where id = old.campaign_id) then
    return coalesce(new, old);  -- the campaign itself is being deleted
  end if;
  if not exists (
    select 1 from members
    where campaign_id = old.campaign_id and role = 'dm' and user_id <> old.user_id
  ) then
    raise exception 'A campaign must keep at least one DM';
  end if;
  if exists (select 1 from campaigns where id = old.campaign_id and owner_id = old.user_id) then
    raise exception 'The owner stays a DM: transfer the campaign first';
  end if;
  return coalesce(new, old);
end $$;

-- a member leaves: their characters stay and have no owner; an unfinished one is dropped
create function public.members_after_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from campaigns where id = old.campaign_id) then
    return null;  -- the campaign itself is being deleted
  end if;
  perform set_config('app.owner_change', 'on', true);
  update characters set owner_id = null where campaign_id = old.campaign_id and owner_id = old.user_id;
  perform set_config('app.owner_change', '', true);
  delete from character_drafts where campaign_id = old.campaign_id and user_id = old.user_id;
  perform announce_access(old.campaign_id, old.user_id, 'removed');
  return null;
end $$;
create trigger members_after_delete_trg after delete on public.members
  for each row execute function public.members_after_delete();

create function public.members_after_role() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform announce_access(new.campaign_id, new.user_id, 'role');
  return null;
end $$;
create trigger members_after_role_trg after update of role on public.members
  for each row when (old.role is distinct from new.role) execute function public.members_after_role();

create or replace function public.characters_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  by_player boolean := auth.uid() is not null and not is_dm(new.campaign_id);
begin
  if tg_op = 'UPDATE' and (
    new.campaign_id is distinct from old.campaign_id
    or (new.owner_id is distinct from old.owner_id and coalesce(current_setting('app.owner_change', true), '') <> 'on')
  ) then
    raise exception 'A character keeps its owner and its campaign';
  end if;
  if tg_op = 'INSERT' and new.owner_id is null then
    raise exception 'A new character needs an owner';
  end if;
  if new.owner_id is not null
     and not exists (select 1 from members where campaign_id = new.campaign_id and user_id = new.owner_id) then
    raise exception 'A character''s owner must be a member of its campaign';
  end if;
  if by_player and ((tg_op = 'INSERT' and new.xp <> 0) or (tg_op = 'UPDATE' and new.xp is distinct from old.xp)) then
    raise exception 'Only the DM can change XP';
  end if;
  if by_player and ((tg_op = 'INSERT' and new.level_applied <> 1)
                    or (tg_op = 'UPDATE' and new.level_applied is distinct from old.level_applied)) then
    raise exception 'Only the DM can change the applied level';
  end if;
  if by_player and tg_op = 'UPDATE' and coalesce(current_setting('app.sheet_write', true), '') <> 'on' and (
    new.sheet is distinct from old.sheet
    or new.conditions is distinct from old.conditions
    or new.exhaustion is distinct from old.exhaustion
  ) then
    raise exception 'Only the DM can change a character sheet';
  end if;
  return new;
end $$;

-- DM only: a character with no owner goes to a player (or a DM) of the campaign
create function public.give_character(p_character uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  c uuid := character_campaign(p_character);
begin
  perform require_dm(c);
  if coalesce(member_role(c, p_user), '') not in ('dm', 'player') then
    raise exception 'Give the character to a player of this campaign' using errcode = '22023';
  end if;
  perform set_config('app.owner_change', 'on', true);
  update characters set owner_id = p_user where id = p_character and owner_id is null;
  if not found then
    raise exception 'That character already has an owner' using errcode = '22023';
  end if;
  perform set_config('app.owner_change', '', true);
end $$;

-- DM only: a player becomes a spectator, or a spectator a player
create function public.set_member_role(p_campaign uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_dm(p_campaign);
  if p_role is null or p_role not in ('player', 'spectator') then
    raise exception 'A member is a player or a spectator' using errcode = '22023';
  end if;
  update members set role = p_role where campaign_id = p_campaign and user_id = p_user and role <> 'dm';
  if not found then
    raise exception 'Only a player or a spectator can change role' using errcode = '22023';
  end if;
end $$;

/* Called when someone opens the campaign live, and now and then while it stays open. The one thing a spectator's visit
   leaves behind: when they were last here. */
create function public.mark_seen(p_campaign uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update members set last_seen_at = now()
   where campaign_id = p_campaign and user_id = auth.uid() and is_member(p_campaign)
     and (last_seen_at is null or last_seen_at < now() - interval '1 minute');
end $$;

-- DM only: a new invite code. The old one stops working at once.
create function public.rotate_invite_code(p_campaign uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  fresh text := upper(substr(md5(gen_random_uuid()::text || clock_timestamp()::text), 1, 10));
begin
  perform require_dm(p_campaign);
  update campaign_secrets set invite_code = fresh where campaign_id = p_campaign;
  return fresh;
end $$;

-- 6. SETTINGS -----------------------------------------------------------------------------------------------------
create table public.settings_log (
  id bigint generated always as identity primary key,
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  key text not null,
  old_value jsonb,
  new_value jsonb,
  created_at timestamptz not null default now()
);
create index settings_log_campaign_idx on public.settings_log (campaign_id, id desc);
alter table public.settings_log enable row level security;
create policy "dm reads the settings log" on public.settings_log for select to authenticated using (is_dm(campaign_id));
revoke all on public.settings_log from anon, authenticated;
grant select on public.settings_log to authenticated;

create function public.settings_log_append_only() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from campaigns where id = old.campaign_id) then
    return old;
  end if;
  -- an account was deleted: the entry stays, without the person
  if tg_op = 'UPDATE' and new.user_id is null and to_jsonb(new) - 'user_id' = to_jsonb(old) - 'user_id'
     and not exists (select 1 from auth.users where id = old.user_id) then
    return new;
  end if;
  raise exception 'The settings log is append-only: entries cannot be changed or deleted';
end $$;
create trigger settings_log_append_only_trg before update or delete on public.settings_log
  for each row execute function public.settings_log_append_only();
create trigger settings_log_no_truncate_trg before truncate on public.settings_log
  for each statement execute function public.settings_log_append_only();

/* The keys and the values they take. The same list, with the defaults, is in apps/web/src/lib/campaignSettings.ts. */
create function public.campaign_setting_ok(p_key text, p_value jsonb) returns boolean
language sql immutable set search_path = public as $$
  select case
    when p_key in ('milestoneLevelling', 'flanking', 'optionalFeats', 'encumbrance', 'autoJoinParty',
                   'shareGroupPositions', 'pingsEnabled', 'allowItemGifting', 'itemStatRequirements',
                   'prepareAfterRestOnly') then jsonb_typeof(p_value) = 'boolean'
    when p_key in ('daylightStartHour', 'daylightEndHour') then p_value::text ~ '^([0-9]|1[0-9]|2[0-3])$'
    when p_key = 'searchCooldownMinutes' then
      p_value::text ~ '^([0-9]|[1-9][0-9]{1,2}|1[0-3][0-9]{2}|14[0-3][0-9]|1440)$'
    else false
  end
$$;

-- both triggers look only at the keys that changed, so a campaign with an old setting can still change another
create function public.campaigns_settings_check() returns trigger
language plpgsql set search_path = public as $$
declare
  k text;
begin
  if jsonb_typeof(new.settings) <> 'object' then
    raise exception 'The settings are an object' using errcode = '22023';
  end if;
  for k in select key from jsonb_each(new.settings) loop
    if (tg_op = 'INSERT' or new.settings -> k is distinct from old.settings -> k)
       and campaign_setting_ok(k, new.settings -> k) is not true then
      raise exception 'That is not a valid value for the setting %', k using errcode = '22023';
    end if;
  end loop;
  return new;
end $$;
create trigger campaigns_settings_check_trg before insert or update of settings on public.campaigns
  for each row execute function public.campaigns_settings_check();

create function public.campaigns_settings_logged() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into settings_log (campaign_id, user_id, key, old_value, new_value)
  select new.id, auth.uid(), k, old.settings -> k, new.settings -> k
  from (select jsonb_object_keys(old.settings || new.settings) k) keys
  where old.settings -> k is distinct from new.settings -> k;
  return null;
end $$;
create trigger campaigns_settings_logged_trg after update of settings on public.campaigns
  for each row when (old.settings is distinct from new.settings) execute function public.campaigns_settings_logged();

-- DM only: one setting, leaving the others alone even when two DMs change settings at the same moment
create function public.set_campaign_setting(p_campaign uuid, p_key text, p_value jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_dm(p_campaign);
  if p_key is null or p_value is null then
    raise exception 'A setting needs a name and a value' using errcode = '22023';
  end if;
  update campaigns set settings = settings || jsonb_build_object(p_key, p_value) where id = p_campaign;
end $$;

-- 7. THE CAMPAIGN ITSELF ------------------------------------------------------------------------------------------
create or replace function public.campaigns_owner_fixed() returns trigger
language plpgsql set search_path = public as $$
declare
  by_function boolean := coalesce(current_setting('app.campaign_admin', true), '') = 'on';
begin
  if new.owner_id is distinct from old.owner_id and not by_function then
    raise exception 'The campaign owner cannot be changed';
  end if;
  if new.deleted_at is distinct from old.deleted_at and not by_function then
    raise exception 'Delete and restore a campaign from its settings';
  end if;
  return new;
end $$;

-- nobody deletes the row itself: delete_campaign marks it, and it goes after 24 hours
drop policy "owner deletes campaigns" on public.campaigns;
drop policy "read campaigns" on public.campaigns;
create policy "read campaigns" on public.campaigns for select to authenticated
  using ((owner_id = auth.uid() and deleted_at is null) or is_member(id));

-- owner only: the campaign goes to another member, who becomes a DM; the old owner stays one
create function public.transfer_campaign(p_campaign uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_dm(p_campaign);
  if not exists (select 1 from campaigns where id = p_campaign and owner_id = auth.uid()) then
    raise exception 'Only the owner can transfer this campaign' using errcode = '42501';
  end if;
  if p_user = auth.uid() or member_role(p_campaign, p_user) is null then
    raise exception 'Choose another member of this campaign' using errcode = '22023';
  end if;
  update members set role = 'dm' where campaign_id = p_campaign and user_id = p_user and role <> 'dm';
  perform set_config('app.campaign_admin', 'on', true);
  update campaigns set owner_id = p_user where id = p_campaign;
  perform set_config('app.campaign_admin', '', true);
end $$;

-- owner only, with the name typed: closes the campaign for everyone. A DM can restore it for 24 hours.
create function public.delete_campaign(p_campaign uuid, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare
  c campaigns;
begin
  perform require_dm(p_campaign);
  select * into c from campaigns where id = p_campaign for update;
  if c.owner_id <> auth.uid() then
    raise exception 'Only the owner can delete this campaign' using errcode = '42501';
  end if;
  if btrim(coalesce(p_name, '')) <> btrim(c.name) then
    raise exception 'Type the name of the campaign exactly as it is' using errcode = '22023';
  end if;
  perform set_config('app.campaign_admin', 'on', true);
  update campaigns set deleted_at = now() where id = p_campaign;
  perform set_config('app.campaign_admin', '', true);
  perform announce_access(p_campaign, null, 'deleted');
end $$;

create function public.restore_campaign(p_campaign uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from members where campaign_id = p_campaign and user_id = auth.uid() and role = 'dm') then
    raise exception 'Only a DM can restore this campaign' using errcode = '42501';
  end if;
  perform set_config('app.campaign_admin', 'on', true);
  update campaigns set deleted_at = null where id = p_campaign and deleted_at > now() - interval '24 hours';
  if not found then
    raise exception 'This campaign can no longer be restored' using errcode = '22023';
  end if;
  perform set_config('app.campaign_admin', '', true);
end $$;

-- removes for good what was deleted more than 24 hours ago; everything in a campaign cascades from its row
create function public.purge_deleted_campaigns() returns integer
language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  delete from campaigns where deleted_at <= now() - interval '24 hours';
  get diagnostics n = row_count;
  return n;
end $$;

/* The campaigns I was a DM of and can still restore. The campaign list calls this, and it clears out the expired ones
   first, so no scheduled job is needed. */
create function public.deleted_campaigns()
returns table (id uuid, name text, deleted_at timestamptz, restore_until timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  perform purge_deleted_campaigns();
  return query
    select c.id, c.name, c.deleted_at, c.deleted_at + interval '24 hours'
    from campaigns c join members m on m.campaign_id = c.id
    where m.user_id = auth.uid() and m.role = 'dm' and c.deleted_at is not null
    order by c.deleted_at desc;
end $$;

-- 8. GRANTS -------------------------------------------------------------------------------------------------------
revoke execute on function
  public.can_play(uuid), public.plays_character(uuid), public.member_role(uuid, uuid),
  public.announce_access(uuid, uuid, text), public.members_after_delete(), public.members_after_role(),
  public.give_character(uuid, uuid), public.set_member_role(uuid, uuid, text), public.mark_seen(uuid),
  public.rotate_invite_code(uuid), public.settings_log_append_only(), public.campaign_setting_ok(text, jsonb),
  public.campaigns_settings_check(), public.campaigns_settings_logged(),
  public.set_campaign_setting(uuid, text, jsonb), public.transfer_campaign(uuid, uuid),
  public.delete_campaign(uuid, text), public.restore_campaign(uuid), public.purge_deleted_campaigns(),
  public.deleted_campaigns()
from public, anon, authenticated;
grant execute on function
  public.can_play(uuid), public.plays_character(uuid), public.give_character(uuid, uuid),
  public.set_member_role(uuid, uuid, text), public.mark_seen(uuid), public.rotate_invite_code(uuid),
  public.campaign_setting_ok(text, jsonb), public.set_campaign_setting(uuid, text, jsonb),
  public.transfer_campaign(uuid, uuid), public.delete_campaign(uuid, text), public.restore_campaign(uuid),
  public.deleted_campaigns()
to authenticated;
grant execute on function public.member_role(uuid, uuid), public.campaign_setting_ok(text, jsonb) to service_role;
