-- =====================================================================
-- Row level security tests (P0-6). Run with: pnpm db:test
-- Everything happens inside one transaction that is rolled back at the end.
-- Test ids (T1 to T101) match the ticket and are used by scripts/mutation-check.mjs.
-- =====================================================================
begin;
create extension if not exists pgtap with schema extensions;

select plan(1729);

-- HELPERS --------------------------------------------------------------
create schema tests;
grant usage on schema tests to anon, authenticated;

-- A stable uuid for a label, so the fixture and the tests can name rows without variables.
create function tests.u(label text) returns uuid language sql immutable as $$
  select md5('rls-test:' || label)::uuid
$$;

-- Act as a signed-in user: the authenticated role plus that user's JWT claims.
-- Stop acting with a plain `reset role;`.
create function tests.act_as(who text) returns void language plpgsql as $$
declare uid text := tests.u('user:' || who)::text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', uid, true);
  set local role authenticated;
end $$;

-- Act as a signed-out visitor.
create function tests.act_as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
end $$;

-- Act as the service role, which is how the roll Edge Function calls roll_d20 (P2-2). It has no auth.uid(), so
-- roll_d20 is told who is rolling (p_actor).
grant usage on schema tests to service_role;
create function tests.act_as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role service_role;
end $$;

-- FIXTURE (built as the database owner, so row level security does not apply) ------
-- people: dm, player (a member), outsider (not a member), joiner (used by the join tests)
insert into auth.users (id, email)
select tests.u('user:' || n), n || '@test.local' from unnest(array['dm', 'player', 'outsider', 'joiner']) n;
insert into profiles (id, display_name)
select tests.u('user:' || n), n from unnest(array['dm', 'player', 'outsider', 'joiner']) n
on conflict (id) do nothing;

-- one campaign. The insert trigger makes the DM a member and creates the invite code.
insert into campaigns (id, owner_id, name) values (tests.u('campaign'), tests.u('user:dm'), 'Fixture campaign');
update campaign_secrets set invite_code = 'FIXTURE-CODE-1' where campaign_id = tests.u('campaign');
insert into members (campaign_id, user_id, role) values (tests.u('campaign'), tests.u('user:player'), 'player');

-- a visible map and a hidden map
insert into maps (id, campaign_id, name, image_path, width, height, visible_to_players) values
  (tests.u('map:visible'), tests.u('campaign'), 'Visible map', tests.u('campaign') || '/visible.png', 100, 100, true),
  (tests.u('map:hidden'),  tests.u('campaign'), 'Hidden map',  tests.u('campaign') || '/hidden.png',  100, 100, false);

-- on the visible map: a visible pin, a hidden pin, and a second visible pin (a control)
insert into pins (id, map_id, title, x, y, visible_to_players) values
  (tests.u('pin:visible'), tests.u('map:visible'), 'Visible pin',       10, 10, true),
  (tests.u('pin:hidden'),  tests.u('map:visible'), 'Hidden pin',        20, 20, false),
  (tests.u('pin:control'), tests.u('map:visible'), 'Second visible pin', 30, 30, true);

-- a sub-map under the hidden pin. Its own flag says visible, so only the parent pin hides it.
insert into maps (id, campaign_id, parent_pin_id, name, image_path, width, height, visible_to_players)
values (tests.u('map:sub'), tests.u('campaign'), tests.u('pin:hidden'), 'Sub-map under the hidden pin',
        tests.u('campaign') || '/sub.png', 100, 100, true);

-- DM notes, on the VISIBLE pin so only the table's policy can be what hides them
insert into pin_secrets (pin_id, dm_notes) values (tests.u('pin:visible'), 'DM-only note');

insert into pages (id, campaign_id, title, visible_to_players) values
  (tests.u('page:visible'), tests.u('campaign'), 'Visible page', true),
  (tests.u('page:hidden'),  tests.u('campaign'), 'Hidden page',  false);
insert into folders (id, campaign_id, name) values (tests.u('folder'), tests.u('campaign'), 'A folder');

-- a link touching the hidden pin, and a control link between two visible pins
insert into links (id, campaign_id, from_pin_id, to_pin_id) values
  (tests.u('link:touches-hidden'), tests.u('campaign'), tests.u('pin:visible'), tests.u('pin:hidden')),
  (tests.u('link:control'),        tests.u('campaign'), tests.u('pin:visible'), tests.u('pin:control'));

-- the three map images in storage
insert into storage.objects (bucket_id, name) values
  ('maps', tests.u('campaign') || '/visible.png'),
  ('maps', tests.u('campaign') || '/hidden.png'),
  ('maps', tests.u('campaign') || '/sub.png');

-- scripts/mutation-check.mjs injects its deliberately broken policies on the next line.
-- @mutation-point

-- T1: a player can read the visible pin and cannot read the hidden pin ------------
select tests.act_as('player');
select is((select count(*)::int from pins where id = tests.u('pin:visible')), 1, 'T1: player can read the visible pin');
select is((select count(*)::int from pins where id = tests.u('pin:hidden')), 0, 'T1: player cannot read the hidden pin');
select is((select count(*)::int from pins), 2, 'T1: player sees exactly the two visible pins');

-- T2: a player cannot read any pin_secrets row ---------------------------------------
select is_empty($$ select * from pin_secrets $$, 'T2: player cannot read any pin_secrets row, even for a visible pin');
select is_empty($$ select * from campaign_secrets $$, 'T2: player cannot read the invite code');

-- T3: a player cannot read the hidden map or the sub-map under the hidden pin --------
select is((select count(*)::int from maps where id = tests.u('map:visible')), 1, 'T3: player can read the visible map');
select is((select count(*)::int from maps where id = tests.u('map:hidden')), 0, 'T3: player cannot read the hidden map');
select is((select count(*)::int from maps where id = tests.u('map:sub')), 0, 'T3: player cannot read the sub-map under the hidden pin');

-- T4: a player cannot read the hidden page and can read the visible page -------------
select is((select count(*)::int from pages where id = tests.u('page:visible')), 1, 'T4: player can read the visible page');
select is((select count(*)::int from pages where id = tests.u('page:hidden')), 0, 'T4: player cannot read the hidden page');

-- T5: a player cannot read the link that touches the hidden pin ----------------------
select is((select count(*)::int from links where id = tests.u('link:touches-hidden')), 0, 'T5: player cannot read the link that touches the hidden pin');
select is((select count(*)::int from links where id = tests.u('link:control')), 1, 'T5: player can read a link between two visible pins');
reset role;

-- T6: a non-member can read nothing in the campaign ----------------------------------
select tests.act_as('outsider');
select is((select count(*)::int from campaigns), 0, 'T6: non-member reads no campaign');
select is((select count(*)::int from campaign_secrets), 0, 'T6: non-member reads no invite code');
select is((select count(*)::int from members), 0, 'T6: non-member reads no members');
select is((select count(*)::int from maps), 0, 'T6: non-member reads no maps');
select is((select count(*)::int from pins), 0, 'T6: non-member reads no pins');
select is((select count(*)::int from pin_secrets), 0, 'T6: non-member reads no pin_secrets');
select is((select count(*)::int from folders), 0, 'T6: non-member reads no folders');
select is((select count(*)::int from pages), 0, 'T6: non-member reads no pages');
select is((select count(*)::int from links), 0, 'T6: non-member reads no links');
select is((select count(*)::int from storage.objects), 0, 'T6: non-member reads no map images');
reset role;

-- T7: a player cannot insert, update or delete pins, maps, pages, links or folders ----
select tests.act_as('player');
select throws_ok($$ insert into pins (map_id, title, x, y) values (tests.u('map:visible'), 'Planted', 1, 1) $$, '42501', null, 'T7: player cannot insert a pin');
select is_empty($$ update pins set title = 'Hacked' where id = tests.u('pin:visible') returning id $$, 'T7: player cannot update a pin');
select is_empty($$ delete from pins where id = tests.u('pin:visible') returning id $$, 'T7: player cannot delete a pin');
select throws_ok($$ insert into maps (campaign_id, name, image_path, width, height) values (tests.u('campaign'), 'Planted', tests.u('campaign') || '/planted.png', 1, 1) $$, '42501', null, 'T7: player cannot insert a map');
select is_empty($$ update maps set name = 'Hacked' where id = tests.u('map:visible') returning id $$, 'T7: player cannot update a map');
select is_empty($$ delete from maps where id = tests.u('map:visible') returning id $$, 'T7: player cannot delete a map');
select throws_ok($$ insert into pages (campaign_id, title) values (tests.u('campaign'), 'Planted') $$, '42501', null, 'T7: player cannot insert a page');
select is_empty($$ update pages set title = 'Hacked' where id = tests.u('page:visible') returning id $$, 'T7: player cannot update a page');
select is_empty($$ delete from pages where id = tests.u('page:visible') returning id $$, 'T7: player cannot delete a page');
select throws_ok($$ insert into links (campaign_id, from_pin_id, to_pin_id) values (tests.u('campaign'), tests.u('pin:control'), tests.u('pin:visible')) $$, '42501', null, 'T7: player cannot insert a link');
select is_empty($$ update links set label = 'Hacked' where id = tests.u('link:control') returning id $$, 'T7: player cannot update a link');
select is_empty($$ delete from links where id = tests.u('link:control') returning id $$, 'T7: player cannot delete a link');
select throws_ok($$ insert into folders (campaign_id, name) values (tests.u('campaign'), 'Planted') $$, '42501', null, 'T7: player cannot insert a folder');
select is_empty($$ select * from folders $$, 'T7: player cannot read folders (they are the DM''s filing system)');
select is_empty($$ update folders set name = 'Hacked' where id = tests.u('folder') returning id $$, 'T7: player cannot update a folder');
select is_empty($$ delete from folders where id = tests.u('folder') returning id $$, 'T7: player cannot delete a folder');
reset role;
select is((select title from pins where id = tests.u('pin:visible')), 'Visible pin', 'T7: the pin is unchanged');
select is((select name from maps where id = tests.u('map:visible')), 'Visible map', 'T7: the map is unchanged');
select is((select title from pages where id = tests.u('page:visible')), 'Visible page', 'T7: the page is unchanged');
select is((select count(*)::int from links where campaign_id = tests.u('campaign')), 2, 'T7: both links are still there');
select is((select name from folders where id = tests.u('folder')), 'A folder', 'T7: the folder is unchanged');

-- T8: a player cannot make themselves a DM or change their own role ------------------
select tests.act_as('player');
select throws_ok($$ insert into members (campaign_id, user_id, role) values (tests.u('campaign'), tests.u('user:player'), 'dm') $$, '42501', null, 'T8: a member cannot insert themselves as dm');
select is_empty($$ update members set role = 'dm' where user_id = tests.u('user:player') returning user_id $$, 'T8: a member cannot change their own role');
select is_empty($$ delete from members where user_id = tests.u('user:dm') returning user_id $$, 'T8: a player cannot remove a member');
reset role;
select is((select role from members where campaign_id = tests.u('campaign') and user_id = tests.u('user:player')), 'player', 'T8: the member is still a player');
select tests.act_as('outsider');
select throws_ok($$ insert into members (campaign_id, user_id, role) values (tests.u('campaign'), tests.u('user:outsider'), 'dm') $$, '42501', null, 'T8: a non-member cannot insert themselves as dm');
reset role;

-- T9: join_campaign works with the right code and fails with a wrong one -------------
select tests.act_as('joiner');
select is(join_campaign('FIXTURE-CODE-1'), tests.u('campaign'), 'T9: the right code returns the campaign id');
reset role;
select is((select role from members where campaign_id = tests.u('campaign') and user_id = tests.u('user:joiner')), 'player', 'T9: the joiner became a player');
select tests.act_as('outsider');
select throws_ok($$ select join_campaign('wrong-code') $$, 'P0001', 'Invalid invite code', 'T9: a wrong code fails');
reset role;
select tests.act_as_anon();
select throws_ok($$ select join_campaign('FIXTURE-CODE-1') $$, '42501', null, 'T9: a signed-out visitor cannot call join_campaign');
reset role;
select tests.act_as('dm');
select join_campaign('FIXTURE-CODE-1');
reset role;
select is((select role from members where campaign_id = tests.u('campaign') and user_id = tests.u('user:dm')), 'dm', 'T9: joining your own campaign does not demote the DM');

-- T10: a DM can read and write everything above ----------------------------------------
select tests.act_as('dm');
select is((select count(*)::int from pins), 3, 'T10: DM reads every pin');
select is((select count(*)::int from maps), 3, 'T10: DM reads every map, including the hidden one and the sub-map');
select is((select count(*)::int from pin_secrets), 1, 'T10: DM reads the DM notes');
select is((select count(*)::int from pages), 2, 'T10: DM reads every page');
select is((select count(*)::int from folders), 1, 'T10: DM reads the folders');
select is((select count(*)::int from links), 2, 'T10: DM reads every link');
select is((select count(*)::int from campaign_secrets), 1, 'T10: DM reads the invite code');
select is((select count(*)::int from members), 3, 'T10: DM reads every member (dm, player, joiner)');
select lives_ok($$ do $do$ declare new_id uuid; begin
    insert into pins (map_id, title, x, y) values (tests.u('map:visible'), 'DM pin', 1, 1) returning pins.id into new_id;
    update pins set title = 'Renamed' where pins.id = new_id;  if not found then raise exception 'update did not apply'; end if;
    delete from pins where pins.id = new_id;                   if not found then raise exception 'delete did not apply'; end if;
  end $do$ $$, 'T10: DM can insert, update and delete pins');
select lives_ok($$ do $do$ declare new_id uuid; begin
    insert into maps (campaign_id, name, image_path, width, height) values (tests.u('campaign'), 'DM map', tests.u('campaign') || '/dm.png', 10, 10) returning maps.id into new_id;
    update maps set name = 'Renamed' where maps.id = new_id;   if not found then raise exception 'update did not apply'; end if;
    delete from maps where maps.id = new_id;                   if not found then raise exception 'delete did not apply'; end if;
  end $do$ $$, 'T10: DM can insert, update and delete maps');
select lives_ok($$ do $do$ declare new_id uuid; begin
    insert into pages (campaign_id, title) values (tests.u('campaign'), 'DM page') returning pages.id into new_id;
    update pages set title = 'Renamed' where pages.id = new_id; if not found then raise exception 'update did not apply'; end if;
    delete from pages where pages.id = new_id;                  if not found then raise exception 'delete did not apply'; end if;
  end $do$ $$, 'T10: DM can insert, update and delete pages');
select lives_ok($$ do $do$ declare new_id uuid; begin
    insert into links (campaign_id, from_pin_id, to_pin_id) values (tests.u('campaign'), tests.u('pin:hidden'), tests.u('pin:control')) returning links.id into new_id;
    update links set label = 'Renamed' where links.id = new_id; if not found then raise exception 'update did not apply'; end if;
    delete from links where links.id = new_id;                  if not found then raise exception 'delete did not apply'; end if;
  end $do$ $$, 'T10: DM can insert, update and delete links');
select lives_ok($$ do $do$ declare new_id uuid; begin
    insert into folders (campaign_id, name) values (tests.u('campaign'), 'DM folder') returning folders.id into new_id;
    update folders set name = 'Renamed' where folders.id = new_id; if not found then raise exception 'update did not apply'; end if;
    delete from folders where folders.id = new_id;                 if not found then raise exception 'delete did not apply'; end if;
  end $do$ $$, 'T10: DM can insert, update and delete folders');
select lives_ok($$ do $do$ begin
    insert into pin_secrets (pin_id, dm_notes) values (tests.u('pin:hidden'), 'note');
    update pin_secrets set dm_notes = 'edited' where pin_id = tests.u('pin:hidden'); if not found then raise exception 'update did not apply'; end if;
    delete from pin_secrets where pin_id = tests.u('pin:hidden');                    if not found then raise exception 'delete did not apply'; end if;
  end $do$ $$, 'T10: DM can write DM notes');
reset role;

-- T11: map images follow the map policy (storage policy via can_read_map_image) --------
select tests.act_as('player');
select is((select count(*)::int from storage.objects where bucket_id = 'maps' and name = tests.u('campaign') || '/visible.png'), 1, 'T11: player can read the image of a visible map');
select is((select count(*)::int from storage.objects where bucket_id = 'maps' and name = tests.u('campaign') || '/hidden.png'), 0, 'T11: player cannot read the image of the hidden map');
select is((select count(*)::int from storage.objects where bucket_id = 'maps' and name = tests.u('campaign') || '/sub.png'), 0, 'T11: player cannot read the image of the sub-map under the hidden pin');
reset role;
select tests.act_as('dm');
select is((select count(*)::int from storage.objects where bucket_id = 'maps' and name = tests.u('campaign') || '/hidden.png'), 1, 'T11: DM can read the image of the hidden map');
reset role;
-- an image uploaded but not yet used by any map (the moment between upload and creating the map)
insert into storage.objects (bucket_id, name) values ('maps', tests.u('campaign') || '/draft.png');
select tests.act_as('dm');
select is((select count(*)::int from storage.objects where name = tests.u('campaign') || '/draft.png'), 1, 'T11: DM can read a fresh upload that no map uses yet');
reset role;
select tests.act_as('player');
select is((select count(*)::int from storage.objects where name = tests.u('campaign') || '/draft.png'), 0, 'T11: a player cannot read an image that no map uses');
reset role;

-- T12: a player reads profiles of people in the same campaign, not of strangers ---------
select tests.act_as('player');
select is((select count(*)::int from profiles where id = tests.u('user:dm')), 1, 'T12: player can read the DM''s profile');
select is((select count(*)::int from profiles where id = tests.u('user:player')), 1, 'T12: player can read their own profile');
select is((select count(*)::int from profiles where id = tests.u('user:outsider')), 0, 'T12: player cannot read a stranger''s profile');
reset role;
select tests.act_as('outsider');
select is((select count(*)::int from profiles where id = tests.u('user:dm')), 0, 'T12: a stranger cannot read the DM''s profile');
reset role;

-- =====================================================================
-- T13 to T16: extra tests for the leaks found while reviewing 0002_core_schema.sql
-- =====================================================================

-- T13: hiding something hides everything beneath it ------------------------------------
-- extra rows: a pin flagged visible on the hidden map, a pin flagged visible inside the sub-map, and
-- a grandchild map under that pin whose own flags all say visible
insert into pins (id, map_id, title, x, y, visible_to_players) values
  (tests.u('pin:on-hidden-map'), tests.u('map:hidden'), 'Visible flag on a hidden map',   5, 5, true),
  (tests.u('pin:in-sub'),        tests.u('map:sub'),    'Visible flag inside the sub-map', 5, 5, true);
insert into maps (id, campaign_id, parent_pin_id, name, image_path, width, height, visible_to_players)
values (tests.u('map:grandchild'), tests.u('campaign'), tests.u('pin:in-sub'), 'Grandchild map',
        tests.u('campaign') || '/grandchild.png', 100, 100, true);
insert into storage.objects (bucket_id, name) values ('maps', tests.u('campaign') || '/grandchild.png');

select tests.act_as('player');
select is((select count(*)::int from pins where id = tests.u('pin:on-hidden-map')), 0, 'T13: a pin flagged visible on a hidden map stays hidden');
select is((select count(*)::int from pins where id = tests.u('pin:in-sub')), 0, 'T13: a pin flagged visible inside a sub-map under a hidden pin stays hidden');
select is((select count(*)::int from maps where id = tests.u('map:grandchild')), 0, 'T13: a map two levels under a hidden pin stays hidden');
select is((select count(*)::int from storage.objects where name = tests.u('campaign') || '/grandchild.png'), 0, 'T13: its image stays hidden too');
reset role;

update pins set visible_to_players = true where id = tests.u('pin:hidden');   -- the DM reveals the pin
select tests.act_as('player');
select is((select count(*)::int from maps where id in (tests.u('map:sub'), tests.u('map:grandchild'))), 2, 'T13: revealing the parent pin reveals the sub-map and the grandchild map');
select is((select count(*)::int from pins where id = tests.u('pin:in-sub')), 1, 'T13: and the visible pin inside them');
select is((select count(*)::int from storage.objects where name = tests.u('campaign') || '/grandchild.png'), 1, 'T13: and their images');
reset role;
update pins set visible_to_players = false where id = tests.u('pin:hidden');

-- T14: deleting a hidden parent pin does not publish its sub-map ----------------------
select tests.act_as('dm');
delete from pins where id = tests.u('pin:hidden');
reset role;
select tests.act_as('player');
select is((select count(*)::int from maps where id = tests.u('map:sub')), 0, 'T14: player cannot read the sub-map after its hidden parent pin is deleted');
reset role;
select is((select visible_to_players from maps where id = tests.u('map:sub')), false, 'T14: the sub-map is kept, and hidden');
select is((select parent_pin_id from maps where id = tests.u('map:sub')), null, 'T14: the sub-map no longer has a parent pin');

-- T15: nothing can reference another campaign ----------------------------------------
insert into campaigns (id, owner_id, name) values (tests.u('campaign2'), tests.u('user:outsider'), 'Another campaign');
insert into folders (id, campaign_id, name) values (tests.u('folder2'), tests.u('campaign2'), 'Other folder');
insert into maps (id, campaign_id, name, image_path, width, height) values (tests.u('map2'), tests.u('campaign2'), 'Other map', tests.u('campaign2') || '/other.png', 10, 10);
insert into pins (id, map_id, title, x, y) values (tests.u('pin2'), tests.u('map2'), 'Other pin', 1, 1);
select tests.act_as('dm');
select throws_ok($$ insert into maps (campaign_id, name, image_path, width, height) values (tests.u('campaign'), 'Steal', tests.u('campaign2') || '/other.png', 10, 10) $$, '23514', null, 'T15: a map cannot use an image from another campaign''s folder');
select throws_ok($$ insert into maps (campaign_id, parent_pin_id, name, image_path, width, height) values (tests.u('campaign'), tests.u('pin2'), 'Graft', tests.u('campaign') || '/graft.png', 10, 10) $$, 'P0001', 'A sub-map must belong to the same campaign as its parent pin', 'T15: a sub-map cannot hang off another campaign''s pin');
select throws_ok($$ insert into pages (campaign_id, folder_id, title) values (tests.u('campaign'), tests.u('folder2'), 'x') $$, 'P0001', 'A page must be in a folder from its own campaign', 'T15: a page cannot use another campaign''s folder');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('maps', tests.u('campaign2') || '/planted.png') $$, '42501', null, 'T15: a DM cannot upload into another campaign''s folder');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('maps', 'not-a-uuid/planted.png') $$, '42501', null, 'T15: a malformed upload path is refused cleanly');
reset role;

-- T16: the last DM stays, ownership is fixed, and helpers are closed to visitors ---------
select tests.act_as('dm');
select throws_ok($$ delete from members where campaign_id = tests.u('campaign') and user_id = tests.u('user:dm') $$, 'P0001', 'A campaign must keep at least one DM', 'T16: the only DM cannot leave');
select lives_ok($$ do $do$ begin
    delete from members where campaign_id = tests.u('campaign') and user_id = tests.u('user:joiner');
    if not found then raise exception 'delete did not apply'; end if;
  end $do$ $$, 'T16: a DM can remove a player (CAM-2)');
select throws_ok($$ update campaigns set owner_id = tests.u('user:player') where id = tests.u('campaign') $$, 'P0001', 'The campaign owner cannot be changed', 'T16: the owner cannot be reassigned');
reset role;
select tests.act_as_anon();
select throws_ok($$ select is_dm(tests.u('campaign')) $$, '42501', null, 'T16: a signed-out visitor cannot call the policy helper functions');
reset role;

-- T17: column rules from the P0-5 draft ---------------------------------------------
select tests.act_as('dm');
select throws_ok($$ insert into pins (map_id, title, x, y, color) values (tests.u('map:visible'), 'Bad colour', 1, 1, 'red') $$, '23514', null, 'T17: a pin colour must be #rrggbb');
select throws_ok($$ insert into pins (map_id, title, x, y, size) values (tests.u('map:visible'), 'Too big', 1, 1, 81) $$, '23514', null, 'T17: a pin size must be 16 to 80');
select throws_ok($$ insert into pins (map_id, title, x, y, music_url) values (tests.u('map:visible'), 'Plain http', 1, 1, 'http://example.com/a.mp3') $$, '23514', null, 'T17: a music link must be https');
select throws_ok($$ insert into links (campaign_id, from_pin_id, to_pin_id) values (tests.u('campaign'), tests.u('pin:visible'), tests.u('pin:control')) $$, '23505', null, 'T17: the same two pins cannot be linked twice');
select throws_ok($$ update maps set fog_mode = 'everyone' where id = tests.u('map:visible') $$, '23514', null, 'T17: fog mode is shared or per_group');
reset role;

-- T18: weather and terrain regions follow the same rules as pins (0003_regions.sql) ------
insert into regions (id, map_id, name, cx, cy, radius, terrain, weather, visible_to_players) values
  (tests.u('region:visible'),       tests.u('map:visible'), 'The Glass Sands', 30, 30, 20, 'desert', 'extreme_heat', true),
  (tests.u('region:hidden'),        tests.u('map:visible'), 'Wraithwood',      70, 70, 20, 'boreal_forest', 'snow', false),
  (tests.u('region:on-hidden-map'), tests.u('map:hidden'),  'Saltmarsh',       50, 50, 20, 'swamp', 'fog', true);
select tests.act_as('player');
select is((select count(*)::int from regions where id = tests.u('region:visible')), 1, 'T18: player can read a revealed region');
select is((select count(*)::int from regions where id = tests.u('region:hidden')), 0, 'T18: player cannot read a hidden region');
select is((select count(*)::int from regions where id = tests.u('region:on-hidden-map')), 0, 'T18: a region flagged visible on a hidden map stays hidden');
select throws_ok($$ insert into regions (map_id, name, cx, cy, radius) values (tests.u('map:visible'), 'Player zone', 1, 1, 5) $$, '42501', null, 'T18: player cannot add a region');
select lives_ok($$ do $do$ begin
    update regions set weather = 'clear' where id = tests.u('region:visible');
    if found then raise exception 'update applied'; end if;
    delete from regions where id = tests.u('region:visible');
    if found then raise exception 'delete applied'; end if;
  end $do$ $$, 'T18: player cannot change or delete a region');
reset role;
select tests.act_as('outsider');
select is((select count(*)::int from regions), 0, 'T18: a non-member reads no region');
reset role;
select tests.act_as('dm');
select is((select count(*)::int from regions), 3, 'T18: DM reads every region');
select lives_ok($$ do $do$ begin
    insert into regions (id, map_id, name, cx, cy, radius) values (tests.u('region:new'), tests.u('map:visible'), 'New zone', 5, 5, 5);
    update regions set weather = 'blizzard' where id = tests.u('region:new');
    if not found then raise exception 'update did not apply'; end if;
    delete from regions where id = tests.u('region:new');
    if not found then raise exception 'delete did not apply'; end if;
  end $do$ $$, 'T18: DM can insert, update and delete regions');
select throws_ok($$ insert into regions (map_id, name, cx, cy, radius) values (tests.u('map2'), 'Foreign zone', 1, 1, 5) $$, '42501', null, 'T18: DM cannot add a region to another campaign''s map');
select throws_ok($$ insert into regions (map_id, name, cx, cy, radius) values (tests.u('map:visible'), 'Flat', 1, 1, 0) $$, '23514', null, 'T18: a region needs a radius above zero');
select throws_ok($$ insert into regions (map_id, name, cx, cy, radius, terrain) values (tests.u('map:visible'), 'Odd', 1, 1, 5, 'lava_lamp') $$, '23514', null, 'T18: terrain must be a known kind');
select throws_ok($$ insert into regions (map_id, name, cx, cy, radius, weather) values (tests.u('map:visible'), 'Odd', 1, 1, 5, 'frogs') $$, '23514', null, 'T18: weather must be a known kind');
reset role;

-- T19 to T24: server dice and the append-only roll log (P1-5, 0004_rolls.sql) ----------

-- T19: members roll, strangers cannot, and nobody rolls for someone else's character
-- (since P2-2 every roll comes through the Edge Function, as the service role, naming the roller as p_actor)
select tests.act_as_service();
select lives_ok($$ select roll_d20(tests.u('user:player'), tests.u('campaign'), null, 'check', 'Perception', 3, 14, 'normal') $$, 'T19: a member can roll');
select throws_ok($$ select roll_d20(tests.u('user:player'), tests.u('campaign'), tests.u('someone-elses-character'), 'check', 'Stealth', 2, 12, 'normal') $$, '42501', 'You can only roll for your own character', 'T19: a player cannot roll for another character');
select throws_ok($$ select roll_d20(tests.u('user:outsider'), tests.u('campaign'), null, 'check', 'Perception', 3, 14, 'normal') $$, '42501', 'Only members of this campaign can roll here', 'T19: a non-member cannot roll');
reset role;
select tests.act_as('player');
select is((select count(*)::int from rolls where label = 'Perception'), 1, 'T19: and sees the roll in the log');
reset role;
select tests.act_as('outsider');
select is((select count(*)::int from rolls), 0, 'T19: a non-member reads no rolls');
reset role;

-- T20: the log cannot be written directly, edited or deleted, by anyone
select tests.act_as('player');
select throws_ok($$ insert into rolls (campaign_id, kind, label, bonus, mode, dice, kept, total) values (tests.u('campaign'), 'check', 'Forged', 0, 'normal', '{20}', 20, 20) $$, '42501', null, 'T20: a player cannot insert a roll directly');
select throws_ok($$ update rolls set total = 99 $$, '42501', null, 'T20: a player cannot update a roll');
select throws_ok($$ delete from rolls $$, '42501', null, 'T20: a player cannot delete a roll');
reset role;
select tests.act_as('dm');
select throws_ok($$ update rolls set total = 99 $$, '42501', null, 'T20: a DM cannot update a roll');
select throws_ok($$ delete from rolls $$, '42501', null, 'T20: a DM cannot delete a roll');
reset role;
-- as the database owner, who bypasses row level security and grants: only the trigger stands in the way
select throws_ok($$ update rolls set total = 99 $$, 'P0001', 'The roll log is append-only: rolls cannot be changed or deleted', 'T20: even the database owner cannot update a roll');
select throws_ok($$ delete from rolls $$, 'P0001', 'The roll log is append-only: rolls cannot be changed or deleted', 'T20: even the database owner cannot delete a roll');
-- cascade: check_answers (P4-6) points at rolls, which alone would stop a plain truncate before the trigger is reached
select throws_ok($$ truncate rolls cascade $$, 'P0001', 'The roll log is append-only: rolls cannot be changed or deleted', 'T20: even the database owner cannot truncate the log');
insert into rolls (campaign_id, rolled_by, kind, label, bonus, mode, dice, kept, total)
values (tests.u('campaign2'), tests.u('user:outsider'), 'check', 'Doomed', 0, 'normal', '{7}', 7, 7);
select lives_ok($$ delete from campaigns where id = tests.u('campaign2') $$, 'T20: deleting a whole campaign still removes its rolls');

-- T21: hidden rolls are for the DM alone
select tests.act_as_service();
select throws_ok($$ select roll_d20(tests.u('user:player'), tests.u('campaign'), null, 'check', 'Sneaky', 3, 14, 'normal', true) $$, '42501', 'Only the DM can make a hidden roll', 'T21: a player cannot make a hidden roll');
select lives_ok($$ select roll_d20(tests.u('user:dm'), tests.u('campaign'), null, 'save', 'Secret save', 2, 15, 'normal', true) $$, 'T21: a DM can make a hidden roll');
reset role;
select tests.act_as('dm');
select is((select count(*)::int from rolls where hidden), 1, 'T21: the DM sees the hidden roll');
reset role;
select tests.act_as('player');
select is((select count(*)::int from rolls where hidden), 0, 'T21: players do not see hidden rolls');
select is((select count(*)::int from rolls), 1, 'T21: but still see the open ones');
reset role;

-- T22: the dice follow the roll mode, and the outcome follows the rules
select tests.act_as_service();
select ok((select cardinality(dice) = 1 and kept = dice[1] from roll_d20(tests.u('user:dm'), tests.u('campaign'), null, 'check', 'Normal', 0, null, 'normal')), 'T22: a normal roll has one die');
select ok((select cardinality(dice) = 2 and kept = greatest(dice[1], dice[2]) from roll_d20(tests.u('user:dm'), tests.u('campaign'), null, 'check', 'Advantage', 0, null, 'advantage')), 'T22: advantage keeps the higher of two dice');
select ok((select cardinality(dice) = 2 and kept = least(dice[1], dice[2]) from roll_d20(tests.u('user:dm'), tests.u('campaign'), null, 'check', 'Disadvantage', 0, null, 'disadvantage')), 'T22: disadvantage keeps the lower of two dice');
select ok((select total = kept + 4 from roll_d20(tests.u('user:dm'), tests.u('campaign'), null, 'check', 'Total', 4, null, 'normal')), 'T22: total is the kept die plus the bonus');
select is((select kept from roll_outcome('check', 'advantage', '{5,17}', 0, 10)), 17, 'T22: advantage of 5 and 17 keeps 17');
select is((select kept from roll_outcome('check', 'disadvantage', '{5,17}', 0, 10)), 5, 'T22: disadvantage of 5 and 17 keeps 5');
select is((select (success, crit, fumble)::text from roll_outcome('attack', 'normal', '{20}', 0, 30)), '(t,t,f)', 'T22: an attack with a natural 20 is a critical hit, whatever the AC');
select is((select (success, crit, fumble)::text from roll_outcome('attack', 'normal', '{1}', 30, 5)), '(f,f,t)', 'T22: an attack with a natural 1 is a fumble and misses, whatever the bonus');
select is((select (success, crit, fumble)::text from roll_outcome('check', 'normal', '{20}', 0, 25)), '(f,f,f)', 'T22: a check with a 20 below the DC fails (no automatic success)');
select is((select (success, crit, fumble)::text from roll_outcome('save', 'normal', '{1}', 10, 5)), '(t,f,f)', 'T22: a save with a 1 that meets the DC succeeds (no automatic failure)');
select is((select success from roll_outcome('check', 'normal', '{12}', 3, null)), null, 'T22: with no target there is no verdict');
reset role;

-- T23: at most 30 rolls a minute per person
insert into auth.users (id, email) values (tests.u('user:roller'), 'roller@test.local');
insert into members (campaign_id, user_id, role) values (tests.u('campaign'), tests.u('user:roller'), 'player');
select tests.act_as_service();
select lives_ok($$ do $do$ begin
    for i in 1..30 loop perform roll_d20(tests.u('user:roller'), tests.u('campaign'), null, 'other', 'Spam', 0, null, 'normal'); end loop;
  end $do$ $$, 'T23: 30 rolls in a minute are fine');
select throws_ok($$ select roll_d20(tests.u('user:roller'), tests.u('campaign'), null, 'other', 'Spam', 0, null, 'normal') $$, 'PT429', 'Too many rolls in the last minute. Wait a moment and roll again.', 'T23: the 31st roll within a minute is refused');
reset role;
select tests.act_as('roller');
select throws_ok($$ select d20() $$, '42501', null, 'T23: the die itself cannot be called directly, only through roll_d20');
reset role;

-- T24: the die is fair: 20,000 draws give every face between 4% and 6% (expected 5%, 1,000 draws each).
-- d20() is the die roll_d20 uses for every die. It is drawn here directly, as the owner, because 20,000 calls
-- of roll_d20 would (rightly) hit the rate limit.
create temp table draws as select d20() as face from generate_series(1, 20000);
select is((select count(distinct face)::int from draws where face between 1 and 20), 20, 'T24: every face from 1 to 20 comes up, and nothing else');
select is((select count(*)::int from draws where face not between 1 and 20), 0, 'T24: no value outside 1 to 20');
select ok((select bool_and(n between 800 and 1200) from (select count(*) n from draws group by face) f), 'T24: every face is between 4.0% and 6.0% of 20,000 draws');
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'rolls'), 'T24: new rolls are published to realtime');

-- T25 to T28: characters, effects and DM-only effect details (P1-7, 0005_characters.sql) ------
-- fixture: Brannoc for the player, Sera for the second player (roller), one effect on Brannoc with a secret.
-- `reset role` keeps the last user's claims, so clear them: this is the database owner seeding, with no user.
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
insert into characters (id, campaign_id, owner_id, name, sheet, xp) values
  (tests.u('char:brannoc'), tests.u('campaign'), tests.u('user:player'), 'Brannoc', '{"className":"Fighter"}', 6900),
  (tests.u('char:sera'),    tests.u('campaign'), tests.u('user:roller'), 'Sera',    '{"className":"Wizard"}', 900);
insert into effects (id, character_id, name, stat, mode, value, duration) values
  (tests.u('effect:potion'), tests.u('char:brannoc'), 'Potion of Hill Giant Strength', 'str', 'set_at_least', 21, '{"kind":"until","atSeconds":3600}');
insert into effect_secrets (effect_id, hidden_detail) values (tests.u('effect:potion'), 'Brewed by a hag: it curses on the third sip');

-- T25: players read only their own characters
select tests.act_as('player');
select is((select count(*)::int from characters where id = tests.u('char:brannoc')), 1, 'T25: a player reads their own character');
select is((select count(*)::int from characters where id = tests.u('char:sera')), 0, 'T25: a player cannot read another player''s character');
reset role;
select tests.act_as('outsider');
select is((select count(*)::int from characters), 0, 'T25: a non-member reads no characters');
reset role;
select tests.act_as('dm');
select is((select count(*)::int from characters), 2, 'T25: the DM reads every character');
reset role;

-- T26: only the DM changes XP or the sheet; players do not create characters directly (P2-2: the server
-- computes roll bonuses from the sheet, so a player editing it would be the same as sending a bonus)
select tests.act_as('player');
select throws_ok($$ update characters set sheet = sheet || '{"abilityScores":{"str":30}}' where id = tests.u('char:brannoc') $$, 'P0001', 'Only the DM can change a character sheet', 'T26: a player cannot edit their own sheet');
select lives_ok($$ do $do$ begin
    update characters set name = 'Stolen' where id = tests.u('char:sera');
    if found then raise exception 'update applied'; end if;
  end $do$ $$, 'T26: a player cannot edit another player''s character');
select throws_ok($$ update characters set xp = 99999 where id = tests.u('char:brannoc') $$, 'P0001', 'Only the DM can change XP', 'T26: a player cannot change their own XP');
select throws_ok($$ insert into characters (campaign_id, name, xp) values (tests.u('campaign'), 'Instant hero', 355000) $$, 'P0001', 'Only the DM can change XP', 'T26: a player cannot create a character with XP');
select throws_ok($$ insert into characters (campaign_id, name, sheet) values (tests.u('campaign'), 'Fresh recruit', '{"abilityScores":{"str":30}}') $$, '42501', null, 'T26: a player cannot create a character directly, even at 0 XP');
select throws_ok($$ insert into characters (campaign_id, owner_id, name) values (tests.u('campaign'), tests.u('user:roller'), 'Puppet') $$, '42501', null, 'T26: a player cannot create a character for someone else');
reset role;
select tests.act_as('dm');
select lives_ok($$ do $do$ begin
    update characters set xp = 14000 where id = tests.u('char:brannoc');
    if not found then raise exception 'update did not apply'; end if;
  end $do$ $$, 'T26: the DM can change XP');
select throws_ok($$ insert into characters (campaign_id, owner_id, name) values (tests.u('campaign'), tests.u('user:outsider'), 'Gatecrasher') $$, 'P0001', 'A character''s owner must be a member of its campaign', 'T26: a character''s owner must be a member');
select throws_ok($$ update characters set owner_id = tests.u('user:roller') where id = tests.u('char:brannoc') $$, 'P0001', 'A character keeps its owner and its campaign', 'T26: a character cannot be handed to someone else');
reset role;

-- T27: effects are read by the owner and the DM, written by the DM; their secrets are the DM's alone
select tests.act_as('player');
select is((select count(*)::int from effects where character_id = tests.u('char:brannoc')), 1, 'T27: a player reads the effects on their own character');
select is((select count(*)::int from effect_secrets), 0, 'T27: a player cannot read effect secrets');
select throws_ok($$ insert into effects (character_id, name, stat, mode, value) values (tests.u('char:brannoc'), 'Self-buff', 'str', 'add', 10) $$, '42501', null, 'T27: a player cannot give themself an effect');
reset role;
select tests.act_as('roller');
select is((select count(*)::int from effects), 0, 'T27: a player cannot read the effects on another player''s character');
reset role;
select tests.act_as('dm');
select is((select hidden_detail from effect_secrets where effect_id = tests.u('effect:potion')), 'Brewed by a hag: it curses on the third sip', 'T27: the DM reads effect secrets');
select lives_ok($$ do $do$ begin
    insert into effects (id, character_id, name, stat, mode, value) values (tests.u('effect:bless'), tests.u('char:sera'), 'Shield of Faith', 'ac', 'add', 2);
    insert into effect_secrets (effect_id, hidden_detail) values (tests.u('effect:bless'), 'Ends early if she lies');
    delete from effects where id = tests.u('effect:bless');
    if not found then raise exception 'delete did not apply'; end if;
  end $do$ $$, 'T27: the DM can add and remove effects and their secrets');
reset role;

-- T28: rolls name characters: your own, or any for the DM; deleting a character keeps its rolls
select tests.act_as_service();
select lives_ok($$ select roll_d20(tests.u('user:player'), tests.u('campaign'), tests.u('char:brannoc'), 'check', 'Athletics', 6, 15, 'normal') $$, 'T28: a player rolls for their own character');
select throws_ok($$ select roll_d20(tests.u('user:player'), tests.u('campaign'), tests.u('char:sera'), 'check', 'Arcana', 5, 15, 'normal') $$, '42501', 'You can only roll for your own character', 'T28: a player cannot roll for another player''s character');
select lives_ok($$ select roll_d20(tests.u('user:dm'), tests.u('campaign'), tests.u('char:sera'), 'save', 'Wisdom save', 3, 13, 'normal') $$, 'T28: the DM can roll for any character');
reset role;
select tests.act_as('dm');
select lives_ok($$ delete from characters where id = tests.u('char:sera') $$, 'T28: a character with rolls can still be deleted');
reset role;
select is((select count(*)::int from rolls where label = 'Wisdom save' and character_id is null), 1, 'T28: its rolls stay in the log, unlinked');
select throws_ok($$ update rolls set character_id = null where label = 'Athletics' $$, 'P0001', 'The roll log is append-only: rolls cannot be changed or deleted', 'T28: unlinking a roll from a character that still exists is refused');


-- T29: map tools (0006_map_tools.sql): only the DM sets them, and the values stay sensible ---------------
select tests.act_as('player');
select lives_ok($$ do $do$ begin
    update maps set scale_width = 1 where id = tests.u('map:visible');
    if found then raise exception 'update applied'; end if;
  end $do$ $$, 'T29: a player cannot set a map''s scale');
reset role;
select tests.act_as('dm');
select lives_ok($$ do $do$ begin
    update maps set scale_width = 600, scale_unit = 'mi', north_degrees = 45, grid_size = 6 where id = tests.u('map:visible');
    if not found then raise exception 'update did not apply'; end if;
  end $do$ $$, 'T29: the DM sets scale, north and grid');
select throws_ok($$ update maps set scale_width = 0 where id = tests.u('map:visible') $$, '23514', null, 'T29: a scale must be above zero');
select throws_ok($$ update maps set north_degrees = 360 where id = tests.u('map:visible') $$, '23514', null, 'T29: north is 0 to 359 degrees');
select throws_ok($$ update maps set scale_unit = 'leagues' where id = tests.u('map:visible') $$, '23514', null, 'T29: the unit is miles or feet');
reset role;

-- T30 to T34: the entity registry (P2-1, 0007_entities.sql) -------------------------------------------
-- fixture, as the database owner: Mira and Port Vellum are visible, the Cult is hidden; one open link, one
-- hidden link, and one open link that touches the hidden Cult
-- (each campaign also has its official Party entity from P2-6, which these counts leave out)
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
insert into entities (id, campaign_id, type, name, visible_to_players) values
  (tests.u('ent:mira'), tests.u('campaign'), 'npc', 'Mira', true),
  (tests.u('ent:port'), tests.u('campaign'), 'location', 'Port Vellum', true),
  (tests.u('ent:cult'), tests.u('campaign'), 'faction', 'The Drowned Cult', false);
insert into entity_links (id, campaign_id, a_id, b_id, label_ab, label_ba, hidden) values
  (tests.u('link:open'),   tests.u('campaign'), tests.u('ent:mira'), tests.u('ent:port'), 'lives in', 'is home to', false),
  (tests.u('link:secret'), tests.u('campaign'), tests.u('ent:mira'), tests.u('ent:port'), 'secretly rules', 'is secretly ruled by', true),
  (tests.u('link:cult'),   tests.u('campaign'), tests.u('ent:mira'), tests.u('ent:cult'), 'serves', 'is served by', false);

-- T30: players see visible entities only; strangers see none
select tests.act_as('player');
select is((select count(*)::int from entities where type <> 'party'), 2, 'T30: a player sees only the visible entities');
select is((select count(*)::int from entities where id = tests.u('ent:cult')), 0, 'T30: a player cannot see the hidden entity');
reset role;
select tests.act_as('outsider');
select is((select count(*)::int from entities), 0, 'T30: a non-member sees no entities');
reset role;
select tests.act_as('dm');
select is((select count(*)::int from entities where type <> 'party'), 3, 'T30: the DM sees every entity');
reset role;

-- T31: hidden links, and links touching hidden entities, stay hidden
select tests.act_as('player');
select is((select count(*)::int from entity_links where id = tests.u('link:open')), 1, 'T31: a player sees an open link between visible entities');
select is((select count(*)::int from entity_links where id = tests.u('link:secret')), 0, 'T31: a player cannot see a hidden link');
select is((select count(*)::int from entity_links where id = tests.u('link:cult')), 0, 'T31: a player cannot see a link to a hidden entity, even when the link is not hidden');
reset role;
select tests.act_as('dm');
select is((select count(*)::int from entity_links), 3, 'T31: the DM sees every link');
reset role;

-- T32: links stay inside their campaign, never point at themselves, and are never stored twice
insert into campaigns (id, owner_id, name) values (tests.u('campaign3'), tests.u('user:outsider'), 'Third campaign');
insert into entities (id, campaign_id, type, name) values (tests.u('ent:foreign'), tests.u('campaign3'), 'npc', 'Stranger');
select tests.act_as('dm');
select throws_ok($$ select add_link(tests.u('ent:mira'), tests.u('ent:foreign'), 'knows', 'is known by') $$, 'P0001', 'Both ends of a relationship must belong to its campaign', 'T32: a link between two campaigns is rejected');
select throws_ok($$ select add_link(tests.u('ent:mira'), tests.u('ent:mira'), 'admires', 'is admired by') $$, '23514', null, 'T32: a link from an entity to itself is rejected');
select throws_ok($$ select add_link(tests.u('ent:mira'), tests.u('ent:port'), 'Lives In', 'Is Home To') $$, '23505', null, 'T32: the same relationship again (any case) is rejected');
select throws_ok($$ select add_link(tests.u('ent:port'), tests.u('ent:mira'), 'is home to', 'lives in') $$, '23505', null, 'T32: the same relationship in the other direction is rejected');
select lives_ok($$ select add_link(tests.u('ent:port'), tests.u('ent:mira'), 'taxes', 'is taxed by') $$, 'T32: a different relationship between the same two entities is allowed');
select throws_ok($$ insert into entities (campaign_id, type, name) values (tests.u('campaign'), 'npc', 'MIRA') $$, '23505', null, 'T32: entity names are unique in a campaign, ignoring case');
reset role;

-- T33: deleting a folder moves its contents up and deletes no entity
select tests.act_as('dm');
select lives_ok($$ do $do$
  declare outer_f uuid; inner_f uuid;
  begin
    outer_f := (select id from create_folder(tests.u('campaign'), 'Sword Coast'));
    inner_f := (select id from create_folder(tests.u('campaign'), 'Port Vellum', outer_f));
    perform move_entity(tests.u('ent:mira'), inner_f);
    perform move_entity(tests.u('ent:port'), outer_f);
    perform set_config('tests.outer', outer_f::text, true);
    perform set_config('tests.inner', inner_f::text, true);
  end $do$ $$, 'T33: the DM builds folders and files entities in them');
select throws_ok($$ select move_folder(current_setting('tests.outer')::uuid, current_setting('tests.inner')::uuid) $$, 'P0001', 'A folder cannot go inside itself or one of its own subfolders', 'T33: a folder cannot be moved inside its own subfolder');
select lives_ok($$ select delete_folder(current_setting('tests.outer')::uuid) $$, 'T33: the DM deletes the outer folder');
select is((select parent_id from entity_folders where id = current_setting('tests.inner')::uuid), null, 'T33: its subfolder moved up to the top level');
select is((select folder_id from entities where id = tests.u('ent:port')), null, 'T33: its entities moved up to the top level');
select is((select folder_id from entities where id = tests.u('ent:mira')), current_setting('tests.inner')::uuid, 'T33: entities in the subfolder stay in the subfolder');
select is((select count(*)::int from entities where campaign_id = tests.u('campaign') and type <> 'party'), 3, 'T33: no entity was deleted');
reset role;

-- T34: players cannot create, move or delete anything
select tests.act_as('player');
select throws_ok($$ select create_entity(tests.u('campaign'), 'npc', 'Player-made NPC') $$, '42501', 'Only the DM can do that', 'T34: a player cannot create an entity');
select throws_ok($$ select move_entity(tests.u('ent:port'), null) $$, '42501', 'Only the DM can do that', 'T34: a player cannot move an entity');
select throws_ok($$ select delete_entity(tests.u('ent:port')) $$, '42501', 'Only the DM can do that', 'T34: a player cannot delete an entity');
select throws_ok($$ select set_entity_visibility(tests.u('ent:cult'), true) $$, '42501', 'Only the DM can do that', 'T34: a player cannot reveal an entity');
select throws_ok($$ select create_folder(tests.u('campaign'), 'Player folder') $$, '42501', 'Only the DM can do that', 'T34: a player cannot create a folder');
select throws_ok($$ select add_link(tests.u('ent:mira'), tests.u('ent:port'), 'loves', 'is loved by') $$, '42501', 'Only the DM can do that', 'T34: a player cannot add a link');
select throws_ok($$ select reveal_link(tests.u('link:secret')) $$, '42501', 'Only the DM can do that', 'T34: a player cannot reveal a hidden link');
select throws_ok($$ insert into entities (campaign_id, type, name) values (tests.u('campaign'), 'npc', 'Sneaky') $$, '42501', null, 'T34: a player cannot insert an entity directly');
select lives_ok($$ do $do$ begin
    update entities set name = 'Renamed' where id = tests.u('ent:port');
    if found then raise exception 'update applied'; end if;
    delete from entity_links where id = tests.u('link:open');
    if found then raise exception 'delete applied'; end if;
  end $do$ $$, 'T34: a player cannot change entities or links directly');
select is((select count(*)::int from entity_folders), 0, 'T34: a player sees no folders');
reset role;

-- T35 to T37: the server computes the roll bonus (P2-2, 0008_roll_security.sql) -------------------------

-- T35: roll_d20 is for the service role (the roll Edge Function) alone; the bonus matches its breakdown
select tests.act_as('player');
select throws_ok($$ select roll_d20(tests.u('user:player'), tests.u('campaign'), null, 'check', 'Inflated', 30, 10, 'normal') $$, '42501', null, 'T35: a player cannot call roll_d20 directly');
reset role;
select tests.act_as('dm');
select throws_ok($$ select roll_d20(tests.u('user:dm'), tests.u('campaign'), null, 'check', 'Inflated', 30, 10, 'normal') $$, '42501', null, 'T35: nor can a DM');
reset role;
select tests.act_as_anon();
select throws_ok($$ select roll_d20(tests.u('user:player'), tests.u('campaign'), null, 'check', 'Inflated', 30, 10, 'normal') $$, '42501', null, 'T35: nor a signed-out visitor');
reset role;
select ok(not has_function_privilege('authenticated', 'public.roll_d20(uuid, uuid, uuid, text, text, int, int, text, boolean, jsonb)', 'execute'), 'T35: authenticated has no execute grant on roll_d20');
select hasnt_function('public', 'roll_d20', array['uuid', 'uuid', 'text', 'text', 'integer', 'integer', 'text', 'boolean'], 'T35: the Phase 1 roll_d20, which took the bonus from the browser, is gone');
select tests.act_as_service();
select lives_ok($$ select roll_d20(tests.u('user:player'), tests.u('campaign'), tests.u('char:brannoc'), 'check', 'Athletics check', 6, 14, 'normal', false, '[{"label":"Strength","value":3},{"label":"Proficiency","value":3}]') $$, 'T35: the service role rolls for a player, with the breakdown');
select throws_ok($$ select roll_d20(tests.u('user:player'), tests.u('campaign'), null, 'check', 'Padded', 30, 14, 'normal', false, '[{"label":"Strength","value":3}]') $$, '22023', 'The bonus must add up to its breakdown', 'T35: a bonus that does not match its breakdown is refused');
select throws_ok($$ select roll_d20(null, tests.u('campaign'), null, 'check', 'Nobody', 0, 14, 'normal') $$, '42501', 'Sign in first', 'T35: a roll must name who is rolling');
reset role;
select is((select bonus_breakdown from rolls where label = 'Athletics check' and campaign_id = tests.u('campaign')), '[{"label":"Strength","value":3},{"label":"Proficiency","value":3}]'::jsonb, 'T35: the breakdown is stored with the roll');

-- T36: conditions and exhaustion are the DM's to set, and only real ones
select tests.act_as('player');
select throws_ok($$ update characters set conditions = '{invisible}' where id = tests.u('char:brannoc') $$, 'P0001', 'Only the DM can change a character sheet', 'T36: a player cannot give themself a condition');
select throws_ok($$ update characters set exhaustion = 1 where id = tests.u('char:brannoc') $$, 'P0001', 'Only the DM can change a character sheet', 'T36: a player cannot change their own exhaustion');
reset role;
select tests.act_as('dm');
select lives_ok($$ do $do$ begin
    update characters set conditions = '{poisoned,prone}', exhaustion = 2 where id = tests.u('char:brannoc');
    if not found then raise exception 'update did not apply'; end if;
  end $do$ $$, 'T36: the DM sets conditions and exhaustion');
select throws_ok($$ update characters set conditions = '{sleepy}' where id = tests.u('char:brannoc') $$, '23514', null, 'T36: a condition must be one of the SRD conditions');
select throws_ok($$ update characters set exhaustion = 7 where id = tests.u('char:brannoc') $$, '23514', null, 'T36: exhaustion runs from 0 to 6');
reset role;

-- T37: the game clock starts at 0 and only the DM moves it
select is((select game_seconds from campaigns where id = tests.u('campaign')), 0::bigint, 'T37: the game clock starts at 0');
select tests.act_as('player');
select lives_ok($$ do $do$ begin
    update campaigns set game_seconds = 999999 where id = tests.u('campaign');
    if found then raise exception 'update applied'; end if;
  end $do$ $$, 'T37: a player cannot move the game clock');
reset role;
select tests.act_as('dm');
-- (P2-8: the DM moves it with advance_clock, which logs the move)
select lives_ok($$ select advance_clock(tests.u('campaign'), 3600, 'Test hour') $$, 'T37: the DM moves the game clock');
select throws_ok($$ select advance_clock(tests.u('campaign'), -1) $$, '22023', 'Advance the clock by between 1 second and 365 days', 'T37: the game clock never runs backwards');
reset role;

-- T38: SRD equipment (P2-3, 0009_srd_equipment.sql): every signed-in user reads it, nobody writes it ---------
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
insert into srd_weapons (id, name, source, category, kind, data) values
  ('test-club', 'Test Club', 'srd-5.2', 'simple', 'melee', '{"id":"test-club"}');
insert into srd_armor (id, name, source, category, data) values
  ('test-shield', 'Test Shield', 'srd-5.2', 'shield', '{"id":"test-shield"}');
select throws_ok($$ insert into srd_weapons (id, name, source, category, kind, data) values ('home-brew', 'Home Brew', 'homebrew', 'simple', 'melee', '{"id":"home-brew"}') $$, '23514', null, 'T38: only SRD 5.2 content goes in');
select tests.act_as('player');
select is((select count(*)::int from srd_weapons where id = 'test-club'), 1, 'T38: a player reads SRD weapons');
select is((select count(*)::int from srd_armor where id = 'test-shield'), 1, 'T38: a player reads SRD armour');
select throws_ok($$ insert into srd_weapons (id, name, source, category, kind, data) values ('vorpal', 'Vorpal', 'srd-5.2', 'martial', 'melee', '{"id":"vorpal"}') $$, '42501', null, 'T38: a player cannot add a weapon');
select throws_ok($$ update srd_weapons set data = data || '{"damage":{"dice":"9d12"}}' where id = 'test-club' $$, '42501', null, 'T38: a player cannot change a weapon');
select throws_ok($$ delete from srd_armor where id = 'test-shield' $$, '42501', null, 'T38: a player cannot delete armour');
reset role;
select tests.act_as('dm');
select throws_ok($$ update srd_armor set data = '{"id":"test-shield","baseAc":10}' where id = 'test-shield' $$, '42501', null, 'T38: nor can a DM change it');
reset role;
select tests.act_as_anon();
select is((select count(*)::int from srd_weapons), 0, 'T38: a signed-out visitor reads nothing');
reset role;

-- T39: SRD species, classes and backgrounds (P2-4, 0010_srd_characters.sql): read by all signed in, written by none
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
insert into srd_species (id, name, source, data) values ('test-species', 'Test Species', 'srd-5.2', '{"id":"test-species"}');
insert into srd_classes (id, name, source, data) values ('test-class', 'Test Class', 'srd-5.2', '{"id":"test-class"}');
insert into srd_backgrounds (id, name, source, data) values ('test-background', 'Test Background', 'srd-5.2', '{"id":"test-background"}');
select throws_ok($$ insert into srd_classes (id, name, source, data) values ('home-brew', 'Home Brew', 'homebrew', '{"id":"home-brew"}') $$, '23514', null, 'T39: only SRD 5.2 content goes in');
select tests.act_as('player');
select is((select count(*)::int from srd_species where id = 'test-species'), 1, 'T39: a player reads SRD species');
select is((select count(*)::int from srd_classes where id = 'test-class'), 1, 'T39: a player reads SRD classes');
select is((select count(*)::int from srd_backgrounds where id = 'test-background'), 1, 'T39: a player reads SRD backgrounds');
select throws_ok($$ update srd_classes set data = data || '{"hitDie":"d20"}' where id = 'test-class' $$, '42501', null, 'T39: a player cannot change a class');
select throws_ok($$ insert into srd_species (id, name, source, data) values ('dragonkin', 'Dragonkin', 'srd-5.2', '{"id":"dragonkin"}') $$, '42501', null, 'T39: a player cannot add a species');
select throws_ok($$ delete from srd_backgrounds where id = 'test-background' $$, '42501', null, 'T39: a player cannot delete a background');
reset role;
select tests.act_as('dm');
select throws_ok($$ update srd_species set data = '{"id":"test-species","speed":60}' where id = 'test-species' $$, '42501', null, 'T39: nor can a DM change them');
reset role;
select tests.act_as_anon();
select is((select count(*)::int from srd_classes), 0, 'T39: a signed-out visitor reads nothing');
reset role;

-- T40: SRD spells (P2-5, 0011_srd_spells.sql): read by all signed in, written by none ----------------------------
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
insert into srd_spells (id, name, source, level, data) values ('test-spell', 'Test Spell', 'srd-5.2', 1, '{"id":"test-spell","level":1}');
select throws_ok($$ insert into srd_spells (id, name, source, level, data) values ('mislevelled', 'Mislevelled', 'srd-5.2', 9, '{"id":"mislevelled","level":1}') $$, '23514', null, 'T40: the level column matches the record');
select tests.act_as('player');
select is((select level from srd_spells where id = 'test-spell'), 1, 'T40: a player reads SRD spells');
select throws_ok($$ update srd_spells set data = data || '{"level":0}' where id = 'test-spell' $$, '42501', null, 'T40: a player cannot change a spell');
select throws_ok($$ insert into srd_spells (id, name, source, level, data) values ('wish-plus', 'Wish Plus', 'srd-5.2', 9, '{"id":"wish-plus","level":9}') $$, '42501', null, 'T40: a player cannot add a spell');
select throws_ok($$ delete from srd_spells where id = 'test-spell' $$, '42501', null, 'T40: a player cannot delete a spell');
reset role;
select tests.act_as('dm');
select throws_ok($$ update srd_spells set level = 0 where id = 'test-spell' $$, '42501', null, 'T40: nor can a DM change one');
reset role;
select tests.act_as_anon();
select is((select count(*)::int from srd_spells), 0, 'T40: a signed-out visitor reads nothing');
reset role;

-- T41 to T46: the Party, wallets, the XP and coin ledger (P2-6, 0012_party_ledger.sql) ------------------------
-- fixture: the campaign's official Party (made with the campaign); Brannoc (player) is in it. Kael (roller) and
-- Wren (player) join it on creation, making three members. Pip joins nothing: his campaign turned auto-join off.
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
insert into characters (id, campaign_id, owner_id, name) values
  (tests.u('char:kael'), tests.u('campaign'), tests.u('user:roller'), 'Kael'),
  (tests.u('char:wren'), tests.u('campaign'), tests.u('user:player'), 'Wren');
insert into campaigns (id, owner_id, name, settings) values (tests.u('campaign:solo'), tests.u('user:dm'), 'Solo campaign', '{"autoJoinParty": false}');
insert into members (campaign_id, user_id, role) values (tests.u('campaign:solo'), tests.u('user:player'), 'player');
insert into characters (id, campaign_id, owner_id, name) values (tests.u('char:pip'), tests.u('campaign:solo'), tests.u('user:player'), 'Pip');
create function tests.party() returns uuid language sql stable security definer set search_path = public as $$ select official_party(tests.u('campaign')) $$;
grant execute on function tests.party() to anon, authenticated, service_role;

-- T41: only DMs award; players cannot call award_xp, award_coins, split_party_gold or withdraw_from_party
select tests.act_as('player');
select throws_ok($$ select award_xp('character', tests.u('char:brannoc'), 1000, 'quest') $$, '42501', 'Only the DM can do that', 'T41: a player cannot award XP');
select throws_ok($$ select award_xp('party', tests.party(), 1000, 'quest') $$, '42501', 'Only the DM can do that', 'T41: a player cannot award XP to the party');
select throws_ok($$ select award_coins('character', tests.u('char:brannoc'), '{"pp": 100}') $$, '42501', 'Only the DM can do that', 'T41: a player cannot award coins');
select throws_ok($$ select split_party_gold(tests.party()) $$, '42501', 'Only the DM can do that', 'T41: a player cannot split the party pool');
select throws_ok($$ select withdraw_from_party(tests.u('char:brannoc'), '{"gp": 1}') $$, '42501', 'Only the DM can do that', 'T41: a player cannot withdraw from the party pool');
reset role;
select tests.act_as('outsider');
select throws_ok($$ select award_coins('party', tests.party(), '{"gp": 5}') $$, '42501', 'Only the DM can do that', 'T41: nor can someone outside the campaign');
reset role;
select tests.act_as_anon();
select throws_ok($$ select award_xp('party', tests.party(), 1000, 'quest') $$, '42501', null, 'T41: nor a signed-out visitor');
reset role;
select tests.act_as('dm');
select throws_ok($$ select award_xp('character', tests.u('char:brannoc'), 0, 'quest') $$, '22023', 'Award from 1 to 1,000,000 XP', 'T41: an award is at least 1 XP');
select throws_ok($$ select award_xp('character', tests.u('char:brannoc'), 10, 'bribe') $$, '22023', 'The source is encounter, quest, milestone or other', 'T41: the source is one of the four');
select throws_ok($$ select award_coins('character', tests.u('char:brannoc'), '{"ep": 3}') $$, '22023', 'Coins are cp, sp, gp or pp (not ep)', 'T41: coins are cp, sp, gp or pp');
select throws_ok($$ select award_coins('character', tests.u('char:brannoc'), '{"gp": -3}') $$, '22023', 'Each coin amount is a whole number from 0 to 1,000,000', 'T41: an award of coins is never negative');
select lives_ok($$ select award_xp('character', tests.u('char:brannoc'), 50, 'encounter', 'Goblin ambush') $$, 'T41: the DM awards XP to a character');
reset role;
select is((select xp from characters where id = tests.u('char:brannoc')), 14050, 'T41: the character gets all of it');
select is((select note || ' / ' || source from ledger where target_id = tests.u('char:brannoc') and amount = '{"xp": 50}'), 'Goblin ambush / encounter', 'T41: the ledger records the source and the note');

-- T42: 100 XP to a 3-member party gives 33 each, one ledger row per member and a remainder row of 1
select is((select count(*)::int from party_members where party_id = tests.party()), 3, 'T42: the party has three members');
select tests.act_as('dm');
select lives_ok($$ select award_xp('party', tests.party(), 100, 'quest', 'Rescued the miller') $$, 'T42: the DM awards 100 XP to the party');
reset role;
select is((select array_agg(xp order by name) from characters where id in (tests.u('char:brannoc'), tests.u('char:kael'), tests.u('char:wren'))), array[14083, 33, 33], 'T42: each member gets 33');
select is((select count(*)::int from ledger where kind = 'xp' and target_type = 'character' and note = 'Rescued the miller' and amount = '{"xp": 33}'), 3, 'T42: one ledger row per member');
select is((select (amount ->> 'remainder')::int from ledger where target_type = 'party' and target_id = tests.party() and kind = 'xp'), 1, 'T42: a note row records the remainder of 1');
select is((select (amount ->> 'xp')::int from ledger where target_type = 'party' and target_id = tests.party() and kind = 'xp'), 0, 'T42: the remainder is not awarded');
select tests.act_as('dm');
select lives_ok($$ select award_xp('party', tests.party(), 2700, 'milestone') $$, 'T42: the DM awards 2700 XP to the party');
reset role;
select is((select array_agg(xp || ':' || level_applied order by name) from characters where id in (tests.u('char:kael'), tests.u('char:wren'))), array['933:1', '933:1'], 'T42: 933 XP is level 3 by XP, with the sheet still at level 1 (two levels pending)');
select is((select count(*)::int from characters ch where xp <> (select coalesce(sum((amount ->> 'xp')::int), 0) from ledger l where l.kind = 'xp' and l.target_type = 'character' and l.target_id = ch.id)), 0, 'T42: every character''s XP is the sum of their ledger rows');

-- T43: the ledger cannot be changed or deleted, by any role
select tests.act_as('player');
select throws_ok($$ update ledger set amount = '{"xp": 99999}' where target_id = tests.u('char:brannoc') $$, '42501', null, 'T43: a player cannot change the ledger');
select throws_ok($$ insert into ledger (campaign_id, kind, target_type, target_id, amount, source) values (tests.u('campaign'), 'xp', 'character', tests.u('char:brannoc'), '{"xp": 99999}', 'other') $$, '42501', null, 'T43: a player cannot write to the ledger');
reset role;
select tests.act_as('dm');
select throws_ok($$ delete from ledger where target_id = tests.u('char:brannoc') $$, '42501', null, 'T43: nor can the DM delete from it');
reset role;
select tests.act_as_service();
select throws_ok($$ update ledger set note = 'edited' where target_id = tests.u('char:brannoc') $$, 'P0001', 'The ledger is append-only: entries cannot be changed or deleted', 'T43: nor the service role change it');
select throws_ok($$ delete from ledger where target_id = tests.u('char:brannoc') $$, 'P0001', 'The ledger is append-only: entries cannot be changed or deleted', 'T43: nor the service role delete from it');
reset role;
select throws_ok($$ delete from ledger $$, 'P0001', 'The ledger is append-only: entries cannot be changed or deleted', 'T43: nor the database owner');

-- T44: wallets never go negative; deposits move coins from your own wallet to the pool; totals match the ledger
select tests.act_as('dm');
select lives_ok($$ select award_coins('character', tests.u('char:brannoc'), '{"gp": 10, "sp": 4}', 'Goblin purse') $$, 'T44: the DM gives Brannoc 10 gp 4 sp');
reset role;
select tests.act_as('player');
select is((select gp || ' gp ' || sp || ' sp' from wallets where owner_id = tests.u('char:brannoc')), '10 gp 4 sp', 'T44: the player reads their own wallet');
select throws_ok($$ select deposit_to_party(tests.u('char:brannoc'), '{"gp": 11}') $$, '22023', 'Not enough coins: the wallet holds less than that', 'T44: a deposit larger than the wallet fails');
select throws_ok($$ select deposit_to_party(tests.u('char:kael'), '{"gp": 1}') $$, '42501', 'You can only deposit from your own character', 'T44: a player cannot deposit from someone else''s character');
select throws_ok($$ update wallets set gp = 1000 where owner_id = tests.u('char:brannoc') $$, '42501', null, 'T44: a player cannot write to a wallet');
select lives_ok($$ select deposit_to_party(tests.u('char:brannoc'), '{"gp": 7, "sp": 1}') $$, 'T44: a player deposits 7 gp 1 sp');
select is((select gp || ' gp ' || sp || ' sp' from wallets where owner_type = 'party' and owner_id = tests.party()), '7 gp 1 sp', 'T44: the player reads the party pool, which holds the deposit');
select is((select gp || ' gp ' || sp || ' sp' from wallets where owner_id = tests.u('char:brannoc')), '3 gp 3 sp', 'T44: and their wallet holds the rest');
select is((select count(*)::int from wallets where owner_id = tests.u('char:kael')), 0, 'T44: a player cannot read another player''s wallet');
select is((select count(*)::int from ledger where target_id = tests.u('char:kael')), 0, 'T44: nor the ledger rows about another player''s character');
reset role;
select throws_ok($$ update wallets set gp = -1 where owner_id = tests.u('char:brannoc') $$, '23514', null, 'T44: a wallet never holds a negative number of coins');
select tests.act_as('dm');
select lives_ok($$ select split_party_gold(tests.party()) $$, 'T44: the DM splits the pool (7 gp 1 sp) among the three members');
reset role;
select is((select gp || ' gp ' || sp || ' sp' from wallets where owner_type = 'party' and owner_id = tests.party()), '1 gp 1 sp', 'T44: what does not divide evenly stays in the pool');
select is((select array_agg(gp || ' gp ' || sp || ' sp' order by owner_id) from wallets where owner_id in (tests.u('char:kael'), tests.u('char:wren'))), array['2 gp 0 sp', '2 gp 0 sp'], 'T44: each member gets 2 gp');
select is((select amount -> 'remainder' from ledger where kind = 'coin' and target_id = tests.party() and amount ? 'remainder'), '{"cp": 0, "sp": 1, "gp": 1, "pp": 0}'::jsonb, 'T44: a note row records the remainder');
select is((select count(*)::int from wallets w where (w.cp, w.sp, w.gp, w.pp) <> (
    select coalesce(sum((amount ->> 'cp')::int), 0), coalesce(sum((amount ->> 'sp')::int), 0), coalesce(sum((amount ->> 'gp')::int), 0), coalesce(sum((amount ->> 'pp')::int), 0)
    from ledger l where l.kind = 'coin' and l.target_type = w.owner_type and l.target_id = w.owner_id)), 0, 'T44: every wallet is the sum of its ledger rows');

-- T45: one official party per campaign, made with it; new characters join it unless the campaign says not to
select is((select count(*)::int from parties p join entities e on e.id = p.entity_id where p.campaign_id = tests.u('campaign') and p.is_official and e.type = 'party'), 1, 'T45: a new campaign has its official Party, a party entity');
select is((select count(*)::int from party_members where party_id = tests.party() and character_id in (tests.u('char:kael'), tests.u('char:wren'))), 2, 'T45: new characters join the official Party');
select is((select count(*)::int from party_members where character_id = tests.u('char:pip')), 0, 'T45: unless the campaign turned autoJoinParty off');
select tests.act_as('dm');
select throws_ok($$ with e as (insert into entities (campaign_id, type, name) values (tests.u('campaign'), 'party', 'Rival party') returning id) insert into parties (entity_id, campaign_id, is_official) select id, tests.u('campaign'), true from e $$, '23505', null, 'T45: a campaign has only one official Party');
select lives_ok($$ with e as (insert into entities (id, campaign_id, type, name) values (tests.u('party:scouts'), tests.u('campaign'), 'party', 'Scouting party') returning id) insert into parties (entity_id, campaign_id) select id, tests.u('campaign') from e $$, 'T45: the DM can add other parties');
select throws_ok($$ select delete_entity(tests.party()) $$, 'P0001', 'The official Party cannot be deleted', 'T45: the official Party cannot be deleted');
reset role;
select tests.act_as('player');
select throws_ok($$ insert into party_members (party_id, character_id) values (tests.u('party:scouts'), tests.u('char:wren')) $$, '42501', null, 'T45: a player cannot add characters to a party');
reset role;

-- T46: players cannot change XP or the applied level themselves
select tests.act_as('player');
select throws_ok($$ update characters set xp = 355000 where id = tests.u('char:wren') $$, 'P0001', 'Only the DM can change XP', 'T46: a player cannot change their XP');
select throws_ok($$ update characters set level_applied = 3 where id = tests.u('char:wren') $$, 'P0001', 'Only the DM can change the applied level', 'T46: a player cannot apply levels themself');
reset role;
select tests.act_as('dm');
select lives_ok($$ do $do$ begin
    update characters set level_applied = 3 where id = tests.u('char:wren');
    if not found then raise exception 'update did not apply'; end if;
  end $do$ $$, 'T46: the DM can set the applied level');
select throws_ok($$ update characters set level_applied = 21 where id = tests.u('char:wren') $$, '23514', null, 'T46: the applied level runs from 1 to 20');
reset role;

-- T47 to T51: items, equipment, attunement and transfers (P2-7, 0013_items.sql) ----------------------------------
-- fixture, made by the DM with create_item: Brannoc (player) carries chain mail, plate armour, a shield, a second
-- shield, a scroll, 10 arrows, a bound crown and four rings that need attunement; Kael (roller) a dagger; the
-- Party a rope; the world a lost idol. The scroll has a DM secret.
create function tests.item(n text) returns uuid language sql stable security definer set search_path = public as $$
  select id from entities where campaign_id = tests.u('campaign') and type = 'item' and name = n
$$;
grant execute on function tests.item(text) to anon, authenticated, service_role;
select tests.act_as('dm');
select lives_ok($$ do $do$ begin
    perform create_item(tests.u('campaign'), 'Chain Mail', 'armor', '{"armor":{"category":"heavy","baseAc":16,"strength":13,"stealthDisadvantage":true}}', 'character', tests.u('char:brannoc'), 1, 55, 7500, null, false, false, 'chain-mail');
    perform create_item(tests.u('campaign'), 'Plate Armor', 'armor', '{"armor":{"category":"heavy","baseAc":18,"strength":15,"stealthDisadvantage":true}}', 'character', tests.u('char:brannoc'));
    perform create_item(tests.u('campaign'), 'Shield', 'shield', '{"armor":{"category":"shield","baseAc":2,"strength":null,"stealthDisadvantage":false}}', 'character', tests.u('char:brannoc'));
    perform create_item(tests.u('campaign'), 'Spare Shield', 'shield', '{"armor":{"category":"shield","baseAc":2,"strength":null,"stealthDisadvantage":false}}', 'character', tests.u('char:brannoc'));
    perform create_item(tests.u('campaign'), 'Scroll of Fog Cloud', 'consumable', '{"requirements":[{"stat":"int","min":10,"onUnmet":"lock"}]}', 'character', tests.u('char:brannoc'));
    perform create_item(tests.u('campaign'), 'Arrows', 'gear', '{}', 'character', tests.u('char:brannoc'), 10, 0.05);
    perform create_item(tests.u('campaign'), 'Crown Shard', 'quest', '{}', 'character', tests.u('char:brannoc'), 1, null, 0, null, false, true);
    perform create_item(tests.u('campaign'), 'Ring ' || n, 'magic', '{"effects":[{"stat":"ac","mode":"add","value":1}]}', 'character', tests.u('char:brannoc'), 1, null, 0, 'rare', true) from generate_series(1, 4) n;
    perform create_item(tests.u('campaign'), 'Dagger', 'weapon', '{}', 'character', tests.u('char:kael'));
    perform create_item(tests.u('campaign'), 'Rope', 'gear', '{}', 'party', tests.party());
    perform create_item(tests.u('campaign'), 'Lost Idol', 'quest', '{}', 'world', null);
    insert into item_secrets (item_id, dm_notes, hidden_effect) values (tests.item('Scroll of Fog Cloud'), 'Forged by the cult', 'Summons the cult instead');
  end $do$ $$, 'T47: the DM creates items for characters, the party and the world');
reset role;
select is((select count(*)::int from item_transfers where campaign_id = tests.u('campaign') and item_name = 'Dagger' and from_name = 'Found' and to_name = 'Kael' and status = 'accepted'), 1, 'T47: placing an item records where it went');

-- T47: a player sees only their own characters' items and the party's; never item secrets
select tests.act_as('player');
select is((select count(*)::int from items where owner_id = tests.u('char:brannoc')), 11, 'T47: a player reads the items their character carries');
select is((select count(*)::int from items where owner_type = 'party'), 1, 'T47: and the party''s items');
select is((select count(*)::int from items where entity_id = tests.item('Dagger')), 0, 'T47: but not another player''s items');
select is((select count(*)::int from items where owner_type = 'world'), 0, 'T47: nor items left in the world');
select is((select name from entities where id = tests.item('Scroll of Fog Cloud')), 'Scroll of Fog Cloud', 'T47: a player reads their item''s name, though its Codex entry is hidden');
select is((select count(*)::int from item_secrets), 0, 'T47: a player never reads item secrets');
select lives_ok($$ do $do$ begin
    update items set quantity = 99 where entity_id = tests.item('Arrows');
    if found then raise exception 'update applied'; end if;
  end $do$ $$, 'T47: a player cannot change an item directly');
select throws_ok($$ insert into items (entity_id, campaign_id, kind, owner_type, owner_id) values (tests.u('ent:mira'), tests.u('campaign'), 'gear', 'character', tests.u('char:brannoc')) $$, '42501', null, 'T47: a player cannot create items');
select throws_ok($$ select create_item(tests.u('campaign'), 'Vorpal Sword', 'magic', '{}', 'character', tests.u('char:brannoc')) $$, '42501', 'Only the DM can do that', 'T47: nor call create_item');
reset role;
select tests.act_as('dm');
select is((select hidden_effect from item_secrets where item_id = tests.item('Scroll of Fog Cloud')), 'Summons the cult instead', 'T47: the DM reads item secrets');
select throws_ok($$ update items set owner_type = 'character', owner_id = tests.u('char:kael') where entity_id = tests.item('Rope') $$, 'P0001', 'Items move with offer_transfer or force_move_item, so every move is recorded', 'T47: even the DM moves items only through the functions');
reset role;

-- T48: bound items cannot be offered; ownership moves only on accept; declining leaves it where it was
select tests.act_as('player');
select throws_ok($$ select offer_transfer(tests.item('Crown Shard'), tests.u('char:kael')) $$, '22023', 'This item is bound: it cannot be given', 'T48: a bound item cannot be offered');
select throws_ok($$ select offer_transfer(tests.item('Dagger'), tests.u('char:wren')) $$, '42501', 'You can only give items your own character carries', 'T48: a player cannot offer someone else''s item');
select lives_ok($$ select offer_transfer(tests.item('Scroll of Fog Cloud'), tests.u('char:kael')) $$, 'T48: a player offers the scroll to Kael');
select is((select owner_id from items where entity_id = tests.item('Scroll of Fog Cloud')), tests.u('char:brannoc'), 'T48: the scroll stays with Brannoc until Kael accepts');
select throws_ok($$ select offer_transfer(tests.item('Scroll of Fog Cloud'), tests.u('char:wren')) $$, '22023', 'This item has already been offered: cancel that offer first', 'T48: one open offer per item');
select throws_ok($$ select accept_transfer((select id from item_transfers where campaign_id = tests.u('campaign') and item_name = 'Scroll of Fog Cloud' and status = 'pending')) $$, '42501', 'Only the recipient can accept this', 'T48: the giver cannot accept their own offer');
reset role;
select tests.act_as('roller');
select is((select count(*)::int from item_transfers where campaign_id = tests.u('campaign') and status = 'pending' and to_id = tests.u('char:kael')), 1, 'T48: the offer is in Kael''s inbox, with its name');
select is((select count(*)::int from items where entity_id = tests.item('Scroll of Fog Cloud')), 0, 'T48: Kael''s player cannot read the scroll itself before accepting');
select lives_ok($$ select decline_transfer((select id from item_transfers where campaign_id = tests.u('campaign') and item_name = 'Scroll of Fog Cloud' and status = 'pending')) $$, 'T48: Kael declines');
reset role;
select is((select owner_id from items where entity_id = tests.item('Scroll of Fog Cloud')), tests.u('char:brannoc'), 'T48: declining leaves the scroll with Brannoc');
select tests.act_as('player');
select lives_ok($$ select offer_transfer(tests.item('Scroll of Fog Cloud'), tests.u('char:kael')) $$, 'T48: Brannoc offers it again');
reset role;
select tests.act_as('roller');
select lives_ok($$ select accept_transfer((select id from item_transfers where campaign_id = tests.u('campaign') and item_name = 'Scroll of Fog Cloud' and status = 'pending')) $$, 'T48: Kael accepts');
select is((select count(*)::int from items where entity_id = tests.item('Scroll of Fog Cloud') and owner_id = tests.u('char:kael')), 1, 'T48: now the scroll is Kael''s, and his player reads it');
reset role;
select is((select string_agg(status, ',' order by seq) from item_transfers where campaign_id = tests.u('campaign') and item_name = 'Scroll of Fog Cloud' and from_name = 'Brannoc'), 'declined,accepted', 'T48: the history keeps the declined offer and the accepted one');
select tests.act_as('outsider');
select is((select count(*)::int from item_transfers), 0, 'T48: someone outside the campaign reads no transfers');
reset role;

-- T49: no fourth attuned item; one suit of armour and one shield at a time
select tests.act_as('player');
select lives_ok($$ select attune_item(tests.item('Ring ' || n)) from generate_series(1, 3) n $$, 'T49: Brannoc attunes to three rings');
select throws_ok($$ select attune_item(tests.item('Ring 4')) $$, 'P0001', 'A character can be attuned to no more than three items: end attunement to another first', 'T49: the fourth attuned item is refused');
select throws_ok($$ select attune_item(tests.item('Chain Mail')) $$, '22023', 'This item does not need attunement', 'T49: only items that need attunement can be attuned');
select lives_ok($$ select unattune_item(tests.item('Ring 1')); select attune_item(tests.item('Ring 4')) $$, 'T49: ending one attunement frees a place');
select lives_ok($$ select equip_item(tests.item('Chain Mail')); select equip_item(tests.item('Shield')) $$, 'T49: Brannoc puts on chain mail and takes up a shield');
select throws_ok($$ select equip_item(tests.item('Plate Armor')) $$, 'P0001', 'Only one suit of armour can be worn at a time: take the other off first', 'T49: a second suit of armour is refused');
select throws_ok($$ select equip_item(tests.item('Spare Shield')) $$, 'P0001', 'Only one shield can be carried at a time: put the other down first', 'T49: a second shield is refused');
select throws_ok($$ select equip_item(tests.item('Arrows')) $$, 'P0001', 'Only weapons, armour, shields and magic items can be equipped', 'T49: gear is carried, not equipped');
reset role;
select tests.act_as('dm');
select throws_ok($$ update items set attuned = true where entity_id = tests.item('Dagger') $$, '23514', null, 'T49: an item that does not need attunement is never attuned, even set directly');
reset role;

-- T50: a player cannot equip or attune an item they do not own
select tests.act_as('player');
select throws_ok($$ select equip_item(tests.item('Dagger')) $$, '42501', 'You can only equip or attune items your own character carries', 'T50: a player cannot equip another player''s item');
select throws_ok($$ select equip_item(tests.item('Rope')) $$, '42501', 'You can only equip or attune items your own character carries', 'T50: nor a party item');
reset role;
select tests.act_as('roller');
select throws_ok($$ select unequip_item(tests.item('Chain Mail')) $$, '42501', 'You can only equip or attune items your own character carries', 'T50: nor take off someone else''s armour');
reset role;

-- T51: giving 4 of 10 arrows leaves 6 and makes a stack of 4
select tests.act_as('player');
select throws_ok($$ select offer_transfer(tests.item('Arrows'), tests.u('char:kael'), 11) $$, '22023', 'Give between 1 and 10 of these', 'T51: you cannot give more than the stack');
select lives_ok($$ select offer_transfer(tests.item('Arrows'), tests.u('char:kael'), 4) $$, 'T51: Brannoc offers 4 arrows');
reset role;
select tests.act_as('roller');
select lives_ok($$ select accept_transfer((select id from item_transfers where campaign_id = tests.u('campaign') and item_name = 'Arrows' and status = 'pending')) $$, 'T51: Kael accepts');
reset role;
select is((select quantity from items where entity_id = tests.item('Arrows')), 6, 'T51: Brannoc keeps 6');
select is((select i.quantity || ' ' || e.name from items i join entities e on e.id = i.entity_id where i.owner_id = tests.u('char:kael') and i.kind = 'gear'), '4 Arrows (2)', 'T51: Kael has a new stack of 4');
select tests.act_as('dm');
select lives_ok($$ select force_move_item(tests.item('Chain Mail'), 'party', tests.party()) $$, 'T51: the DM moves Brannoc''s chain mail to the party at once');
reset role;
select is((select owner_type || ':' || equipped from items where entity_id = tests.item('Chain Mail')), 'party:false', 'T51: a moved item is no longer worn');

-- T52 to T54: the game clock log and the DM's effects tool (P2-8, 0014_clock_effects.sql) ---------------------
-- the test campaign's clock stands at 3600 (T37)

-- T52: only the DM advances the clock, and every move is logged
select tests.act_as('player');
select throws_ok($$ select advance_clock(tests.u('campaign'), 600) $$, '42501', 'Only the DM can do that', 'T52: a player cannot advance the clock');
select is((select count(*)::int from game_clock_events where campaign_id = tests.u('campaign')), 1, 'T52: a player reads the clock log');
reset role;
select tests.act_as('outsider');
select throws_ok($$ select advance_clock(tests.u('campaign'), 600) $$, '42501', 'Only the DM can do that', 'T52: nor can someone outside the campaign');
select is((select count(*)::int from game_clock_events), 0, 'T52: who reads none of its clock log');
reset role;
select tests.act_as_anon();
select throws_ok($$ select advance_clock(tests.u('campaign'), 600) $$, '42501', null, 'T52: nor a signed-out visitor');
reset role;
select tests.act_as('dm');
select is((select advance_clock(tests.u('campaign'), 600, 'Searched the crypt')), 4200::bigint, 'T52: the DM advances the clock 10 minutes, to 4200');
select is((select from_seconds || '->' || to_seconds || ' ' || reason from game_clock_events where campaign_id = tests.u('campaign') order by to_seconds desc limit 1), '3600->4200 Searched the crypt', 'T52: the move is logged with its reason');
select throws_ok($$ update campaigns set game_seconds = 99999 where id = tests.u('campaign') $$, 'P0001', 'The clock moves with advance_clock, so every change is logged', 'T52: even the DM cannot set the clock without logging it');
select throws_ok($$ select advance_clock(tests.u('campaign'), 31536001) $$, '22023', 'Advance the clock by between 1 second and 365 days', 'T52: at most a year at a time');
reset role;

-- T53: the clock log is append-only for every role
select tests.act_as('player');
select throws_ok($$ insert into game_clock_events (campaign_id, from_seconds, to_seconds) values (tests.u('campaign'), 0, 1) $$, '42501', null, 'T53: a player cannot write to the clock log');
reset role;
select tests.act_as('dm');
select throws_ok($$ delete from game_clock_events where campaign_id = tests.u('campaign') $$, '42501', null, 'T53: nor can the DM delete from it');
reset role;
select tests.act_as_service();
select throws_ok($$ update game_clock_events set reason = 'edited' where campaign_id = tests.u('campaign') $$, 'P0001', 'The clock log is append-only: events cannot be changed or deleted', 'T53: nor the service role change it');
reset role;
select throws_ok($$ delete from game_clock_events $$, 'P0001', 'The clock log is append-only: events cannot be changed or deleted', 'T53: nor the database owner');

-- T54: only the DM applies effects; a hidden detail reaches DMs only
select tests.act_as('player');
select throws_ok($$ select apply_effect(tests.u('char:brannoc'), 'Self-blessing', '', 'str', 'add', 10, '{"kind":"permanent"}') $$, '42501', 'Only the DM can do that', 'T54: a player cannot apply an effect');
reset role;
select tests.act_as('dm');
select lives_ok($$ select apply_effect(tests.u('char:brannoc'), 'Potion of Hill Giant Strength', 'Potion', 'str', 'set_at_least', 21, '{"kind":"for","seconds":3600}', false, 'Brewed by a hag: it curses on the third sip') $$, 'T54: the DM applies the potion for an hour, with a hidden detail');
select is((select duration from effects where character_id = tests.u('char:brannoc') and name = 'Potion of Hill Giant Strength' and source = 'Potion' order by created_at desc limit 1), '{"kind": "until", "atSeconds": 7800}'::jsonb, 'T54: "for an hour" ends an hour after the clock''s 4200');
select lives_ok($$ select apply_effect(tests.u('char:brannoc'), 'Shield of Faith', 'Spell', 'ac', 'add', 2, '{"kind":"for","seconds":600}', true) $$, 'T54: an effect without a hidden detail');
select is((select count(*)::int from effect_secrets s join effects e on e.id = s.effect_id where e.name = 'Shield of Faith'), 0, 'T54: makes no secret');
select throws_ok($$ select apply_effect(tests.u('char:brannoc'), 'Blink', '', 'ac', 'add', 1, '{"kind":"for","seconds":0}') $$, '22023', 'An effect lasts between 1 second and 365 days', 'T54: a timed effect lasts at least a second');
reset role;
select tests.act_as('player');
select is((select count(*)::int from effects where character_id = tests.u('char:brannoc') and name = 'Potion of Hill Giant Strength' and duration ->> 'atSeconds' = '7800'), 1, 'T54: the player reads the effect on their character');
select is((select count(*)::int from effects e where e.character_id = tests.u('char:brannoc') and to_jsonb(e)::text like '%hag%'), 0, 'T54: and nothing of its hidden detail');
select is((select count(*)::int from effect_secrets), 0, 'T54: a player reads no effect secrets');
reset role;
select tests.act_as('dm');
select is((select s.hidden_detail from effect_secrets s join effects e on e.id = s.effect_id where e.duration ->> 'atSeconds' = '7800'), 'Brewed by a hag: it curses on the third sip', 'T54: the DM reads the hidden detail');
reset role;

-- T55 to T57: the character creation wizard (P2-9, 0015_character_creation.sql) ------------------------------

-- T55: ability scores are rolled by the server, logged, and cannot be re-rolled while unused
select tests.act_as('outsider');
select throws_ok($$ select roll_ability_scores(tests.u('campaign')) $$, '42501', 'Only members of this campaign can roll here', 'T55: someone outside the campaign cannot roll ability scores there');
reset role;
select tests.act_as_anon();
select throws_ok($$ select roll_ability_scores(tests.u('campaign')) $$, '42501', null, 'T55: nor a signed-out visitor');
reset role;
select tests.act_as('joiner');
select throws_ok($$ select roll_ability_scores(tests.u('campaign')) $$, '42501', 'Only members of this campaign can roll here', 'T55: nor someone who has not joined');
reset role;
select tests.act_as('player');
select lives_ok($$ select roll_ability_scores(tests.u('campaign')) $$, 'T55: a player rolls their ability scores');
select is((select cardinality(dice) || ' d6, ' || kind from rolls where campaign_id = tests.u('campaign') and kind = 'ability_roll'), '24 d6, ability_roll', 'T55: six sets of 4d6 go in the roll log');
select ok((select 6 >= all (dice) and 1 <= all (dice) from rolls where campaign_id = tests.u('campaign') and kind = 'ability_roll'), 'T55: every die is a d6');
select throws_ok($$ select roll_ability_scores(tests.u('campaign')) $$, '22023', 'You have already rolled ability scores for a character here: use those first', 'T55: a second roll is refused while the first is unused');
select throws_ok($$ update rolls set dice = array_fill(6, array[24]) where kind = 'ability_roll' $$, '42501', null, 'T55: the roll cannot be changed');
reset role;

-- T56: a wizard draft is its owner's alone
select tests.act_as('player');
select lives_ok($$ insert into character_drafts (campaign_id, data) values (tests.u('campaign'), '{"step": "abilities", "name": "Wren"}') $$, 'T56: a player saves a draft');
select lives_ok($$ update character_drafts set data = data || '{"step": "skills"}' where campaign_id = tests.u('campaign') $$, 'T56: and saves it again');
select is((select data ->> 'step' from character_drafts where campaign_id = tests.u('campaign')), 'skills', 'T56: and reads it back');
select throws_ok($$ insert into character_drafts (user_id, campaign_id, data) values (tests.u('user:roller'), tests.u('campaign'), '{}') $$, '42501', null, 'T56: a player cannot save a draft as someone else');
reset role;
select tests.act_as('roller');
select is((select count(*)::int from character_drafts), 0, 'T56: another player reads no one else''s draft');
reset role;
select tests.act_as('dm');
select is((select count(*)::int from character_drafts), 0, 'T56: nor does the DM');
reset role;
select tests.act_as('outsider');
select throws_ok($$ insert into character_drafts (campaign_id, data) values (tests.u('campaign'), '{}') $$, '42501', null, 'T56: someone outside the campaign cannot save a draft for it');
reset role;

-- T57: characters are created only by the create-character function (service role), in one step
select tests.act_as('player');
select throws_ok($$ select create_character_from_wizard(tests.u('user:player'), tests.u('campaign'), 'Shortcut', '{}', '[]', 1000) $$, '42501', null, 'T57: a player cannot call the creation function directly');
reset role;
select tests.act_as_service();
select throws_ok($$ select create_character_from_wizard(tests.u('user:outsider'), tests.u('campaign'), 'Gatecrasher', '{}', '[]', 0) $$, '42501', 'Only members of this campaign can create a character here', 'T57: the actor must be a member');
select throws_ok($$ select create_character_from_wizard(tests.u('user:roller'), tests.u('campaign'), 'Borrowed', '{}', '[]', 0, (select id from rolls where kind = 'ability_roll' and campaign_id = tests.u('campaign'))) $$, '22023', 'Those ability scores do not come from your unused ability roll', 'T57: nobody can use another player''s ability roll');
select lives_ok($$ select create_character_from_wizard(tests.u('user:player'), tests.u('campaign'), 'Wren the Second', '{"className":"Fighter","name":"ignored","xp":99999}',
    '[{"name":"Chain Mail","kind":"armor","definition":{"armor":{"category":"heavy","baseAc":16,"strength":13,"stealthDisadvantage":true}},"weight":55,"quantity":1,"value_cp":7500,"srd_ref":"chain-mail","equipped":true},
      {"name":"Javelin","kind":"weapon","definition":{},"weight":2,"quantity":8,"value_cp":50,"srd_ref":"javelin","equipped":true}]',
    18, (select id from rolls where kind = 'ability_roll' and campaign_id = tests.u('campaign'))) $$, 'T57: the service role creates a character from the player''s roll');
reset role;
select is((select xp || ' ' || level_applied || ' ' || (sheet ? 'xp')::text from characters where name = 'Wren the Second'), '0 1 false', 'T57: the new character starts at 0 XP and level 1, whatever the sheet said');
select is((select e.type::text || ' ' || e.name from characters c join entities e on e.id = c.entity_id where c.name = 'Wren the Second'), 'player Wren the Second', 'T57: with its player entity');
select is((select string_agg(e.name || ' x' || i.quantity || case when i.equipped then ' worn' else '' end, ', ' order by e.name) from items i join entities e on e.id = i.entity_id join characters c on c.id = i.owner_id where c.name = 'Wren the Second'), 'Chain Mail (2) x1 worn, Javelin x8 worn', 'T57: its starting items');
select is((select gp from wallets w join characters c on c.id = w.owner_id where c.name = 'Wren the Second'), 18, 'T57: its starting gold, in the ledger');
select is((select count(*)::int from party_members pm join characters c on c.id = pm.character_id where c.name = 'Wren the Second'), 1, 'T57: and its place in the Party');
select is((select count(*)::int from character_drafts where user_id = tests.u('user:player') and campaign_id = tests.u('campaign')), 0, 'T57: the draft is cleared');
select tests.act_as_service();
select throws_ok($$ select create_character_from_wizard(tests.u('user:player'), tests.u('campaign'), 'Wren the Third', '{}', '[]', 0, (select id from rolls where kind = 'ability_roll' and campaign_id = tests.u('campaign'))) $$, '22023', 'Those ability scores do not come from your unused ability roll', 'T57: a roll makes only one character');
reset role;
select tests.act_as('player');
select lives_ok($$ select roll_ability_scores(tests.u('campaign')) $$, 'T57: once used, the player can roll for their next character');
reset role;

-- T58 to T60: the level-up flow (P2-10, 0016_level_up.sql) -------------------------------------------------------
-- fixture: Ivo (player), a level 1 Fighter at 900 XP: two levels pending
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
insert into characters (id, campaign_id, owner_id, name, sheet, xp, level_applied) values
  (tests.u('char:ivo'), tests.u('campaign'), tests.u('user:player'), 'Ivo', '{"className":"Fighter","hitDice":{"die":"d10","total":1,"spent":0},"hp":{"max":12,"current":12,"temp":0}}', 900, 1);

-- T58: the Hit Point Die is rolled by the server, for the owner's pending level, once
select tests.act_as('roller');
select throws_ok($$ select roll_hit_die(tests.u('char:ivo')) $$, '42501', 'You can only roll for your own character', 'T58: another player cannot roll for Ivo');
reset role;
select tests.act_as('player');
select lives_ok($$ select roll_hit_die(tests.u('char:ivo')) $$, 'T58: Ivo''s player rolls his Hit Point Die');
select is((select kind || ' for level ' || target from rolls where character_id = tests.u('char:ivo')), 'hit_die for level 2', 'T58: the roll is logged for level 2');
select ok((select dice[1] between 1 and 10 from rolls where character_id = tests.u('char:ivo')), 'T58: a d10 shows 1 to 10');
select throws_ok($$ select roll_hit_die(tests.u('char:ivo')) $$, '22023', 'You have already rolled for this level: use that roll', 'T58: no second roll for the same level');
select throws_ok($$ select roll_hit_die(tests.u('char:wren')) $$, '22023', 'No level-up is waiting: the character needs more XP', 'T58: no roll without a pending level');
reset role;

-- T59: levels are applied only by the apply-level-up function (service role), for the owner, one at a time
select tests.act_as('player');
select throws_ok($$ select apply_level_up_from_function(tests.u('user:player'), tests.u('char:ivo'), 1, '{}', '{}', 6) $$, '42501', null, 'T59: a player cannot call the apply function directly');
select throws_ok($$ update characters set level_applied = 2 where id = tests.u('char:ivo') $$, 'P0001', 'Only the DM can change the applied level', 'T59: nor set the level themself');
reset role;
select tests.act_as_service();
select throws_ok($$ select apply_level_up_from_function(tests.u('user:roller'), tests.u('char:ivo'), 1, '{}', '{}', 6) $$, '42501', 'You can only level up your own character', 'T59: a second account cannot apply someone else''s level-up');
select throws_ok($$ select apply_level_up_from_function(tests.u('user:player'), tests.u('char:ivo'), 2, '{}', '{}', 6) $$, '22023', 'The character is no longer at level 2: reload and try again', 'T59: choices for the wrong level are refused');
select throws_ok($$ select apply_level_up_from_function(tests.u('user:player'), tests.u('char:ivo'), 1, '{}', '{}', 6, tests.u('roll:fake')) $$, '22023', 'That hit point roll is not this level''s unused roll', 'T59: only the level''s own roll counts');
select lives_ok($$ select apply_level_up_from_function(tests.u('user:player'), tests.u('char:ivo'), 1, '{"className":"Fighter","hp":{"max":19,"current":19,"temp":0},"levelApplied":2}', '{"toLevel":2}', 7, (select id from rolls where character_id = tests.u('char:ivo'))) $$, 'T59: Ivo''s player applies level 2 with the roll');
select lives_ok($$ select apply_level_up_from_function(tests.u('user:player'), tests.u('char:ivo'), 2, '{"className":"Fighter","hp":{"max":25,"current":25,"temp":0},"levelApplied":3}', '{"toLevel":3}', 6) $$, 'T59: then level 3 with the average');
select throws_ok($$ select apply_level_up_from_function(tests.u('user:player'), tests.u('char:ivo'), 3, '{}', '{}', 6) $$, '22023', 'No level-up is waiting: the character needs more XP', 'T59: no level without the XP');
reset role;
select is((select level_applied || ' ' || (sheet -> 'hp' ->> 'max') || ' ' || (sheet ? 'levelApplied')::text from characters where id = tests.u('char:ivo')), '3 25 false', 'T59: Ivo is level 3 with the new sheet (the level lives in its column)');

-- T60: the audit rows exist, are read by the owner and the DM, and cannot be changed
select tests.act_as('player');
select is((select string_agg(from_level || '->' || to_level || ' +' || hp_gain, ', ' order by to_level) from level_up_events where character_id = tests.u('char:ivo')), '1->2 +7, 2->3 +6', 'T60: the owner reads the level-up log');
select throws_ok($$ update level_up_events set hp_gain = 99 where character_id = tests.u('char:ivo') $$, '42501', null, 'T60: and cannot change it');
reset role;
select tests.act_as('roller');
select is((select count(*)::int from level_up_events), 0, 'T60: another player reads none of it');
reset role;
select tests.act_as('dm');
select is((select count(*)::int from level_up_events where character_id = tests.u('char:ivo')), 2, 'T60: the DM reads it');
reset role;
select tests.act_as_service();
select throws_ok($$ update level_up_events set hp_gain = 99 $$, 'P0001', 'The level-up log is append-only: entries cannot be changed or deleted', 'T60: nor can the service role change it');
reset role;
select throws_ok($$ delete from level_up_events $$, 'P0001', 'The level-up log is append-only: entries cannot be changed or deleted', 'T60: nor the database owner delete it');

-- T61 to T65: spells, the long rest and details (P2-11, 0017_spells_details_rest.sql) ----------------------------
-- fixture: a test class and spells (CI starts with no SRD rows), and Lyra (player), a level 3 "Test Wizard" with
-- 4 level 1 slots and 2 level 2 slots, one spell lasting until a long rest, 3 spent Hit Point Dice and Exhaustion 2
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
insert into srd_classes (id, name, source, data) values ('test-wizard', 'Test Wizard', 'srd-5.2',
  '{"id":"test-wizard","name":"Test Wizard","spellcasting":{"ability":"int","preparation":"spellbook"},"levels":[{"level":3,"columns":{"preparedSpells":4,"slots1":4,"slots2":2,"slots3":"—"}}]}');
insert into srd_spells (id, name, source, level, data) values
  ('test-bolt', 'Test Bolt', 'srd-5.2', 0, '{"id":"test-bolt","name":"Test Bolt","level":0,"classes":["Test Wizard"],"concentration":false,"ritual":false}'),
  ('test-missile', 'Test Missile', 'srd-5.2', 1, '{"id":"test-missile","name":"Test Missile","level":1,"classes":["Test Wizard"],"concentration":false,"ritual":false}'),
  ('test-bless', 'Test Bless', 'srd-5.2', 1, '{"id":"test-bless","name":"Test Bless","level":1,"classes":["Test Wizard"],"concentration":true,"ritual":false}'),
  ('test-alarm', 'Test Alarm', 'srd-5.2', 1, '{"id":"test-alarm","name":"Test Alarm","level":1,"classes":["Test Wizard"],"concentration":false,"ritual":true}'),
  ('test-blur', 'Test Blur', 'srd-5.2', 2, '{"id":"test-blur","name":"Test Blur","level":2,"classes":["Test Wizard"],"concentration":true,"ritual":false}'),
  ('test-ball', 'Test Ball', 'srd-5.2', 3, '{"id":"test-ball","name":"Test Ball","level":3,"classes":["Test Wizard"],"concentration":false,"ritual":false}');
insert into characters (id, campaign_id, owner_id, name, xp, level_applied, exhaustion, sheet) values
  (tests.u('char:lyra'), tests.u('campaign'), tests.u('user:player'), 'Lyra', 900, 3, 2,
   '{"className":"Test Wizard","hp":{"max":20,"current":5,"temp":0},"hitDice":{"die":"d6","total":3,"spent":3},"details":{"personalityTraits":"","ideals":"","bonds":"","flaws":"","appearance":"Ink-stained","backstory":"Apprentice"},"alignment":"Neutral",
     "spells":{"cantrips":["Test Bolt"],"prepared":["Test Missile","Test Bless","Test Blur"],"spellbook":["Test Missile","Test Bless","Test Alarm","Test Blur"]}}');
insert into effects (character_id, name, stat, mode, value, duration) values
  (tests.u('char:lyra'), 'Until a long rest', 'ac', 'add', 1, '{"kind":"rest","rest":"long"}'),
  (tests.u('char:lyra'), 'Mage Armor', 'ac', 'set', 13, '{"kind":"until","atSeconds":999999}');
create function tests.lyra_slots() returns text language sql stable security definer set search_path = public as $$
  select array_to_string(slots_used[1:2], '/') from character_spell_state where character_id = tests.u('char:lyra')
$$;
grant execute on function tests.lyra_slots() to authenticated, service_role;

-- T61: a player cannot spend another player's slots, or change slots directly
select tests.act_as('roller');
select throws_ok($$ select cast_spell(tests.u('char:lyra'), 'Test Missile', 1) $$, '42501', 'You can only do that for your own character', 'T61: another player cannot cast Lyra''s spells');
select throws_ok($$ select set_prepared_spells(tests.u('char:lyra'), '{}') $$, '42501', 'You can only do that for your own character', 'T61: nor change what she has prepared');
reset role;
select tests.act_as('player');
select lives_ok($$ select cast_spell(tests.u('char:lyra'), 'Test Bolt') $$, 'T61: Lyra''s player casts a cantrip');
select is(tests.lyra_slots(), '0/0', 'T61: a cantrip spends no slot');
select throws_ok($$ insert into character_spell_state (character_id, campaign_id) values (tests.u('char:wren'), tests.u('campaign')) $$, '42501', null, 'T61: a player cannot write spell state');
select throws_ok($$ update character_spell_state set slots_used = array_fill(0, array[9]) where character_id = tests.u('char:lyra') $$, '42501', null, 'T61: nor reset spent slots directly');
reset role;

-- T62: casting spends slots and refuses one that is not there; rituals spend none; concentration replaces concentration
select tests.act_as('player');
select lives_ok($$ select cast_spell(tests.u('char:lyra'), 'Test Missile', 1); select cast_spell(tests.u('char:lyra'), 'Test Missile', 1) $$, 'T62: two level 1 casts');
select lives_ok($$ select cast_spell(tests.u('char:lyra'), 'Test Blur', 2) $$, 'T62: one level 2 cast');
select is(tests.lyra_slots(), '2/1', 'T62: the slots spent match: 2 of level 1, 1 of level 2');
select lives_ok($$ select cast_spell(tests.u('char:lyra'), 'Test Missile', 2) $$, 'T62: a level 1 spell cast with a level 2 slot');
select throws_ok($$ select cast_spell(tests.u('char:lyra'), 'Test Missile', 2) $$, '22023', 'No level 2 spell slot left', 'T62: casting without an available slot is refused');
select throws_ok($$ select cast_spell(tests.u('char:lyra'), 'Test Blur', 1) $$, '22023', 'Cast Test Blur with a slot of level 2 or higher', 'T62: a spell needs a slot of its level or higher');
select throws_ok($$ select cast_spell(tests.u('char:lyra'), 'Test Ball', 3) $$, '22023', 'Test Ball is not prepared', 'T62: only prepared spells are cast');
select lives_ok($$ select cast_spell(tests.u('char:lyra'), 'Test Alarm', null, true) $$, 'T62: a ritual from the spellbook, though not prepared');
select is(tests.lyra_slots(), '2/2', 'T62: ritual casting spends nothing');
select throws_ok($$ select cast_spell(tests.u('char:lyra'), 'Test Missile', null, true) $$, '22023', 'Test Missile is not a ritual', 'T62: only ritual spells are cast as rituals');
select is((select concentration ->> 'spell' from character_spell_state where character_id = tests.u('char:lyra')), 'Test Blur', 'T62: Lyra concentrates on Test Blur');
select lives_ok($$ select cast_spell(tests.u('char:lyra'), 'Test Bless', 1) $$, 'T62: then casts Test Bless, another concentration spell');
select is((select concentration ->> 'spell' from character_spell_state where character_id = tests.u('char:lyra')), 'Test Bless', 'T62: the second concentration spell ends the first');
select is((select ended_concentration from spell_casts where character_id = tests.u('char:lyra') and spell = 'Test Bless'), 'Test Blur', 'T62: the cast log records which concentration ended');
select lives_ok($$ select break_concentration(tests.u('char:lyra')) $$, 'T62: she breaks concentration');
select is((select concentration from character_spell_state where character_id = tests.u('char:lyra')), null, 'T62: and concentrates on nothing');
select throws_ok($$ update spell_casts set spell = 'Wish' $$, '42501', null, 'T62: a player cannot change the cast log');
reset role;
select throws_ok($$ delete from spell_casts $$, 'P0001', 'This log is append-only: entries cannot be changed or deleted', 'T62: nor can the database owner');

-- T63: prepared spells keep the class's rules, and change only after a rest (the campaign default)
select tests.act_as('player');
select throws_ok($$ select set_prepared_spells(tests.u('char:lyra'), '{"Test Missile","Test Alarm"}') $$, '22023', 'Prepared spells change after a long rest, before you cast with a slot', 'T63: after spending a slot, the list waits for a rest');
reset role;
select tests.act_as('dm');
select lives_ok($$ select set_prepared_spells(tests.u('char:lyra'), '{"Test Missile","Test Alarm"}') $$, 'T63: the DM can change it at any time');
select is((select sheet -> 'spells' -> 'prepared' from characters where id = tests.u('char:lyra')), '["Test Missile", "Test Alarm"]'::jsonb, 'T63: the sheet holds the new list, with the rest of the spells as they were');
select is((select sheet -> 'spells' -> 'cantrips' from characters where id = tests.u('char:lyra')), '["Test Bolt"]'::jsonb, 'T63: cantrips untouched');
select throws_ok($$ select set_prepared_spells(tests.u('char:lyra'), '{"Test Missile","Test Bless","Test Alarm","Test Blur","Test Missile"}') $$, '22023', 'Prepare each spell only once', 'T63: each spell once');
select throws_ok($$ select set_prepared_spells(tests.u('char:lyra'), '{"Test Ball"}') $$, '22023', 'Test Ball is not a Test Wizard spell of a level you have slots for', 'T63: only spell levels with slots');
reset role;

-- T64: the simple long rest is the DM's, and restores what SRD 5.2.1 says
select tests.act_as('player');
select throws_ok($$ select simple_long_rest(tests.u('char:lyra')) $$, '42501', 'Only the DM can do that', 'T64: a player cannot give themself a long rest');
select throws_ok($$ select simple_long_rest_party(tests.u('campaign')) $$, '42501', 'Only the DM can do that', 'T64: nor the whole party one');
reset role;
select tests.act_as('dm');
select lives_ok($$ select simple_long_rest(tests.u('char:lyra')) $$, 'T64: the DM gives Lyra a simple long rest');
reset role;
select is(tests.lyra_slots(), '0/0', 'T64: every spell slot comes back');
select is((select (sheet -> 'hp' ->> 'current') || ' hp, ' || (sheet -> 'hitDice' ->> 'spent') || ' dice spent, exhaustion ' || exhaustion from characters where id = tests.u('char:lyra')), '20 hp, 0 dice spent, exhaustion 1', 'T64: all hit points and all spent Hit Point Dice back; Exhaustion down by 1');
select is((select string_agg(name, ', ') from effects where character_id = tests.u('char:lyra')), 'Mage Armor', 'T64: effects lasting until a rest end; timed ones stay');
select is((select prepare_open::text || ' ' || coalesce(concentration::text, 'none') from character_spell_state where character_id = tests.u('char:lyra')), 'true none', 'T64: concentration ends and prepared spells may change again');
select is((select details ->> 'hitDiceSpentBefore' from rest_events where character_id = tests.u('char:lyra')), '3', 'T64: the rest is logged with what it restored');
select tests.act_as('player');
select lives_ok($$ select set_prepared_spells(tests.u('char:lyra'), '{"Test Missile","Test Bless"}') $$, 'T64: after the rest, the player prepares again');
reset role;
select tests.act_as('dm');
select is((select simple_long_rest_party(tests.u('campaign'))), (select count(*)::int from party_members where party_id = official_party(tests.u('campaign'))), 'T64: the party long rest rests every member');
reset role;
select throws_ok($$ update rest_events set kind = 'long' $$, 'P0001', 'This log is append-only: entries cannot be changed or deleted', 'T64: the rest log cannot be changed');

-- T65: the Details tab is the owner's (and the DM's) to write, within its limits
select is((select data ->> 'appearance' || ' / ' || (data ->> 'alignment') from character_details where character_id = tests.u('char:lyra')), 'Ink-stained / Neutral', 'T65: details start from what the wizard put in the sheet');
select tests.act_as('player');
select lives_ok($$ update character_details set data = data || '{"age":"23","eyes":"grey","symbol":"moon","allies":"The Lantern Guild"}' where character_id = tests.u('char:lyra') $$, 'T65: the owner edits the details');
select is((select data ->> 'symbol' from character_details where character_id = tests.u('char:lyra')), 'moon', 'T65: and reads them back');
select throws_ok($$ update character_details set data = data || jsonb_build_object('age', repeat('x', 41)) where character_id = tests.u('char:lyra') $$, '23514', null, 'T65: every field has its limit');
select throws_ok($$ update character_details set data = data || '{"symbol":"dragon-logo"}' where character_id = tests.u('char:lyra') $$, '23514', null, 'T65: the symbol is one of the built-in icons');
select throws_ok($$ update character_details set data = data || '{"script":"<b>"}' where character_id = tests.u('char:lyra') $$, '23514', null, 'T65: only the known fields');
reset role;
select tests.act_as('roller');
select is((select count(*)::int from character_details where character_id = tests.u('char:lyra')), 0, 'T65: another player cannot read them');
select lives_ok($$ do $do$ begin
    update character_details set data = '{}' where character_id = tests.u('char:lyra');
    if found then raise exception 'update applied'; end if;
  end $do$ $$, 'T65: nor change them');
reset role;

-- P3-1 FIXTURE: layered maps. A visible world map with a hidden region and a visible region. Beneath the hidden
-- region a region map (flagged visible), beneath its visible pin a hut map (flagged visible): only the hidden
-- region hides them. Beneath the visible region a fully visible chain.
insert into maps (id, campaign_id, name, image_path, width, height, visible_to_players) values
  (tests.u('map:world'), tests.u('campaign'), 'Sword Coast', tests.u('campaign') || '/world.png', 100, 100, true);
insert into regions (id, map_id, name, cx, cy, radius, visible_to_players) values
  (tests.u('region:wood'), tests.u('map:world'), 'Mourning Wood', 10, 10, 5, false),
  (tests.u('region:moor'),   tests.u('map:world'), 'High Moor',     50, 50, 5, true);
insert into maps (id, campaign_id, parent_region_id, name, image_path, width, height, visible_to_players) values
  (tests.u('map:wood'), tests.u('campaign'), tests.u('region:wood'), 'Mourning Wood map', tests.u('campaign') || '/wood.png', 100, 100, true),
  (tests.u('map:moor'), tests.u('campaign'), tests.u('region:moor'),   'High Moor map',     tests.u('campaign') || '/moor.png', 100, 100, true);
insert into pins (id, map_id, title, x, y, visible_to_players) values
  (tests.u('pin:hut'),   tests.u('map:wood'), 'Hermit''s hut', 5, 5, true),
  (tests.u('pin:cairn'), tests.u('map:moor'), 'Old cairn',     5, 5, true);
insert into maps (id, campaign_id, parent_pin_id, name, image_path, width, height, visible_to_players) values
  (tests.u('map:hut'),   tests.u('campaign'), tests.u('pin:hut'),   'Hermit''s hut map', tests.u('campaign') || '/hut.png',   100, 100, true),
  (tests.u('map:cairn'), tests.u('campaign'), tests.u('pin:cairn'), 'Cairn map',         tests.u('campaign') || '/cairn.png', 100, 100, true);

-- T66: a hidden region hides its detail map, the map beneath that, and both images, from players
select tests.act_as('player');
select is((select count(*)::int from maps where id in (tests.u('map:wood'), tests.u('map:hut'))), 0, 'T66: a player cannot read the map beneath a hidden region, nor the map beneath that');
select is(can_read_map_image(tests.u('campaign') || '/wood.png') or can_read_map_image(tests.u('campaign') || '/hut.png'), false, 'T66: nor their images');
select is((select count(*)::int from maps where id in (tests.u('map:moor'), tests.u('map:cairn'))), 2, 'T66: the chain beneath a visible region is readable (control)');
select is(can_read_map_image(tests.u('campaign') || '/cairn.png'), true, 'T66: and so is its deepest image (control)');
reset role;
select tests.act_as('dm');
select is((select count(*)::int from maps where id in (tests.u('map:wood'), tests.u('map:hut'))), 2, 'T66: the DM reads the hidden chain');
reset role;
update regions set visible_to_players = true where id = tests.u('region:wood');
select tests.act_as('player');
select is((select count(*)::int from maps where id = tests.u('map:hut')), 1, 'T66: revealing the region reveals the chain beneath it');
reset role;
update regions set visible_to_players = false where id = tests.u('region:wood');

-- T67: a map can never be its own ancestor, and has at most one parent
select tests.act_as('dm');
select throws_ok($$ update maps set parent_pin_id = tests.u('pin:hut') where id = tests.u('map:world') $$, '22023', 'A map cannot be placed beneath itself or one of its own detail maps', 'T67: linking a map beneath its own grandchild is rejected');
select throws_ok($$ update maps set parent_pin_id = tests.u('pin:hut'), parent_region_id = null where id = tests.u('map:wood') $$, '22023', 'A map cannot be placed beneath itself or one of its own detail maps', 'T67: so is linking a map beneath a pin on itself');
select throws_ok($$ update maps set parent_region_id = tests.u('region:moor') where id = tests.u('map:hut') $$, '23514', null, 'T67: a map cannot have a parent pin and a parent region');
select lives_ok($$ update maps set parent_pin_id = null, parent_region_id = tests.u('region:moor') where id = tests.u('map:hut') $$, 'T67: moving a map beneath another region works');
select is((select visible_to_players from maps where id = tests.u('map:hut')), false, 'T67: a map players could not see stays hidden when it is moved');
select lives_ok($$ update maps set parent_region_id = null, parent_pin_id = tests.u('pin:hut') where id = tests.u('map:hut') $$, 'T67: and back');
reset role;
update maps set visible_to_players = true where id = tests.u('map:hut');

-- T68: map_ancestors gives the chain, and never a hidden ancestor to a player
select tests.act_as('dm');
select is((select string_agg(name || ' via ' || via_kind, ' < ' order by depth) from map_ancestors(tests.u('map:hut'))), 'Mourning Wood map via pin < Sword Coast via region', 'T68: the DM gets the whole chain, nearest first, with the link that leads down');
select throws_ok($$ select * from map_ancestors(tests.u('map:hut'), true) $$, '42501', 'We could not find that map', 'T68: a DM previewing as a player gets what a player gets');
reset role;
select tests.act_as('player');
select throws_ok($$ select * from map_ancestors(tests.u('map:hut')) $$, '42501', 'We could not find that map', 'T68: a player gets nothing for a map beneath a hidden region');
select is((select string_agg(name, ' < ' order by depth) from map_ancestors(tests.u('map:cairn'))), 'High Moor map < Sword Coast', 'T68: and the chain of a map they can see');
reset role;
select tests.act_as('outsider');
select throws_ok($$ select * from map_ancestors(tests.u('map:cairn')) $$, '42501', 'We could not find that map', 'T68: a stranger gets nothing');
reset role;

-- T69: deleting a parent pin or region leaves the detail map as a top-level map, hidden if its parent was
select tests.act_as('dm');
select lives_ok($$ delete from regions where id = tests.u('region:wood') $$, 'T69: the DM deletes the hidden region');
select is((select coalesce(parent_region_id::text, 'top level') || ', visible ' || visible_to_players from maps where id = tests.u('map:wood')), 'top level, visible false', 'T69: its map is kept as a hidden top-level map');
select lives_ok($$ delete from pins where id = tests.u('pin:cairn') $$, 'T69: the DM deletes the visible pin');
select is((select coalesce(parent_pin_id::text, 'top level') || ', visible ' || visible_to_players from maps where id = tests.u('map:cairn')), 'top level, visible true', 'T69: its map is kept as a top-level map, as visible as before');
reset role;

-- P3-2 FIXTURE: the Mourning Wood region on the visible map, with a thornwolf pack (35%, night only), Orsa the
-- hedge witch (folk, noticed), a hidden mossy shrine (DC 14), an always-there bandit pair, a spawn pin and DM notes.
-- The clock is put at noon (12:00 on day 1) through the clock_move flag, as advance_clock would.
insert into regions (id, map_id, name, cx, cy, radius, visible_to_players) values
  (tests.u('region:content'), tests.u('map:visible'), 'Mourning Wood', 40, 40, 10, true);
insert into entities (id, campaign_id, type, name) values
  (tests.u('ent:orsa'), tests.u('campaign'), 'npc', 'Orsa'),
  (tests.u('ent:lore'), tests.u('campaign'), 'lore', 'Old legend');
insert into region_content (id, region_id, kind, name, monster_ref, state, spawn_rule) values
  (tests.u('rc:wolves'), tests.u('region:content'), 'creature', 'Thornwolf pack', 'srd:wolf', 'hidden',
   '{"mode":"chance","chance":35,"timeOfDay":"night","count":{"min":1,"max":3}}'),
  (tests.u('rc:bandits'), tests.u('region:content'), 'creature', 'Bandit pair', null, 'noticed',
   '{"mode":"always","chance":100,"timeOfDay":"any","count":{"min":2,"max":2}}');
insert into region_content (id, region_id, kind, name, entity_id, state) values
  (tests.u('rc:orsa'), tests.u('region:content'), 'folk', 'Orsa the hedge witch', tests.u('ent:orsa'), 'noticed');
insert into region_content (id, region_id, kind, name, state, hint_text, discovery_dc) values
  (tests.u('rc:shrine'), tests.u('region:content'), 'find', 'Mossy shrine', 'hidden', 'Something glints', 14);
insert into region_content_secrets (content_id, dm_notes) values (tests.u('rc:shrine'), 'The shrine holds a cursed idol');
insert into spawn_pins (id, map_id, x, y, kind, label, content_id) values
  (tests.u('spawn:wolves'), tests.u('map:visible'), 45, 45, 'creature', 'Wolf den', tests.u('rc:wolves'));
select set_config('app.clock_move', 'on', true);
update campaigns set game_seconds = 12 * 3600 where id = tests.u('campaign');
select set_config('app.clock_move', '', true);

-- T70: region content, its secrets, spawn pins and the encounter log are the DM's alone
select tests.act_as('player');
select is((select count(*)::int from region_content), 0, 'T70: a player reads no region content');
select is((select count(*)::int from region_content_secrets), 0, 'T70: nor its DM notes');
select is((select count(*)::int from spawn_pins), 0, 'T70: nor spawn pins');
select is((select count(*)::int from encounter_rolls), 0, 'T70: nor the encounter log');
select throws_ok($$ insert into region_content (region_id, kind, name) values (tests.u('region:content'), 'find', 'Fake') $$, '42501', null, 'T70: a player cannot add region content');
select throws_ok($$ insert into spawn_pins (map_id, x, y) values (tests.u('map:visible'), 1, 1) $$, '42501', null, 'T70: nor spawn pins');
select throws_ok($$ select roll_random_encounter(tests.u('region:content')) $$, '42501', 'Only the DM can do that', 'T70: a player cannot roll a random encounter');
select throws_ok($$ select set_daylight_hours(tests.u('campaign'), 5, 20) $$, '42501', 'Only the DM can do that', 'T70: nor set the daylight hours');
reset role;
select tests.act_as('outsider');
select is((select count(*)::int from region_content) + (select count(*)::int from spawn_pins), 0, 'T70: a stranger reads nothing');
select throws_ok($$ select roll_random_encounter(tests.u('region:content')) $$, '42501', 'Only the DM can do that', 'T70: nor rolls');
reset role;
select tests.act_as('dm');
select is((select count(*)::int from region_content where region_id = tests.u('region:content')), 4, 'T70: the DM reads the region content');
select is((select dm_notes from region_content_secrets where content_id = tests.u('rc:shrine')), 'The shrine holds a cursed idol', 'T70: and its DM notes');
select is((select label from spawn_pins where id = tests.u('spawn:wolves')), 'Wolf den', 'T70: and the spawn pins');
select lives_ok($$ update region_content set state = 'hinted' where id = tests.u('rc:shrine') $$, 'T70: and changes them');
reset role;

-- T71: the spawn rules, over many secure rolls (the 35% window is 3.1 standard deviations wide)
select ok((select count(*) filter (where evaluate_spawn('{"mode":"chance","chance":35,"timeOfDay":"any","count":{"min":1,"max":1}}', true) > 0) from generate_series(1, 10000)) between 3350 and 3650, 'T71: a 35% chance triggers between 33.5% and 36.5% of 10,000 times');
select is((select (count(*) filter (where evaluate_spawn('{"mode":"always","chance":0,"timeOfDay":"any","count":{"min":1,"max":1}}', false) > 0))::int from generate_series(1, 500)), 500, 'T71: always always triggers');
select is((select (count(*) filter (where evaluate_spawn('{"mode":"always","chance":100,"timeOfDay":"night","count":{"min":1,"max":3}}', is_daytime(12, 6, 18)) > 0))::int from generate_series(1, 500)), 0, 'T71: a night entry never triggers at noon');
select is((select (count(*) filter (where evaluate_spawn('{"mode":"time","chance":0,"timeOfDay":"night","count":{"min":1,"max":1}}', is_daytime(23, 6, 18)) > 0))::int from generate_series(1, 200)), 200, 'T71: a time entry always triggers at its time of day');
select is((select array[min(n), max(n)] from (select evaluate_spawn('{"mode":"always","chance":100,"timeOfDay":"any","count":{"min":2,"max":5}}', true) n from generate_series(1, 2000)) s), array[2, 5], 'T71: the count stays within min and max, and reaches both');
select is(array[is_daytime(5, 6, 18), is_daytime(6, 6, 18), is_daytime(17, 6, 18), is_daytime(18, 6, 18), is_daytime(23, 20, 4), is_daytime(12, 20, 4)], array[false, true, true, false, true, false], 'T71: daylight runs from the start hour up to the end hour, and may wrap past midnight');

-- T72: the random encounter roll at noon, and its log
select tests.act_as('dm');
select is((select string_agg((r ->> 'name') || ' x' || (r ->> 'count'), ', ') from jsonb_array_elements((select roll_random_encounter(tests.u('region:content')) -> 'results')) r), 'Bandit pair x2', 'T72: at noon only the always-there bandits come; the night-only thornwolves never do');
select is((select (hour, is_day, region_name)::text from encounter_rolls where region_id = tests.u('region:content')), '(12,t,"Mourning Wood")', 'T72: the roll is logged with the hour and the region');
select lives_ok($$ select set_daylight_hours(tests.u('campaign'), 13, 20) $$, 'T72: the DM moves daylight to 13:00');
select is((select (roll_random_encounter(tests.u('region:content')) ->> 'isDay')), 'false', 'T72: and noon is now night');
select throws_ok($$ select set_daylight_hours(tests.u('campaign'), 6, 24) $$, '22023', 'Daylight hours are whole hours from 0 to 23', 'T72: hours run from 0 to 23');
select lives_ok($$ do $do$ begin
    update encounter_rolls set hour = 0;
    if found then raise exception 'update applied'; end if;
  end $do$ $$, 'T72: the DM cannot change the log through the API');
reset role;
select throws_ok($$ delete from encounter_rolls $$, 'P0001', 'This log is append-only: entries cannot be changed or deleted', 'T72: nor can the database owner');

-- T73: entries keep their shape and their links stay in the campaign
select tests.act_as('dm');
select throws_ok($$ update region_content set spawn_rule = '{"mode":"chance","chance":135,"timeOfDay":"any","count":{"min":1,"max":1}}' where id = tests.u('rc:wolves') $$, '23514', null, 'T73: a chance above 100 is refused');
select throws_ok($$ update region_content set spawn_rule = '{"mode":"always","chance":0,"timeOfDay":"any","count":{"min":3,"max":1}}' where id = tests.u('rc:wolves') $$, '23514', null, 'T73: a count with min above max is refused');
select throws_ok($$ update region_content set details = '{"stock":[{"itemRef":"rope","priceCp":-1}]}' where id = tests.u('rc:orsa') $$, '23514', null, 'T73: a shop price cannot be negative');
select throws_ok($$ update region_content set entity_id = tests.u('ent:lore') where id = tests.u('rc:orsa') $$, '22023', 'The linked entry must be an NPC or item of this campaign', 'T73: only an NPC or item can be linked');
select throws_ok($$ update region_content set entity_id = tests.u('ent:foreign') where id = tests.u('rc:orsa') $$, '22023', 'The linked entry must be an NPC or item of this campaign', 'T73: and only from this campaign');
reset role;

-- P3-3 FIXTURE: the Thornwood region with Orsa (folk, noticed), a hinted mossy shrine (DC 14, "Something glints"),
-- hidden old tracks (DC 12) and a hidden vault with a recognisable name (DC 30, DM notes). Group A (Brannoc and
-- Ivo, the player's) and group B (Kael, the roller's) are made by the DM.
insert into regions (id, map_id, name, cx, cy, radius, visible_to_players) values
  (tests.u('region:here'), tests.u('map:visible'), 'Thornwood', 70, 70, 10, true);
insert into region_content (id, region_id, kind, name, state, hint_text, discovery_dc, details, sort_order) values
  (tests.u('rc:h-orsa'),   tests.u('region:here'), 'folk', 'Orsa the hedge witch', 'noticed', null, null, '{"description":"She hums"}', 1),
  (tests.u('rc:h-shrine'), tests.u('region:here'), 'find', 'Mossy shrine', 'hinted', 'Something glints', 14, '{}', 2),
  (tests.u('rc:h-tracks'), tests.u('region:here'), 'find', 'Old tracks', 'hidden', null, 12, '{}', 3),
  (tests.u('rc:h-vault'),  tests.u('region:here'), 'find', 'SECRET-ZEPHYR-VAULT', 'hidden', 'never shown while hidden', 30, '{}', 4);
insert into region_content_secrets (content_id, dm_notes) values (tests.u('rc:h-vault'), 'DM-ONLY-VAULT-NOTE');
select tests.act_as('dm');
select create_group(tests.u('campaign'), 'Group A') as ga \gset
select create_group(tests.u('campaign'), 'Group B') as gb \gset
select assign_character(tests.u('char:brannoc'), :'ga');
select assign_character(tests.u('char:ivo'), :'ga');
select assign_character(tests.u('char:kael'), :'gb');
reset role;
create temporary table here_groups (label text primary key, id uuid);
insert into here_groups values ('a', :'ga'), ('b', :'gb');
grant select on here_groups to authenticated, service_role;

-- T74: groups are private to their members; discoveries and region content stay with the DM
select tests.act_as('player');
select is((select count(*)::int from party_groups where id = (select id from here_groups where label = 'a')), 1, 'T74: a player reads their own group');
select is((select count(*)::int from party_groups where id = (select id from here_groups where label = 'b')), 0, 'T74: but not another group');
select is((select count(*)::int from party_group_members where group_id = (select id from here_groups where label = 'b')), 0, 'T74: nor its members');
select throws_ok($$ select create_group(tests.u('campaign'), 'Mine') $$, '42501', 'Only the DM can do that', 'T74: a player cannot create a group');
select throws_ok($$ select assign_character(tests.u('char:brannoc'), (select id from here_groups where label = 'b')) $$, '42501', 'Only the DM can do that', 'T74: nor move a character between groups');
select throws_ok($$ select move_group(tests.u('user:player'), (select id from here_groups where label = 'a'), tests.u('map:visible'), tests.u('region:here'), '{}') $$, '42501', null, 'T74: nor call move_group');
select throws_ok($$ select search_region(tests.u('user:player'), tests.u('char:brannoc'), 0, null, 'normal', '{}') $$, '42501', null, 'T74: nor call search_region directly');
reset role;
select tests.act_as('roller');
select is((select count(*)::int from party_groups where id = (select id from here_groups where label = 'a')), 0, 'T74: the other player cannot read group A');
reset role;
select tests.act_as('dm');
select lives_ok($$ select assign_character(tests.u('char:kael'), (select id from here_groups where label = 'a')) $$, 'T74: the DM moves Kael to group A');
select is((select string_agg(pg.name, ',') from party_group_members pm join party_groups pg on pg.id = pm.group_id where pm.character_id = tests.u('char:kael')), 'Group A', 'T74: a character is in one group at a time');
select lives_ok($$ select assign_character(tests.u('char:kael'), (select id from here_groups where label = 'b')) $$, 'T74: and back to group B');
reset role;

-- T75: entering a region reveals noticed entries, and passives reveal what they beat (Perception +3: passive 13)
select tests.act_as_service();
select is((select move_group(tests.u('user:dm'), (select id from here_groups where label = 'a'), tests.u('map:visible'), tests.u('region:here'), '{"perception":13}')), '["Orsa the hedge witch", "Old tracks"]'::jsonb, 'T75: passive 13 reveals the DC 12 tracks and the noticed folk, not the DC 14 shrine or the DC 30 vault');
select throws_ok($$ select move_group(tests.u('user:player'), (select id from here_groups where label = 'b'), tests.u('map:visible'), null, '{}') $$, '42501', 'Only the DM can do that', 'T75: move_group acts only for a DM');
select is((select move_group(tests.u('user:dm'), (select id from here_groups where label = 'b'), tests.u('map:visible'), null, '{}')), '[]'::jsonb, 'T75: group B goes to the map, in no region');
reset role;
select is((select string_agg(rc.name || '=' || d.state, ', ' order by rc.sort_order) from content_discoveries d join region_content rc on rc.id = d.content_id where d.group_id = (select id from here_groups where label = 'a')), 'Orsa the hedge witch=noticed, Old tracks=noticed', 'T75: the discoveries are recorded for group A');

-- T76: get_here is masked: discovered entries' public fields, hints as kind and hint, hidden entries never
select tests.act_as('player');
select is((select jsonb_path_query_array(get_here(tests.u('char:brannoc')), '$.entries[*].name')), '["Orsa the hedge witch", "Old tracks"]'::jsonb, 'T76: the player sees what group A has discovered');
select is((select get_here(tests.u('char:brannoc')) -> 'hints'), jsonb_build_array(jsonb_build_object('id', tests.u('rc:h-shrine'), 'kind', 'find', 'hint', 'Something glints')), 'T76: and the hint "Something glints", as kind and hint only');
select is((select get_here(tests.u('char:brannoc'))::text ~ 'SECRET-ZEPHYR-VAULT|DM-ONLY-VAULT-NOTE|never shown while hidden|discovery|spawn|dm_notes|Mossy shrine'), false, 'T76: no hidden name, hidden hint, DM note, DC or spawn rule anywhere in the answer');
select is((select get_here(tests.u('char:brannoc')) -> 'entries' -> 0 -> 'actions'), '["talk"]'::jsonb, 'T76: folk can be talked to');
select throws_ok($$ select get_here(tests.u('char:kael')) $$, '42501', 'We could not find that character', 'T76: a player cannot ask for someone else''s character');
select is((select count(*)::int from region_content) + (select count(*)::int from region_content_secrets) + (select count(*)::int from content_discoveries), 0, 'T76: nor read the base tables or the secrets');
reset role;
select tests.act_as('roller');
select is((select get_here(tests.u('char:kael')) -> 'entries'), '[]'::jsonb, 'T76: group B, elsewhere, sees nothing from the region');
select is((select get_here(tests.u('char:kael')) -> 'region'), 'null'::jsonb, 'T76: and is in no region');
reset role;

-- T77: searching. One search per character per region per cooldown; only members of the campaign; only what is found
select tests.act_as_service();
select throws_ok($$ select search_region(tests.u('user:outsider'), tests.u('char:brannoc'), 0, null, 'normal', '{}') $$, '42501', 'You can only search with your own character', 'T77: a search by someone who is not in the campaign fails');
select throws_ok($$ select search_region(tests.u('user:roller'), tests.u('char:kael'), 0, null, 'normal', '{}') $$, '22023', 'Your group is not in a region the DM has placed it in', 'T77: a group outside any region cannot search');
select is((select search_region(tests.u('user:dm'), tests.u('char:ivo'), 0, null, 'normal', '{"perception":-50}') -> 'found'), '[]'::jsonb, 'T77: a hopeless roll finds nothing new');
select is((select jsonb_path_query_array(search_region(tests.u('user:dm'), tests.u('char:brannoc'), 0, null, 'normal', '{"perception":50}'), '$.found[*].name')), '["Mossy shrine", "SECRET-ZEPHYR-VAULT"]'::jsonb, 'T77: a great roll finds the shrine and the vault, and only those');
select throws_ok($$ select search_region(tests.u('user:dm'), tests.u('char:brannoc'), 0, null, 'normal', '{"perception":50}') $$, 'PT429', 'You searched here in the last 10 minutes. Give it a moment before you search again.', 'T77: a second search within the cooldown is refused');
select is((select count(*)::int from rolls where label = 'Search (Perception)' and character_id in (tests.u('char:brannoc'), tests.u('char:ivo'))), 2, 'T77: each search is a logged roll');
reset role;

-- T78: what a search finds reaches the group, and only the group
select tests.act_as('player');
select is((select jsonb_path_query_array(get_here(tests.u('char:brannoc')), '$.entries[*].name')), '["Orsa the hedge witch", "Mossy shrine", "Old tracks", "SECRET-ZEPHYR-VAULT"]'::jsonb, 'T78: group A now sees the shrine and the vault');
select is((select get_here(tests.u('char:brannoc')) -> 'hints'), '[]'::jsonb, 'T78: and the hint is gone');
select is((select get_here(tests.u('char:brannoc'))::text ~ 'DM-ONLY-VAULT-NOTE'), false, 'T78: the DM notes still never come along');
select ok((select count(*) from discovery_notices where text = 'You notice Mossy shrine') = 1, 'T78: the group gets a notice to show');
reset role;
select tests.act_as('roller');
select is((select count(*)::int from discovery_notices), 0, 'T78: the other group gets none');
select is((select get_here(tests.u('char:kael')) -> 'entries'), '[]'::jsonb, 'T78: and still sees nothing');
reset role;
select tests.act_as('dm');
select lives_ok($$ select reveal_content(tests.u('rc:h-vault'), (select id from here_groups where label = 'a'), 'found') $$, 'T78: the DM marks the vault found for group A');
select is((select state from content_discoveries where content_id = tests.u('rc:h-vault')), 'found', 'T78: and it is found');
reset role;

-- T79: SRD monsters are read-only (P3-4): anyone signed in reads them, nobody but the import writes them
insert into srd_monsters (id, name, source, challenge_value, creature_type, data) values
  ('test-wolf', 'Test Wolf', 'srd-5.2', 0.25, 'Beast', '{"id":"test-wolf","name":"Test Wolf"}');
select tests.act_as('player');
select is((select name from srd_monsters where id = 'test-wolf'), 'Test Wolf', 'T79: a player reads an SRD monster');
select throws_ok($$ insert into srd_monsters (id, name, source, challenge_value, creature_type, data) values ('x', 'X', 'srd-5.2', 1, 'Beast', '{"id":"x"}') $$, '42501', null, 'T79: a player cannot add one');
select throws_ok($$ update srd_monsters set name = 'Tamed' where id = 'test-wolf' $$, '42501', null, 'T79: nor change one');
select throws_ok($$ delete from srd_monsters where id = 'test-wolf' $$, '42501', null, 'T79: nor remove one');
reset role;
select tests.act_as('dm');
select throws_ok($$ update srd_monsters set name = 'Tamed' where id = 'test-wolf' $$, '42501', null, 'T79: nor can a DM');
reset role;
select tests.act_as_anon();
select is((select count(*)::int from srd_monsters), 0, 'T79: a signed-out visitor reads nothing');
reset role;
select throws_ok($$ insert into srd_monsters (id, name, source, challenge_value, creature_type, data) values ('bad', 'Bad', 'homebrew', 1, 'Beast', '{"id":"bad"}') $$, '23514', null, 'T79: only SRD content can be stored here');

-- T80: custom content is the DM's alone (P3-6), and an entry in use cannot be deleted
select tests.act_as('dm');
select lives_ok($$ insert into custom_content (id, campaign_id, kind, name, parent_ref, definition) values (tests.u('cc:thornwolf'), tests.u('campaign'), 'monster', 'Thornwolf', 'wolf', '{"hitPoints":22}') $$, 'T80: a DM adds a custom monster');
select lives_ok($$ insert into custom_content (id, campaign_id, kind, name, definition) values (tests.u('cc:blade'), tests.u('campaign'), 'weapon', 'Drowned Blade', '{}') $$, 'T80: and a custom weapon');
select lives_ok($$ insert into custom_content (id, campaign_id, kind, name, definition) values (tests.u('cc:spare'), tests.u('campaign'), 'item', 'Spare Trinket', '{}') $$, 'T80: and an item');
select is((select count(*)::int from custom_content where campaign_id = tests.u('campaign')), 3, 'T80: the DM reads them');
select is((select parent_ref from custom_content where id = tests.u('cc:thornwolf')), 'wolf', 'T80: a clone remembers its parent');
select lives_ok($$ update custom_content set definition = '{"hitPoints":30}' where id = tests.u('cc:thornwolf') $$, 'T80: the DM changes one');
select is((select definition ->> 'hitPoints' from custom_content where id = tests.u('cc:thornwolf')), '30', 'T80: and the change holds');
select throws_ok($$ insert into custom_content (campaign_id, kind, name) values (tests.u('campaign'), 'monster', 'Thornwolf') $$, '23505', null, 'T80: names are unique per campaign and kind');
select lives_ok($$ insert into custom_content (id, campaign_id, kind, name) values (tests.u('cc:same'), tests.u('campaign'), 'spell', 'Thornwolf') $$, 'T80: another kind may share the name');
select throws_ok($$ insert into custom_content (campaign_id, kind, name) values (tests.u('campaign'), 'feat', 'Nope') $$, '23514', null, 'T80: only the known kinds');
select throws_ok($$ delete from custom_content where id = tests.u('cc:spare') $$, '42501', null, 'T80: deleting goes through the function');
reset role;

select tests.act_as('player');
select is((select count(*)::int from custom_content), 0, 'T80: a player reads none');
select throws_ok($$ insert into custom_content (campaign_id, kind, name) values (tests.u('campaign'), 'item', 'Mine') $$, '42501', null, 'T80: nor adds one');
select is_empty($$ update custom_content set name = 'Mine' where id = tests.u('cc:thornwolf') returning id $$, 'T80: nor changes one');
select throws_ok($$ select delete_custom_content(tests.u('cc:spare')) $$, '42501', null, 'T80: nor deletes one');
reset role;

select tests.act_as_anon();
select throws_ok($$ select * from custom_content $$, '42501', null, 'T80: a signed-out visitor reads nothing');
reset role;

insert into region_content (id, region_id, kind, name, monster_ref) values
  (tests.u('rc:thornwolf'), tests.u('region:here'), 'creature', 'Thornwolf', 'custom:' || tests.u('cc:thornwolf'));
select tests.act_as('dm');
select throws_ok($$ select delete_custom_content(tests.u('cc:thornwolf')) $$, '23503', 'This entry is placed in a region. Remove it from the region first.', 'T80: not while placed in a region');
select lives_ok($$ select create_item(tests.u('campaign'), 'Drowned Blade', 'weapon', '{}', 'world', null, 1, null, 0, null, false, false, 'custom:' || tests.u('cc:blade')) $$, 'T80: an item is made from the weapon');
select throws_ok($$ select delete_custom_content(tests.u('cc:blade')) $$, '23503', 'An item was made from this entry. Remove the item first.', 'T80: not while an item came from it');
select lives_ok($$ select delete_custom_content(tests.u('cc:spare')) $$, 'T80: an unused entry can go');
select is((select count(*)::int from custom_content where id = tests.u('cc:spare')), 0, 'T80: and is gone');
reset role;
delete from region_content where id = tests.u('rc:thornwolf');
select tests.act_as('dm');
select lives_ok($$ select delete_custom_content(tests.u('cc:thornwolf')) $$, 'T80: once out of the region it can go too');
reset role;

-- T81: the calendar, world events and setting the date (P3-7)
select tests.act_as('dm');
select lives_ok($$ insert into calendars (campaign_id, definition) values (tests.u('campaign'), '{"name":"Harptos"}') $$, 'T81: a DM saves a calendar');
select lives_ok($$ insert into world_events (id, campaign_id, day, title, visible_to_players) values (tests.u('we:open'), tests.u('campaign'), 5, 'The Festival', true) $$, 'T81: a DM adds a visible event');
select lives_ok($$ insert into world_events (id, campaign_id, day, title) values (tests.u('we:secret'), tests.u('campaign'), 6, 'SECRET-COUP') $$, 'T81: and a hidden one');
select is((select count(*)::int from world_events where campaign_id = tests.u('campaign')), 2, 'T81: the DM reads both');
select throws_ok($$ insert into calendars (campaign_id, definition) values (tests.u('campaign'), '{}') $$, '23505', null, 'T81: one calendar per campaign');
select throws_ok($$ update calendars set definition = '[]' where campaign_id = tests.u('campaign') $$, '23514', null, 'T81: a calendar is an object');
select throws_ok($$ insert into world_events (campaign_id, day, title) values (tests.u('campaign'), 0, 'Too early') $$, '23514', null, 'T81: days start at 1');
select lives_ok($$ update pages set ingame_day = 40 where id = tests.u('page:visible') $$, 'T81: a DM dates a page');
select is((select ingame_day from pages where id = tests.u('page:visible')), 40, 'T81: and the day holds');
select throws_ok($$ update pages set ingame_day = 0 where id = tests.u('page:visible') $$, '23514', null, 'T81: a page day starts at 1');
select throws_ok($$ update pages set ingame_date = 'Tuesday' where id = tests.u('page:visible') $$, '22023', null, 'T81: the old date text is read-only');
reset role;

select tests.act_as('player');
select is((select definition ->> 'name' from calendars where campaign_id = tests.u('campaign')), 'Harptos', 'T81: a player reads the calendar');
select is((select string_agg(title, ',') from world_events where campaign_id = tests.u('campaign')), 'The Festival', 'T81: and only visible events');
select is_empty($$ update calendars set definition = '{"name":"Mine"}' where campaign_id = tests.u('campaign') returning campaign_id $$, 'T81: a player cannot change the calendar');
select is_empty($$ delete from calendars where campaign_id = tests.u('campaign') returning campaign_id $$, 'T81: nor remove it');
select throws_ok($$ insert into world_events (campaign_id, day, title, visible_to_players) values (tests.u('campaign'), 1, 'Mine', true) $$, '42501', null, 'T81: nor add an event');
select is_empty($$ update world_events set title = 'Mine' where id = tests.u('we:open') returning id $$, 'T81: nor change one');
select is_empty($$ update pages set ingame_day = 2 where id = tests.u('page:visible') returning id $$, 'T81: nor date a page');
select throws_ok($$ select set_game_date(tests.u('campaign'), 1000, 0, 'Mine') $$, '42501', null, 'T81: nor set the date');
select is_empty($$ update campaigns set game_seconds = 0 where id = tests.u('campaign') returning id $$, 'T81: nor touch the clock directly');
reset role;

select tests.act_as_anon();
select throws_ok($$ select * from world_events $$, '42501', null, 'T81: a signed-out visitor reads no events');
select throws_ok($$ select * from calendars $$, '42501', null, 'T81: nor the calendar');
reset role;

select tests.act_as('dm');
select is((select set_game_date(tests.u('campaign'), 1000, 3600, 'Far ahead')), 999*86400::bigint + 3600, 'T81: a DM sets the date ahead');
select is((select game_seconds from campaigns where id = tests.u('campaign')), 999*86400::bigint + 3600, 'T81: the clock moved');
select is((select reason from game_clock_events where campaign_id = tests.u('campaign') and to_seconds = 999*86400::bigint + 3600), 'Far ahead', 'T81: the move is logged');
select throws_ok($$ select set_game_date(tests.u('campaign'), 10, 0, 'Back') $$, 'PT409', null, 'T81: going back needs confirming');
select is((select game_seconds from campaigns where id = tests.u('campaign')), 999*86400::bigint + 3600, 'T81: and without it nothing moves');
select is((select set_game_date(tests.u('campaign'), 10, 0, 'Oops', true)), 9*86400::bigint, 'T81: a confirmed rewind moves back');
select is((select reason from game_clock_events where campaign_id = tests.u('campaign') and to_seconds = 9*86400::bigint and from_seconds > to_seconds), 'Rewind: Oops', 'T81: and is logged as a rewind');
select throws_ok($$ select set_game_date(tests.u('campaign'), 0, 0, 'x') $$, '22023', null, 'T81: day 0 does not exist');
select throws_ok($$ select set_game_date(tests.u('campaign'), 20, 86400, 'x') $$, '22023', null, 'T81: nor a time past the end of the day');
select is((select set_game_date(tests.u('campaign'), 10, 0, 'Same')), 9*86400::bigint, 'T81: the same moment is no move');
reset role;

-- T82: weather zones and days (P3-8): DMs write; members read only what is on maps they can see
select tests.act_as('dm');
select lives_ok($$ insert into weather_zones (id, campaign_id, map_id, name, center_x, center_y, radius, climate) values (tests.u('wz:open'), tests.u('campaign'), tests.u('map:visible'), 'Glass Sands', 10, 10, 50, 'arid') $$, 'T82: a DM draws a zone');
select lives_ok($$ insert into weather_zones (id, campaign_id, map_id, name, center_x, center_y, radius, climate) values (tests.u('wz:hidden'), tests.u('campaign'), tests.u('map:hidden'), 'SECRET-ZONE', 10, 10, 50, 'boreal') $$, 'T82: and one on a hidden map');
select lives_ok($$ insert into weather_days (zone_id, day, condition, temperature, wind, overridden, note) values (tests.u('wz:open'), 5, 'storm', 'cold', 'gale', true, 'The sky breaks') $$, 'T82: a DM overrides a day');
select lives_ok($$ insert into weather_days (zone_id, day, condition, temperature, wind, overridden) values (tests.u('wz:hidden'), 5, 'snow', 'cold', 'calm', true) $$, 'T82: on the hidden map too');
select is((select count(*)::int from weather_zones where campaign_id = tests.u('campaign')), 2, 'T82: the DM reads both zones');
select throws_ok($$ insert into weather_zones (campaign_id, map_id, name, center_x, center_y, radius, climate) values (tests.u('campaign'), tests.u('map:visible'), 'Bad', 1, 1, 5, 'lunar') $$, '23514', null, 'T82: only the known climates');
select throws_ok($$ insert into weather_zones (campaign_id, map_id, name, center_x, center_y, radius, climate) values (tests.u('campaign'), tests.u('map:visible'), 'Bad', 1, 1, 0, 'arid') $$, '23514', null, 'T82: a zone has a size');
select throws_ok($$ insert into weather_days (zone_id, day, condition, temperature, wind) values (tests.u('wz:open'), 6, 'frogs', 'cold', 'calm') $$, '23514', null, 'T82: only the known conditions');
select throws_ok($$ insert into weather_days (zone_id, day, condition, temperature, wind) values (tests.u('wz:open'), 5, 'clear', 'mild', 'calm') $$, '23505', null, 'T82: one row per zone and day');
reset role;

select tests.act_as('player');
select is((select string_agg(name, ',') from weather_zones where campaign_id = tests.u('campaign')), 'Glass Sands', 'T82: a player reads zones on visible maps only');
select is((select count(*)::int from weather_days where zone_id = tests.u('wz:hidden')), 0, 'T82: and no days of a zone on a hidden map');
select is((select condition from weather_days where zone_id = tests.u('wz:open') and day = 5), 'storm', 'T82: a player sees an override');
select throws_ok($$ insert into weather_zones (campaign_id, map_id, name, center_x, center_y, radius, climate) values (tests.u('campaign'), tests.u('map:visible'), 'Mine', 1, 1, 5, 'arid') $$, '42501', null, 'T82: a player cannot draw a zone');
select is_empty($$ update weather_zones set name = 'Mine' where id = tests.u('wz:open') returning id $$, 'T82: nor change one');
select is_empty($$ delete from weather_zones where id = tests.u('wz:open') returning id $$, 'T82: nor remove one');
select throws_ok($$ insert into weather_days (zone_id, day, condition, temperature, wind) values (tests.u('wz:open'), 7, 'clear', 'mild', 'calm') $$, '42501', null, 'T82: nor write a day');
select is_empty($$ update weather_days set condition = 'clear' where zone_id = tests.u('wz:open') returning day $$, 'T82: nor change an override');
select is_empty($$ delete from weather_days where zone_id = tests.u('wz:open') returning day $$, 'T82: nor clear one');
reset role;

select tests.act_as_anon();
select throws_ok($$ select * from weather_zones $$, '42501', null, 'T82: a signed-out visitor reads no zones');
select throws_ok($$ select * from weather_days $$, '42501', null, 'T82: nor any days');
reset role;

select throws_ok($$ insert into weather_zones (campaign_id, map_id, name, center_x, center_y, radius, climate) values (gen_random_uuid(), tests.u('map:visible'), 'Elsewhere', 1, 1, 5, 'arid') $$, '23514', null, 'T82: a zone stays with its own campaign map');

-- T83: who may listen on which Realtime topic (P4-1). The live join is covered in e2e/tests/realtime.spec.ts.
insert into party_groups (id, campaign_id, name) values (tests.u('rt:group'), tests.u('campaign'), 'Realtime group');

select tests.act_as('dm');
select ok(realtime_can_read('campaign:' || tests.u('campaign')), 'T83: a DM can listen on campaign:');
select ok(realtime_can_read('dm:' || tests.u('campaign')), 'T83: a DM can listen on dm:');
select ok(realtime_can_read('user:' || tests.u('campaign') || ':' || tests.u('user:player')), 'T83: a DM can listen on a player''s user:');
select ok(realtime_can_track('campaign:' || tests.u('campaign')), 'T83: a DM can publish presence');
reset role;

select tests.act_as('player');
select ok(realtime_can_read('campaign:' || tests.u('campaign')), 'T83: a player can listen on campaign:');
select ok(not realtime_can_read('dm:' || tests.u('campaign')), 'T83: a player cannot listen on dm:');
select ok(realtime_can_read('user:' || tests.u('campaign') || ':' || tests.u('user:player')), 'T83: a player can listen on their own user:');
select ok(not realtime_can_read('user:' || tests.u('campaign') || ':' || tests.u('user:dm')), 'T83: a player cannot listen on another user:');
select ok(realtime_can_read('rolls:' || tests.u('campaign')), 'T83: a player can follow the rolls feed');
select ok(realtime_can_read('clock:' || tests.u('campaign')), 'T83: and the clock feed');
select ok(realtime_can_read('discoveries:' || tests.u('rt:group')), 'T83: and a group feed in the campaign');
select ok(realtime_can_track('campaign:' || tests.u('campaign')), 'T83: a player can publish presence on campaign:');
select ok(not realtime_can_track('user:' || tests.u('campaign') || ':' || tests.u('user:player')), 'T83: but nowhere else');
select ok(not realtime_can_read('campaign:not-a-uuid'), 'T83: a malformed topic is refused');
select ok(not realtime_can_read('campaign:' || tests.u('campaign') || ':extra'), 'T83: a topic with extra parts is refused');
select ok(not realtime_can_read('other:' || tests.u('campaign')), 'T83: an unknown topic is refused');
select ok(not realtime_can_read(null), 'T83: no topic is refused');
reset role;

select tests.act_as('outsider');
select ok(not realtime_can_read('campaign:' || tests.u('campaign')), 'T83: a non-member cannot listen on campaign:');
select ok(not realtime_can_read('dm:' || tests.u('campaign')), 'T83: nor on dm:');
select ok(not realtime_can_read('user:' || tests.u('campaign') || ':' || tests.u('user:outsider')), 'T83: nor on a user: with their own id');
select ok(not realtime_can_read('rolls:' || tests.u('campaign')), 'T83: nor on the rolls feed');
select ok(not realtime_can_read('discoveries:' || tests.u('rt:group')), 'T83: nor on a group feed');
select ok(not realtime_can_track('campaign:' || tests.u('campaign')), 'T83: nor publish presence');
reset role;

select tests.act_as_anon();
select throws_ok($$ select realtime_can_read('campaign:' || tests.u('campaign')) $$, '42501', null, 'T83: a signed-out visitor cannot ask');
reset role;

-- the policies themselves: reading follows the topic rules, and writing is presence only
select is((select count(*)::int from pg_policies where schemaname = 'realtime' and tablename = 'messages'), 2, 'T83: realtime.messages has exactly its two policies');
select is((select cmd from pg_policies where schemaname = 'realtime' and policyname = 'listen on allowed topics'), 'SELECT', 'T83: the read policy only reads');
select ok((select qual like '%realtime_can_read%' from pg_policies where schemaname = 'realtime' and policyname = 'listen on allowed topics'), 'T83: the read policy applies the topic rules');
select is((select cmd from pg_policies where schemaname = 'realtime' and policyname = 'publish presence only'), 'INSERT', 'T83: the write policy only inserts');
select ok((select with_check like '%''presence''%' and with_check like '%realtime_can_track%' from pg_policies where schemaname = 'realtime' and policyname = 'publish presence only'), 'T83: the write policy allows presence, on allowed topics');
select is((select roles::text from pg_policies where schemaname = 'realtime' and policyname = 'publish presence only'), '{authenticated}', 'T83: for signed-in people only');

-- T84: sending goes through one function, which decides by role and stamps the sender
select tests.act_as('dm');
select is((select send_realtime_event(tests.u('campaign'), 'campaign', 'toast', '{"message":"Hello"}') ->> 'sender'), tests.u('user:dm')::text, 'T84: the DM''s send is stamped with the DM');
select is((select send_realtime_event(tests.u('campaign'), 'campaign', 'toast', '{"message":"Hello"}') ->> 'senderRole'), 'dm', 'T84: and with the role');
select is((select send_realtime_event(tests.u('campaign'), 'dm', 'toast', '{"message":"Hello"}') -> 'data' ->> 'message'), 'Hello', 'T84: a DM can send on dm:');
select lives_ok($$ select send_realtime_event(tests.u('campaign'), 'user', 'handout', '{}', tests.u('user:player')) $$, 'T84: a DM can send on any user:');
select throws_ok($$ select send_realtime_event(tests.u('campaign'), 'campaign', 'made_up', '{}') $$, '22023', null, 'T84: only known events');
select throws_ok($$ select send_realtime_event(tests.u('campaign'), 'nowhere', 'toast', '{}') $$, '22023', null, 'T84: only known channels');
select throws_ok($$ select send_realtime_event(tests.u('campaign'), 'user', 'toast', '{}') $$, '22023', null, 'T84: a user: send needs a target');
select throws_ok($$ select send_realtime_event(tests.u('campaign'), 'campaign', 'toast', '[]') $$, '22023', null, 'T84: the payload is an object');
select throws_ok($$ select send_realtime_event(tests.u('campaign'), 'campaign', 'toast', jsonb_build_object('m', repeat('x', 17000))) $$, '22023', null, 'T84: of a limited size');
reset role;

select tests.act_as('player');
select is((select send_realtime_event(tests.u('campaign'), 'campaign', 'ping', jsonb_build_object('sender', tests.u('user:dm'), 'senderRole', 'dm')) ->> 'sender'), tests.u('user:player')::text, 'T84: a sender claimed in the payload is ignored');
select is((select send_realtime_event(tests.u('campaign'), 'campaign', 'ping', jsonb_build_object('senderRole', 'dm')) ->> 'senderRole'), 'player', 'T84: and so is a claimed role');
select throws_ok($$ select send_realtime_event(tests.u('campaign'), 'campaign', 'reveal', '{}') $$, '42501', null, 'T84: a player cannot send a reveal');
select throws_ok($$ select send_realtime_event(tests.u('campaign'), 'campaign', 'toast', '{}') $$, '42501', null, 'T84: nor a toast');
select throws_ok($$ select send_realtime_event(tests.u('campaign'), 'dm', 'ping', '{}') $$, '42501', null, 'T84: nor anything on dm:');
select lives_ok($$ select send_realtime_event(tests.u('campaign'), 'user', 'message', '{}', tests.u('user:player')) $$, 'T84: a player can write on their own user:');
select throws_ok($$ select send_realtime_event(tests.u('campaign'), 'user', 'reveal', '{}', tests.u('user:player')) $$, '42501', null, 'T84: only a message');
select throws_ok($$ select send_realtime_event(tests.u('campaign'), 'user', 'message', '{}', tests.u('user:dm')) $$, '42501', null, 'T84: and not on someone else''s user:');
reset role;

select tests.act_as('outsider');
select throws_ok($$ select send_realtime_event(tests.u('campaign'), 'campaign', 'ping', '{}') $$, '42501', null, 'T84: a non-member cannot send');
reset role;

select tests.act_as_anon();
select throws_ok($$ select send_realtime_event(tests.u('campaign'), 'campaign', 'ping', '{}') $$, '42501', null, 'T84: nor a signed-out visitor');
reset role;

-- P4-2 FIXTURE: two maps nested beneath the visible pin of the visible map, a pin on the first with the second beneath
-- it, and one group in each. Group A (Brannoc and Ivo) is on the deepest map, group B (Kael) on the first one.
reset role;
insert into maps (id, campaign_id, parent_pin_id, name, image_path, width, height, visible_to_players) values
  (tests.u('p42:sub'), tests.u('campaign'), tests.u('pin:control'), 'Vault level', tests.u('campaign') || '/p42a.png', 100, 100, true);
insert into pins (id, map_id, title, x, y, visible_to_players) values (tests.u('p42:pin'), tests.u('p42:sub'), 'Stairs down', 10, 10, true);
insert into maps (id, campaign_id, parent_pin_id, name, image_path, width, height, visible_to_players) values
  (tests.u('p42:deep'), tests.u('campaign'), tests.u('p42:pin'), 'Deep vault', tests.u('campaign') || '/p42b.png', 100, 100, true);
insert into pins (id, map_id, title, x, y, visible_to_players) values (tests.u('p42:hiddenpin'), tests.u('map:visible'), 'Secret door', 60, 60, false);
insert into maps (id, campaign_id, parent_pin_id, name, image_path, width, height, visible_to_players) values
  (tests.u('p42:ghostmap'), tests.u('campaign'), tests.u('p42:hiddenpin'), 'Behind the door', tests.u('campaign') || '/p42c.png', 100, 100, true);
insert into party_groups (id, campaign_id, name) values (tests.u('p42:foreign'), tests.u('campaign:solo'), 'Elsewhere');

-- T85: a token has a place on its map; going to another map takes it away; only the DM moves groups
select tests.act_as('dm');
select lives_ok(format($$ update party_groups set map_id = %L, region_id = null, x = 5, y = 6 where id = %L $$, tests.u('p42:deep'), (select id from here_groups where label = 'a')), 'T85: the DM puts group A on the deepest map, at a spot');
select lives_ok(format($$ update party_groups set map_id = %L, region_id = null where id = %L $$, tests.u('p42:sub'), (select id from here_groups where label = 'b')), 'T85: and group B on the first');
select is((select x || ',' || y from party_groups where id = (select id from here_groups where label = 'a')), '5,6', 'T85: the spot is kept');
select lives_ok(format($$ update party_groups set x = 40, y = 50 where id = %L $$, (select id from here_groups where label = 'a')), 'T85: the DM drags the token');
select is((select x || ',' || y from party_groups where id = (select id from here_groups where label = 'a')), '40,50', 'T85: the new spot is saved');
select throws_ok(format($$ update party_groups set x = 40, y = null where id = %L $$, (select id from here_groups where label = 'a')), '23514', null, 'T85: a spot has both numbers or neither');
select throws_ok(format($$ update party_groups set x = -1, y = 5 where id = %L $$, (select id from here_groups where label = 'a')), '23514', null, 'T85: and lies on the map');
select lives_ok(format($$ update party_groups set map_id = %L, region_id = null where id = %L $$, tests.u('p42:sub'), (select id from here_groups where label = 'a')), 'T85: the DM sends group A to another map');
select is((select x is null and y is null from party_groups where id = (select id from here_groups where label = 'a')), true, 'T85: its old spot does not follow it');
select lives_ok(format($$ update party_groups set map_id = %L, region_id = null, x = 7, y = 8 where id = %L $$, tests.u('p42:deep'), (select id from here_groups where label = 'a')), 'T85: unless the same change gives it a new one');
select is((select x || ',' || y from party_groups where id = (select id from here_groups where label = 'a')), '7,8', 'T85: which is kept');
reset role;

select tests.act_as('player');
select is_empty(format($$ update party_groups set x = 1, y = 1 where id = %L returning id $$, (select id from here_groups where label = 'a')), 'T85: a player cannot move their own group');
select is_empty(format($$ update party_groups set map_id = %L where id = %L returning id $$, tests.u('map:visible'), (select id from here_groups where label = 'a')), 'T85: nor send it to another map');
reset role;

-- T86: a player reads only their own group, unless the DM shares group positions
select tests.act_as('player');
select is((select string_agg(name, ',') from party_groups where campaign_id = tests.u('campaign') and name in ('Group A', 'Group B')), 'Group A', 'T86: a player reads one group');
reset role;
select tests.act_as('roller');
select is((select string_agg(name, ',') from party_groups where campaign_id = tests.u('campaign') and name in ('Group A', 'Group B')), 'Group B', 'T86: and another player reads theirs');
reset role;
select tests.act_as('dm');
select lives_ok($$ update campaigns set settings = settings || '{"shareGroupPositions": true}' where id = tests.u('campaign') $$, 'T86: the DM shares group positions');
reset role;
select tests.act_as('player');
select is((select string_agg(name, ',' order by name) from party_groups where campaign_id = tests.u('campaign') and name in ('Group A', 'Group B')), 'Group A,Group B', 'T86: a player now reads both groups');
select is((select group_member_count(g) from party_groups g where id = (select id from here_groups where label = 'b')), 1, 'T86: with the other group''s member count');
select is((select count(*)::int from party_group_members where group_id = (select id from here_groups where label = 'b')), 0, 'T86: but still not who is in it');
select is((select count(*)::int from content_discoveries where group_id = (select id from here_groups where label = 'b')), 0, 'T86: nor what it has found');
select is_empty($$ update campaigns set settings = settings || '{"shareGroupPositions": false}' where id = tests.u('campaign') returning id $$, 'T86: a player cannot change the setting');
reset role;
select tests.act_as('outsider');
select is((select count(*)::int from party_groups where campaign_id = tests.u('campaign')), 0, 'T86: someone outside the campaign reads none, shared or not');
reset role;
select tests.act_as('dm');
select lives_ok($$ update campaigns set settings = settings || '{"shareGroupPositions": false}' where id = tests.u('campaign') $$, 'T86: the DM stops sharing');
reset role;
select tests.act_as('player');
select is((select string_agg(name, ',') from party_groups where campaign_id = tests.u('campaign') and name in ('Group A', 'Group B')), 'Group A', 'T86: and a player reads one group again');
reset role;

-- T87: the spotlight: set by the DM, read by members through get_spotlight, never straight from the table
select tests.act_as('player');
select throws_ok(format($$ select set_spotlight(%L, %L, 'Mine') $$, tests.u('campaign'), (select id from here_groups where label = 'a')), '42501', 'Only the DM can do that', 'T87: a player cannot give anyone the spotlight');
reset role;
select tests.act_as('dm');
select lives_ok(format($$ select set_spotlight(%L, %L, 'Picking the vault lock') $$, tests.u('campaign'), (select id from here_groups where label = 'b')), 'T87: the DM spotlights group B');
select throws_ok(format($$ select set_spotlight(%L, %L, '') $$, tests.u('campaign'), tests.u('p42:foreign')), '22023', null, 'T87: but only a group of this campaign');
select throws_ok(format($$ select set_spotlight(%L, %L, %L) $$, tests.u('campaign'), (select id from here_groups where label = 'b'), repeat('x', 201)), '22023', null, 'T87: with a line of up to 200 characters');
select is((select count(*)::int from campaign_spotlight where campaign_id = tests.u('campaign')), 1, 'T87: the DM reads the spotlight row');
reset role;
select tests.act_as('player');
select is((select group_name || ' / ' || place || ' / ' || summary || ' / ' || mine::text from get_spotlight(tests.u('campaign'))), 'Group B / Vault level / Picking the vault lock / false', 'T87: group A is told who has the spotlight, where, and the DM''s line');
select is((select count(*)::int from campaign_spotlight), 0, 'T87: but cannot read the table');
reset role;
select tests.act_as('roller');
select is((select mine from get_spotlight(tests.u('campaign'))), true, 'T87: the spotlighted group knows it is theirs');
reset role;
select tests.act_as('outsider');
select throws_ok(format($$ select * from get_spotlight(%L) $$, tests.u('campaign')), '42501', null, 'T87: someone outside the campaign is not told');
reset role;
select tests.act_as('dm');
select lives_ok(format($$ select set_spotlight(%L, null) $$, tests.u('campaign')), 'T87: the DM takes the spotlight away');
select is((select count(*)::int from get_spotlight(tests.u('campaign'))), 0, 'T87: and nobody has it');
reset role;

-- T88: how many are beneath each entrance. A is 2 characters two maps down, B is 1 character one map down.
select tests.act_as('dm');
select is((select members from group_entrance_counts(tests.u('map:visible')) where entrance_id = tests.u('pin:control')), 3, 'T88: the DM sees 3 beneath the pin, counting every map below it');
select is((select members from group_entrance_counts(tests.u('p42:sub')) where entrance_id = tests.u('p42:pin')), 2, 'T88: and 2 beneath the pin one level down');
select is((select count(*)::int from group_entrance_counts(tests.u('p42:deep'))), 0, 'T88: nothing is beneath the deepest map');
reset role;
select tests.act_as('player');
select is((select members from group_entrance_counts(tests.u('map:visible')) where entrance_id = tests.u('pin:control')), 2, 'T88: a player counts only their own group');
reset role;
select tests.act_as('roller');
select is((select members from group_entrance_counts(tests.u('map:visible')) where entrance_id = tests.u('pin:control')), 1, 'T88: and another player only theirs');
reset role;
select tests.act_as('dm');
select lives_ok($$ update campaigns set settings = settings || '{"shareGroupPositions": true}' where id = tests.u('campaign') $$, 'T88: the DM shares positions');
reset role;
select tests.act_as('player');
select is((select members from group_entrance_counts(tests.u('map:visible')) where entrance_id = tests.u('pin:control')), 3, 'T88: and a player now counts every group');
select is((select count(*)::int from group_entrance_counts(tests.u('map:hidden'))), 0, 'T88: nothing is told about a hidden map');
reset role;
select tests.act_as('dm');
select lives_ok($$ update campaigns set settings = settings || '{"shareGroupPositions": false}' where id = tests.u('campaign') $$, 'T88: the DM stops sharing');
reset role;
-- a group beneath the hidden pin: the DM counts it, a player is not told
select tests.act_as('dm');
select create_group(tests.u('campaign'), 'Ghosts') as gg \gset
select assign_character(tests.u('char:wren'), :'gg');
select lives_ok(format($$ update party_groups set map_id = %L where id = %L $$, tests.u('p42:ghostmap'), :'gg'), 'T88: a group goes to the map beneath the hidden pin');
select is((select members from group_entrance_counts(tests.u('map:visible')) where entrance_id = tests.u('p42:hiddenpin')), 1, 'T88: the DM counts it');
reset role;
select tests.act_as('player');
select is((select count(*)::int from group_entrance_counts(tests.u('map:visible')) where entrance_id = tests.u('p42:hiddenpin')), 0, 'T88: a player is not told about an entrance they cannot see');
reset role;
select tests.act_as('outsider');
select throws_ok(format($$ select * from group_entrance_counts(%L) $$, tests.u('map:visible')), '42501', null, 'T88: someone outside the campaign is refused');
reset role;

-- T89: fog of war (P4-3). The DM draws a shared stroke and one for each group on the visible map, and one on a hidden map.
select is((select fog_enabled from maps where id = tests.u('map:visible')), false, 'T89: fog is off on a map until the DM turns it on');
select tests.act_as('player');
select is_empty($$ update maps set fog_enabled = true where id = tests.u('map:visible') returning id $$, 'T89: a player cannot turn fog on or off');
reset role;
select tests.act_as('dm');
select lives_ok($$ insert into fog_strokes (id, map_id, mode, radius, points) values (tests.u('fog:shared'), tests.u('map:visible'), 'reveal', 20, '[[10,10],[40,40]]') $$, 'T89: the DM draws on the shared fog');
select lives_ok(format($$ insert into fog_strokes (id, map_id, group_id, mode, radius, points) values (%L, %L, %L, 'reveal', 20, '[[50,50]]') $$, tests.u('fog:a'), tests.u('map:visible'), (select id from here_groups where label = 'a')), 'T89: and on group A''s fog');
select lives_ok(format($$ insert into fog_strokes (id, map_id, group_id, mode, radius, points) values (%L, %L, %L, 'reveal', 20, '[[60,60]]') $$, tests.u('fog:b'), tests.u('map:visible'), (select id from here_groups where label = 'b')), 'T89: and on group B''s');
select lives_ok($$ insert into fog_strokes (map_id, mode, radius, points) values (tests.u('map:hidden'), 'reveal', 20, '[[1,1]]') $$, 'T89: and on a hidden map');
select throws_ok($$ insert into fog_strokes (map_id, mode, radius, points) values (tests.u('map:visible'), 'reveal', 20, '[[1,2,3]]') $$, '23514', null, 'T89: a point is an x and a y');
select throws_ok($$ insert into fog_strokes (map_id, mode, radius, points) values (tests.u('map:visible'), 'reveal', 20, '[["a","b"]]') $$, '23514', null, 'T89: of numbers');
select throws_ok($$ insert into fog_strokes (map_id, mode, radius, points) values (tests.u('map:visible'), 'reveal', 20, '[[-5,2]]') $$, '23514', null, 'T89: on the image');
select throws_ok($$ insert into fog_strokes (map_id, mode, radius, points) values (tests.u('map:visible'), 'reveal', 0, '[[1,2]]') $$, '23514', null, 'T89: a brush stroke has a size');
select throws_ok($$ insert into fog_strokes (map_id, mode, radius, points) values (tests.u('map:visible'), 'hide_all', 0, '[[1,2]]') $$, '23514', null, 'T89: a whole-map marker has no points');
select throws_ok($$ insert into fog_strokes (map_id, mode, radius, points) values (tests.u('map:visible'), 'smudge', 5, '[[1,2]]') $$, '23514', null, 'T89: only reveal and hide');
select throws_ok(format($$ insert into fog_strokes (map_id, group_id, mode, radius, points) values (%L, %L, 'reveal', 5, '[[1,2]]') $$, tests.u('map:visible'), tests.u('p42:foreign')), '22023', null, 'T89: a group of another campaign has no fog here');
select is((select count(*)::int from fog_strokes where map_id = tests.u('map:visible')), 3, 'T89: the DM reads every fog of the map');
select ok((select clear_fog(tests.u('map:visible'), null, 'hide')) > (select max(seq) from fog_strokes where id in (tests.u('fog:shared'), tests.u('fog:a'), tests.u('fog:b'))), 'T89: hiding everything is a marker after the strokes');
select is((select mode from fog_strokes where map_id = tests.u('map:visible') and group_id is null order by seq desc limit 1), 'hide_all', 'T89: written as one row, the history kept');
select is((select count(*)::int from fog_strokes where map_id = tests.u('map:visible') and group_id is null), 2, 'T89: nothing was deleted');
select throws_ok($$ select clear_fog(tests.u('map:visible'), null, 'smudge') $$, '22023', null, 'T89: clearing is reveal or hide');
reset role;

select tests.act_as('player');
select is((select string_agg(id::text, ',' order by seq) from fog_strokes where id in (tests.u('fog:shared'), tests.u('fog:a'), tests.u('fog:b'))), tests.u('fog:shared') || ',' || tests.u('fog:a'), 'T89: a player reads the shared fog and their own group''s, not another group''s');
select is((select count(*)::int from fog_strokes where map_id = tests.u('map:hidden')), 0, 'T89: nor the fog of a map they cannot read');
select throws_ok($$ insert into fog_strokes (map_id, mode, radius, points) values (tests.u('map:visible'), 'reveal', 500, '[[1,1]]') $$, '42501', null, 'T89: a player cannot draw fog');
select is_empty($$ update fog_strokes set mode = 'reveal' where id = tests.u('fog:shared') returning id $$, 'T89: nor change a stroke');
select is_empty($$ delete from fog_strokes where id = tests.u('fog:shared') returning id $$, 'T89: nor remove one');
select throws_ok($$ select clear_fog(tests.u('map:visible'), null, 'reveal') $$, '42501', 'Only the DM can do that', 'T89: nor reveal the whole map');
select throws_ok($$ select simplify_fog(tests.u('map:visible'), null, '[{"mode":"reveal_all"}]') $$, '42501', 'Only the DM can do that', 'T89: nor rewrite the history');
reset role;

select tests.act_as('roller');
select is((select string_agg(id::text, ',' order by seq) from fog_strokes where id in (tests.u('fog:shared'), tests.u('fog:a'), tests.u('fog:b'))), tests.u('fog:shared') || ',' || tests.u('fog:b'), 'T89: the other player reads the shared fog and group B''s');
reset role;

select tests.act_as('outsider');
select is((select count(*)::int from fog_strokes where map_id = tests.u('map:visible')), 0, 'T89: someone outside the campaign reads no fog');
reset role;

select tests.act_as('dm');
select is((select simplify_fog(tests.u('map:visible'), (select id from here_groups where label = 'a'), '[{"mode":"hide_all"},{"mode":"reveal","radius":3,"points":[[5,5],[9,9]]}]')), 2, 'T89: the DM replaces group A''s history with a shorter one');
select is((select string_agg(mode, ',' order by seq) from fog_strokes where map_id = tests.u('map:visible') and group_id = (select id from here_groups where label = 'a')), 'hide_all,reveal', 'T89: in the given order');
select is((select count(*)::int from fog_strokes where id = tests.u('fog:b')), 1, 'T89: group B''s fog is untouched');
select is((select count(*)::int from fog_strokes where map_id = tests.u('map:visible') and group_id is null), 2, 'T89: and so is the shared fog');
select throws_ok(format($$ select simplify_fog(%L, %L, '[{"mode":"reveal","radius":0,"points":[[1,1]]}]') $$, tests.u('map:visible'), (select id from here_groups where label = 'a')), '23514', null, 'T89: the new strokes are checked like any other');
select is((select count(*)::int from fog_strokes where map_id = tests.u('map:visible') and group_id = (select id from here_groups where label = 'a')), 2, 'T89: and a refused rewrite changes nothing');
select throws_ok(format($$ select simplify_fog(%L, null, '[]') $$, tests.u('map:visible')), '22023', null, 'T89: a fog keeps at least one stroke');
reset role;

-- T90: pings (P4-4). Anyone may ping, unless the DM turned pings off or muted them; the server refuses, not only the app.
select tests.act_as('player');
select lives_ok($$ select send_realtime_event(tests.u('campaign'), 'campaign', 'ping', '{"x":1}') $$, 'T90: a player pings the table');
select is((select can_ping(tests.u('campaign'))), true, 'T90: can_ping says so');
select throws_ok($$ insert into ping_mutes (campaign_id, user_id) values (tests.u('campaign'), tests.u('user:roller')) $$, '42501', null, 'T90: a player cannot mute another');
reset role;

select tests.act_as('dm');
select lives_ok($$ update campaigns set settings = coalesce(settings, '{}') || '{"pingsEnabled": false}' where id = tests.u('campaign') $$, 'T90: the DM turns pings off');
reset role;
select tests.act_as('player');
select throws_ok($$ select send_realtime_event(tests.u('campaign'), 'campaign', 'ping', '{"x":1}') $$, '42501', 'Pings are off for you in this campaign', 'T90: then a player cannot ping');
reset role;
select tests.act_as('dm');
select lives_ok($$ select send_realtime_event(tests.u('campaign'), 'campaign', 'ping', '{"x":1}') $$, 'T90: the DM still can');
select lives_ok($$ update campaigns set settings = settings - 'pingsEnabled' where id = tests.u('campaign') $$, 'T90: pings back on');
select lives_ok($$ insert into ping_mutes (campaign_id, user_id) values (tests.u('campaign'), tests.u('user:player')) $$, 'T90: the DM mutes one player');
select throws_ok($$ insert into ping_mutes (campaign_id, user_id) values (tests.u('campaign'), tests.u('user:outsider')) $$, '42501', null, 'T90: only a player of the campaign can be muted');
select throws_ok($$ insert into ping_mutes (campaign_id, user_id) values (tests.u('campaign'), tests.u('user:dm')) $$, '42501', null, 'T90: not a DM');
select ok((select muted_until > now() + interval '11 hours' from ping_mutes where user_id = tests.u('user:player') and campaign_id = tests.u('campaign')), 'T90: a mute lasts the session (12 hours) unless lifted');
reset role;

select tests.act_as('player');
select throws_ok($$ select send_realtime_event(tests.u('campaign'), 'campaign', 'ping', '{"x":1}') $$, '42501', 'Pings are off for you in this campaign', 'T90: the muted player cannot ping');
select is((select can_ping(tests.u('campaign'))), false, 'T90: can_ping says so');
select is((select count(*)::int from ping_mutes), 1, 'T90: they can see their own mute');
select is_empty($$ delete from ping_mutes where user_id = tests.u('user:player') returning user_id $$, 'T90: but cannot lift it');
select is_empty($$ update ping_mutes set muted_until = now() returning user_id $$, 'T90: nor shorten it');
reset role;
select tests.act_as('roller');
select lives_ok($$ select send_realtime_event(tests.u('campaign'), 'campaign', 'ping', '{"x":1}') $$, 'T90: another player still pings');
select is((select count(*)::int from ping_mutes), 0, 'T90: and sees nobody''s mute');
reset role;

select tests.act_as('dm');
select lives_ok($$ update ping_mutes set muted_until = now() - interval '1 minute' where user_id = tests.u('user:player') $$, 'T90: the session ends');
reset role;
select tests.act_as('player');
select lives_ok($$ select send_realtime_event(tests.u('campaign'), 'campaign', 'ping', '{"x":1}') $$, 'T90: so an old mute no longer counts');
reset role;
select tests.act_as('dm');
select isnt_empty($$ delete from ping_mutes where user_id = tests.u('user:player') returning user_id $$, 'T90: the DM lifts a mute');
reset role;

-- T91: handouts (P4-4). The DM makes three; shows one to the player; images are read through a handout only.
insert into storage.objects (bucket_id, name) values
  ('handouts', tests.u('campaign') || '/letter.png'),
  ('handouts', tests.u('campaign') || '/secret.png');
select tests.act_as('dm');
select lives_ok($$ insert into handouts (id, campaign_id, title, kind, image_path, created_by) values (tests.u('h:image'), tests.u('campaign'), 'A letter', 'image', tests.u('campaign') || '/letter.png', tests.u('user:player')) $$, 'T91: the DM makes an image handout');
select is((select created_by from handouts where id = tests.u('h:image')), tests.u('user:dm'), 'T91: it is the DM''s, whatever the insert says');
select lives_ok($$ insert into handouts (id, campaign_id, title, kind, image_path) values (tests.u('h:secret'), tests.u('campaign'), 'The real map', 'image', tests.u('campaign') || '/secret.png') $$, 'T91: and one shown to nobody');
select lives_ok($$ insert into handouts (id, campaign_id, title, kind, body) values (tests.u('h:text'), tests.u('campaign'), 'A riddle', 'text', E'Line one\nLine two') $$, 'T91: and a text handout');
select throws_ok($$ insert into handouts (campaign_id, title, kind) values (tests.u('campaign'), 'Empty', 'text') $$, '23514', null, 'T91: a text handout has text');
select throws_ok($$ insert into handouts (campaign_id, title, kind) values (tests.u('campaign'), 'Empty', 'image') $$, '23514', null, 'T91: an image handout has an image');
select throws_ok($$ insert into handouts (campaign_id, title, kind, body) values (tests.u('campaign'), 'Long', 'text', repeat('a', 8001)) $$, '23514', null, 'T91: text is at most 8,000 characters');
select throws_ok($$ insert into handouts (campaign_id, title, kind, image_path) values (tests.u('campaign'), 'Borrowed', 'image', tests.u('campaign:solo') || '/x.png') $$, '23514', null, 'T91: an image comes from this campaign''s own folder');
select throws_ok($$ insert into handouts (campaign_id, title, kind, body) values (tests.u('campaign'), '   ', 'text', 'x') $$, '23514', null, 'T91: a handout has a title');
select lives_ok($$ update handouts set campaign_id = tests.u('campaign:solo') where id = tests.u('h:text') $$, 'T91: moving a handout to another campaign…');
select is((select campaign_id from handouts where id = tests.u('h:text')), tests.u('campaign'), 'T91: …leaves it where it was');
reset role;

select tests.act_as('player');
select throws_ok($$ insert into handouts (campaign_id, title, kind, body) values (tests.u('campaign'), 'Forged', 'text', 'x') $$, '42501', null, 'T91: a player cannot make a handout');
select is((select count(*)::int from handouts), 0, 'T91: before anything is shown, a player reads no handout');
select is((select count(*)::int from storage.objects where bucket_id = 'handouts'), 0, 'T91: and no handout image');
select throws_ok($$ select show_handout(tests.u('h:image'), 'everyone') $$, '42501', 'Only the DM can do that', 'T91: a player cannot show a handout');
select throws_ok($$ insert into handout_shares (handout_id, user_id) values (tests.u('h:secret'), tests.u('user:player')) $$, '42501', null, 'T91: nor share one with themselves');
reset role;

select tests.act_as('dm');
select is((select show_handout(tests.u('h:image'), 'players', null, array[tests.u('user:player')])), array[tests.u('user:player')], 'T91: the DM shows the letter to one player');
select throws_ok($$ select show_handout(tests.u('h:text'), 'players', null, array[tests.u('user:outsider')]) $$, '22023', null, 'T91: only to players of the campaign');
select throws_ok($$ select show_handout(tests.u('h:text'), 'players', null, array[tests.u('user:dm')]) $$, '22023', null, 'T91: (not to a DM)');
select throws_ok($$ select show_handout(tests.u('h:text'), 'nobody') $$, '22023', null, 'T91: everyone, a group or chosen players');
select throws_ok($$ select show_handout(tests.u('h:text'), 'group', tests.u('p42:foreign')) $$, '22023', null, 'T91: a group of this campaign');
select is((select count(*)::int from handouts where campaign_id = tests.u('campaign')), 3, 'T91: the DM reads every handout');
select is((select count(*)::int from storage.objects where bucket_id = 'handouts'), 2, 'T91: and every handout image');
reset role;

select tests.act_as('player');
select is((select string_agg(title, ',') from handouts), 'A letter', 'T91: the player reads the letter shown to them, and nothing else');
select is((select string_agg(name, ',') from storage.objects where bucket_id = 'handouts'), tests.u('campaign') || '/letter.png', 'T91: and its image, not the other');
select is((select count(*)::int from handout_shares), 1, 'T91: and their own share');
select is((select seen_at from handout_shares where handout_id = tests.u('h:image')), null, 'T91: marked new');
select is_empty($$ update handout_shares set seen_at = now() returning handout_id $$, 'T91: they cannot change a share directly');
select is((select mark_handout_seen(tests.u('h:image'))), true, 'T91: opening it marks it seen');
select isnt((select seen_at from handout_shares where handout_id = tests.u('h:image')), null, 'T91: the marker goes');
select is((select mark_handout_seen(tests.u('h:secret'))), false, 'T91: a handout not shown to them cannot be marked');
reset role;

select tests.act_as('roller');
select is((select count(*)::int from handouts), 0, 'T91: another player reads none of it');
select is((select count(*)::int from storage.objects where bucket_id = 'handouts'), 0, 'T91: nor its image');
select is((select count(*)::int from handout_shares), 0, 'T91: nor who it was shown to');
reset role;

select tests.act_as('dm');
select ok((select show_handout(tests.u('h:text'), 'group', (select id from here_groups where label = 'b'))) = array[tests.u('user:roller')], 'T91: shown to group B reaches only its player');
select ok((select show_handout(tests.u('h:text'), 'everyone')) @> array[tests.u('user:player'), tests.u('user:roller')], 'T91: shown to everyone reaches every player');
select is((select count(*)::int from handout_shares where handout_id = tests.u('h:text') and user_id = tests.u('user:dm')), 0, 'T91: but not the DM');
select lives_ok($$ select show_handout(tests.u('h:image'), 'players', null, array[tests.u('user:player')]) $$, 'T91: showing the letter again…');
select is((select seen_at from handout_shares where handout_id = tests.u('h:image') and user_id = tests.u('user:player')), null, 'T91: …marks it new again');
select isnt_empty($$ delete from handout_shares where handout_id = tests.u('h:image') and user_id = tests.u('user:player') returning user_id $$, 'T91: the DM takes the letter back');
reset role;

select tests.act_as('player');
select is((select string_agg(title, ',') from handouts), 'A riddle', 'T91: then the player no longer reads it, only the riddle');
select is((select count(*)::int from storage.objects where bucket_id = 'handouts'), 0, 'T91: nor its image');
reset role;

select tests.act_as('outsider');
select is((select count(*)::int from handouts), 0, 'T91: a non-member reads no handout');
select is((select count(*)::int from storage.objects where bucket_id = 'handouts'), 0, 'T91: nor any image');
reset role;

-- T92: private messages (P4-5). The player writes to the DM; the DM answers and whispers; the other player sees none of
-- it. Nothing can be edited or deleted; 20 a minute at most.
select tests.act_as('player');
select lives_ok($$ select send_message(tests.u('campaign'), tests.u('user:player'), 'Can I search the cellar?') $$, 'T92: a player writes to the DM');
select throws_ok($$ insert into messages (campaign_id, player_id, sender_id, body) values (tests.u('campaign'), tests.u('user:player'), tests.u('user:roller'), 'Forged') $$, '42501', null, 'T92: a player cannot send as someone else');
select throws_ok($$ insert into messages (campaign_id, player_id, sender_id, body) values (tests.u('campaign'), tests.u('user:roller'), tests.u('user:player'), 'Psst') $$, '42501', null, 'T92: nor write in another player''s thread');
select throws_ok($$ select send_message(tests.u('campaign'), tests.u('user:roller'), 'Psst') $$, '42501', 'Players write only to the DM', 'T92: not even through the function');
select throws_ok($$ select send_message(tests.u('campaign'), tests.u('user:player'), 'Fake', 'whisper') $$, '42501', null, 'T92: a player cannot whisper');
select throws_ok($$ insert into messages (campaign_id, player_id, sender_id, body, kind) values (tests.u('campaign'), tests.u('user:player'), tests.u('user:player'), 'Fake', 'whisper') $$, '42501', null, 'T92: not directly either');
select throws_ok($$ select send_message(tests.u('campaign'), tests.u('user:player'), '   ') $$, '23514', null, 'T92: a message has words');
reset role;

select tests.act_as('dm');
select lives_ok($$ select send_message(tests.u('campaign'), tests.u('user:player'), 'Yes, roll Investigation.') $$, 'T92: the DM answers');
select lives_ok($$ select send_message(tests.u('campaign'), tests.u('user:player'), 'You notice the harbourmaster''s ring', 'whisper', true) $$, 'T92: and whispers, saving it to the player''s notes');
select lives_ok($$ select send_message(tests.u('campaign'), tests.u('user:roller'), 'Your turn soon.') $$, 'T92: and writes to the other player');
select throws_ok($$ select send_message(tests.u('campaign'), tests.u('user:outsider'), 'Hello?') $$, '22023', null, 'T92: only to players of the campaign');
select throws_ok($$ select send_message(tests.u('campaign'), tests.u('user:dm'), 'Note to self') $$, '22023', null, 'T92: (a DM has no thread)');
select throws_ok($$ select send_message(tests.u('campaign'), tests.u('user:player'), 'Plain', 'message', true) $$, '22023', null, 'T92: only a whisper is saved to notes');
select is((select count(*)::int from messages where campaign_id = tests.u('campaign')), 4, 'T92: the DM reads every thread');
select is((select count(*)::int from player_notes), 0, 'T92: but not the player''s private notes, though the DM saved one');
select is_empty($$ update messages set body = 'Changed' where campaign_id = tests.u('campaign') returning id $$, 'T92: the DM cannot change a message');
select is_empty($$ delete from messages where campaign_id = tests.u('campaign') returning id $$, 'T92: nor delete one');
select is((select unread from message_threads(tests.u('campaign')) where player_id = tests.u('user:player')), 1, 'T92: the DM has one unread message from the player');
reset role;

-- even the database owner, past row level security, meets the triggers
select throws_ok($$ update messages set body = 'Changed' where body = 'Can I search the cellar?' $$, '42501', 'Messages cannot be edited', 'T92: a message is never edited');
select throws_ok($$ update messages set read_at = null where body = 'Can I search the cellar?' $$, '42501', 'Messages cannot be edited', 'T92: (read_at is set once, never cleared)');
select throws_ok($$ delete from messages where body = 'Can I search the cellar?' $$, '42501', 'Messages cannot be deleted', 'T92: nor deleted');

select tests.act_as('player');
select is((select count(*)::int from messages), 3, 'T92: the player reads their own thread: their message, the answer and the whisper');
select is((select count(*)::int from messages where player_id = tests.u('user:roller')), 0, 'T92: and nothing of the other player''s');
select is((select string_agg(player_id::text, ',') from message_threads(tests.u('campaign'))), tests.u('user:player')::text, 'T92: their thread list has their own thread only');
select is((select unread from message_threads(tests.u('campaign'))), 2, 'T92: with two unread from the DM');
select is((select mark_thread_read(tests.u('campaign'), tests.u('user:player'))), 2, 'T92: opening it marks the DM''s two read');
select is((select count(*)::int from messages where read_at is null), 1, 'T92: their own stays unread until the DM opens it');
select throws_ok($$ select mark_thread_read(tests.u('campaign'), tests.u('user:roller')) $$, '42501', null, 'T92: they cannot mark another thread');
select is((select body from player_notes), 'You notice the harbourmaster''s ring', 'T92: the whisper is in their private notes');
reset role;

select tests.act_as('dm');
select is((select mark_thread_read(tests.u('campaign'), tests.u('user:player'))), 1, 'T92: the DM opens the thread and reads the player''s message');
select is((select unread from message_threads(tests.u('campaign')) where player_id = tests.u('user:player')), 0, 'T92: nothing unread left');
reset role;

select tests.act_as('roller');
select is((select string_agg(body, ',') from messages), 'Your turn soon.', 'T92: the other player reads only their own thread');
select is((select count(*)::int from player_notes), 0, 'T92: and not the first player''s notes');
select lives_ok($$ do $d$ begin for i in 1..20 loop perform send_message(tests.u('campaign'), tests.u('user:roller'), 'Message ' || i); end loop; end $d$ $$, 'T92: 20 messages in a minute are fine');
select throws_ok($$ select send_message(tests.u('campaign'), tests.u('user:roller'), 'One more') $$, 'PT429', null, 'T92: the 21st is refused');
reset role;

select tests.act_as('outsider');
select is((select count(*)::int from messages), 0, 'T92: a non-member reads no message');
select throws_ok($$ select send_message(tests.u('campaign'), tests.u('user:outsider'), 'Let me in') $$, '42501', null, 'T92: nor sends one');
reset role;

-- a campaign (or an account) that goes takes its messages with it
insert into campaigns (id, owner_id, name) values (tests.u('campaign:msg'), tests.u('user:dm'), 'Short-lived');
insert into members (campaign_id, user_id, role) values (tests.u('campaign:msg'), tests.u('user:roller'), 'player');
insert into messages (campaign_id, player_id, sender_id, body) values (tests.u('campaign:msg'), tests.u('user:roller'), tests.u('user:dm'), 'Bye');
select lives_ok($$ delete from campaigns where id = tests.u('campaign:msg') $$, 'T92: deleting a campaign deletes its messages');

-- T93: the pause button and the anonymous X-card (P4-5)
select tests.act_as('player');
select lives_ok($$ select request_pause(tests.u('campaign'), true) $$, 'T93: a player plays the anonymous X-card');
select is((select (get_table_pause(tests.u('campaign')) ->> 'paused')::boolean), true, 'T93: the table is paused');
select is((select get_table_pause(tests.u('campaign')) -> 'name'), 'null'::jsonb, 'T93: players are not told who asked');
select throws_ok($$ select request_pause(tests.u('campaign'), false) $$, 'PT429', null, 'T93: one request per five minutes');
select is((select count(*)::int from safety_events), 0, 'T93: players cannot read the safety history');
select throws_ok($$ select * from safety_rate $$, '42501', null, 'T93: nor the rate table');
select throws_ok($$ insert into safety_events (campaign_id, kind) values (tests.u('campaign'), 'resumed') $$, '42501', null, 'T93: nor write a safety event');
select throws_ok($$ select resume_table(tests.u('campaign')) $$, '42501', 'Only the DM can do that', 'T93: nor resume the table');
reset role;

select tests.act_as('dm');
select is((select get_table_pause(tests.u('campaign')) ->> 'anonymous'), 'true', 'T93: the DM sees an X-card');
select is((select get_table_pause(tests.u('campaign')) -> 'name'), 'null'::jsonb, 'T93: with no name');
select is((select user_id from safety_events where campaign_id = tests.u('campaign') order by seq desc limit 1), null, 'T93: and the stored event holds no user');
select throws_ok($$ select * from safety_rate $$, '42501', null, 'T93: the DM cannot read who asked from the rate table');
select lives_ok($$ select resume_table(tests.u('campaign')) $$, 'T93: the DM resumes');
select is((select (get_table_pause(tests.u('campaign')) ->> 'paused')::boolean), false, 'T93: the table goes on');
reset role;

select tests.act_as('roller');
select lives_ok($$ select request_pause(tests.u('campaign'), false) $$, 'T93: another player asks for a pause openly');
reset role;
select tests.act_as('dm');
select is((select get_table_pause(tests.u('campaign')) ->> 'name'), 'roller', 'T93: the DM is told who asked');
select is((select user_id from safety_events where campaign_id = tests.u('campaign') order by seq desc limit 1), tests.u('user:roller'), 'T93: and it is stored');
select lives_ok($$ select request_pause(tests.u('campaign')) $$, 'T93: a DM may ask too');
reset role;

select throws_ok($$ insert into safety_events (campaign_id, kind, anonymous, user_id) values (tests.u('campaign'), 'pause_requested', true, tests.u('user:player')) $$, '23514', null, 'T93: an anonymous event can never hold a user');

select tests.act_as('outsider');
select throws_ok($$ select request_pause(tests.u('campaign'), true) $$, '42501', null, 'T93: a non-member cannot ask for a pause');
select throws_ok($$ select get_table_pause(tests.u('campaign')) $$, '42501', null, 'T93: nor see whether the table is paused');
reset role;

-- T102: the DM's action bar (P4-11): pausing your own table is not rate limited, and Inspiration is the DM's to give
select tests.act_as('dm');
select lives_ok($$ select request_pause(tests.u('campaign')) $$, 'T102: a DM pauses again at once');
select lives_ok($$ select resume_table(tests.u('campaign')) $$, 'T102: and resumes');
select lives_ok($$ select set_inspiration(tests.u('char:brannoc'), true) $$, 'T102: the DM gives Inspiration');
select is((select sheet -> 'inspiration' from characters where id = tests.u('char:brannoc')), 'true'::jsonb, 'T102: and the sheet says so');
select throws_ok($$ select set_inspiration(tests.u('char:brannoc'), null) $$, '22023', null, 'T102: it is on or off');
reset role;
select tests.act_as('player');
select throws_ok($$ select set_inspiration(tests.u('char:brannoc'), false) $$, '42501', 'Only the DM can do that', 'T102: a player cannot change it, not even on their own character');
reset role;
select tests.act_as('outsider');
select throws_ok($$ select set_inspiration(tests.u('char:brannoc'), false) $$, '42501', 'Only the DM can do that', 'T102: nor anyone outside the campaign');
reset role;
select tests.act_as('dm');
select lives_ok($$ select set_inspiration(tests.u('char:brannoc'), false) $$, 'T102: the DM takes it back');
select is((select sheet -> 'inspiration' from characters where id = tests.u('char:brannoc')), 'false'::jsonb, 'T102: and it is gone');
reset role;

-- T94: the NPC dialogue tool (P4-6). Mira speaks to group A (Brannoc and Ivo, the player's); group B is Kael (the
-- roller's). Prepared lines stay with the DM; the log is read by the groups that heard it; checks are answered once.
select tests.act_as('dm');
select lives_ok($$ insert into npc_profiles (entity_id, campaign_id, disposition) values (tests.u('ent:mira'), tests.u('campaign:solo'), 'friendly') $$, 'T94: the DM gives Mira a profile');
select is((select campaign_id from npc_profiles where entity_id = tests.u('ent:mira')), tests.u('campaign'), 'T94: in Mira''s own campaign, whatever the insert said');
select throws_ok($$ insert into npc_profiles (entity_id, campaign_id) values (tests.u('ent:lore'), tests.u('campaign')) $$, '22023', null, 'T94: only an NPC has a profile');
select lives_ok($$ insert into dialogue_lines (id, npc_entity_id, campaign_id, text, tag, condition, options) values (tests.u('line:wolves'), tests.u('ent:mira'), tests.u('campaign'), 'Three of them, and hungry.', 'wolves', '{"type":"always"}', '[{"label":"Ask where","kind":"say"},{"label":"Haggle","kind":"check","check":{"skill":"persuasion","dc":13,"showOdds":true}},{"label":"Leave","kind":"end"}]') $$, 'T94: and a prepared line with options');
select throws_ok($$ insert into dialogue_lines (npc_entity_id, campaign_id, text, options) values (tests.u('ent:mira'), tests.u('campaign'), 'x', '[{"label":"Dance","kind":"dance"}]') $$, '23514', null, 'T94: an option is say, check or end');
select throws_ok($$ insert into dialogue_lines (npc_entity_id, campaign_id, text, options) values (tests.u('ent:mira'), tests.u('campaign'), 'x', '[{"label":"Haggle","kind":"check","check":{"skill":"persuasion","dc":40,"showOdds":true}}]') $$, '23514', null, 'T94: a check''s DC is 1 to 30');
select throws_ok($$ insert into dialogue_lines (npc_entity_id, campaign_id, text, options) values (tests.u('ent:mira'), tests.u('campaign'), 'x', '[{"label":"Juggle","kind":"check","check":{"skill":"juggling","dc":10,"showOdds":true}}]') $$, '23514', null, 'T94: with a real skill or ability');
select throws_ok($$ insert into dialogue_lines (npc_entity_id, campaign_id, text) values (tests.u('ent:lore'), tests.u('campaign'), 'x') $$, '22023', null, 'T94: lines belong to an NPC');
select say_line(tests.u('ent:mira'), 'Mind the roots, travellers.', '[{"label":"Ask about the wolves","kind":"say"},{"label":"Haggle","kind":"check","check":{"skill":"persuasion","dc":13,"showOdds":false}}]', array[(select id from here_groups where label = 'a')], false, true) as said \gset
select ok((:'said'::jsonb ->> 'logId') is not null, 'T94: Mira says a line to group A, saved to the log');
select is((select count(*)::int from dialogue_log where npc_entity_id = tests.u('ent:mira')), 1, 'T94: one line in the log');
select is((select options -> 1 -> 'check' ? 'dc' from dialogue_log where npc_entity_id = tests.u('ent:mira')), false, 'T94: a hidden DC is not kept in the log');
select is((select options -> 1 ->> 'requestId' from dialogue_log where npc_entity_id = tests.u('ent:mira')), :'said'::jsonb -> 'requestIds' ->> 0, 'T94: the check option became a request');
select ok((select character_ids @> array[tests.u('char:brannoc'), tests.u('char:ivo')] and character_ids <@ array[tests.u('char:brannoc'), tests.u('char:ivo')] from check_requests where id = (:'said'::jsonb -> 'requestIds' ->> 0)::uuid), 'T94: for the characters of group A');
select lives_ok(format($$ select say_line(tests.u('ent:mira'), 'Psst, over here.', '[]', array[%L::uuid], true, false) $$, (select id from here_groups where label = 'b')), 'T94: a line to group B, kept among Mira''s lines but not logged');
select is((select count(*)::int from dialogue_log where npc_entity_id = tests.u('ent:mira')), 1, 'T94: so the log has still one line');
select is((select count(*)::int from dialogue_lines where npc_entity_id = tests.u('ent:mira')), 2, 'T94: and Mira has two prepared lines');
select throws_ok(format($$ select say_line(tests.u('ent:mira'), 'Hi', '[]', array[%L::uuid]) $$, tests.u('p42:foreign')), '22023', null, 'T94: only to groups of this campaign');
select throws_ok(format($$ select say_line(tests.u('ent:lore'), 'Hi', '[]', array[%L::uuid]) $$, (select id from here_groups where label = 'a')), '22023', null, 'T94: only an NPC speaks');
select offer_check(tests.u('campaign'), array[tests.u('char:brannoc')], 'persuasion', 'check', 13, 'advantage', 'She likes you', true, 'Haggle over the price', tests.u('ent:mira')) as req \gset
select ok(:'req' is not null, 'T94: the DM offers Brannoc a Persuasion check at DC 13 with advantage');
select offer_check(tests.u('campaign'), array[tests.u('char:brannoc')], 'insight', 'check', 10, 'normal', null, true, 'Read her face') as req2 \gset
select throws_ok($$ select offer_check(tests.u('campaign'), array[tests.u('char:brannoc')], 'persuasion', 'check', 13, 'advantage', '', true, 'Haggle') $$, '23514', null, 'T94: advantage says why');
select throws_ok($$ select offer_check(tests.u('campaign'), array[tests.u('char:brannoc')], 'persuasion', 'save', 13, 'normal', null, true, 'Haggle') $$, '23514', null, 'T94: a save is made with an ability');
select throws_ok($$ select offer_check(tests.u('campaign'), array[tests.u('char:brannoc')], 'juggling', 'check', 13, 'normal', null, true, 'Haggle') $$, '23514', null, 'T94: with a real skill');
select throws_ok($$ select offer_check(tests.u('campaign'), array[tests.u('char:pip')], 'insight', 'check', 10, 'normal', null, true, 'Read') $$, '22023', null, 'T94: to characters of this campaign');
select throws_ok(format($$ update check_requests set dc = 5 where id = %L $$, :'req'), '42501', null, 'T94: an offered check''s DC never changes');
reset role;

select tests.act_as('player');
select is((select count(*)::int from dialogue_lines), 0, 'T94: a player cannot read prepared lines');
select is((select count(*)::int from npc_profiles), 0, 'T94: nor NPC profiles');
select is((select count(*)::int from dialogue_log), 1, 'T94: the player reads the line their group heard');
select is((select count(*)::int from check_requests), 0, 'T94: check requests are not read directly');
select is((select count(*)::int from my_check_requests(tests.u('campaign'))), 3, 'T94: the player''s requests come through my_check_requests');
select is((select dc from my_check_requests(tests.u('campaign')) where id = (:'said'::jsonb -> 'requestIds' ->> 0)::uuid), null, 'T94: with the DC left out when the DM hid the odds');
select is((select dc from my_check_requests(tests.u('campaign')) where id = :'req'::uuid), 13, 'T94: and shown when not');
select throws_ok($$ select say_line(tests.u('ent:mira'), 'I am Mira now', '[]', array[(select id from here_groups where label = 'a')]) $$, '42501', null, 'T94: a player cannot make an NPC speak');
select throws_ok($$ select offer_check(tests.u('campaign'), array[tests.u('char:brannoc')], 'persuasion', 'check', 1, 'normal', null, true, 'Easy') $$, '42501', null, 'T94: nor offer a check');
select throws_ok(format($$ select close_check(%L) $$, :'req'), '42501', null, 'T94: nor close one');
select throws_ok($$ insert into dialogue_log (campaign_id, npc_entity_id, text, group_ids) values (tests.u('campaign'), tests.u('ent:mira'), 'Forged', array[tests.u('x')]) $$, '42501', null, 'T94: nor write in the log');
select throws_ok(format($$ select roll_for_request(tests.u('user:player'), %L, tests.u('char:brannoc'), 'x', 30, 'normal', null) $$, :'req'), '42501', null, 'T94: nor answer a check without the roll function');
select throws_ok(format($$ insert into check_answers (request_id, character_id, roll_id) values (%L, tests.u('char:brannoc'), tests.u('x')) $$, :'req'), '42501', null, 'T94: nor write an answer');
select lives_ok($$ select send_realtime_event(tests.u('campaign'), 'dm', 'dialogue_choice', '{"choice":1}') $$, 'T94: a player tells the DM what they chose to say');
select throws_ok($$ select send_realtime_event(tests.u('campaign'), 'dm', 'toast', '{"message":"x"}') $$, '42501', null, 'T94: but sends nothing else to the DMs');
reset role;

select tests.act_as('roller');
select is((select count(*)::int from dialogue_log), 0, 'T94: the other group reads none of what group A heard');
select is((select count(*)::int from my_check_requests(tests.u('campaign'))), 0, 'T94: nor its checks');
reset role;

select tests.act_as_service();
select is((select target from roll_for_request(tests.u('user:player'), :'req'::uuid, tests.u('char:brannoc'), 'Persuasion check', 0, 'advantage', '[{"label":"Charisma","value":0}]')), 13, 'T94: Brannoc answers; the roll uses the request''s DC');
select throws_ok(format($$ select roll_for_request(tests.u('user:player'), %L, tests.u('char:brannoc'), 'Persuasion check', 0, 'advantage', null) $$, :'req'), '23505', null, 'T94: once only');
select throws_ok(format($$ select roll_for_request(tests.u('user:roller'), %L, tests.u('char:kael'), 'Persuasion check', 0, 'normal', null) $$, :'req'), '42501', null, 'T94: a character it was not offered to cannot answer');
reset role;

select tests.act_as('dm');
select lives_ok(format($$ select close_check(%L) $$, :'req2'), 'T94: the DM closes a check');
select is((select status from check_requests where id = :'req2'::uuid), 'closed', 'T94: it is closed');
select is((select count(*)::int from check_answers where request_id = :'req'::uuid), 1, 'T94: the DM reads the answer');
reset role;
select tests.act_as_service();
select throws_ok(format($$ select roll_for_request(tests.u('user:player'), %L, tests.u('char:brannoc'), 'Insight check', 0, 'normal', null) $$, :'req2'), '22023', 'The DM has closed this check', 'T94: a closed check takes no answers');
reset role;

select tests.act_as('player');
select is((select count(*)::int from check_answers), 1, 'T94: the player reads their character''s answer');
select is((select answered from my_check_requests(tests.u('campaign'), false) where id = :'req'::uuid), array[tests.u('char:brannoc')], 'T94: and sees it answered');
reset role;
select tests.act_as('roller');
select is((select count(*)::int from check_answers), 0, 'T94: the other player does not');
reset role;

select throws_ok($$ update dialogue_log set text = 'Changed' where npc_entity_id = tests.u('ent:mira') $$, '42501', 'The dialogue log cannot be changed', 'T94: the log is never changed');
select throws_ok($$ delete from dialogue_log where npc_entity_id = tests.u('ent:mira') $$, '42501', 'The dialogue log cannot be changed', 'T94: nor deleted from');

-- T95: notes, wiki links and session logs (P4-7). The DM writes a shared session log linking Mira, Port Vellum, a
-- pin, the hidden cult, the hidden page and a name that does not exist yet; a hidden page also links Mira. Players read
-- the shared log and the links whose both ends they can read, never the DM boxes or anything about hidden pages.
select tests.act_as('dm');
insert into pins (id, map_id, title, x, y, visible_to_players) values
  (tests.u('pin:lighthouse'), tests.u('map:visible'), 'The Old Lighthouse', 40, 40, true),
  (tests.u('pin:cove'),       tests.u('map:visible'), 'Smugglers Cove',     50, 50, false),
  (tests.u('pin:twin1'),      tests.u('map:visible'), 'Twin Rock',          60, 60, true),
  (tests.u('pin:twin2'),      tests.u('map:visible'), 'twin rock',          70, 70, true);
select lives_ok($$ insert into pages (id, campaign_id, kind, title, body, visible_to_players, session_no) values (tests.u('page:s12'), tests.u('campaign'), 'session', 'The harbour burns', 'Fog. [[Mira]] shouted from [[ port vellum ]] by [[The Old Lighthouse]]; [[The Drowned Cult]] watched ([[Hidden page|see]]). Off to [[Nowhere]], past [[Twin Rock]] and [[Smugglers Cove]]. [[a [[Mira]] b]]', true, 12) $$, 'T95: the DM writes a shared session log full of links');
select is((select count(*)::int from content_links where source_id = tests.u('page:s12')), 8, 'T95: one link per name, however often or however written');
select is((select target_kind || ':' || target_id from content_links where source_id = tests.u('page:s12') and target_name = 'mira'), 'entity:' || tests.u('ent:mira'), 'T95: [[Mira]] finds the NPC');
select is((select target_id from content_links where source_id = tests.u('page:s12') and target_name = 'port vellum'), tests.u('ent:port'), 'T95: names are matched ignoring case and surrounding spaces');
select is((select target_kind || ':' || target_id from content_links where source_id = tests.u('page:s12') and target_name = 'the old lighthouse'), 'pin:' || tests.u('pin:lighthouse'), 'T95: a pin is found by its title');
select is((select target_id from content_links where source_id = tests.u('page:s12') and target_name = 'hidden page'), tests.u('page:hidden'), 'T95: [[Name|shown text]] links to Name');
select is((select target_id from content_links where source_id = tests.u('page:s12') and target_name = 'twin rock'), null, 'T95: two pins with one title: the link finds neither');
select is((select target_id from content_links where source_id = tests.u('page:s12') and target_name = 'nowhere'), null, 'T95: a name that does not exist is a broken link');
select lives_ok($$ insert into pages (id, campaign_id, title, visible_to_players) values (tests.u('page:nowhere'), tests.u('campaign'), 'Nowhere', false) $$, 'T95: the DM writes the page it names');
select is((select target_id from content_links where source_id = tests.u('page:s12') and target_name = 'nowhere'), tests.u('page:nowhere'), 'T95: and the broken link finds it');
select lives_ok($$ update pages set title = 'Somewhere' where id = tests.u('page:nowhere') $$, 'T95: renaming the page');
select is((select target_id from content_links where source_id = tests.u('page:s12') and target_name = 'nowhere'), null, 'T95: breaks the link again');
select lives_ok($$ insert into page_secrets (page_id, body) values (tests.u('page:s12'), 'Harbourmaster is the cultist.') $$, 'T95: the DM adds a DM-only box');
select lives_ok($$ insert into pages (id, campaign_id, title, body, visible_to_players) values (tests.u('page:plans'), tests.u('campaign'), 'Cult plans', 'They want [[Mira]] dead.', false) $$, 'T95: a hidden page links Mira too');
select lives_ok($$ insert into entity_pages (entity_id, campaign_id, body) values (tests.u('ent:mira'), tests.u('campaign:solo'), 'Harbour pilot. See [[Visible page]].') $$, 'T95: Mira gets a description page');
select is((select campaign_id from entity_pages where entity_id = tests.u('ent:mira')), tests.u('campaign'), 'T95: in her own campaign, whatever the insert said');
select is((select target_id from content_links where source_kind = 'entity' and source_id = tests.u('ent:mira')), tests.u('page:visible'), 'T95: entity pages link too');
select lives_ok($$ insert into entity_pages (entity_id, campaign_id, body) values (tests.u('ent:cult'), tests.u('campaign'), 'They meet under [[Mira]]''s boat.') $$, 'T95: the hidden cult gets one');
select lives_ok($$ insert into entity_page_secrets (entity_id, body) values (tests.u('ent:mira'), 'She owes the cult.') $$, 'T95: and Mira a DM-only box');
select throws_ok($$ insert into pages (campaign_id, title) values (tests.u('campaign'), ' MIRA ') $$, '23505', 'An entity in this campaign is already called "MIRA"', 'T95: a page cannot take an entity''s name');
select throws_ok($$ insert into entities (campaign_id, type, name) values (tests.u('campaign'), 'lore', 'visible PAGE') $$, '23505', 'A page in this campaign is already called "visible PAGE"', 'T95: nor an entity a page''s title');
select throws_ok($$ update pages set title = 'Port Vellum' where id = tests.u('page:plans') $$, '23505', null, 'T95: nor a page be renamed into one');
select throws_ok($$ insert into pages (campaign_id, title) values (tests.u('campaign'), 'the harbour burns') $$, '23505', null, 'T95: page titles are unique, ignoring case');
select throws_ok($$ insert into pages (campaign_id, kind, title) values (tests.u('campaign'), 'npc', 'An NPC page') $$, '23514', null, 'T95: a page is a note, quest, session or handout');
select lives_ok($$ update pages set body = 'Only [[Mira]] now.' where id = tests.u('page:plans') $$, 'T95: editing a body');
select is((select array_agg(target_name) from content_links where source_id = tests.u('page:plans')), array['mira'], 'T95: keeps its links in step');
select is(append_to_session(tests.u('page:s12'), E'Mira: "Mind the roots."\nShe left.') is not null, true, 'T95: the DM adds a dialogue line to the session log');
select ok((select body like E'%\n\n> Mira: "Mind the roots."\n> She left.' from pages where id = tests.u('page:s12')), 'T95: as a quoted block at the end');
select throws_ok($$ select append_to_session(tests.u('page:visible'), 'x') $$, '22023', null, 'T95: only to a session log');
select ok((select count(*) = 3 from link_targets(tests.u('campaign')) where id in (tests.u('page:hidden'), tests.u('ent:cult'), tests.u('pin:cove'))), 'T95: the DM''s link picker offers hidden things');
select is((select count(*)::int from link_targets(tests.u('campaign')) where name ilike 'twin rock'), 0, 'T95: but not a pin title two pins share');
reset role;

select tests.act_as('player');
select is((select count(*)::int from page_secrets), 0, 'T95: a player reads no page DM box');
select is((select count(*)::int from entity_page_secrets), 0, 'T95: nor an entity''s');
select is((select count(*)::int from entity_pages where entity_id in (tests.u('ent:mira'), tests.u('ent:cult'))), 1, 'T95: a player reads the pages of visible entities only');
select is((select body from pages where id = tests.u('page:s12')) like '%Mind the roots%', true, 'T95: and the shared session log');
select is((select array_agg(target_name order by target_name) from content_links where source_id = tests.u('page:s12')), array['mira', 'port vellum', 'the old lighthouse'], 'T95: with only the links whose targets they can read');
select is((select count(*)::int from content_links where target_id = tests.u('ent:mira')), 1, 'T95: Mira''s backlinks leave out the hidden page and the hidden cult');
select is((select count(*)::int from content_links where target_id = tests.u('page:visible')), 1, 'T95: links from an entity page count as backlinks');
select is((select count(*)::int from link_targets(tests.u('campaign')) where id in (tests.u('page:hidden'), tests.u('ent:cult'), tests.u('pin:cove'), tests.u('page:plans'))), 0, 'T95: the link picker names nothing hidden');
select is((select count(*)::int from link_targets(tests.u('campaign')) where id = tests.u('pin:lighthouse')), 1, 'T95: but does name a revealed pin');
select throws_ok($$ insert into page_secrets (page_id, body) values (tests.u('page:visible'), 'x') $$, '42501', null, 'T95: a player cannot write a DM box');
select throws_ok($$ insert into entity_pages (entity_id, campaign_id, body) values (tests.u('ent:port'), tests.u('campaign'), 'x') $$, '42501', null, 'T95: nor an entity page');
select is_empty($$ update entity_pages set body = 'Hacked' where entity_id = tests.u('ent:mira') returning entity_id $$, 'T95: nor change one');
select throws_ok($$ insert into content_links (campaign_id, source_kind, source_id, target_name) values (tests.u('campaign'), 'page', tests.u('page:visible'), 'x') $$, '42501', null, 'T95: nor write a link');
select throws_ok($$ select append_to_session(tests.u('page:s12'), 'I win') $$, '42501', null, 'T95: nor add to a session log');
select throws_ok($$ select refresh_links(tests.u('campaign'), 'page', tests.u('page:s12'), '') $$, '42501', null, 'T95: nor call the link writer');
reset role;

select tests.act_as('outsider');
select is((select count(*)::int from link_targets(tests.u('campaign'))), 0, 'T95: someone outside the campaign gets no names');
select is((select count(*)::int from content_links), 0, 'T95: nor links');
select is((select count(*)::int from entity_pages), 0, 'T95: nor entity pages');
reset role;

select tests.act_as('dm');
select lives_ok($$ delete from pins where id = tests.u('pin:lighthouse') $$, 'T95: the DM deletes the lighthouse pin');
select is((select target_id from content_links where source_id = tests.u('page:s12') and target_name = 'the old lighthouse'), null, 'T95: and its link breaks');
select lives_ok($$ delete from pages where id = tests.u('page:plans') $$, 'T95: deleting a page');
select is((select count(*)::int from content_links where source_id = tests.u('page:plans')), 0, 'T95: takes its links with it');
reset role;

-- T96: the relationship web (P4-8). The DM tags entities, pins positions (one for a hidden entity) and reveals a hidden
-- entity and a hidden relationship, which is announced on the campaign channel. Players read positions of visible
-- entities only, never write them, and never reveal.
select tests.act_as('dm');
insert into entities (id, campaign_id, type, name, visible_to_players) values
  (tests.u('ent:ghost'), tests.u('campaign'), 'npc', 'The Grey Lady', false),
  (tests.u('ent:choir'), tests.u('campaign'), 'faction', 'The Drowned Choir', false);
insert into entity_links (id, campaign_id, a_id, b_id, label_ab, label_ba, hidden) values
  (tests.u('link:pays'), tests.u('campaign'), tests.u('ent:mira'), tests.u('ent:port'), 'pays', 'is paid by', true);
select lives_ok($$ update entities set tags = '{harbour,act 2}' where id = tests.u('ent:mira') $$, 'T96: the DM tags an entity');
select throws_ok($$ update entities set tags = '{""}' where id = tests.u('ent:mira') $$, '23514', null, 'T96: not with an empty tag');
select lives_ok($$ insert into graph_positions (entity_id, campaign_id, x, y, pinned) values (tests.u('ent:mira'), tests.u('campaign:solo'), 120, -40, true), (tests.u('ent:ghost'), tests.u('campaign'), 300, 80, true) $$, 'T96: the DM pins two nodes, one of them hidden');
select is((select campaign_id from graph_positions where entity_id = tests.u('ent:mira')), tests.u('campaign'), 'T96: positions are in the entity''s campaign, whatever the insert said');
select lives_ok($$ update graph_positions set x = 130, pinned = false where entity_id = tests.u('ent:mira') $$, 'T96: and moves or unpins one');
select throws_ok($$ insert into graph_positions (entity_id, campaign_id, x, y) values (tests.u('ent:port'), tests.u('campaign'), 1e9, 0) $$, '23514', null, 'T96: positions stay on a sane canvas');
select is(reveal_in_web('link', tests.u('link:pays')), true, 'T96: the DM reveals a hidden relationship');
select is((select hidden from entity_links where id = tests.u('link:pays')), false, 'T96: it is no longer hidden');
select is(reveal_in_web('link', tests.u('link:pays')), false, 'T96: revealing it again changes nothing');
select is(reveal_in_web('entity', tests.u('ent:choir')), true, 'T96: the DM reveals a hidden entity');
select is((select visible_to_players from entities where id = tests.u('ent:choir')), true, 'T96: players may now see it');
select throws_ok($$ select reveal_in_web('pin', tests.u('ent:choir')) $$, '22023', null, 'T96: only entities and links are revealed here');
select throws_ok($$ select reveal_in_web('entity', tests.u('ent:foreign')) $$, '42501', null, 'T96: only in the DM''s own campaigns');
reset role;
select is((select count(*)::int from realtime.messages where topic = 'campaign:' || tests.u('campaign') and event = 'reveal' and payload -> 'data' ->> 'id' in (tests.u('link:pays')::text, tests.u('ent:choir')::text)), 2, 'T96: each reveal was announced once on the campaign channel');

select tests.act_as('player');
select is((select count(*)::int from graph_positions where entity_id = tests.u('ent:mira')), 1, 'T96: a player reads the position of a visible entity');
select is((select count(*)::int from graph_positions where entity_id = tests.u('ent:ghost')), 0, 'T96: but not of a hidden one');
select is((select count(*)::int from entities where name = 'The Grey Lady'), 0, 'T96: nor its name');
select is((select count(*)::int from entities where id = tests.u('ent:choir')), 1, 'T96: the revealed entity is readable');
select is((select count(*)::int from entity_links where id = tests.u('link:pays')), 1, 'T96: and so is the revealed relationship');
select is((select tags from entities where id = tests.u('ent:mira')), '{harbour,"act 2"}'::text[], 'T96: tags are read with the entity');
select throws_ok($$ insert into graph_positions (entity_id, campaign_id, x, y) values (tests.u('ent:port'), tests.u('campaign'), 1, 1) $$, '42501', null, 'T96: a player cannot place a node');
select is_empty($$ update graph_positions set x = 0 where entity_id = tests.u('ent:mira') returning entity_id $$, 'T96: nor move one');
select throws_ok($$ select reveal_in_web('entity', tests.u('ent:ghost')) $$, '42501', null, 'T96: nor reveal anything');
reset role;

select tests.act_as('outsider');
select is((select count(*)::int from graph_positions), 0, 'T96: someone outside the campaign reads no positions');
reset role;

-- T97: class features with limited uses (0035): spent by the owner or the DM, given back by the rests
-- since 0043 the features come from srd_resources (as pnpm srd:import loads them)
insert into srd_resources (id, name, class_name, source, data) values
  ('barbarian-rage', 'Rage', 'Barbarian', 'srd-5.2', '{"id":"barbarian-rage","name":"Rage","classId":"barbarian","minLevel":1,"maxUses":{"kind":"column","column":"rages"},"recharge":"short-or-long","shortRestRegain":"one","pool":false,"unit":"use","order":1,"source":"srd-5.2"}'),
  ('bard-bardic-inspiration', 'Bardic Inspiration', 'Bard', 'srd-5.2', '{"id":"bard-bardic-inspiration","name":"Bardic Inspiration","classId":"bard","minLevel":1,"maxUses":{"kind":"abilityMod","ability":"cha","min":1},"recharge":"long","pool":false,"unit":"use","spentBy":["Cutting Words"],"order":1,"source":"srd-5.2"}'),
  ('cleric-channel-divinity', 'Channel Divinity', 'Cleric', 'srd-5.2', '{"id":"cleric-channel-divinity","name":"Channel Divinity","classId":"cleric","minLevel":2,"maxUses":{"kind":"column","column":"channelDivinity"},"recharge":"short-or-long","shortRestRegain":"one","pool":false,"unit":"use","spentBy":["Preserve Life"],"order":1,"source":"srd-5.2"}'),
  ('druid-wild-shape', 'Wild Shape', 'Druid', 'srd-5.2', '{"id":"druid-wild-shape","name":"Wild Shape","classId":"druid","minLevel":2,"maxUses":{"kind":"column","column":"wildShape"},"recharge":"short-or-long","shortRestRegain":"one","pool":false,"unit":"use","spentBy":["Wild Companion","Land’s Aid"],"order":1,"source":"srd-5.2"}'),
  ('fighter-second-wind', 'Second Wind', 'Fighter', 'srd-5.2', '{"id":"fighter-second-wind","name":"Second Wind","classId":"fighter","minLevel":1,"maxUses":{"kind":"column","column":"secondWind"},"recharge":"short-or-long","shortRestRegain":"one","pool":false,"unit":"use","effect":"second_wind","spentBy":["Tactical Mind"],"order":1,"source":"srd-5.2"}'),
  ('fighter-action-surge', 'Action Surge', 'Fighter', 'srd-5.2', '{"id":"fighter-action-surge","name":"Action Surge","classId":"fighter","minLevel":2,"maxUses":{"kind":"fixed","value":1},"recharge":"short-or-long","shortRestRegain":"all","pool":false,"unit":"use","order":2,"source":"srd-5.2"}'),
  ('monk-focus', 'Monk’s Focus', 'Monk', 'srd-5.2', '{"id":"monk-focus","name":"Monk’s Focus","classId":"monk","minLevel":2,"maxUses":{"kind":"column","column":"focusPoints"},"recharge":"short-or-long","shortRestRegain":"all","pool":true,"unit":"point","order":1,"source":"srd-5.2"}'),
  ('monk-uncanny-metabolism', 'Uncanny Metabolism', 'Monk', 'srd-5.2', '{"id":"monk-uncanny-metabolism","name":"Uncanny Metabolism","classId":"monk","minLevel":2,"maxUses":{"kind":"fixed","value":1},"recharge":"long","pool":false,"unit":"use","effect":"uncanny_metabolism","order":2,"source":"srd-5.2"}'),
  ('paladin-lay-on-hands', 'Lay On Hands', 'Paladin', 'srd-5.2', '{"id":"paladin-lay-on-hands","name":"Lay On Hands","classId":"paladin","minLevel":1,"maxUses":{"kind":"perLevel","multiplier":5},"recharge":"long","pool":true,"unit":"hit point","order":1,"source":"srd-5.2"}'),
  ('paladin-smite', 'Paladin’s Smite', 'Paladin', 'srd-5.2', '{"id":"paladin-smite","name":"Paladin’s Smite","classId":"paladin","minLevel":2,"maxUses":{"kind":"fixed","value":1},"recharge":"long","pool":false,"unit":"use","order":2,"source":"srd-5.2"}'),
  ('paladin-channel-divinity', 'Channel Divinity', 'Paladin', 'srd-5.2', '{"id":"paladin-channel-divinity","name":"Channel Divinity","classId":"paladin","minLevel":3,"maxUses":{"kind":"column","column":"channelDivinity"},"recharge":"short-or-long","shortRestRegain":"one","pool":false,"unit":"use","order":3,"source":"srd-5.2"}'),
  ('ranger-favored-enemy', 'Favored Enemy', 'Ranger', 'srd-5.2', '{"id":"ranger-favored-enemy","name":"Favored Enemy","classId":"ranger","minLevel":1,"maxUses":{"kind":"column","column":"favoredEnemy"},"recharge":"long","pool":false,"unit":"use","order":1,"source":"srd-5.2"}'),
  ('sorcerer-innate-sorcery', 'Innate Sorcery', 'Sorcerer', 'srd-5.2', '{"id":"sorcerer-innate-sorcery","name":"Innate Sorcery","classId":"sorcerer","minLevel":1,"maxUses":{"kind":"fixed","value":2},"recharge":"long","pool":false,"unit":"use","order":1,"source":"srd-5.2"}'),
  ('sorcerer-font-of-magic', 'Font of Magic', 'Sorcerer', 'srd-5.2', '{"id":"sorcerer-font-of-magic","name":"Font of Magic","classId":"sorcerer","minLevel":2,"maxUses":{"kind":"column","column":"sorceryPoints"},"recharge":"long","pool":true,"unit":"point","order":2,"source":"srd-5.2"}'),
  ('warlock-magical-cunning', 'Magical Cunning', 'Warlock', 'srd-5.2', '{"id":"warlock-magical-cunning","name":"Magical Cunning","classId":"warlock","minLevel":2,"maxUses":{"kind":"fixed","value":1},"recharge":"long","pool":false,"unit":"use","effect":"magical_cunning","order":1,"source":"srd-5.2"}'),
  ('wizard-arcane-recovery', 'Arcane Recovery', 'Wizard', 'srd-5.2', '{"id":"wizard-arcane-recovery","name":"Arcane Recovery","classId":"wizard","minLevel":1,"maxUses":{"kind":"fixed","value":1},"recharge":"long","pool":false,"unit":"use","effect":"arcane_recovery","order":1,"source":"srd-5.2"}')
on conflict do nothing;
insert into srd_classes (id, name, source, data) values
  ('fighter', 'Fighter', 'srd-5.2', '{"id":"fighter","levels":[{"level":1,"columns":{"secondWind":2}},{"level":2,"columns":{"secondWind":2}},{"level":3,"columns":{"secondWind":2}}]}'),
  ('warlock', 'Warlock', 'srd-5.2', '{"id":"warlock","levels":[{"level":1,"columns":{"spellSlots":1,"slotLevel":1}},{"level":2,"columns":{"spellSlots":2,"slotLevel":1}},{"level":3,"columns":{"spellSlots":2,"slotLevel":2}}]}')
on conflict do nothing;
-- the fixture is built as the database owner, with nobody signed in
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
insert into characters (id, campaign_id, owner_id, name, xp, level_applied, sheet) values
  (tests.u('char:tor'), tests.u('campaign'), tests.u('user:player'), 'Tor', 300, 2, '{"className":"Fighter"}'),
  (tests.u('char:vex'), tests.u('campaign'), tests.u('user:player'), 'Vex', 300, 2, '{"className":"Warlock"}'),
  (tests.u('char:ada'), tests.u('campaign'), tests.u('user:player'), 'Ada', 0, 1, '{"className":"Paladin"}');
insert into effects (character_id, name, stat, mode, value, duration) values
  (tests.u('char:tor'), 'Until a short rest', 'ac', 'add', 1, '{"kind":"rest","rest":"short"}'),
  (tests.u('char:tor'), 'Until a long rest', 'ac', 'add', 1, '{"kind":"rest","rest":"long"}');
create function tests.used(who text) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select used from character_feature_uses where character_id = tests.u(who)), '{}')
$$;
grant execute on function tests.used(text) to authenticated, service_role;

select is((select string_agg(name || ' ' || max || ' ' || recovery, ', ') from feature_uses_max('Fighter', 2, '{}')), 'Second Wind 2 short-one, Action Surge 1 short-all', 'T97: a level 2 Fighter has Second Wind twice and Action Surge once');
select is((select string_agg(name || ' ' || max, ', ') from feature_uses_max('Bard', 1, '{"abilityScores":{"cha":16}}')), 'Bardic Inspiration 3', 'T97: Bardic Inspiration follows the Charisma modifier');
select is((select string_agg(name || ' ' || max, ', ') from feature_uses_max('Bard', 1, '{}')), 'Bardic Inspiration 1', 'T97: at least once');
select tests.act_as('roller');
select throws_ok($$ select use_feature(tests.u('char:tor'), 'Second Wind') $$, '42501', 'You can only do that for your own character', 'T97: another player cannot spend Tor''s Second Wind');
select is((select count(*)::int from character_feature_uses where character_id = tests.u('char:tor')), 0, 'T97: nor read his feature uses');
reset role;
select tests.act_as('player');
select lives_ok($$ select use_feature(tests.u('char:tor'), 'Second Wind'); select use_feature(tests.u('char:tor'), 'Second Wind'); select use_feature(tests.u('char:tor'), 'Action Surge') $$, 'T97: Tor''s player spends both Second Winds and his Action Surge');
select is(tests.used('char:tor'), '{"Second Wind": 2, "Action Surge": 1}'::jsonb, 'T97: the uses are recorded');
select throws_ok($$ select use_feature(tests.u('char:tor'), 'Second Wind') $$, '22023', 'Not enough Second Wind left', 'T97: no use is spent that is not there');
select throws_ok($$ select use_feature(tests.u('char:tor'), 'Rage') $$, '22023', 'Rage has no limited uses for this character', 'T97: only the character''s own features');
select throws_ok($$ select use_feature(tests.u('char:tor'), 'Second Wind', -1) $$, '42501', 'Only the DM can give uses back', 'T97: a player cannot give himself uses back');
select throws_ok($$ select use_feature(tests.u('char:ada'), 'Lay On Hands', 6) $$, '22023', 'Not enough Lay On Hands left', 'T97: a level 1 Paladin''s pool holds 5 hit points');
select lives_ok($$ select use_feature(tests.u('char:ada'), 'Lay On Hands', 3) $$, 'T97: points from a pool are spent several at a time');
select throws_ok($$ select use_feature(tests.u('char:vex'), 'Magical Cunning', 2) $$, '22023', 'Magical Cunning is used one at a time', 'T97: a feature that is not a pool is spent one use at a time');
select lives_ok($$ select use_feature(tests.u('char:vex'), 'Magical Cunning') $$, 'T97: Vex uses Magical Cunning');
select throws_ok($$ update character_feature_uses set used = '{}' where character_id = tests.u('char:tor') $$, '42501', null, 'T97: uses are not reset directly');
select throws_ok($$ select simple_short_rest(tests.u('char:tor')) $$, '42501', 'Only the DM can do that', 'T97: a player cannot give himself a short rest');
select throws_ok($$ select simple_short_rest_party(tests.u('campaign')) $$, '42501', 'Only the DM can do that', 'T97: nor the whole party one');
reset role;
-- Vex spends both Pact Magic slots (the fixture's state, as a cast would leave it)
insert into character_spell_state (character_id, campaign_id, slots_used) values (tests.u('char:vex'), tests.u('campaign'), '{2,0,0,0,0,0,0,0,0}') on conflict (character_id) do update set slots_used = excluded.slots_used;
select tests.act_as('dm');
select lives_ok($$ select use_feature(tests.u('char:tor'), 'Second Wind', -1) $$, 'T97: the DM gives one Second Wind back');
select is(tests.used('char:tor'), '{"Second Wind": 1, "Action Surge": 1}'::jsonb, 'T97: one Second Wind is spent now');
select lives_ok($$ select use_feature(tests.u('char:tor'), 'Second Wind') $$, 'T97: the DM spends it for him again');
select lives_ok($$ select simple_short_rest(tests.u('char:tor')); select simple_short_rest(tests.u('char:vex')); select simple_short_rest(tests.u('char:ada')) $$, 'T97: the DM gives Tor, Vex and Ada a short rest');
select is(tests.used('char:tor'), '{"Second Wind": 1}'::jsonb, 'T97: a short rest gives back one Second Wind and the Action Surge');
select is(tests.used('char:vex'), '{"Magical Cunning": 1}'::jsonb, 'T97: Magical Cunning waits for a long rest');
select is(tests.used('char:ada'), '{"Lay On Hands": 3}'::jsonb, 'T97: and so does Lay On Hands');
select is((select slots_used[1] from character_spell_state where character_id = tests.u('char:vex')), 0, 'T97: Pact Magic slots come back on a short rest');
select is((select string_agg(name, ', ') from effects where character_id = tests.u('char:tor')), 'Until a long rest', 'T97: effects lasting until a short rest end; those until a long rest stay');
select is((select details -> 'featureUsesBefore' from rest_events where character_id = tests.u('char:tor') and kind = 'short'), '{"Second Wind": 2, "Action Surge": 1}'::jsonb, 'T97: the short rest is logged with what was spent before');
select lives_ok($$ select simple_long_rest(tests.u('char:tor')); select simple_long_rest(tests.u('char:vex')); select simple_long_rest(tests.u('char:ada')) $$, 'T97: then a long rest');
select is(tests.used('char:tor') || tests.used('char:vex') || tests.used('char:ada'), '{}'::jsonb, 'T97: a long rest gives back every use');
select is((select simple_short_rest_party(tests.u('campaign'))), (select count(*)::int from party_members where party_id = official_party(tests.u('campaign'))), 'T97: the party short rest rests every member');
reset role;

-- T106: class resources (P6-2, 0043). use_resource spends uses and runs Second Wind, Uncanny Metabolism, Magical
-- Cunning and Arcane Recovery on the server; every use goes in an append-only log the owner and the DM read; only the
-- DM adjusts. The rolls are random, so each check compares the state with the roll in the result.
insert into srd_classes (id, name, source, data) values
  ('monk', 'Monk', 'srd-5.2', '{"id":"monk","levels":[{"level":1,"columns":{"martialArts":"1d6"}},{"level":2,"columns":{"martialArts":"1d6","focusPoints":2}},{"level":3,"columns":{"martialArts":"1d6","focusPoints":3}}]}'),
  ('wizard', 'Wizard', 'srd-5.2', '{"id":"wizard","levels":[{"level":1,"columns":{"slots1":2}},{"level":2,"columns":{"slots1":3}},{"level":3,"columns":{"slots1":4,"slots2":2}}]}')
on conflict do nothing;
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
insert into characters (id, campaign_id, owner_id, name, xp, level_applied, sheet) values
  (tests.u('char:brin'), tests.u('campaign'), tests.u('user:player'), 'Brin', 900, 3, '{"className":"Fighter","hp":{"current":10,"max":30,"temp":0}}'),
  (tests.u('char:wyn'), tests.u('campaign'), tests.u('user:player'), 'Wyn', 900, 3, '{"className":"Wizard"}'),
  (tests.u('char:moss'), tests.u('campaign'), tests.u('user:player'), 'Moss', 300, 2, '{"className":"Monk","hp":{"current":5,"max":20,"temp":0}}');
insert into character_spell_state (character_id, campaign_id, slots_used) values
  (tests.u('char:wyn'), tests.u('campaign'), '{3,1,0,0,0,0,0,0,0}')
on conflict (character_id) do update set slots_used = excluded.slots_used;
update character_spell_state set slots_used = '{2,0,0,0,0,0,0,0,0}' where character_id = tests.u('char:vex');
create function tests.hp(who text) returns int language sql stable security definer set search_path = public as $$
  select (sheet -> 'hp' ->> 'current')::int from characters where id = tests.u(who)
$$;
create function tests.slots(who text) returns int[] language sql stable security definer set search_path = public as $$
  select slots_used[1:3] from character_spell_state where character_id = tests.u(who)
$$;
grant execute on function tests.hp(text), tests.slots(text) to authenticated, service_role;
create table tests.res_kept (k text primary key, v jsonb);
grant select, insert on tests.res_kept to authenticated;

select tests.act_as('player');
-- Second Wind: 1d10 plus the Fighter level, on the sheet
insert into tests.res_kept values ('brin sw', use_resource(tests.u('char:brin'), 'Second Wind'));
select ok((select (v -> 'result' ->> 'roll')::int between 1 and 10 from tests.res_kept where k = 'brin sw'), 'T106: Second Wind rolls a d10 on the server');
select is((select (v -> 'result' ->> 'healed')::int from tests.res_kept where k = 'brin sw'), (select (v -> 'result' ->> 'roll')::int + 3 from tests.res_kept where k = 'brin sw'), 'T106: and heals the roll plus the Fighter level');
select is(tests.hp('char:brin'), (select least(30, 10 + (v -> 'result' ->> 'healed')::int) from tests.res_kept where k = 'brin sw'), 'T106: Brin''s sheet shows the healing, never above the maximum');
select is((select v -> 'used' from tests.res_kept where k = 'brin sw'), '{"Second Wind": 1}'::jsonb, 'T106: one Second Wind is spent');
select is((select (details ->> 'roll')::int from feature_use_log where character_id = tests.u('char:brin') and feature = 'Second Wind'), (select (v -> 'result' ->> 'roll')::int from tests.res_kept where k = 'brin sw'), 'T106: the owner reads the use in the log, with the same roll');
select is((use_resource(tests.u('char:brin'), 'Action Surge') -> 'result' ->> 'note'), 'Logged: apply the effect by hand', 'T106: Action Surge is logged; its extra action is the player''s to take');
select throws_ok($$ select use_resource(tests.u('char:brin'), 'Action Surge') $$, '22023', 'Not enough Action Surge left', 'T106: a second Action Surge is refused');
select throws_ok($$ select use_resource(tests.u('char:brin'), 'Second Wind', 2) $$, '22023', 'Second Wind is used one at a time', 'T106: one use at a time');
select throws_ok($$ insert into feature_use_log (campaign_id, character_id, feature, kind, amount, used_after) values (tests.u('campaign'), tests.u('char:brin'), 'Second Wind', 'adjust', -1, 0) $$, '42501', null, 'T106: a player cannot write the log');
select throws_ok($$ select adjust_resource(tests.u('char:brin'), 'Second Wind', 0) $$, '42501', 'Only the DM can do that', 'T106: nor adjust a resource');
select throws_ok($$ select use_feature(tests.u('char:brin'), 'Second Wind', -1) $$, '42501', 'Only the DM can give uses back', 'T106: nor give uses back');
reset role;
select tests.act_as('roller');
select is((select count(*)::int from feature_use_log where character_id = tests.u('char:brin')), 0, 'T106: another player reads none of Brin''s log');
select throws_ok($$ select use_resource(tests.u('char:brin'), 'Second Wind') $$, '42501', 'You can only do that for your own character', 'T106: nor spends his uses');
reset role;
select throws_ok($$ update feature_use_log set amount = 9 where character_id = tests.u('char:brin') $$, 'P0001', 'This log is append-only: entries cannot be changed or deleted', 'T106: the log cannot be changed');
select throws_ok($$ delete from feature_use_log where character_id = tests.u('char:brin') $$, 'P0001', 'This log is append-only: entries cannot be changed or deleted', 'T106: or emptied');

-- in a combat that has not ended, the roll is logged but the healing waits for the combat screen
insert into combats (id, campaign_id, name, status) values (tests.u('combat:resources'), tests.u('campaign'), 'Resource test', 'active');
insert into combatants (combat_id, kind, character_id, name, side, hp_current, hp_max, ac) values (tests.u('combat:resources'), 'character', tests.u('char:brin'), 'Brin', 'party', 10, 30, 16);
insert into tests.res_kept values ('brin hp', to_jsonb(tests.hp('char:brin')));
select tests.act_as('player');
insert into tests.res_kept values ('brin sw2', use_resource(tests.u('char:brin'), 'Second Wind'));
select is((select v -> 'result' ->> 'applied' from tests.res_kept where k = 'brin sw2'), 'false', 'T106: Second Wind in a combat is rolled and logged');
select is(tests.hp('char:brin'), (select v::text::int from tests.res_kept where k = 'brin hp'), 'T106: but the sheet is not healed behind the combat''s back');
reset role;
update combats set status = 'ended' where id = tests.u('combat:resources');

-- a short rest gives both back to a level 3 Fighter (one Second Wind and the Action Surge)
select tests.act_as('dm');
select lives_ok($$ select simple_short_rest(tests.u('char:brin')) $$, 'T106: the DM gives Brin a short rest');
select is(tests.used('char:brin'), '{"Second Wind": 1}'::jsonb, 'T106: one Second Wind and the Action Surge come back');
select is(adjust_resource(tests.u('char:brin'), 'Second Wind', 0, 'Misclick'), '{}'::jsonb, 'T106: the DM sets Second Wind to none spent');
select is((select details from feature_use_log where character_id = tests.u('char:brin') and kind = 'adjust'), '{"before": 1, "note": "Misclick"}'::jsonb, 'T106: the adjustment is logged with the note');
select throws_ok($$ select adjust_resource(tests.u('char:brin'), 'Second Wind', 3) $$, '22023', 'Second Wind has 2 uses: set 0 to 2 spent', 'T106: within the maximum');
reset role;

-- Arcane Recovery: after a short rest, slots of a combined level up to half the Wizard level (round up), once
select tests.act_as('player');
select throws_ok($$ select use_resource(tests.u('char:wyn'), 'Arcane Recovery', 1, '{"slots":[1]}') $$, '22023', 'Arcane Recovery is used when you finish a Short Rest', 'T106: Arcane Recovery needs a short rest first');
reset role;
select tests.act_as('dm');
select lives_ok($$ select simple_short_rest(tests.u('char:wyn')) $$, 'T106: the DM gives Wyn a short rest');
reset role;
select tests.act_as('player');
select throws_ok($$ select use_resource(tests.u('char:wyn'), 'Arcane Recovery', 1, '{"slots":[2,1]}') $$, '22023', 'Arcane Recovery recovers slots with a combined level of at most 2 (chosen: 3)', 'T106: a level 3 Wizard recovers at most 2 levels of slots');
select throws_ok($$ select use_resource(tests.u('char:wyn'), 'Arcane Recovery', 1, '{"slots":[6]}') $$, '22023', 'Arcane Recovery cannot recover a slot of level 6 or higher', 'T106: never a slot of level 6 or higher');
select throws_ok($$ select use_resource(tests.u('char:wyn'), 'Arcane Recovery', 1, '{}') $$, '22023', 'Choose at least one expended spell slot to recover', 'T106: the slots are chosen');
select is((use_resource(tests.u('char:wyn'), 'Arcane Recovery', 1, '{"slots":[1,1]}') -> 'result' -> 'slots'), '[1, 1]'::jsonb, 'T106: Wyn recovers two level 1 slots');
select is(tests.slots('char:wyn'), '{1,1,0}'::int[], 'T106: two level 1 slots are back');
select throws_ok($$ select use_resource(tests.u('char:wyn'), 'Arcane Recovery', 1, '{"slots":[2]}') $$, '22023', 'Not enough Arcane Recovery left', 'T106: once until a long rest');
reset role;
select tests.act_as('dm');
select lives_ok($$ select simple_short_rest(tests.u('char:wyn')) $$, 'T106: another short rest');
select is(tests.used('char:wyn'), '{"Arcane Recovery": 1}'::jsonb, 'T106: does not give Arcane Recovery back');
select lives_ok($$ select simple_long_rest(tests.u('char:wyn')) $$, 'T106: a long rest');
select is(tests.used('char:wyn'), '{}'::jsonb, 'T106: does');
reset role;

-- Uncanny Metabolism: every Focus Point back, and the Martial Arts die plus the Monk level in hit points
select tests.act_as('player');
select is(use_resource(tests.u('char:moss'), 'Monk’s Focus', 2) -> 'used', '{"Monk’s Focus": 2}'::jsonb, 'T106: Moss spends both Focus Points');
insert into tests.res_kept values ('moss um', use_resource(tests.u('char:moss'), 'Uncanny Metabolism'));
select is((select v -> 'used' from tests.res_kept where k = 'moss um'), '{"Uncanny Metabolism": 1}'::jsonb, 'T106: Uncanny Metabolism gives every Focus Point back');
select is(tests.hp('char:moss'), (select 5 + (v -> 'result' ->> 'roll')::int + 2 from tests.res_kept where k = 'moss um'), 'T106: and heals the d6 roll plus the Monk level');

-- Magical Cunning: Pact Magic slots back, at most half the maximum (round up)
select is((use_resource(tests.u('char:vex'), 'Magical Cunning') -> 'result' ->> 'regained')::int, 1, 'T106: a level 2 Warlock with both slots spent gets one back');
select is(tests.slots('char:vex'), '{1,0,0}'::int[], 'T106: one Pact Magic slot is spent now');
reset role;

-- T107: the rest flow (P6-3, 0044). Requests and the rest log are read by the DM and by the players whose characters
-- rest; nobody writes them directly. rest_finish (service role only) moves the clock, writes what the engine worked out
-- and gives back slots, feature uses and effects as the rest allows, in one step.
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
insert into characters (id, campaign_id, owner_id, name, xp, level_applied, sheet, exhaustion) values
  (tests.u('char:rest:ann'), tests.u('campaign'), tests.u('user:player'), 'Annet', 900, 3, '{"className":"Fighter","abilityScores":{"con":14},"hp":{"current":8,"max":30,"temp":5},"hitDice":{"die":"d10","total":3,"spent":1}}', 2),
  (tests.u('char:rest:cai'), tests.u('campaign'), tests.u('user:player'), 'Cai', 0, 1, '{"className":"Fighter","hp":{"current":0,"max":12,"temp":0},"hitDice":{"die":"d10","total":1,"spent":0}}', 0),
  (tests.u('char:rest:lone'), tests.u('campaign'), tests.u('user:roller'), 'Lone', 0, 1, '{"className":"Fighter","hp":{"current":4,"max":12,"temp":0},"hitDice":{"die":"d10","total":1,"spent":1}}', 0);
insert into party_groups (id, campaign_id, name) values (tests.u('group:rest'), tests.u('campaign'), 'The Lanterns');
insert into party_group_members (group_id, character_id, campaign_id) values
  (tests.u('group:rest'), tests.u('char:rest:ann'), tests.u('campaign')),
  (tests.u('group:rest'), tests.u('char:rest:cai'), tests.u('campaign'));
insert into character_spell_state (character_id, campaign_id, slots_used, concentration, prepare_open) values
  (tests.u('char:rest:ann'), tests.u('campaign'), '{2,1,0,0,0,0,0,0,0}', '{"spell":"Bless","slotLevel":1}', false);
insert into character_feature_uses (character_id, campaign_id, used) values
  (tests.u('char:rest:ann'), tests.u('campaign'), '{"Second Wind": 2, "Action Surge": 1}');
insert into effects (character_id, name, stat, mode, value, duration) values
  (tests.u('char:rest:ann'), 'Until a short rest', 'str', 'add', 1, '{"kind":"rest","rest":"short"}'),
  (tests.u('char:rest:ann'), 'Until a long rest', 'dex', 'add', 1, '{"kind":"rest","rest":"long"}');
create table tests.rest_kept (k text primary key, v bigint);
grant select on tests.rest_kept to authenticated, service_role;
insert into tests.rest_kept select 'clock', game_seconds from campaigns where id = tests.u('campaign');
create function tests.rest_clock() returns bigint language sql stable security definer set search_path = public as $$
  select game_seconds - (select v from tests.rest_kept where k = 'clock') from campaigns where id = tests.u('campaign')
$$;
grant execute on function tests.rest_clock() to authenticated, service_role;
insert into rest_requests (id, campaign_id, group_id, kind, requested_by, status, members, started_at_seconds) values
  (tests.u('rest:short'), tests.u('campaign'), tests.u('group:rest'), 'short', tests.u('user:player'), 'awaiting_choices',
   array[tests.u('char:rest:ann'), tests.u('char:rest:cai')], (select v from tests.rest_kept where k = 'clock'));
insert into rest_requests (id, campaign_id, character_id, kind, requested_by, members) values
  (tests.u('rest:lone'), tests.u('campaign'), tests.u('char:rest:lone'), 'long', tests.u('user:roller'), array[tests.u('char:rest:lone')]);

-- the setting
select tests.act_as('dm');
select lives_ok($$ select set_campaign_setting(tests.u('campaign'), 'playersMayShortRestFreely', 'true') $$, 'T107: the DM lets players take short rests freely');
select throws_ok($$ select set_campaign_setting(tests.u('campaign'), 'playersMayShortRestFreely', '"yes"') $$, '22023', 'That is not a valid value for the setting playersMayShortRestFreely', 'T107: the setting is on or off');
select is((select count(*)::int from rest_requests where id in (tests.u('rest:short'), tests.u('rest:lone'))), 2, 'T107: the DM reads every request');
select throws_ok($$ select rest_finish(tests.u('rest:short'), tests.u('user:dm'), false, 3600, '{}') $$, '42501', null, 'T107: not even the DM ends a rest directly (the Edge Function does)');
select throws_ok($$ select move_clock(tests.u('campaign'), 60, 'sneaky') $$, '42501', null, 'T107: move_clock is not callable');
select is(advance_clock(tests.u('campaign'), 60, 'Waiting') - (select v from tests.rest_kept where k = 'clock'), 60::bigint, 'T107: advance_clock still moves the clock for the DM');
reset role;
update tests.rest_kept set v = v + 60 where k = 'clock';
update rest_requests set started_at_seconds = started_at_seconds + 60 where id = tests.u('rest:short');

select tests.act_as('player');
select is((select count(*)::int from rest_requests where id = tests.u('rest:short')), 1, 'T107: a player reads their group''s request');
select is((select count(*)::int from rest_requests where id = tests.u('rest:lone')), 0, 'T107: but not another player''s');
select throws_ok($$ insert into rest_requests (campaign_id, group_id, kind, requested_by) values (tests.u('campaign'), tests.u('group:rest'), 'long', tests.u('user:player')) $$, '42501', null, 'T107: players cannot write requests');
select throws_ok($$ update rest_requests set status = 'completed' where id = tests.u('rest:short') $$, '42501', null, 'T107: nor change them');
select throws_ok($$ select rest_finish(tests.u('rest:short'), tests.u('user:player'), false, 3600, '{}') $$, '42501', null, 'T107: nor end a rest');
select throws_ok($$ select advance_clock(tests.u('campaign'), 3600, 'Nap') $$, '42501', 'Only the DM can do that', 'T107: nor move the clock');
reset role;
select tests.act_as('roller');
select is((select count(*)::int from rest_requests where id = tests.u('rest:lone')), 1, 'T107: a lone character''s owner reads their request');
select is((select count(*)::int from rest_requests where id = tests.u('rest:short')), 0, 'T107: and not the group''s');
reset role;
select tests.act_as('outsider');
select is((select count(*)::int from rest_requests), 0, 'T107: an outsider reads no requests');
select is(realtime_can_read('rests:' || tests.u('campaign')), false, 'T107: nor listens for them');
reset role;
select tests.act_as('roller');
select is(realtime_can_read('rests:' || tests.u('campaign')), true, 'T107: a member listens on rests:<campaign>');
reset role;

-- a short rest: the engine's hit points and dice; feature uses and short-rest effects back; the clock moves an hour
select tests.act_as_service();
select is((rest_finish(tests.u('rest:short'), tests.u('user:dm'), false, 3600, jsonb_build_object(
  tests.u('char:rest:ann')::text, '{"name":"Annet","benefit":"short","hp":16,"temp":5,"hitDiceSpent":2,"exhaustion":2,"healed":8}'::jsonb,
  tests.u('char:rest:cai')::text, '{"name":"Cai","benefit":"none","reason":"To start a Short Rest, you must have at least 1 Hit Point."}'::jsonb))).clock_advanced_seconds, 3600::bigint, 'T107: the service role ends the short rest; the clock moves 1 hour');
reset role;
select is(tests.rest_clock(), 3600::bigint, 'T107: the campaign clock is an hour later');
select is((select reason from game_clock_events where campaign_id = tests.u('campaign') and to_seconds = (select game_seconds from campaigns where id = tests.u('campaign'))), 'Short rest', 'T107: the clock event says why');
select is((select sheet -> 'hp' from characters where id = tests.u('char:rest:ann')), '{"current":16,"max":30,"temp":5}'::jsonb, 'T107: Annet''s hit points are as the engine worked out');
select is((select (sheet -> 'hitDice' ->> 'spent')::int from characters where id = tests.u('char:rest:ann')), 2, 'T107: and one more Hit Point Die is spent');
select is((select exhaustion from characters where id = tests.u('char:rest:ann')), 2, 'T107: a short rest leaves Exhaustion');
select is((select used from character_feature_uses where character_id = tests.u('char:rest:ann')), '{"Second Wind": 1}'::jsonb, 'T107: one Second Wind and the Action Surge come back');
select is((select slots_used[1:2] from character_spell_state where character_id = tests.u('char:rest:ann')), '{2,1}'::int[], 'T107: a short rest leaves a non-Warlock''s spell slots');
select is((select array_agg(name order by name) from effects where character_id = tests.u('char:rest:ann')), array['Until a long rest'], 'T107: effects that last until a short rest end');
select is((select results -> tests.u('char:rest:ann')::text -> 'resourcesRestored' from rest_log where request_id = tests.u('rest:short')), '["Action Surge", "Second Wind"]'::jsonb, 'T107: the log names what came back');
select is((select results -> tests.u('char:rest:cai')::text ->> 'benefit' from rest_log where request_id = tests.u('rest:short')), 'none', 'T107: Cai, at 0 Hit Points, is logged with no benefit');
select is((select count(*)::int from rest_events where character_id = tests.u('char:rest:cai')), 0, 'T107: and nothing is written for Cai');
select is((select kind from rest_events where character_id = tests.u('char:rest:ann') order by created_at desc limit 1), 'short', 'T107: Annet''s rest is a short rest for Arcane Recovery''s check');
select is((select status from rest_requests where id = tests.u('rest:short')), 'completed', 'T107: the request is completed');
select tests.act_as_service();
select throws_ok($$ select rest_finish(tests.u('rest:short'), tests.u('user:dm'), false, 3600, '{}') $$, '22023', 'This rest has already ended', 'T107: a rest ends once');
reset role;

-- a long rest without moving the clock: everything back, Exhaustion down one, prepared spells open
insert into rest_requests (id, campaign_id, group_id, kind, requested_by, status, move_clock, members, started_at_seconds) values
  (tests.u('rest:long'), tests.u('campaign'), tests.u('group:rest'), 'long', tests.u('user:dm'), 'approved', false,
   array[tests.u('char:rest:ann'), tests.u('char:rest:cai')], (select game_seconds from campaigns where id = tests.u('campaign')));
select tests.act_as_service();
select throws_ok($$ select rest_finish(tests.u('rest:long'), tests.u('user:dm'), false, 28800, jsonb_build_object(tests.u('char:rest:lone')::text, '{"benefit":"none"}'::jsonb)) $$, '22023', 'Only the characters who rested gain its benefits', 'T107: only the resting characters');
select throws_ok($$ select rest_finish(tests.u('rest:long'), tests.u('user:dm'), false, 28800, jsonb_build_object(tests.u('char:rest:ann')::text, '{"benefit":"long","hp":31,"temp":0,"hitDiceSpent":0,"exhaustion":1}'::jsonb)) $$, '22023', 'A result for Annet is out of range', 'T107: never above the Hit Point maximum');
select is((rest_finish(tests.u('rest:long'), tests.u('user:dm'), false, 28800, jsonb_build_object(
  tests.u('char:rest:ann')::text, '{"name":"Annet","benefit":"long","hp":30,"temp":0,"hitDiceSpent":0,"exhaustion":1}'::jsonb))).clock_moved, false, 'T107: the long rest is logged as not moving the clock');
reset role;
select is(tests.rest_clock(), 3600::bigint, 'T107: and the clock stays where it was');
select is((select sheet -> 'hp' from characters where id = tests.u('char:rest:ann')), '{"current":30,"max":30,"temp":0}'::jsonb, 'T107: full hit points, no Temporary Hit Points');
select is((select exhaustion from characters where id = tests.u('char:rest:ann')), 1, 'T107: Exhaustion drops by one level');
select is((select array[slots_used[1], slots_used[2]] from character_spell_state where character_id = tests.u('char:rest:ann')), '{0,0}'::int[], 'T107: every spell slot comes back');
select is((select concentration is null and prepare_open from character_spell_state where character_id = tests.u('char:rest:ann')), true, 'T107: Concentration ends and prepared spells can change until the list is next saved');
select is((select used from character_feature_uses where character_id = tests.u('char:rest:ann')), '{}'::jsonb, 'T107: every feature use comes back');
select is((select count(*)::int from effects where character_id = tests.u('char:rest:ann')), 0, 'T107: effects that last until a long rest end');
select is((select results -> tests.u('char:rest:ann')::text ->> 'concentrationEnded' from rest_log where request_id = tests.u('rest:long')), 'Bless', 'T107: the log says which Concentration ended');

-- an interrupted rest moves the clock by the time rested; a short rest cannot give a long rest's benefits
update rest_requests set status = 'approved', started_at_seconds = (select game_seconds from campaigns where id = tests.u('campaign')) where id = tests.u('rest:lone');
insert into rest_requests (id, campaign_id, character_id, kind, requested_by, status, members, started_at_seconds) values
  (tests.u('rest:lone2'), tests.u('campaign'), tests.u('char:rest:cai'), 'short', tests.u('user:dm'), 'approved', array[tests.u('char:rest:cai')], 0);
select tests.act_as_service();
select throws_ok($$ select rest_finish(tests.u('rest:lone2'), tests.u('user:dm'), false, 3600, jsonb_build_object(tests.u('char:rest:cai')::text, '{"benefit":"long","hp":12,"temp":0,"hitDiceSpent":0,"exhaustion":0}'::jsonb)) $$, '22023', 'A Short Rest cannot give the benefits of a Long Rest', 'T107: a short rest gives no long rest benefits');
select is((rest_finish(tests.u('rest:lone'), tests.u('user:dm'), true, 7200, jsonb_build_object(
  tests.u('char:rest:lone')::text, '{"name":"Lone","benefit":"short","hp":4,"temp":0,"hitDiceSpent":1,"exhaustion":0}'::jsonb),
  '{"results":[{"name":"Wolf","count":2}]}')).interrupted, true, 'T107: the DM interrupts the lone character''s long rest after 2 hours');
reset role;
select is(tests.rest_clock(), 3600::bigint + 7200, 'T107: the clock moves the 2 hours rested');
select is((select reason from game_clock_events where campaign_id = tests.u('campaign') and to_seconds = (select game_seconds from campaigns where id = tests.u('campaign'))), 'Long rest (interrupted)', 'T107: and says it was interrupted');
select is((select status from rest_requests where id = tests.u('rest:lone')), 'interrupted', 'T107: the request is interrupted');

-- who reads the log; nobody changes it
select tests.act_as('player');
select is((select count(*)::int from rest_log where campaign_id = tests.u('campaign')), 2, 'T107: a player reads the log rows for their characters');
select throws_ok($$ insert into rest_log (campaign_id, kind, started_at_seconds, ended_at_seconds, clock_moved, character_ids, results) values (tests.u('campaign'), 'long', 0, 0, false, '{}', '{}') $$, '42501', null, 'T107: and cannot write it');
reset role;
select tests.act_as('roller');
select is((select encounter from rest_log where campaign_id = tests.u('campaign')), '{"results":[{"name":"Wolf","count":2}]}'::jsonb, 'T107: the lone character''s owner reads only their rest, with the encounter rolled');
reset role;
select tests.act_as('dm');
select is((select count(*)::int from rest_log where campaign_id = tests.u('campaign')), 3, 'T107: the DM reads every rest');
reset role;
select tests.act_as('outsider');
select is((select count(*)::int from rest_log), 0, 'T107: an outsider reads none');
reset role;
select throws_ok($$ update rest_log set interrupted = false where request_id = tests.u('rest:lone') $$, 'P0001', 'This log is append-only: entries cannot be changed or deleted', 'T107: the log cannot be changed');
select throws_ok($$ delete from rest_log where request_id = tests.u('rest:lone') $$, 'P0001', 'This log is append-only: entries cannot be changed or deleted', 'T107: or emptied');

-- the table's own checks
insert into rest_requests (campaign_id, group_id, kind, requested_by, members) values (tests.u('campaign'), tests.u('group:rest'), 'short', tests.u('user:player'), '{}');
select throws_ok($$ insert into rest_requests (campaign_id, group_id, kind, requested_by) values (tests.u('campaign'), tests.u('group:rest'), 'long', tests.u('user:player')) $$, '23505', null, 'T107: one open request per group');
select throws_ok($$ insert into rest_requests (campaign_id, group_id, kind, requested_by) values (tests.u('campaign'), tests.u('p42:foreign'), 'long', tests.u('user:player')) $$, '22023', 'That group is not in this campaign', 'T107: a group of another campaign');
select throws_ok($$ insert into rest_requests (campaign_id, kind, requested_by) values (tests.u('campaign'), 'long', tests.u('user:player')) $$, '23514', null, 'T107: a request is for a group or a character');

-- T108: downtime (P6-4, 0045). The DM opens a period, which moves the clock by its days (after acknowledging other
-- groups' business); a player proposes an activity for their own character; the DM approves it with a cost, charged
-- once through the ledger; the player spends days within the period's budget; the check is a P4-6 check request,
-- rolled by the service role; completing stores the roll with the outcome. Nobody writes the tables directly.
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
insert into characters (id, campaign_id, owner_id, name, xp, level_applied, sheet) values
  (tests.u('char:dt:ann'), tests.u('campaign'), tests.u('user:player'), 'Dara', 0, 1, '{"className":"Fighter"}'),
  (tests.u('char:dt:bo'), tests.u('campaign'), tests.u('user:roller'), 'Bo', 0, 1, '{"className":"Fighter"}');
update wallets set gp = 60 where owner_type = 'character' and owner_id = tests.u('char:dt:ann');
insert into combats (id, campaign_id, name, status) values (tests.u('combat:dt'), tests.u('campaign'), 'Ambush at the ford', 'active');
create table tests.dt_kept (k text primary key, v text);
grant select on tests.dt_kept to authenticated, service_role;
insert into tests.dt_kept select 'clock', game_seconds::text from campaigns where id = tests.u('campaign');

-- opening a period
select tests.act_as('player');
select throws_ok($$ select open_period(tests.u('campaign'), 'Winter', 10) $$, '42501', 'Only the DM can do that', 'T108: a player cannot open a downtime period');
reset role;
select tests.act_as('dm');
select ok('The combat “Ambush at the ford” is under way.' = any (downtime_clock_warnings(tests.u('campaign'))), 'T108: the DM is warned about a combat under way');
select throws_like($$ select open_period(tests.u('campaign'), 'Winter', 10) $$, 'Moving the clock now cuts across other groups:%', 'T108: opening a period with others busy needs an acknowledgement');
select throws_ok($$ select open_period(tests.u('campaign'), 'Winter', 0, true, true) $$, '22023', 'A downtime period lasts from 1 to 365 days', 'T108: a period lasts at least a day');
select lives_ok($$ select open_period(tests.u('campaign'), 'Winter', 10, true, true) $$, 'T108: the DM acknowledges and opens a 10-day period');
select is((select game_seconds - (select v::bigint from tests.dt_kept where k = 'clock') from campaigns where id = tests.u('campaign')), 864000::bigint, 'T108: the clock moved 10 days');
select is((select reason from game_clock_events where campaign_id = tests.u('campaign') and to_seconds = (select game_seconds from campaigns where id = tests.u('campaign'))), 'Downtime: Winter', 'T108: the clock event says why');
select throws_ok($$ select open_period(tests.u('campaign'), 'Spring', 5, false) $$, '23505', 'Close the open downtime period first', 'T108: one open period at a time');
reset role;
insert into tests.dt_kept select 'period', id::text from downtime_periods where campaign_id = tests.u('campaign') and status = 'open';

select tests.act_as('roller');
select is((select count(*)::int from downtime_periods where id = (select v::uuid from tests.dt_kept where k = 'period')), 1, 'T108: members read the period');
select is(realtime_can_read('downtime:' || tests.u('campaign')), true, 'T108: and listen on downtime:<campaign>');
reset role;
select tests.act_as('outsider');
select is((select count(*)::int from downtime_periods), 0, 'T108: an outsider reads no periods');
select is(realtime_can_read('downtime:' || tests.u('campaign')), false, 'T108: nor listens');
reset role;

-- proposing
select tests.act_as('player');
select throws_ok(format($$ select propose_activity(%L, tests.u('char:dt:bo'), 'training', 'Steal Bo''s days') $$, (select v from tests.dt_kept where k = 'period')), '42501', 'You can only propose activities for your own characters', 'T108: a player cannot propose for another player''s character');
select throws_ok(format($$ select propose_activity(%L, tests.u('char:dt:ann'), 'training', 'Too long', '', 11) $$, (select v from tests.dt_kept where k = 'period')), '22023', 'Propose from 1 to 10 days (the length of the period)', 'T108: nor for more days than the period has');
select throws_ok(format($$ select propose_activity(%L, tests.u('char:dt:ann'), 'sleeping', 'Nap', '', 1) $$, (select v from tests.dt_kept where k = 'period')), '23514', null, 'T108: the kind is one of the five');
select lives_ok(format($$ select propose_activity(%L, tests.u('char:dt:ann'), 'training', 'Learn the lute', 'Lessons with Mother Ilse', 7) $$, (select v from tests.dt_kept where k = 'period')), 'T108: Dara proposes 7 days of training');
select lives_ok(format($$ select propose_activity(%L, tests.u('char:dt:ann'), 'work', 'Odd jobs', '', 4) $$, (select v from tests.dt_kept where k = 'period')), 'T108: and 4 days of work');
select throws_ok($$ insert into downtime_activities (campaign_id, period_id, character_id, kind, title, days_required) select campaign_id, id, tests.u('char:dt:ann'), 'custom', 'Sneak', 1 from downtime_periods where status = 'open' and campaign_id = tests.u('campaign') $$, '42501', null, 'T108: players cannot write activities directly');
reset role;
insert into tests.dt_kept select 'lute', id::text from downtime_activities where title = 'Learn the lute' and character_id = tests.u('char:dt:ann');
insert into tests.dt_kept select 'jobs', id::text from downtime_activities where title = 'Odd jobs' and character_id = tests.u('char:dt:ann');

select tests.act_as('player');
select throws_ok(format($$ select approve_activity(%L, 7, '{"gp":50}') $$, (select v from tests.dt_kept where k = 'lute')), '42501', 'Only the DM can do that', 'T108: a player cannot approve an activity');
select throws_ok(format($$ select spend_days(%L, 1) $$, (select v from tests.dt_kept where k = 'lute')), '22023', 'Days can only be spent on an approved activity', 'T108: nor spend days on one not yet approved');
select throws_ok(format($$ update downtime_activities set status = 'approved' where id = %L $$, (select v from tests.dt_kept where k = 'lute')), '42501', null, 'T108: nor change it directly');
reset role;
select tests.act_as('roller');
select is((select count(*)::int from downtime_activities where character_id = tests.u('char:dt:ann')), 0, 'T108: another player does not read Dara''s activities');
select throws_ok(format($$ select spend_days(%L, 1) $$, (select v from tests.dt_kept where k = 'lute')), '42501', 'Only the DM can do that', 'T108: nor touches them');
select throws_ok(format($$ select cancel_activity(%L) $$, (select v from tests.dt_kept where k = 'lute')), '42501', 'Only the DM can do that', 'T108: nor cancels them');
reset role;

-- approving: the cost is charged once, through the ledger
select tests.act_as('dm');
select is((select count(*)::int from downtime_activities where character_id = tests.u('char:dt:ann')), 2, 'T108: the DM reads every activity');
select throws_ok(format($$ select approve_activity(%L, 7, '{"gp":500}') $$, (select v from tests.dt_kept where k = 'lute')), '22023', 'Not enough coins: the wallet holds less than that', 'T108: a cost the wallet cannot pay is refused');
select is((select status from downtime_activities where id = (select v::uuid from tests.dt_kept where k = 'lute')), 'proposed', 'T108: and the activity stays proposed');
select throws_ok(format($$ select approve_activity(%L, 7, '{"gp":50}', '{"skill":"juggling","dc":12}') $$, (select v from tests.dt_kept where k = 'lute')), '22023', 'Choose a skill or an ability for the check', 'T108: the check is on a real skill');
select is((approve_activity((select v::uuid from tests.dt_kept where k = 'lute'), 7, '{"gp":50}', '{"skill":"performance","dc":12,"showOdds":true}')).status, 'approved', 'T108: the DM approves the training: 7 days, 50 gp, a DC 12 Performance check');
select throws_ok(format($$ select approve_activity(%L, 7, '{"gp":50}') $$, (select v from tests.dt_kept where k = 'lute')), '22023', 'Only a proposed activity can be approved', 'T108: approving twice is refused, so the cost is charged once');
select is((approve_activity((select v::uuid from tests.dt_kept where k = 'jobs'), 4, '{"gp":0}')).cost, '{}'::jsonb, 'T108: work can be free');
reset role;
select is((select gp from wallets where owner_type = 'character' and owner_id = tests.u('char:dt:ann')), 10, 'T108: Dara''s wallet paid 50 gp, once');
select is((select count(*)::int from ledger where target_id = tests.u('char:dt:ann') and note = 'Downtime: Learn the lute'), 1, 'T108: one ledger entry records it');
select is((select amount ->> 'gp' from ledger where target_id = tests.u('char:dt:ann') and note = 'Downtime: Learn the lute'), '-50', 'T108: for -50 gp');

-- spending days: never more than the activity needs, nor than the period has
select tests.act_as('player');
select throws_ok(format($$ select spend_days(%L, 8) $$, (select v from tests.dt_kept where k = 'lute')), '22023', 'That is more days than the activity needs (7 left)', 'T108: no more days than the activity needs');
select is((spend_days((select v::uuid from tests.dt_kept where k = 'lute'), 7)).days_done, 7, 'T108: Dara spends 7 days on the training');
select throws_ok(format($$ select spend_days(%L, 4) $$, (select v from tests.dt_kept where k = 'jobs')), '22023', 'Only 3 days of downtime left for this character', 'T108: 7 of 10 days are spent, so 4 more do not fit');
select is((spend_days((select v::uuid from tests.dt_kept where k = 'jobs'), 3)).status, 'in_progress', 'T108: 3 more do');
select throws_ok(format($$ select request_activity_check(%L) $$, (select v from tests.dt_kept where k = 'lute')), '42501', 'Only the DM can do that', 'T108: a player cannot ask for the check');
select throws_ok(format($$ select complete_activity(%L) $$, (select v from tests.dt_kept where k = 'lute')), '42501', 'Only the DM can do that', 'T108: nor complete the activity');
select throws_ok(format($$ select cancel_activity(%L) $$, (select v from tests.dt_kept where k = 'lute')), '42501', 'Only the DM can cancel an approved activity', 'T108: nor cancel it once approved');
reset role;

-- the check, through a P4-6 check request, then completing
select tests.act_as('dm');
select throws_ok(format($$ select complete_activity(%L) $$, (select v from tests.dt_kept where k = 'jobs')), '22023', 'The days are not done yet (1 left)', 'T108: an activity is completed once its days are done');
select throws_ok(format($$ select complete_activity(%L) $$, (select v from tests.dt_kept where k = 'lute')), '22023', 'Ask for the check first', 'T108: an activity with a check needs the check');
select lives_ok(format($$ select request_activity_check(%L) $$, (select v from tests.dt_kept where k = 'lute')), 'T108: the DM asks for the Performance check');
select throws_ok(format($$ select complete_activity(%L) $$, (select v from tests.dt_kept where k = 'lute')), '22023', 'Waiting for the check to be rolled', 'T108: completing waits for the roll');
select is((select dc from check_requests where id = (select check_request_id from downtime_activities where id = (select v::uuid from tests.dt_kept where k = 'lute'))), 12, 'T108: the check request has the DC');
reset role;
select tests.act_as('player');
select is((select prompt from my_check_requests(tests.u('campaign')) where id = (select check_request_id from downtime_activities where id = (select v::uuid from tests.dt_kept where k = 'lute'))), 'Downtime: Learn the lute', 'T108: the player sees the check offered to Dara');
reset role;
select tests.act_as_service();
select lives_ok($$ select roll_for_request(tests.u('user:player'), (select check_request_id from downtime_activities where id = (select v::uuid from tests.dt_kept where k = 'lute')), tests.u('char:dt:ann'), 'Performance', 3, 'normal', '[{"label":"Charisma","value":3}]') $$, 'T108: the roll Edge Function rolls it (here, the service role)');
reset role;
select tests.act_as('dm');
select is((complete_activity((select v::uuid from tests.dt_kept where k = 'lute'), 'Dara plays at the Gilded Goose', '{"name":"Lute","quantity":1}')).status, 'completed', 'T108: the DM completes the training');
reset role;
select is((select (outcome -> 'check' ->> 'total')::int from downtime_activities where id = (select v::uuid from tests.dt_kept where k = 'lute')),
          (select r.total from rolls r join check_answers a on a.roll_id = r.id where a.character_id = tests.u('char:dt:ann')), 'T108: the outcome keeps the roll''s total');
select is((select outcome -> 'check' ->> 'dc' from downtime_activities where id = (select v::uuid from tests.dt_kept where k = 'lute')), '12', 'T108: and the DC');
select is((select outcome ->> 'note' from downtime_activities where id = (select v::uuid from tests.dt_kept where k = 'lute')), 'Dara plays at the Gilded Goose', 'T108: and the DM''s note');
select is((select count(*)::int from items i join entities e on e.id = i.entity_id where i.owner_id = tests.u('char:dt:ann') and e.name = 'Lute'), 1, 'T108: the lute is Dara''s');
select is((select status from check_requests where id = (select check_request_id from downtime_activities where id = (select v::uuid from tests.dt_kept where k = 'lute'))), 'closed', 'T108: the check request is closed');

-- closing
select tests.act_as('roller');
select lives_ok(format($$ select propose_activity(%L, tests.u('char:dt:bo'), 'research', 'Old maps') $$, (select v from tests.dt_kept where k = 'period')), 'T108: Bo proposes research');
reset role;
select tests.act_as('player');
select throws_ok(format($$ select close_period(%L) $$, (select v from tests.dt_kept where k = 'period')), '42501', 'Only the DM can do that', 'T108: a player cannot close the period');
reset role;
select tests.act_as('dm');
select is((close_period((select v::uuid from tests.dt_kept where k = 'period'))).status, 'closed', 'T108: the DM closes the period');
select is((select status from downtime_activities where title = 'Old maps' and character_id = tests.u('char:dt:bo')), 'cancelled', 'T108: Bo''s proposal still waiting is cancelled');
select throws_ok(format($$ select spend_days(%L, 1) $$, (select v from tests.dt_kept where k = 'jobs')), '22023', 'That downtime period is closed', 'T108: no days are spent after it closes');
select is((cancel_activity((select v::uuid from tests.dt_kept where k = 'jobs'))).status, 'cancelled', 'T108: the DM cancels the unfinished work');
select is((select gp from wallets where owner_type = 'character' and owner_id = tests.u('char:dt:ann')), 10, 'T108: cancelling gives no refund (app rule)');
reset role;

-- T109: ability paths (P6-5, 0046). A player asks for a path; the DM approves it (as a variant, pointing at a custom
-- spell) with hidden and revealed steps and secret notes; the player sees only revealed steps, through get_my_paths;
-- a check step is a P4-6 check request; completing the path adds the spell through the server and writes the log,
-- which nobody can change. Standard mode checks the class list and the level from the class table.
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
insert into srd_classes (id, name, source, data) values
  ('test-hierophant', 'Test Hierophant', 'srd-5.2', '{"id":"test-hierophant","firstSlotAt":{"1":1,"7":13}}');
insert into srd_spells (id, name, source, level, data) values
  ('test-regrowth', 'Test Regrowth', 'srd-5.2', 7, '{"id":"test-regrowth","level":7,"classes":["Test Hierophant"]}');
insert into custom_content (campaign_id, kind, name, definition) values
  (tests.u('campaign'), 'spell', 'Moonwell Mending', '{"level":7}');
insert into characters (id, campaign_id, owner_id, name, xp, level_applied, sheet) values
  (tests.u('char:pa:orla'), tests.u('campaign'), tests.u('user:player'), 'Orla', 0, 13,
   '{"className":"Test Hierophant","abilityScores":{"str":10,"dex":12,"con":14,"int":10,"wis":18,"cha":11},"spells":{"cantrips":["Guidance"],"prepared":["Bless"]}}'),
  (tests.u('char:pa:pell'), tests.u('campaign'), tests.u('user:player'), 'Pell', 0, 12, '{"className":"Test Hierophant"}'),
  (tests.u('char:pa:wen'), tests.u('campaign'), tests.u('user:roller'), 'Wen', 0, 13, '{"className":"Test Wizard"}');
create table tests.pa_kept (k text primary key, v text);
grant select on tests.pa_kept to authenticated, service_role;

-- asking
select tests.act_as('player');
select throws_ok($$ select request_path(tests.u('char:pa:wen'), '{"kind":"spell","ref":"Moonwell Mending"}') $$, '42501', 'Only the character''s player or the DM can ask for a path', 'T109: a player cannot ask for a path for someone else''s character');
select throws_ok($$ select request_path(tests.u('char:pa:orla'), '{"kind":"wish"}') $$, '22023', null, 'T109: the goal needs a known kind and what it is');
select lives_ok($$ select request_path(tests.u('char:pa:orla'), '{"kind":"spell","ref":"Moonwell Mending"}', 'Orla dreams of the moonwell') $$, 'T109: Orla''s player asks for the path to a spell');
select throws_ok($$ select request_path(tests.u('char:pa:orla'), '{"kind":"spell","ref":"  moonwell   mending"}') $$, '23505', 'That path has already been asked for: wait for the DM', 'T109: one pending request per goal');
select is((select count(*)::int from path_requests where character_id = tests.u('char:pa:orla')), 1, 'T109: the player reads their own request');
select throws_ok($$ select approve_request((select id from path_requests where character_id = tests.u('char:pa:orla'))) $$, '42501', 'Only the DM can do that', 'T109: a player cannot approve their own request');
select throws_ok($$ insert into paths (campaign_id, character_id, name, goal, reward) values (tests.u('campaign'), tests.u('char:pa:orla'), 'Mine', '{"kind":"custom","text":"x"}', '{"kind":"custom"}') $$, '42501', null, 'T109: nor write a path directly');
reset role;
insert into tests.pa_kept select 'request', id::text from path_requests where character_id = tests.u('char:pa:orla');
select tests.act_as('roller');
select is((select count(*)::int from path_requests where character_id = tests.u('char:pa:orla')), 0, 'T109: another player does not read the request');
reset role;

-- approving as a variant, with hidden steps and secrets
select tests.act_as('dm');
select is((approve_request((select v::uuid from tests.pa_kept where k = 'request'), $j${
  "name": "The moonwell road", "mode": "variant",
  "reward": {"kind": "add_spell", "params": {"spell": "Moonwell Mending"}},
  "requirements": [{"kind": "ability_min", "ability": "wis", "min": 16}],
  "steps": [
    {"kind": "visit_place", "title": "Find the moonwell", "state": "revealed"},
    {"kind": "dm_approval", "title": "Pay the hag's price", "dependsOn": ["#0"]},
    {"kind": "pass_check", "title": "Read the runes", "state": "revealed", "params": {"skill": "arcana", "dc": 1}},
    {"kind": "meet_npc", "title": "The aunt in the reeds", "optional": true}
  ],
  "dmNotes": "The hag is Orla's aunt", "hiddenDetails": {"twist": "the well remembers"}
}$j$::jsonb)).mode, 'variant', 'T109: the DM approves it as a variant');
select is((select status from path_requests where id = (select v::uuid from tests.pa_kept where k = 'request')), 'approved', 'T109: the request is approved');
reset role;
insert into tests.pa_kept select 'path', id::text from paths where character_id = tests.u('char:pa:orla');
insert into tests.pa_kept select 'step:' || position, id::text from path_steps where path_id = (select v::uuid from tests.pa_kept where k = 'path');
select is((select path_id from path_requests where id = (select v::uuid from tests.pa_kept where k = 'request')), (select v::uuid from tests.pa_kept where k = 'path'), 'T109: the request points at its path');

-- what the player sees
select tests.act_as('player');
select is(jsonb_array_length(get_my_paths(tests.u('char:pa:orla'))), 1, 'T109: the player sees the path');
select is((select string_agg(s ->> 'title', ' | ' order by (s ->> 'order')::int) from jsonb_array_elements(get_my_paths(tests.u('char:pa:orla')) -> 0 -> 'steps') s), 'Find the moonwell | Read the runes', 'T109: only the revealed steps');
select ok(get_my_paths(tests.u('char:pa:orla'))::text !~ '(hag|aunt|remembers|dmNotes|hiddenDetails)', 'T109: no hidden step, secret or DM note in what the player gets');
select is((get_my_paths(tests.u('char:pa:orla')) -> 0 -> 'requirements' -> 0 ->> 'actual'), '18', 'T109: the requirement results come with the actual score');
select is((select count(*)::int from paths) + (select count(*)::int from path_steps) + (select count(*)::int from path_secrets) + (select count(*)::int from path_audit), 0, 'T109: the player reads none of the path tables directly');
select throws_ok($$ select complete_path((select v::uuid from tests.pa_kept where k = 'path')) $$, '42501', 'Only the DM can do that', 'T109: a player cannot complete a path');
select throws_ok($$ select complete_step((select v::uuid from tests.pa_kept where k = 'step:0')) $$, '42501', 'Only the DM can do that', 'T109: nor a step');
select throws_ok($$ select reveal_step((select v::uuid from tests.pa_kept where k = 'step:1')) $$, '42501', 'Only the DM can do that', 'T109: nor reveal one');
select throws_ok($$ select get_paths_dm(tests.u('campaign')) $$, '42501', 'Only the DM can do that', 'T109: nor read the DM''s view');
select is(realtime_can_read('paths:' || tests.u('campaign')), true, 'T109: members listen on paths:<campaign>');
reset role;
select tests.act_as('roller');
select throws_ok($$ select get_my_paths(tests.u('char:pa:orla')) $$, '42501', null, 'T109: another player cannot see Orla''s paths');
reset role;

-- the steps
select tests.act_as('dm');
select is((get_paths_dm(tests.u('campaign'), tests.u('char:pa:orla')) -> 0 ->> 'dmNotes'), 'The hag is Orla''s aunt', 'T109: the DM reads the secrets');
select throws_ok($$ select complete_path((select v::uuid from tests.pa_kept where k = 'path')) $$, '22023', 'Some required steps are not done', 'T109: a path with steps left cannot be completed');
select throws_ok($$ select complete_step((select v::uuid from tests.pa_kept where k = 'step:1')) $$, '22023', 'Finish the steps this one waits on first', 'T109: a step waits on its dependencies');
select is((reveal_step((select v::uuid from tests.pa_kept where k = 'step:1'))).state, 'revealed', 'T109: the DM reveals the hag''s price');
select is((complete_step((select v::uuid from tests.pa_kept where k = 'step:0'), 'Found under the old oak')).state, 'done', 'T109: the DM ticks off the moonwell');
select lives_ok($$ select complete_step((select v::uuid from tests.pa_kept where k = 'step:1')) $$, 'T109: and the price, now that it can be');
select throws_ok($$ select complete_step((select v::uuid from tests.pa_kept where k = 'step:2')) $$, '22023', 'Ask for the check first', 'T109: a check step needs its check');
select lives_ok($$ select request_step_check((select v::uuid from tests.pa_kept where k = 'step:2')) $$, 'T109: the DM asks for the check (a P4-6 check request)');
select throws_ok($$ select complete_step((select v::uuid from tests.pa_kept where k = 'step:2')) $$, '22023', 'Waiting for the check to be rolled', 'T109: completing waits for the roll');
reset role;
insert into tests.pa_kept select 'check', check_request_id::text from path_steps where id = (select v::uuid from tests.pa_kept where k = 'step:2');
select tests.act_as('player');
select is((select string_agg(s ->> 'title', ' | ' order by (s ->> 'order')::int) from jsonb_array_elements(get_my_paths(tests.u('char:pa:orla')) -> 0 -> 'steps') s), 'Find the moonwell | Pay the hag''s price | Read the runes', 'T109: the revealed step now shows');
select is((select prompt from my_check_requests(tests.u('campaign')) where id = (select v::uuid from tests.pa_kept where k = 'check')), 'Path: The moonwell road: Read the runes', 'T109: the player sees the check');
reset role;
select tests.act_as_service();
select lives_ok($$ select roll_for_request(tests.u('user:player'), (select check_request_id from path_steps where id = (select v::uuid from tests.pa_kept where k = 'step:2')), tests.u('char:pa:orla'), 'Arcana', 5, 'normal', '[{"label":"Intelligence","value":5}]') $$, 'T109: the roll function rolls it');
reset role;
select tests.act_as('dm');
select is((select result -> 'check' ->> 'success' from path_steps where id = (select v::uuid from tests.pa_kept where k = 'step:2')), 'true', 'T109: the passed check completes the step by itself (P6-7) and keeps the check');
select is((select status from paths where id = (select v::uuid from tests.pa_kept where k = 'path')), 'ready', 'T109: every required step done: the path is ready (the optional one aside)');

-- completing adds the spell, through the server, and logs it
select is((complete_path((select v::uuid from tests.pa_kept where k = 'path'), 'The well answers')).status, 'completed', 'T109: the DM completes the path');
select is((select g from characters c, jsonb_array_elements(c.sheet -> 'spells' -> 'granted') g where c.id = tests.u('char:pa:orla')), jsonb_build_object('name', 'Moonwell Mending', 'source', 'custom', 'pathId', (select v::uuid from tests.pa_kept where k = 'path')), 'T109: Moonwell Mending is on Orla''s sheet');
select is((select details ->> 'spell' from path_audit where path_id = (select v::uuid from tests.pa_kept where k = 'path') and action = 'completed'), 'Moonwell Mending', 'T109: the log records the completion and the spell');
select throws_ok($$ select complete_path((select v::uuid from tests.pa_kept where k = 'path')) $$, '22023', 'Only an open path can be completed (this one is completed)', 'T109: once only');
select throws_ok($$ update path_audit set action = 'cancelled' $$, '42501', null, 'T109: the DM cannot change the log');
reset role;
select is((select string_agg(action, ',' order by id) from path_audit where character_id = tests.u('char:pa:orla')), 'requested,approved,step_revealed,step_completed,step_completed,step_check,step_completed,completed', 'T109: every change is in the log');
select throws_ok($$ update path_audit set details = '{}' where character_id = tests.u('char:pa:orla') $$, '42501', 'The path log cannot be changed', 'T109: not even the owner of the database changes the log');
select throws_ok($$ delete from path_audit where character_id = tests.u('char:pa:orla') $$, '42501', 'The path log cannot be changed', 'T109: nor deletes from it');

-- standard mode: the class list and the class table's level
select tests.act_as('dm');
select lives_ok($$ select create_path(tests.u('char:pa:pell'), '{"kind":"spell","ref":"Test Regrowth"}', '{"name":"Green road"}') $$, 'T109: the DM writes a standard path directly');
select is((select reward -> 'params' ->> 'spell' from paths where character_id = tests.u('char:pa:pell')), 'Test Regrowth', 'T109: a spell goal gives the spell as the reward by default');
select is((select status from paths where character_id = tests.u('char:pa:pell')), 'ready', 'T109: a path without steps is ready at once');
select throws_ok($$ select complete_path((select id from paths where character_id = tests.u('char:pa:pell'))) $$, '22023', 'A Test Hierophant learns Test Regrowth at level 13; this one is level 12', 'T109: standard mode waits for the level the class table gives');
select lives_ok($$ select create_path(tests.u('char:pa:wen'), '{"kind":"spell","ref":"Test Regrowth"}', '{}') $$, 'T109: a path for a class without the spell can be written');
select throws_ok($$ select complete_path((select id from paths where character_id = tests.u('char:pa:wen'))) $$, '22023', 'A Test Wizard cannot learn Test Regrowth', 'T109: but not completed in standard mode');
select lives_ok($$ select create_path(tests.u('char:pa:orla'), '{"kind":"spell","ref":"Test Regrowth"}', '{"requirements":[{"kind":"knows_spell","spell":"Moonwell Mending"},{"kind":"ability_min","ability":"cha","min":20}]}') $$, 'T109: a standard path for Orla, with requirements');
select throws_like($$ select complete_path((select id from paths where character_id = tests.u('char:pa:orla') and status = 'ready')) $$, 'Requirements not met:%ability_min%', 'T109: unmet requirements stop completion');
select lives_ok($$ select update_path((select id from paths where character_id = tests.u('char:pa:orla') and status = 'ready'), '{"requirements":[{"kind":"knows_spell","spell":"moonwell mending"}]}') $$, 'T109: the DM changes the requirements (the granted spell counts as known)');
select is((complete_path((select id from paths where character_id = tests.u('char:pa:orla') and status = 'ready'))).reward_result ->> 'source', 'srd', 'T109: Orla, level 13, learns Test Regrowth');
select is((select jsonb_array_length(sheet -> 'spells' -> 'granted') from characters where id = tests.u('char:pa:orla')), 2, 'T109: the sheet has both granted spells');
select is((select sheet -> 'spells' -> 'prepared' from characters where id = tests.u('char:pa:orla')), '["Bless"]'::jsonb, 'T109: the prepared list is untouched');

-- declining, and drafts
reset role;
select tests.act_as('roller');
select lives_ok($$ select request_path(tests.u('char:pa:wen'), '{"kind":"feature","text":"Speak with wolves"}') $$, 'T109: Wen''s player asks for a feature');
select lives_ok($$ select request_path(tests.u('char:pa:wen'), '{"kind":"custom","text":"A title in the Order"}') $$, 'T109: and something else');
reset role;
select tests.act_as('dm');
select is((decline_request((select id from path_requests where goal ->> 'text' = 'Speak with wolves'), 'Not in this campaign')).status, 'declined', 'T109: the DM declines one, with a note');
select is((approve_request((select id from path_requests where goal ->> 'text' = 'A title in the Order'), '{"name":"The Order"}', true)).status, 'requested', 'T109: and approves the other as a draft');
reset role;
select tests.act_as('roller');
select is((select decision_note from path_requests where goal ->> 'text' = 'Speak with wolves'), 'Not in this campaign', 'T109: the player reads the DM''s note');
select is(get_my_paths(tests.u('char:pa:wen')) ::text ~ 'The Order', false, 'T109: a draft is not shown to the player');
reset role;

-- T110: path screens (P6-6, 0047). The DM hides a step again or undoes one ticked off by mistake; templates are the
-- DM's; the player's path news is written from the log, read only by the character's player, never names a hidden
-- step, and says nothing about a draft.
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
insert into characters (id, campaign_id, owner_id, name, xp, level_applied, sheet) values
  (tests.u('char:pn:ivo'), tests.u('campaign'), tests.u('user:player'), 'Ivo', 0, 5, '{"className":"Test Hierophant"}');
select tests.act_as('dm');
select lives_ok($$ select create_path(tests.u('char:pn:ivo'), '{"kind":"custom","text":"A seat on the council"}', $j${
  "name": "Ivo road",
  "steps": [
    {"kind": "visit_place", "title": "First", "state": "revealed"},
    {"kind": "dm_approval", "title": "The secret grove"},
    {"kind": "meet_npc", "title": "Third", "state": "revealed", "dependsOn": ["#0"]}
  ]
}$j$::jsonb) $$, 'T110: the DM opens a path for Ivo, with a hidden step');
reset role;
insert into tests.pa_kept select 'pn:path', id::text from paths where character_id = tests.u('char:pn:ivo');
insert into tests.pa_kept select 'pn:step:' || position, id::text from path_steps where path_id = (select v::uuid from tests.pa_kept where k = 'pn:path');

-- the news
select tests.act_as('player');
select is((select string_agg(message, ' | ' order by message) from path_notices where character_id = tests.u('char:pn:ivo')), 'The DM opened a path for you: Ivo road.', 'T110: the player is told the path is open');
select throws_ok($$ insert into path_notices (campaign_id, character_id, kind, message) values (tests.u('campaign'), tests.u('char:pn:ivo'), 'completed', 'Path complete: everything.') $$, '42501', null, 'T110: the player cannot write news');
reset role;
select tests.act_as('roller');
select is((select count(*)::int from path_notices where character_id = tests.u('char:pn:ivo')), 0, 'T110: another player reads none of Ivo''s news');
select throws_ok($$ select mark_path_notices_seen(tests.u('char:pn:ivo')) $$, '42501', 'Only the character''s player can do that', 'T110: nor marks it seen');
reset role;

-- hiding and undoing
select tests.act_as('player');
select throws_ok($$ select hide_step((select v::uuid from tests.pa_kept where k = 'pn:step:0')) $$, '42501', 'Only the DM can do that', 'T110: a player cannot hide a step');
select throws_ok($$ select undo_step((select v::uuid from tests.pa_kept where k = 'pn:step:0')) $$, '42501', 'Only the DM can do that', 'T110: nor undo one');
reset role;
select tests.act_as('dm');
select is((hide_step((select v::uuid from tests.pa_kept where k = 'pn:step:0'))).state, 'hidden', 'T110: the DM hides a revealed step again');
select throws_ok($$ select hide_step((select v::uuid from tests.pa_kept where k = 'pn:step:1')) $$, '22023', 'Only a revealed step that has not started can be hidden', 'T110: a hidden step cannot be hidden');
select lives_ok($$ select reveal_step((select v::uuid from tests.pa_kept where k = 'pn:step:0')) $$, 'T110: and shows it again');
select lives_ok($$ select complete_step((select v::uuid from tests.pa_kept where k = 'pn:step:0')) $$, 'T110: the DM ticks off the first step');
select lives_ok($$ select complete_step((select v::uuid from tests.pa_kept where k = 'pn:step:2')) $$, 'T110: and the third, which waits on it');
select throws_ok($$ select undo_step((select v::uuid from tests.pa_kept where k = 'pn:step:0')) $$, '22023', 'Undo the steps that wait on this one first', 'T110: a step another done step waits on cannot be undone');
select is((undo_step((select v::uuid from tests.pa_kept where k = 'pn:step:2'))).state, 'revealed', 'T110: the third step is undone');
select is((select done_at from path_steps where id = (select v::uuid from tests.pa_kept where k = 'pn:step:2')), null, 'T110: undoing clears when it was done');
select throws_ok($$ select undo_step((select v::uuid from tests.pa_kept where k = 'pn:step:2')) $$, '22023', 'That step is not done', 'T110: a step not done cannot be undone');
reset role;
select is((select string_agg(action, ',' order by id) from path_audit where character_id = tests.u('char:pn:ivo')), 'created,step_hidden,step_revealed,step_completed,step_completed,step_undone', 'T110: hiding and undoing are in the log');

select tests.act_as('player');
select is((select string_agg(message, ' | ' order by message) from path_notices where character_id = tests.u('char:pn:ivo') and kind <> 'opened'), 'A new step on Ivo road: First. | A step on Ivo road is no longer done: Third. | Step done on Ivo road: First. | Step done on Ivo road: Third.', 'T110: the player is told of steps shown, done and undone');
select ok(not exists (select 1 from path_notices where message ~ 'secret grove'), 'T110: no news names a hidden step');
select is(mark_path_notices_seen(tests.u('char:pn:ivo')), 5, 'T110: the player marks the news seen');
select is((select count(*)::int from path_notices where character_id = tests.u('char:pn:ivo') and seen_at is null), 0, 'T110: none is left unseen');
reset role;

-- drafts say nothing
select tests.act_as('dm');
select lives_ok($$ select create_path(tests.u('char:pn:ivo'), '{"kind":"custom","text":"A hidden heir"}', '{"name":"The heir","steps":[{"kind":"visit_place","title":"The crypt"}]}', true) $$, 'T110: the DM writes a draft');
select lives_ok($$ select reveal_step((select id from path_steps where title = 'The crypt')) $$, 'T110: and reveals a step on it');
reset role;
select is((select count(*)::int from path_notices where character_id = tests.u('char:pn:ivo')), 5, 'T110: a draft writes no news');

-- templates
select tests.act_as('player');
select throws_ok($$ select save_path_template(tests.u('campaign'), 'Mine', '{}') $$, '42501', 'Only the DM can do that', 'T110: a player cannot save a template');
reset role;
select tests.act_as('dm');
select lives_ok($$ select save_path_template(tests.u('campaign'), 'Moonwell road', '{"mode":"variant","steps":[{"kind":"visit_place"}],"dmNotes":"secret","hiddenDetails":{"a":1}}') $$, 'T110: the DM saves a template');
select is((select definition from path_templates where name = 'Moonwell road'), '{"mode":"variant","steps":[{"kind":"visit_place"}]}'::jsonb, 'T110: without DM notes or hidden details');
select lives_ok($$ select save_path_template(tests.u('campaign'), 'moonwell ROAD', '{"mode":"standard"}') $$, 'T110: saving under the same name, in any case');
select is((select count(*)::int || ':' || min(definition ->> 'mode') from path_templates where campaign_id = tests.u('campaign')), '1:standard', 'T110: replaces it');
select throws_ok($$ select save_path_template(tests.u('campaign'), 'Broken', '{"steps":"many"}') $$, '22023', null, 'T110: a template is checked');
reset role;
select tests.act_as('player');
select is((select count(*)::int from path_templates), 0, 'T110: players read no templates');
select throws_ok($$ select delete_path_template((select id from path_templates limit 1)) $$, 'P0002', null, 'T110: nor find one to delete');
reset role;
select tests.act_as('dm');
select lives_ok($$ select delete_path_template((select id from path_templates where campaign_id = tests.u('campaign'))) $$, 'T110: the DM deletes the template');
select is((select count(*)::int from path_templates where campaign_id = tests.u('campaign')), 0, 'T110: it is gone');
reset role;

-- T111: path triggers (P6-7, 0048). Play events move paths on by themselves: an item given, the group entering a
-- region, a line said by an NPC, a level applied, a spell learned, a linked downtime activity finished, a check
-- passed. Steps complete in their dependency order, an event counts once, a hidden step waits for the DM to reveal
-- it, a step the DM undoes is not completed again by the same event, and nobody but the triggers writes events.
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
insert into characters (id, campaign_id, owner_id, name, xp, level_applied, sheet) values
  (tests.u('char:pt:ada'), tests.u('campaign'), tests.u('user:player'), 'Ada', 0, 5, '{"className":"Test Hierophant","spells":{"cantrips":[],"prepared":["Bless"]}}'),
  (tests.u('char:pt:bo'), tests.u('campaign'), tests.u('user:roller'), 'Bo', 0, 5, '{"className":"Test Hierophant"}'),
  (tests.u('char:pt:cy'), tests.u('campaign'), tests.u('user:player'), 'Cy', 0, 5, '{"className":"Test Hierophant"}');
insert into entities (id, campaign_id, type, name) values
  (tests.u('ent:pt:elder'), tests.u('campaign'), 'npc', 'Moonwell Elder');
insert into regions (id, map_id, name, cx, cy, radius) values
  (tests.u('region:pt:wood'), tests.u('map:visible'), 'Mourning Wood', 50, 50, 5);
insert into party_groups (id, campaign_id, name) values (tests.u('grp:pt'), tests.u('campaign'), 'The Menders');
insert into party_group_members (group_id, character_id, campaign_id) values
  (tests.u('grp:pt'), tests.u('char:pt:ada'), tests.u('campaign')),
  (tests.u('grp:pt'), tests.u('char:pt:bo'), tests.u('campaign')),
  (tests.u('grp:pt'), tests.u('char:pt:cy'), tests.u('campaign'));
create function tests.give(p_char uuid, p_name text) returns void language sql as $$
  with e as (insert into entities (campaign_id, type, name) values (tests.u('campaign'), 'item', p_name) returning id)
  insert into items (entity_id, campaign_id, kind, owner_type, owner_id) select id, tests.u('campaign'), 'quest', 'character', p_char from e
$$;
create function tests.pt_step(n int) returns uuid language sql as $$ select v::uuid from tests.pa_kept where k = 'pt:step:' || n $$;
create function tests.pt_state(n int) returns text language sql as $$ select state from path_steps where id = tests.pt_step(n) $$;
grant execute on function tests.pt_step(int), tests.pt_state(int) to authenticated, service_role;

select tests.act_as('dm');
select lives_ok($$ select create_path(tests.u('char:pt:ada'), '{"kind":"spell","ref":"Regrowth"}', $j${
  "name": "The Art of Mending", "mode": "variant",
  "steps": [
    {"kind": "visit_place", "title": "Reach the Mourning Wood", "state": "revealed", "params": {"place": "Mourning Wood"}},
    {"kind": "obtain_item", "title": "Bring a heartroot bloom", "state": "revealed", "params": {"item": " heartroot BLOOM "}, "dependsOn": ["#0"]},
    {"kind": "meet_npc", "title": "Find the Moonwell elder", "state": "revealed", "params": {"npc": "moonwell elder"}},
    {"kind": "reach_level", "title": "Grow stronger", "state": "revealed", "params": {"level": 6}},
    {"kind": "know_spell", "title": "Learn Guidance", "state": "revealed", "params": {"spell": "Guidance"}},
    {"kind": "downtime_days", "title": "Study", "state": "revealed", "params": {"days": 3}},
    {"kind": "pass_check", "title": "Read the runes", "state": "revealed", "params": {"skill": "arcana", "dc": 1}},
    {"kind": "obtain_item", "title": "The secret moonstone", "params": {"item": "Moonstone"}},
    {"kind": "defeat_monster", "title": "Face the hag", "state": "revealed", "params": {"monster": "Hag"}}
  ]
}$j$::jsonb) $$, 'T111: the DM writes a path with every kind of step (defeat_monster among them)');
select lives_ok($$ select create_path(tests.u('char:pt:bo'), '{"kind":"custom","text":"A walk"}', '{"name":"Bo''s walk","steps":[{"kind":"visit_place","state":"revealed","params":{"place":"mourning wood"}}]}') $$, 'T111: and a path for Bo, in the same group');
reset role;
insert into tests.pa_kept select 'pt:step:' || s.position, s.id::text from path_steps s join paths p on p.id = s.path_id where p.character_id = tests.u('char:pt:ada');

-- dependency order: the bloom comes first, the wood second; both complete, the wood first
select tests.give(tests.u('char:pt:ada'), 'Heartroot Bloom');
select is(tests.pt_state(1), 'revealed', 'T111: the bloom step waits for the step before it');
select is((select count(*)::int from path_events where character_id = tests.u('char:pt:ada') and kind = 'obtain_item'), 1, 'T111: the item is recorded as an event');
update party_groups set map_id = tests.u('map:visible'), region_id = tests.u('region:pt:wood') where id = tests.u('grp:pt');
select is(tests.pt_state(0) || ',' || tests.pt_state(1), 'done,done', 'T111: entering the Mourning Wood completes both steps');
select is((select string_agg(details ->> 'title', ' | ' order by id) from path_audit where character_id = tests.u('char:pt:ada') and action = 'step_completed' and details ->> 'auto' = 'true'), 'Reach the Mourning Wood | Bring a heartroot bloom', 'T111: in their dependency order');
select is((select result -> 'event' ->> 'text' from path_steps where id = tests.pt_step(0)), 'Entered Mourning Wood', 'T111: the step keeps the event that completed it');
select is((select s.state from path_steps s join paths p on p.id = s.path_id where p.character_id = tests.u('char:pt:bo')), 'done', 'T111: Bo, in the same group, gets his step too');
select is((select count(*)::int from path_events where character_id = tests.u('char:pt:cy')), 0, 'T111: Cy, on no path, gets no events');

-- duplicates change nothing
create table tests.pt_count as select count(*)::int n from path_audit where character_id = tests.u('char:pt:ada');
update party_groups set region_id = null where id = tests.u('grp:pt');
update party_groups set region_id = tests.u('region:pt:wood') where id = tests.u('grp:pt');
select tests.act_as('dm');
select force_move_item((select id from entities where name = 'Heartroot Bloom'), 'character', tests.u('char:pt:cy'));
select force_move_item((select id from entities where name = 'Heartroot Bloom'), 'character', tests.u('char:pt:ada'));
reset role;
select is((select count(*)::int from path_events where character_id = tests.u('char:pt:ada') and source in ('region', 'item')), 2, 'T111: entering the wood again, or getting the bloom back, is not a new event');
select is((select count(*)::int from path_audit where character_id = tests.u('char:pt:ada')), (select n from tests.pt_count), 'T111: and changes nothing on the path');

-- the other events
insert into dialogue_log (campaign_id, npc_entity_id, text, group_ids) values (tests.u('campaign'), tests.u('ent:pt:elder'), 'Welcome, menders.', array[tests.u('grp:pt')]);
select is((select result -> 'event' ->> 'text' from path_steps where id = tests.pt_step(2)), 'Heard Moonwell Elder speak', 'T111: the elder speaking to the group completes meet_npc');
update characters set level_applied = 5 where id = tests.u('char:pt:ada');
select is(tests.pt_state(3), 'revealed', 'T111: no new level, no event');
update characters set level_applied = 6 where id = tests.u('char:pt:ada');
select is(tests.pt_state(3), 'done', 'T111: level 6 applied completes reach_level');
update characters set sheet = jsonb_set(sheet, '{spells,cantrips}', '["Guidance"]') where id = tests.u('char:pt:ada');
select is(tests.pt_state(4), 'done', 'T111: Guidance added to the sheet completes know_spell');
insert into downtime_periods (id, campaign_id, name, days, opened_at_seconds) values (tests.u('period:pt'), tests.u('campaign'), 'Spring', 10, 0);
insert into downtime_activities (id, campaign_id, period_id, character_id, kind, title, days_required, days_done, status) values
  (tests.u('act:pt'), tests.u('campaign'), tests.u('period:pt'), tests.u('char:pt:ada'), 'research', 'Study the old texts', 3, 0, 'in_progress');
select tests.act_as('roller');
select throws_ok($$ select link_activity_step(tests.u('act:pt'), tests.pt_step(5)) $$, '42501', 'Only the character''s player or the DM can do that', 'T111: another player cannot link Ada''s activity');
reset role;
select tests.act_as('player');
select throws_ok($$ select link_activity_step(tests.u('act:pt'), tests.pt_step(7)) $$, '22023', null, 'T111: an activity links only to a downtime step the player can see');
select lives_ok($$ select link_activity_step(tests.u('act:pt'), tests.pt_step(5)) $$, 'T111: Ada''s player links the study to the downtime step');
reset role;
update downtime_activities set days_done = 3, status = 'completed', completed_at = now() where id = tests.u('act:pt');
select is((select result -> 'event' ->> 'text' from path_steps where id = tests.pt_step(5)), 'Finished Study the old texts (3 days)', 'T111: finishing the linked activity completes downtime_days');
select tests.act_as('dm');
select lives_ok($$ select request_step_check(tests.pt_step(6)) $$, 'T111: the DM asks for the check');
reset role;
select tests.act_as_service();
select lives_ok($$ select roll_for_request(tests.u('user:player'), (select check_request_id from path_steps where id = tests.pt_step(6)), tests.u('char:pt:ada'), 'Arcana', 5, 'normal', '[{"label":"Intelligence","value":5}]') $$, 'T111: the roll function rolls it');
reset role;
select is(tests.pt_state(6) || ':' || (select status from check_requests where id = (select check_request_id from path_steps where id = tests.pt_step(6))), 'done:closed', 'T111: a passed check completes pass_check, and closes the request');

-- a hidden step waits for its reveal; an undone step stays undone
select tests.give(tests.u('char:pt:ada'), 'Moonstone');
select is(tests.pt_state(7), 'hidden', 'T111: a hidden step does not complete');
select tests.act_as('dm');
select is((reveal_step(tests.pt_step(7))).state, 'revealed', 'T111: the DM reveals it');
select is(tests.pt_state(7), 'done', 'T111: and its earlier event completes it at once');
select is((undo_step(tests.pt_step(7))).state, 'revealed', 'T111: the DM undoes the automatic completion');
select lives_ok($$ select complete_step(tests.pt_step(8), 'The hag fled') $$, 'T111: the DM ticks off the hag (defeat_monster is manual)');
select is(tests.pt_state(7), 'revealed', 'T111: the same event never completes the undone step again');
select is((select status from paths where character_id = tests.u('char:pt:ada')), 'active', 'T111: the path waits for the moonstone step');
reset role;
select is((select string_agg(action, ',' order by id) from path_audit where path_id = (select path_id from path_steps where id = tests.pt_step(7)) and details ->> 'stepId' = tests.pt_step(7)::text), 'step_revealed,step_completed,step_undone', 'T111: the undo is logged');
with e as (insert into entities (campaign_id, type, name) values (tests.u('campaign'), 'item', 'A second stone') returning id)
insert into items (entity_id, campaign_id, kind, owner_type, owner_id, srd_ref) select id, tests.u('campaign'), 'quest', 'character', tests.u('char:pt:ada'), 'moonstone' from e;
select is(tests.pt_state(7), 'done', 'T111: a new moonstone (a new event) completes it again');
select is((select status from paths where character_id = tests.u('char:pt:ada')), 'ready', 'T111: and the path is ready');

-- who sees and writes events
select tests.act_as('player');
select is((select count(*)::int from path_notices where character_id = tests.u('char:pt:ada') and kind = 'step_completed'), 10, 'T111: the player is told of every step done (7 automatic, the moonstone twice, the hag by hand)');
select is((select count(*)::int from path_events), 0, 'T111: players read no events');
select throws_ok($$ insert into path_events (campaign_id, character_id, kind, source, source_id, text) values (tests.u('campaign'), tests.u('char:pt:ada'), 'reach_level', 'level', '20', 'Reached level 20') $$, '42501', null, 'T111: players cannot insert path events');
select throws_ok($$ select path_record_event(tests.u('campaign'), tests.u('char:pt:ada'), 'reach_level', '{}', 20, 'level', '20', 'x') $$, '42501', null, 'T111: nor call the recorder');
reset role;
select tests.act_as('dm');
select ok((select count(*)::int from path_events where character_id = tests.u('char:pt:ada')) >= 8, 'T111: the DM reads the events');
select throws_ok($$ insert into path_events (campaign_id, character_id, kind, source, source_id, text) values (tests.u('campaign'), tests.u('char:pt:ada'), 'reach_level', 'level', '20', 'x') $$, '42501', null, 'T111: nor can the DM');
reset role;
select throws_ok($$ update path_events set text = 'x' where character_id = tests.u('char:pt:ada') $$, '42501', 'Path events cannot be changed', 'T111: events cannot be changed');

-- T112: injuries and cures (P6-8, 0049). The DM applies an injury with visible, hinted and hidden cures; players
-- read only their own, through get_my_injuries, which never returns hidden cures, the DM's notes or what is behind a
-- hint. Players cannot apply, cure or undo; the log is append-only. A matching spell cast, or the completion of a
-- linked path (another character's, here), raises a "Cure this injury?" prompt that the DM confirms with one call.
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
insert into characters (id, campaign_id, owner_id, name, xp, level_applied, sheet) values
  (tests.u('char:inj:bran'), tests.u('campaign'), tests.u('user:player'), 'Brannock', 0, 5, '{"className":"Test Hierophant"}'),
  (tests.u('char:inj:sera'), tests.u('campaign'), tests.u('user:roller'), 'Seraphine', 0, 13, '{"className":"Test Hierophant"}');
create function tests.inj(n text) returns uuid language sql stable security definer set search_path = public as $$
  select id from injuries where name = n and campaign_id = tests.u('campaign') order by created_at limit 1
$$;
grant execute on function tests.inj(text) to authenticated, service_role;

select tests.act_as('dm');
select lives_ok($$ select create_path(tests.u('char:inj:sera'), '{"kind":"custom","text":"Learn to mend limbs"}', '{"name":"The Art of Mending","steps":[]}') $$, 'T112: the DM writes Seraphine a mending path');
reset role;
insert into tests.pa_kept values ('inj:path', (select id::text from paths where character_id = tests.u('char:inj:sera')));
select tests.act_as('dm');
select lives_ok(format($$ select apply_injury(tests.u('char:inj:bran'), %L::jsonb) $$, jsonb_build_object(
  'name', 'Lost left arm', 'bodyPart', 'Arm', 'context', 'after a critical bite in round 3',
  'notes', 'SECRET-NOTE-zq7',
  'consequences', '[{"kind":"lock_items","tags":["two_handed","shield"]},{"kind":"disadvantage","on":"check","skill":"athletics"}]'::jsonb,
  'cures', jsonb_build_array(
    '{"kind":"spell","ref":"Regenerate","visibility":"visible"}'::jsonb,
    jsonb_build_object('kind', 'path', 'pathId', (select v from tests.pa_kept where k = 'inj:path'), 'visibility', 'visible', 'label', 'Limb Mending', 'hintText', 'A rare ritual. Ask Seraphine.'),
    '{"kind":"custom","text":"HINT-SECRET-zq7","visibility":"hint","hintText":"Find the Moonwell elder."}'::jsonb,
    '{"kind":"item","itemRef":"HIDDEN-PROSTHETIC-zq7","visibility":"hidden"}'::jsonb))), 'T112: the DM applies Lost left arm');
select throws_ok($$ select apply_injury(tests.u('char:inj:bran'), '{"name":"Bad","consequences":[{"kind":"lock_items","tags":["wings"]}]}') $$, '22023', null, 'T112: consequences come from the vocabulary only');
select throws_ok($$ select apply_injury(tests.u('char:inj:bran'), '{"name":"Bad","consequences":[{"kind":"note","text":"x"}],"cures":[{"kind":"spell","visibility":"visible"}]}') $$, '22023', null, 'T112: an incomplete cure is refused');
reset role;
select is(jsonb_array_length(injury_all_cures(tests.inj('Lost left arm'))), 4, 'T112: with its four cures');
select is((select count(*)::int from injury_secrets where injury_id = tests.inj('Lost left arm') and hidden_cures::text like '%HIDDEN-PROSTHETIC%'), 1, 'T112: the hidden cure is kept in the secrets');
select is((select cures::text like '%HIDDEN-PROSTHETIC%' from injuries where id = tests.inj('Lost left arm')), false, 'T112: and not on the injury row');

-- what players see
select tests.act_as('player');
select is((select count(*)::int from injuries), 0, 'T112: players select no injuries');
select is((select count(*)::int from injury_secrets), 0, 'T112: nor injury secrets');
select is((select count(*)::int from injury_log), 0, 'T112: nor the injury log');
select is((select count(*)::int from injury_cure_offers), 0, 'T112: nor cure prompts');
select is(jsonb_array_length(get_my_injuries(tests.u('char:inj:bran'))), 1, 'T112: get_my_injuries returns the injury to its player');
select is(get_my_injuries(tests.u('char:inj:bran')) -> 0 -> 'cures' -> 0 ->> 'ref', 'Regenerate', 'T112: with the visible spell cure');
select is(get_my_injuries(tests.u('char:inj:bran')) -> 0 -> 'cures' -> 1 ->> 'pathCharacterName', 'Seraphine', 'T112: the visible path cure names whose path it is');
select is(get_my_injuries(tests.u('char:inj:bran')) -> 0 -> 'cures' -> 1 ->> 'pathName', 'The Art of Mending', 'T112: and the path');
select is((get_my_injuries(tests.u('char:inj:bran')) -> 0 -> 'cures' -> 2) - 'id', '{"visibility": "hint", "hintText": "Find the Moonwell elder."}'::jsonb, 'T112: the hinted cure is its hint only');
select is(jsonb_array_length(get_my_injuries(tests.u('char:inj:bran')) -> 0 -> 'cures'), 3, 'T112: the hidden cure is left out');
select ok(get_my_injuries(tests.u('char:inj:bran'))::text not like '%HIDDEN-PROSTHETIC%' and get_my_injuries(tests.u('char:inj:bran'))::text not like '%SECRET-NOTE%' and get_my_injuries(tests.u('char:inj:bran'))::text not like '%HINT-SECRET%', 'T112: no hidden cure, note or hinted secret anywhere in the response');
select is((select count(*)::int from injury_notices where character_id = tests.u('char:inj:bran')), 1, 'T112: the player is told');
select throws_ok($$ select apply_injury(tests.u('char:inj:bran'), '{"name":"Self","consequences":[{"kind":"note","text":"x"}]}') $$, '42501', null, 'T112: players cannot apply injuries');
select throws_ok($$ select cure_injury(tests.inj('Lost left arm')) $$, '42501', null, 'T112: nor cure them');
select throws_ok($$ select undo_injury(tests.inj('Lost left arm')) $$, '42501', null, 'T112: nor undo them');
select throws_ok($$ select get_injuries_dm(tests.u('campaign')) $$, '42501', null, 'T112: nor read the DM''s list');
select throws_ok($$ select get_path_injuries((select v::uuid from tests.pa_kept where k = 'inj:path')) $$, '42501', null, 'T112: nor ask what Seraphine''s path mends');
reset role;
select tests.act_as('roller');
select throws_ok($$ select get_my_injuries(tests.u('char:inj:bran')) $$, '42501', null, 'T112: another player cannot read Brannock''s injuries');
select is(get_path_injuries((select v::uuid from tests.pa_kept where k = 'inj:path')) -> 0 ->> 'name', 'Lost left arm', 'T112: Seraphine''s player sees the injury her path would mend');
reset role;

-- the log is append-only
select throws_ok($$ update injury_log set action = 'cured' where injury_id = tests.inj('Lost left arm') $$, 'P0001', null, 'T112: the log cannot be changed');
select throws_ok($$ delete from injury_log where injury_id = tests.inj('Lost left arm') $$, 'P0001', null, 'T112: nor deleted');

-- a matching spell raises a prompt; the DM confirms it in one call
insert into spell_casts (campaign_id, character_id, spell, spell_level, slot_level) values
  (tests.u('campaign'), tests.u('char:inj:sera'), 'Regenerate', 7, 7),
  (tests.u('campaign'), tests.u('char:inj:sera'), 'Cure Wounds', 1, 1);
select tests.act_as('dm');
select is(jsonb_array_length(get_injuries_dm(tests.u('campaign')) -> 0 -> 'offers'), 1, 'T112: the Regenerate cast raises one prompt (Cure Wounds none)');
select is(get_injuries_dm(tests.u('campaign')) -> 0 -> 'offers' -> 0 ->> 'message', 'Seraphine cast Regenerate. Cure Brannock''s Lost left arm?', 'T112: naming the caster and the injury');
select is((cure_injury(tests.inj('Lost left arm'), null, (get_injuries_dm(tests.u('campaign')) -> 0 -> 'offers' -> 0 ->> 'id')::uuid)).status, 'cured', 'T112: one call cures it');
reset role;
select is((select cured_by_cure from injuries where id = tests.inj('Lost left arm')), (select x ->> 'id' from jsonb_array_elements(injury_all_cures(tests.inj('Lost left arm'))) x where x ->> 'kind' = 'spell'), 'T112: by the spell cure');
select tests.act_as('dm');
select throws_ok($$ select cure_injury(tests.inj('Lost left arm')) $$, '22023', null, 'T112: a cured injury cannot be cured again');
select is((undo_injury(tests.inj('Lost left arm'), 'Wrong arm')).status, 'active', 'T112: undoing the cure makes it active again');

-- completing the linked path (Seraphine's) raises a prompt for Brannock's injury
reset role;
update paths set status = 'completed' where id = (select v::uuid from tests.pa_kept where k = 'inj:path');
select tests.act_as('dm');
select is((select message from injury_cure_offers where injury_id = tests.inj('Lost left arm') and status = 'open' and source_kind = 'path'), 'Seraphine''s path The Art of Mending is complete. Cure Brannock''s Lost left arm?', 'T112: completing The Art of Mending raises a prompt');
select lives_ok($$ select dismiss_cure_offer((select id from injury_cure_offers where injury_id = tests.inj('Lost left arm') and status = 'open')) $$, 'T112: the DM can set it aside');
select is((undo_injury(tests.inj('Lost left arm'))).status, 'undone', 'T112: undoing an active injury takes it back');
select is(jsonb_array_length(get_my_injuries(tests.u('char:inj:bran'))), 0, 'T112: and it is gone from the sheet');
select is((select string_agg(action, ',' order by id) from injury_log where injury_id = tests.inj('Lost left arm')), 'applied,offered,cured,undone,offered,dismissed,undone', 'T112: every step is logged');
reset role;

-- T113: travel routes and travel days (P6-9, 0050). The DM plans a route on a map with a scale and sets a group out
-- on it; a player reads the route only when it is their group's and the DM shares it, and never the travel days. A
-- travel day (the roll Edge Function, as the service role, naming the DM) moves the clock, takes the group through the
-- day's regions (finds and encounter rolls follow) and stops it for the night; the same day cannot be travelled twice.
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
insert into maps (id, campaign_id, name, image_path, width, height, visible_to_players) values
  (tests.u('map:trv'), tests.u('campaign'), 'The Long Vale', tests.u('campaign') || '/vale.png', 1000, 500, true);
insert into regions (id, map_id, name, cx, cy, radius, terrain) values
  (tests.u('reg:trv:fields'), tests.u('map:trv'), 'Barley Fields', 150, 100, 150, 'grassland'),
  (tests.u('reg:trv:marsh'), tests.u('map:trv'), 'Grey Marsh', 550, 100, 150, 'swamp');
insert into region_content (region_id, kind, name, state, discovery_dc) values
  (tests.u('reg:trv:marsh'), 'find', 'Sunken shrine', 'hidden', 5);
insert into region_content (region_id, kind, name, spawn_rule) values
  (tests.u('reg:trv:marsh'), 'creature', 'Bog hag', '{"mode":"always","chance":100,"timeOfDay":"any","count":{"min":1,"max":1}}');
insert into characters (id, campaign_id, owner_id, name, xp, level_applied, sheet) values
  (tests.u('char:trv'), tests.u('campaign'), tests.u('user:player'), 'Wayfarer', 0, 1, '{"className":"Test Hierophant"}');
insert into party_groups (id, campaign_id, name) values (tests.u('grp:trv'), tests.u('campaign'), 'The Walkers');
insert into party_group_members (group_id, character_id, campaign_id) values
  (tests.u('grp:trv'), tests.u('char:trv'), tests.u('campaign'));
create function tests.trv() returns uuid language sql stable security definer set search_path = public as $$
  select id from travel_routes where map_id = tests.u('map:trv') order by created_at limit 1
$$;
grant execute on function tests.trv() to authenticated, service_role;

select tests.act_as('dm');
select throws_ok($$ select save_route(null, tests.u('map:trv'), 'To the marsh', '[{"x":0,"y":100},{"x":700,"y":100}]', 'normal', 8) $$, '22023', null, 'T113: a route needs the map''s scale');
reset role;
update maps set scale_width = 100, scale_unit = 'mi' where id = tests.u('map:trv');
select is(map_miles_per_px(tests.u('map:trv')), 0.1, 'T113: 100 miles across 1000 pixels is 0.1 mile a pixel');
select is(travel_region_at(tests.u('map:trv'), 600, 100), tests.u('reg:trv:marsh'), 'T113: a point in the marsh is in the marsh');
select tests.act_as('player');
select throws_ok($$ select save_route(null, tests.u('map:trv'), 'Mine', '[{"x":0,"y":100},{"x":700,"y":100}]', 'normal', 8) $$, '42501', null, 'T113: players cannot plan routes');
reset role;
select tests.act_as('dm');
select lives_ok($$ select save_route(null, tests.u('map:trv'), 'To the marsh', '[{"x":0,"y":100},{"x":700,"y":100}]', 'fast', 8) $$, 'T113: the DM plans a route');
select throws_ok($$ select save_route(null, tests.u('map:trv'), 'Bad', '[{"x":0,"y":100}]', 'normal', 8) $$, '23514', null, 'T113: a route has two points or more');
select throws_ok($$ select save_route(null, tests.u('map:trv'), 'Bad', '[{"x":0,"y":1},{"x":5,"y":5}]', 'normal', 30) $$, '23514', null, 'T113: and 1 to 24 travel hours a day');
select throws_ok($$ insert into travel_routes (campaign_id, map_id, name, points, created_by) values (tests.u('campaign'), tests.u('map:trv'), 'Direct', '[{"x":0,"y":1},{"x":5,"y":5}]', tests.u('user:dm')) $$, '42501', null, 'T113: routes are written only through the functions');
reset role;
select tests.act_as('player');
select is((select count(*)::int from travel_routes), 0, 'T113: a player reads no route the DM has not shared');
select throws_ok($$ select start_journey(tests.trv(), tests.u('grp:trv')) $$, '42501', null, 'T113: players cannot start a journey');
reset role;
select tests.act_as('dm');
select lives_ok($$ select start_journey(tests.trv(), tests.u('grp:trv')) $$, 'T113: the DM sets the group out');
select throws_ok($$ select start_journey(tests.trv(), tests.u('grp:trv')) $$, '22023', null, 'T113: a journey sets out once');
select throws_ok($$ select save_route(tests.trv(), tests.u('map:trv'), 'Redrawn', '[{"x":0,"y":1},{"x":5,"y":5}]', 'normal', 8) $$, '22023', null, 'T113: a journey under way cannot be redrawn');
select is((select row(map_id, region_id, x, y)::text from party_groups where id = tests.u('grp:trv')), row(tests.u('map:trv'), tests.u('reg:trv:fields'), 0::double precision, 100::double precision)::text, 'T113: the group stands at the route''s start, in the fields');
reset role;
select tests.act_as('player');
select is((select count(*)::int from travel_routes), 0, 'T113: still hidden from the group until shared');
reset role;
select tests.act_as('dm');
select lives_ok($$ select set_route_shared(tests.trv(), true) $$, 'T113: the DM shares the route');
reset role;
select tests.act_as('player');
select is((select name from travel_routes), 'To the marsh', 'T113: the group''s player now reads it');
select is((select count(*)::int from travel_route_days), 0, 'T113: but never the travel days');
reset role;
select tests.act_as('roller');
select is((select count(*)::int from travel_routes), 0, 'T113: a player outside the group does not');
select throws_ok($$ select travel_day(tests.u('user:roller'), tests.trv(), 0, 0, 30, '{"x":300,"y":100}', '{}', 86400, '{}', false) $$, '42501', null, 'T113: nobody signed in calls travel_day directly');
reset role;

-- day 1 through the fields; day 2 into the marsh
set local role service_role;
select is((travel_day(tests.u('user:dm'), tests.trv(), 0, 0, 30, '{"x":300,"y":100}', array[tests.u('reg:trv:fields')], 86400, '{"perception":12}', false)) ->> 'dayIndex', '0', 'T113: the first travel day');
select throws_ok($$ select travel_day(tests.u('user:dm'), tests.trv(), 0, 0, 30, '{"x":300,"y":100}', '{}', 86400, '{}', false) $$, '40001', null, 'T113: the same day cannot be travelled twice');
select throws_ok($$ select travel_day(tests.u('user:player'), tests.trv(), 1, 30, 52, '{"x":520,"y":100}', '{}', 86400, '{}', false) $$, '42501', null, 'T113: only for the DM');
reset role;
create temp table trv_clock as select game_seconds as before from campaigns where id = tests.u('campaign');
set local role service_role;
create temp table trv_day2 as select travel_day(tests.u('user:dm'), tests.trv(), 1, 30, 52, '{"x":520,"y":100}', array[tests.u('reg:trv:marsh')], 86400, '{"perception":12}', false) as r;
reset role;
select is((select game_seconds - (select before from trv_clock) from campaigns where id = tests.u('campaign')), 86400::bigint, 'T113: the clock moves a day');
select is((select r -> 'encounters' -> 0 -> 'results' -> 0 ->> 'name' from trv_day2), 'Bog hag', 'T113: the marsh''s encounters are rolled');
select is((select r -> 'revealed' from trv_day2), '["Sunken shrine"]'::jsonb, 'T113: and its finds noticed by the group''s passive scores');
select is((select count(*)::int from encounter_rolls where region_id = tests.u('reg:trv:marsh') and rolled_by = tests.u('user:dm')), 1, 'T113: the roll is logged for the DM');
select is((select region_id from party_groups where id = tests.u('grp:trv')), tests.u('reg:trv:marsh'), 'T113: the group stops for the night in the marsh');
select is((select day_index from travel_routes where id = tests.trv()), 2, 'T113: two days travelled');
select is((select count(*)::int from travel_route_days where route_id = tests.trv()), 2, 'T113: each recorded');
select tests.act_as('player');
select is((select count(*)::int from travel_route_days), 0, 'T113: none of them readable by the group''s player');
reset role;
select throws_ok($$ update travel_route_days set to_mile = 99 where route_id = tests.trv() $$, 'P0001', null, 'T113: the travel days are append-only');
select tests.act_as('dm');
select is((select count(*)::int from travel_route_days), 2, 'T113: the DM reads the travel days');
select throws_ok($$ select delete_route(tests.trv()) $$, '22023', null, 'T113: a journey under way is not deleted');
select lives_ok($$ select end_journey(tests.trv()) $$, 'T113: the DM ends the journey');
select lives_ok($$ select delete_route(tests.trv()) $$, 'T113: and deletes the route');
reset role;
select is((select count(*)::int from travel_route_days where campaign_id = tests.u('campaign')), 0, 'T113: its travel days go with it');
select tests.act_as('dm');
select ok((roll_random_encounter(tests.u('reg:trv:marsh')) -> 'results') @> '[{"name":"Bog hag"}]', 'T113: the DM''s own encounter roll still works');
reset role;

-- T114: light and hazards (P6-10, 0051). The DM places lights on a map and sets its ambient light; whoever can read
-- the map reads its lights, and only the DM writes them. A hazard (the roll Edge Function, as the service role, naming
-- the DM) takes damage off temporary hit points first, adds Exhaustion and Prone, and logs it for the DM and the
-- character's player; a character in a fight under way is refused.
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
insert into maps (id, campaign_id, name, image_path, width, height, visible_to_players) values
  (tests.u('map:lit'), tests.u('campaign'), 'The Crypt', tests.u('campaign') || '/crypt.png', 1400, 1400, true),
  (tests.u('map:lit:hidden'), tests.u('campaign'), 'The Vault', tests.u('campaign') || '/vault.png', 700, 700, false);
insert into characters (id, campaign_id, owner_id, name, xp, level_applied, sheet) values
  (tests.u('char:hz'), tests.u('campaign'), tests.u('user:player'), 'Faller', 0, 1,
   '{"className":"Test Hierophant","hp":{"max":20,"current":20,"temp":3}}'),
  (tests.u('char:hz:fight'), tests.u('campaign'), tests.u('user:player'), 'Brawler', 0, 1,
   '{"className":"Test Hierophant","hp":{"max":20,"current":20,"temp":0}}');
insert into combats (id, campaign_id, name, status) values (tests.u('combat:hz'), tests.u('campaign'), 'Hazard fight', 'active');
insert into combatants (combat_id, kind, character_id, name, side, hp_current, hp_max, ac) values
  (tests.u('combat:hz'), 'character', tests.u('char:hz:fight'), 'Brawler', 'party', 20, 20, 12);

select is((select ambient_light from maps where id = tests.u('map:lit')), 'bright', 'T114: maps keep Bright Light until the DM changes it');
select throws_ok($$ update maps set ambient_light = 'gloomy' where id = tests.u('map:lit') $$, '23514', null, 'T114: ambient light is bright, dim, dark or auto');
select tests.act_as('dm');
select lives_ok($$ update maps set ambient_light = 'dark' where id = tests.u('map:lit') $$, 'T114: the DM darkens the map');
select lives_ok($$ insert into map_lights (campaign_id, map_id, x, y, bright_ft, dim_ft, label) values (tests.u('campaign'), tests.u('map:lit'), 700, 700, 20, 20, 'Torch') $$, 'T114: the DM places a torch');
select lives_ok($$ insert into map_lights (campaign_id, map_id, x, y, bright_ft, dim_ft, label, color) values (tests.u('campaign'), tests.u('map:lit:hidden'), 10, 10, 15, 30, 'Lamp', 'moon') $$, 'T114: and a lamp on a hidden map');
select throws_ok($$ insert into map_lights (campaign_id, map_id, x, y, bright_ft, dim_ft, label) values (tests.u('campaign'), tests.u('map:lit'), 1, 1, 0, 0, 'Nothing') $$, '23514', null, 'T114: a light sheds some light');
select throws_ok($$ insert into map_lights (campaign_id, map_id, x, y, bright_ft, dim_ft, label, color) values (tests.u('campaign'), tests.u('map:lit'), 1, 1, 5, 5, 'Odd', '#ff0000') $$, '23514', null, 'T114: colours are names from the list');
select is((select count(*)::int from map_lights where campaign_id = tests.u('campaign')), 2, 'T114: the DM reads every light');
reset role;
select tests.act_as('player');
select is((select array_agg(label)::text from map_lights where campaign_id = tests.u('campaign')), '{Torch}', 'T114: a player reads the lights of the maps they can see, not hidden ones');
select throws_ok($$ insert into map_lights (campaign_id, map_id, x, y, bright_ft, dim_ft, label) values (tests.u('campaign'), tests.u('map:lit'), 1, 1, 20, 20, 'Mine') $$, '42501', null, 'T114: players place no lights');
update map_lights set bright_ft = 500 where campaign_id = tests.u('campaign');
delete from map_lights where campaign_id = tests.u('campaign');
reset role;
select is((select array_agg(bright_ft order by bright_ft)::text from map_lights where campaign_id = tests.u('campaign')), '{15,20}', 'T114: nor change or remove them');
select tests.act_as('outsider');
select is((select count(*)::int from map_lights where map_id = tests.u('map:lit')), 0, 'T114: people outside the campaign read none');
reset role;
select is((select campaign_id from map_lights where label = 'Torch' and map_id = tests.u('map:lit')), tests.u('campaign'), 'T114: a light belongs to its map''s campaign');

select tests.act_as('dm');
select throws_ok($$ select apply_hazard(tests.u('user:dm'), tests.u('char:hz'), 'fall', 12, 0, '{prone}', '{}') $$, '42501', null, 'T114: nobody signed in applies a hazard directly');
reset role;
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
set local role service_role;
create temp table hz_fall as select apply_hazard(tests.u('user:dm'), tests.u('char:hz'), 'fall', 12, 0, '{prone}', '{"heightFt":30,"rolls":[4,2,6]}') as r;
select throws_ok($$ select apply_hazard(tests.u('user:player'), tests.u('char:hz'), 'fall', 5, 0, '{}', '{}') $$, '42501', null, 'T114: only for the DM');
select throws_ok($$ select apply_hazard(tests.u('user:dm'), tests.u('char:hz:fight'), 'fall', 5, 0, '{}', '{}') $$, '22023', null, 'T114: not to a character in a fight under way');
select throws_ok($$ select apply_hazard(tests.u('user:dm'), tests.u('char:hz'), 'cold', 0, 0, '{}', '{}') $$, '22023', null, 'T114: a hazard must do something');
select throws_ok($$ select apply_hazard(tests.u('user:dm'), tests.u('char:hz'), 'fall', 1, 0, '{blinded}', '{}') $$, '22023', null, 'T114: a hazard adds only Prone or Unconscious');
select lives_ok($$ select apply_hazard(tests.u('user:dm'), tests.u('char:hz'), 'cold', 0, 1, '{}', '{"dc":10}') $$, 'T114: a failed cold save adds Exhaustion');
reset role;
select is((select (r ->> 'hpAfter')::int from hz_fall), 11, 'T114: 12 damage: 3 off temporary hit points, 9 off 20');
select is((select row(sheet #>> '{hp,current}', sheet #>> '{hp,temp}', exhaustion, conditions)::text from characters where id = tests.u('char:hz')),
          row('11', '0', 1, '{prone}'::text[])::text, 'T114: the sheet holds the damage, the Exhaustion and Prone');
select is((select array_agg(hazard || ':' || damage || ':' || exhaustion_after order by id)::text from hazard_log where campaign_id = tests.u('campaign')),
          '{fall:12:0,cold:0:1}', 'T114: each hazard is logged');
select tests.act_as('player');
select is((select count(*)::int from hazard_log where character_id = tests.u('char:hz')), 2, 'T114: the character''s player reads its hazard log');
reset role;
select tests.act_as('roller');
select is((select count(*)::int from hazard_log where campaign_id = tests.u('campaign')), 0, 'T114: other players do not');
reset role;
select throws_ok($$ update hazard_log set damage = 0 where campaign_id = tests.u('campaign') $$, 'P0001', null, 'T114: the hazard log is append-only');
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
set local role service_role;
create temp table hz_drop as select apply_hazard(tests.u('user:dm'), tests.u('char:hz'), 'fall', 40, 0, '{prone}', '{}') as r;
reset role;
select is((select row(r ->> 'hpAfter', r ->> 'dead')::text from hz_drop), row('0', 'true')::text, 'T114: damage past 0 by the hit point maximum kills outright');
select ok((select conditions @> '{unconscious}' from characters where id = tests.u('char:hz')), 'T114: at 0 hit points the character is Unconscious');

-- T115: traps (P6-11, 0052). Only the DM reads or writes traps and their secrets; a player sees a trap only once a
-- group holding one of their characters has found it, through get_traps_for_player, and never its effect, a DC or the
-- DM's notes. A group's best passive score finds a trap within 10 feet; a search finds traps in the region; walking
-- into one asks the DM, who applies it (the roll function, as the service role); disarming goes through a check request.
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
-- 1,400 pixels across 700 feet: half a foot a pixel, so 10 feet is 20 pixels
insert into maps (id, campaign_id, name, image_path, width, height, visible_to_players, scale_width, scale_unit) values
  (tests.u('map:trap'), tests.u('campaign'), 'The Corridor', tests.u('campaign') || '/corridor.png', 1400, 1400, true, 700, 'ft');
insert into regions (id, map_id, name, cx, cy, radius) values (tests.u('region:trap'), tests.u('map:trap'), 'Corridor', 500, 500, 200);
insert into characters (id, campaign_id, owner_id, name, xp, level_applied, sheet) values
  (tests.u('char:tr:keen'), tests.u('campaign'), tests.u('user:player'), 'Keen Eye', 0, 1, '{"hp":{"max":20,"current":20,"temp":0}}'),
  (tests.u('char:tr:dull'), tests.u('campaign'), tests.u('user:roller'), 'Dull Eye', 0, 1, '{"hp":{"max":20,"current":20,"temp":0}}');
insert into party_groups (id, campaign_id, name, map_id, x, y) values
  (tests.u('grp:tr:keen'), tests.u('campaign'), 'Scouts', tests.u('map:trap'), 550, 500),
  (tests.u('grp:tr:dull'), tests.u('campaign'), 'Stragglers', tests.u('map:trap'), 550, 500);
insert into party_group_members (group_id, character_id, campaign_id) values
  (tests.u('grp:tr:keen'), tests.u('char:tr:keen'), tests.u('campaign')),
  (tests.u('grp:tr:dull'), tests.u('char:tr:dull'), tests.u('campaign'));

select tests.act_as('dm');
select throws_ok($$ insert into traps (map_id, name, x, y, detect) values (tests.u('map:trap'), 'Bad', 1, 1, '{"skill":"perception","dc":31,"passive":true}') $$, '23514', null, 'T115: a detection DC is 1 to 30');
select throws_ok($$ insert into traps (map_id, name, x, y, detect) values (tests.u('map:trap'), 'Bad', 1, 1, '{"skill":"athletics","dc":12,"passive":true}') $$, '23514', null, 'T115: traps are found with Perception or Investigation');
select throws_ok($$ insert into traps (map_id, name, x, y, detect, disarm) values (tests.u('map:trap'), 'Bad', 1, 1, '{"skill":"perception","dc":12,"passive":true}', '{"skill":"lockpicking","dc":12,"tool":null,"showOdds":false}') $$, '23514', null, 'T115: a disarm check is an ability or a skill');
select lives_ok($$ insert into traps (id, campaign_id, map_id, name, shape, x, y, radius, detect, trigger, state, disarm) values
  (tests.u('trap:darts'), tests.u('campaign:solo'), tests.u('map:trap'), 'Dart trap', 'cell', 500, 500, 35, '{"skill":"perception","dc":15,"passive":true}', 'enter', 'triggered',
   '{"skill":"sleightOfHand","dc":15,"tool":"Thieves'' Tools","showOdds":false}') $$, 'T115: the DM places a dart trap in the corridor');
select lives_ok($$ insert into traps (id, map_id, name, x, y, detect) values (tests.u('trap:hidden'), tests.u('map:trap'), 'HIDDEN-TRAP-CANARY', 1300, 1300, '{"skill":"investigation","dc":25,"passive":false}') $$, 'T115: and a second, out of the way');
select is((select row(state, campaign_id)::text from traps where id = tests.u('trap:darts')), row('armed', tests.u('campaign'))::text, 'T115: a trap is placed armed, in its map''s campaign');
select throws_ok($$ insert into trap_secrets (trap_id, campaign_id, effect) values (tests.u('trap:darts'), tests.u('campaign'), '{"save":null,"damage":[{"dice":"2d4x","type":"piercing"}],"conditions":[],"text":""}') $$, '23514', null, 'T115: damage dice are like 2d4 or 1d10 + 2');
select throws_ok($$ insert into trap_secrets (trap_id, campaign_id, effect) values (tests.u('trap:darts'), tests.u('campaign'), '{"save":null,"damage":[],"conditions":["sleepy"],"text":""}') $$, '23514', null, 'T115: conditions are the SRD''s');
select throws_ok($$ insert into trap_secrets (trap_id, campaign_id, effect) values (tests.u('trap:darts'), tests.u('campaign'), '{"save":{"ability":"dex","dc":13,"onSuccess":"most"},"damage":[],"conditions":[],"text":""}') $$, '23514', null, 'T115: a save on a success takes none or half');
select lives_ok($$ insert into trap_secrets (trap_id, campaign_id, effect, notes) values (tests.u('trap:darts'), tests.u('campaign'),
  '{"save":{"ability":"dex","dc":13,"onSuccess":"half"},"damage":[{"dice":"2d4","type":"piercing"}],"conditions":["poisoned"],"text":"SECRET-EFFECT-CANARY"}', 'SECRET-NOTES-CANARY') $$, 'T115: the DM writes its effect');
select lives_ok($$ insert into trap_secrets (trap_id, campaign_id, effect) values (tests.u('trap:hidden'), tests.u('campaign'), '{"save":null,"damage":[{"dice":"1d6","type":"fire"}],"conditions":[],"text":""}') $$, 'T115: and the other''s');
select throws_ok($$ update traps set state = 'disarmed' where id = tests.u('trap:darts') $$, '42501', null, 'T115: the DM does not set a state by hand');
select lives_ok($$ update traps set radius = 34 where id = tests.u('trap:darts') $$, 'T115: but edits the rest');
reset role;

select tests.act_as('player');
select is((select count(*)::int from traps), 0, 'T115: a player reads no traps');
select is((select count(*)::int from trap_secrets), 0, 'T115: nor their secrets');
select is((select count(*)::int from trap_log) + (select count(*)::int from trap_prompts) + (select count(*)::int from trap_detections), 0, 'T115: nor the log, prompts or detections');
select throws_ok($$ insert into traps (map_id, name, x, y, detect) values (tests.u('map:trap'), 'Mine', 1, 1, '{"skill":"perception","dc":12,"passive":true}') $$, '42501', null, 'T115: a player places no traps');
select is((select count(*)::int from get_traps_for_player(tests.u('map:trap'))), 0, 'T115: an unfound trap is not shown');
select throws_ok($$ select trigger_trap(tests.u('trap:darts')) $$, '42501', null, 'T115: a player sets off nothing by hand');
select throws_ok($$ select trap_check_group(tests.u('user:dm'), tests.u('grp:tr:keen'), '{"perception":20}') $$, '42501', null, 'T115: nor runs the passive check');
reset role;

-- passive detection: 15 pixels from the cell's edge is 7.5 feet
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
set local role service_role;
select throws_ok($$ select trap_check_group(tests.u('user:player'), tests.u('grp:tr:keen'), '{"perception":17}') $$, '42501', null, 'T115: the check runs for the DM only');
create temp table tr_dull as select trap_check_group(tests.u('user:dm'), tests.u('grp:tr:dull'), '{"perception":12,"investigation":9}') as r;
create temp table tr_keen as select trap_check_group(tests.u('user:dm'), tests.u('grp:tr:keen'), '{"perception":17,"investigation":9}') as r;
reset role;
select is((select r from tr_dull), '{"detected": [], "triggered": []}'::jsonb, 'T115: passive Perception 12 misses the dart trap');
select is((select r #>> '{detected,0,name}' from tr_keen), 'Dart trap', 'T115: passive Perception 17 finds it from 7.5 feet');
select is((select jsonb_array_length(r -> 'triggered') from tr_keen), 0, 'T115: near it, nothing goes off');
select is((select state from traps where id = tests.u('trap:darts')), 'detected', 'T115: the trap is found');
select is((select count(*)::int from trap_log where trap_id = tests.u('trap:darts') and event = 'detected'), 1, 'T115: and that is logged');

select tests.act_as('player');
create temp table tr_view as select coalesce(jsonb_agg(to_jsonb(v)), '[]') as j from get_traps_for_player(tests.u('map:trap')) v;
select is((select j #>> '{0,name}' from tr_view), 'Dart trap', 'T115: the player whose group found it sees it');
select is((select row(j #>> '{0,disarm_check}', j #>> '{0,disarm_tool}')::text from tr_view), row('sleightOfHand', 'Thieves'' Tools')::text, 'T115: with how to disarm it');
select ok((select j::text not like '%SECRET-EFFECT-CANARY%' and j::text not like '%SECRET-NOTES-CANARY%' and j::text not like '%piercing%' and j::text not like '%poisoned%' from tr_view), 'T115: never its effect or notes');
select ok((select j::text not like '%HIDDEN-TRAP-CANARY%' and j::text not like '%"dc"%' and j::text not like '%perception%' and not (j -> 0 ? 'detect') and not (j -> 0 ? 'state') from tr_view), 'T115: nor a DC, how it is found, or a trap nobody found');
reset role;
select tests.act_as('roller');
select is((select count(*)::int from get_traps_for_player(tests.u('map:trap'))), 0, 'T115: a player whose group missed it does not see it');
select throws_ok($$ select request_disarm(tests.u('trap:darts'), tests.u('char:tr:dull')) $$, '42501', null, 'T115: nor can they try to disarm it');
reset role;

-- an active search finds traps in the region (a total of at least 41 beats any DC)
update party_groups set region_id = tests.u('region:trap') where id = tests.u('grp:tr:dull');
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
set local role service_role;
create temp table tr_search as select search_region(tests.u('user:dm'), tests.u('char:tr:dull'), 0, '[]', 'normal', '{"perception":40}') as r;
reset role;
select ok((select r -> 'found' @> '[{"name": "Dart trap", "kind": "trap"}]' from tr_search), 'T115: a search finds the dart trap');
select ok((select r::text not like '%HIDDEN-TRAP-CANARY%' from tr_search), 'T115: but not a trap outside the region');
select is((select how from trap_detections where trap_id = tests.u('trap:darts') and group_id = tests.u('grp:tr:dull')), 'search', 'T115: found by searching');
select tests.act_as('roller');
select is((select count(*)::int from get_traps_for_player(tests.u('map:trap'))), 1, 'T115: now that player sees it too');
reset role;

-- walking into it asks the DM; applying it
update party_groups set x = 500, y = 500 where id = tests.u('grp:tr:keen');
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
set local role service_role;
create temp table tr_in as select trap_check_group(tests.u('user:dm'), tests.u('grp:tr:keen'), '{"perception":17}') as r;
create temp table tr_again as select trap_check_group(tests.u('user:dm'), tests.u('grp:tr:keen'), '{"perception":17}') as r;
reset role;
select is((select r #>> '{triggered,0,name}' from tr_in), 'Dart trap', 'T115: the group walks into the trap and sets it off');
select is((select jsonb_array_length(r -> 'triggered') from tr_again), 0, 'T115: one prompt at a time');
select is((select row(kind, status, character_ids)::text from trap_prompts where trap_id = tests.u('trap:darts')), row('trigger', 'open', array[tests.u('char:tr:keen')])::text, 'T115: the DM is asked "Trap triggered: apply?"');
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
set local role service_role;
select throws_ok(format($$ select apply_trap(tests.u('user:player'), %L, '[]', '[]') $$, (select id from trap_prompts where trap_id = tests.u('trap:darts'))), '42501', null, 'T115: only the DM applies it');
create temp table tr_apply as select apply_trap(tests.u('user:dm'), (select id from trap_prompts where trap_id = tests.u('trap:darts')),
  jsonb_build_array(
    jsonb_build_object('characterId', tests.u('char:tr:keen'), 'damage', 3, 'conditions', '[]'::jsonb, 'save', '{"total":18,"success":true}'::jsonb),
    jsonb_build_object('characterId', tests.u('char:tr:dull'), 'damage', 7, 'conditions', '["poisoned"]'::jsonb, 'save', '{"total":6,"success":false}'::jsonb)),
  '[{"type":"piercing","rolls":[3,4],"total":7}]') as r;
select throws_ok(format($$ select apply_trap(tests.u('user:dm'), %L, '[]', '[]') $$, (select id from trap_prompts where trap_id = tests.u('trap:darts'))), '22023', null, 'T115: and only once');
reset role;
select is((select array_agg(row(name, sheet #>> '{hp,current}', conditions)::text order by name)::text from characters where id in (tests.u('char:tr:keen'), tests.u('char:tr:dull'))),
          array[row('Dull Eye', '13', '{poisoned}'::text[])::text, row('Keen Eye', '17', '{}'::text[])::text]::text, 'T115: half damage on the made save; all of it and Poisoned on the failed one');
select is((select row(t.state, p.status)::text from traps t join trap_prompts p on p.trap_id = t.id where t.id = tests.u('trap:darts')), row('triggered', 'resolved')::text, 'T115: the trap has gone off');
select is((select count(*)::int from trap_log where trap_id = tests.u('trap:darts') and event = 'applied'), 2, 'T115: each character''s result is logged');
select tests.act_as('player');
select is((select count(*)::int from get_traps_for_player(tests.u('map:trap'))), 0, 'T115: a trap that went off is no longer shown');
reset role;

-- disarming: reset, found again, a check request with the secret DC; success disarms it
select tests.act_as('dm');
select lives_ok($$ select reset_trap(tests.u('trap:darts')) $$, 'T115: the DM resets it');
reset role;
select is((select row(state, (select count(*) from trap_detections where trap_id = tests.u('trap:darts')))::text from traps where id = tests.u('trap:darts')), row('armed', 0)::text, 'T115: armed again, and forgotten');
update party_groups set x = 550, y = 500 where id = tests.u('grp:tr:keen');
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
set local role service_role;
select trap_check_group(tests.u('user:dm'), tests.u('grp:tr:keen'), '{"perception":17}');
reset role;
select tests.act_as('player');
create temp table tr_req as select request_disarm(tests.u('trap:darts'), tests.u('char:tr:keen')) as id;
select throws_ok($$ select request_disarm(tests.u('trap:darts'), tests.u('char:tr:keen')) $$, '23505', null, 'T115: one try at a time');
reset role;
select is((select row(skill_or_ability, dc, show_odds, character_ids)::text from check_requests where id = (select id from tr_req)),
          row('sleightOfHand', 15, false, array[tests.u('char:tr:keen')])::text, 'T115: the request carries the DC from the trap, odds hidden');
insert into rolls (id, campaign_id, character_id, rolled_by, kind, label, bonus, target, mode, dice, kept, total, success) values
  (tests.u('roll:disarm:ok'), tests.u('campaign'), tests.u('char:tr:keen'), tests.u('user:player'), 'check', 'Disarm', 5, 15, 'normal', '{14}', 14, 19, true);
insert into check_answers (request_id, character_id, roll_id) values ((select id from tr_req), tests.u('char:tr:keen'), tests.u('roll:disarm:ok'));
select is((select state from traps where id = tests.u('trap:darts')), 'disarmed', 'T115: a success disarms it');
select is((select count(*)::int from trap_log where trap_id = tests.u('trap:darts') and event in ('disarm_tried', 'disarmed')), 2, 'T115: the try and the result are logged');

-- failure: the DM chooses
select tests.act_as('dm');
select throws_ok($$ select trigger_trap(tests.u('trap:darts')) $$, '22023', null, 'T115: a disarmed trap does not go off');
select reset_trap(tests.u('trap:darts'));
reset role;
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
set local role service_role;
select trap_check_group(tests.u('user:dm'), tests.u('grp:tr:keen'), '{"perception":17}');
reset role;
select tests.act_as('player');
create temp table tr_req2 as select request_disarm(tests.u('trap:darts'), tests.u('char:tr:keen')) as id;
reset role;
insert into rolls (id, campaign_id, character_id, rolled_by, kind, label, bonus, target, mode, dice, kept, total, success) values
  (tests.u('roll:disarm:no'), tests.u('campaign'), tests.u('char:tr:keen'), tests.u('user:player'), 'check', 'Disarm', 5, 15, 'normal', '{3}', 3, 8, false);
insert into check_answers (request_id, character_id, roll_id) values ((select id from tr_req2), tests.u('char:tr:keen'), tests.u('roll:disarm:no'));
select is((select row(t.state, p.kind, p.status)::text from traps t join trap_prompts p on p.trap_id = t.id and p.status = 'open' where t.id = tests.u('trap:darts')),
          row('detected', 'disarm_failed', 'open')::text, 'T115: a failure leaves it armed and asks the DM');
select tests.act_as('dm');
select ok((select resolve_disarm_failure((select id from trap_prompts where trap_id = tests.u('trap:darts') and status = 'open'), true) is not null), 'T115: the DM sets it off');
reset role;
select is((select row(kind, character_ids)::text from trap_prompts where trap_id = tests.u('trap:darts') and status = 'open'), row('trigger', array[tests.u('char:tr:keen')])::text, 'T115: on the character who tried');

-- combat moves, duplicates, the log
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
set local role service_role;
select is(trap_check_points(tests.u('user:player'), tests.u('map:trap'), '[{"x":10,"y":10},{"x":1300,"y":1310}]', tests.u('char:tr:keen'), 'Keen Eye'), '["HIDDEN-TRAP-CANARY"]'::jsonb, 'T115: a combat move through a trap sets it off');
reset role;
select tests.act_as('dm');
create temp table tr_copy as select duplicate_trap(tests.u('trap:darts')) as id;
reset role;
select is((select row(t.state, t.name, s.notes)::text from traps t join trap_secrets s on s.trap_id = t.id where t.id = (select id from tr_copy)), row('armed', 'Dart trap (copy)', 'SECRET-NOTES-CANARY')::text, 'T115: a copy is armed, with the same effect');
select tests.act_as('dm');
select lives_ok($$ delete from traps where id = tests.u('trap:hidden') $$, 'T115: the DM removes a trap');
reset role;
select ok((select array_agg(distinct event) from trap_log where campaign_id = tests.u('campaign'))
          @> '{applied,changed,detected,disarm_failed,disarm_tried,disarmed,duplicated,placed,removed,reset,triggered}', 'T115: everything is logged');
select throws_ok($$ update trap_log set event = 'placed' where campaign_id = tests.u('campaign') $$, 'P0001', null, 'T115: the trap log is append-only');

-- T102: combat (P5-4). Players reach combats only through get_combat_view, which masks monsters, hidden combatants,
-- stat blocks, notes and the DM's log; the log is append-only; combat_commit is the Edge Function's alone and checks
-- the version and the idempotency key. Recognisable strings and numbers are planted to scan the JSON for.
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
insert into characters (id, campaign_id, owner_id, name, sheet) values
  (tests.u('char:pell'), tests.u('campaign'), tests.u('user:roller'), 'Pell', '{"className":"Rogue"}');
insert into combats (id, campaign_id, name, status, round, turn_index, turn_order, created_by)
values (tests.u('combat'), tests.u('campaign'), 'Ambush at the ford', 'active', 1, 0,
        array[tests.u('cb:brannoc'), tests.u('cb:marauder'), tests.u('cb:sera'), tests.u('cb:lurker')], tests.u('user:dm'));
insert into combatants (id, combat_id, kind, character_id, monster_ref, name, side, initiative, hp_current, hp_max, ac, conditions, hidden) values
  (tests.u('cb:brannoc'), tests.u('combat'), 'character', tests.u('char:brannoc'), null, 'Brannoc', 'party', 18, 30, 44, 16, '[]', false),
  (tests.u('cb:sera'), tests.u('combat'), 'character', tests.u('char:pell'), null, 'Pell', 'party', 9, 21, 33, 13, '[]', false),
  (tests.u('cb:marauder'), tests.u('combat'), 'monster', null, 'srd:marauder', 'Marauder', 'enemy', 12, 4321, 8765, 29, '["prone"]', false),
  (tests.u('cb:lurker'), tests.u('combat'), 'monster', null, 'srd:lurker', 'Lurking Horror', 'enemy', 3, 5432, 6543, 28, '[]', true);
insert into combatant_secrets (combatant_id, stat_block, notes) values
  (tests.u('cb:marauder'), '{"name": "Marauder", "trait": "STATBLOCK-CANARY-7781"}', 'NOTES-CANARY-5521');
insert into combat_log (combat_id, seq, kind, payload, visibility) values
  (tests.u('combat'), 1, 'turn', '{"text": "PUBLIC-LOG-OK"}', 'public'),
  (tests.u('combat'), 2, 'attack_detail', '{"text": "DMLOG-CANARY-9931"}', 'dm');
-- P5-6: public log entries carry their roll's dice, but not its label, and nothing from a hidden roll
insert into rolls (id, campaign_id, rolled_by, kind, label, bonus, mode, dice, kept, total, hidden) values
  (tests.u('roll:seen'), tests.u('campaign'), tests.u('user:dm'), 'attack', 'ROLL-LABEL-CANARY', 5, 'advantage', '{17,4}', 17, 22, false),
  (tests.u('roll:hidden'), tests.u('campaign'), tests.u('user:dm'), 'attack', 'Hidden roll', 7, 'normal', '{13}', 13, 9137, true);
insert into combat_log (combat_id, seq, kind, payload, visibility, roll_id) values
  (tests.u('combat'), 10, 'attack', '{"text": "ROLLED-OK"}', 'public', tests.u('roll:seen')),
  (tests.u('combat'), 11, 'attack', '{"text": "HIDDEN-ROLL-OK"}', 'public', tests.u('roll:hidden'));
create function tests.combat_view() returns jsonb language sql as $$ select get_combat_view(tests.u('combat')) $$;
create function tests.has_number(j jsonb, n numeric) returns boolean language sql immutable as $$
  select jsonb_path_exists(j, 'strict $.** ? (@.type() == "number" && @ == $n)', jsonb_build_object('n', n))
$$;
grant execute on all functions in schema tests to authenticated, service_role;

select tests.act_as('player');
select is((select count(*)::int from combats), 0, 'T102: a player cannot read combats directly');
select is((select count(*)::int from combatants), 0, 'T102: nor combatants');
select is((select count(*)::int from combatant_secrets), 0, 'T102: nor their secrets');
select is((select count(*)::int from combat_log), 0, 'T102: nor the combat log');
select is((select count(*)::int from combat_actions), 0, 'T102: nor the actions');
select throws_ok($$ insert into combat_log (combat_id, seq, kind, visibility) values (tests.u('combat'), 9, 'forged', 'public') $$, '42501', null, 'T102: a player cannot write to the log');
select throws_ok($$ select get_combat_dm(tests.u('combat')) $$, '42501', null, 'T102: a player cannot open the DM view');
select is(jsonb_array_length(tests.combat_view() -> 'combatants'), 3, 'T102: the view lists the three visible combatants');
select ok(tests.combat_view()::text not like '%Lurking Horror%' and tests.combat_view()::text not like '%' || tests.u('cb:lurker') || '%', 'T102: no hidden combatant, by name or id');
select ok(tests.combat_view()::text not like '%STATBLOCK-CANARY%', 'T102: no stat block text');
select ok(tests.combat_view()::text not like '%NOTES-CANARY%', 'T102: no DM notes');
select ok(tests.combat_view()::text not like '%DMLOG-CANARY%' and tests.combat_view()::text like '%PUBLIC-LOG-OK%', 'T102: public log entries only');
select ok(not tests.has_number(tests.combat_view(), 4321) and not tests.has_number(tests.combat_view(), 8765), 'T102: no exact monster hit points');
select ok(not tests.has_number(tests.combat_view(), 29), 'T102: no monster armour class');
select is((select v -> 'roll' from jsonb_array_elements(tests.combat_view() -> 'log') v where v #>> '{payload,text}' = 'ROLLED-OK'),
  '{"dice": [17, 4], "kept": 17, "bonus": 5, "total": 22, "mode": "advantage"}'::jsonb, 'T102: a public roll''s dice, bonus and total are in the log (P5-6)');
select ok(tests.combat_view()::text not like '%ROLL-LABEL-CANARY%', 'T102: but not the roll''s label, which may name a hidden combatant');
select ok((select v -> 'roll' = 'null'::jsonb from jsonb_array_elements(tests.combat_view() -> 'log') v where v #>> '{payload,text}' = 'HIDDEN-ROLL-OK')
  and not tests.has_number(tests.combat_view(), 9137), 'T102: and nothing of a hidden roll');
select is((select v ->> 'healthBand' from jsonb_array_elements(tests.combat_view() -> 'combatants') v where v ->> 'name' = 'Marauder'), 'bloodied', 'T102: a monster shows a health band');
select is((select (v ->> 'ac')::int from jsonb_array_elements(tests.combat_view() -> 'combatants') v where v ->> 'name' = 'Brannoc'), 16, 'T102: the owner sees their character''s armour class');
select ok((select v ? 'hp' and not v ? 'ac' from jsonb_array_elements(tests.combat_view() -> 'combatants') v where v ->> 'name' = 'Pell'), 'T102: a party member''s hit points, not their armour class');
reset role;
update combats set settings = settings || '{"showMonsterOdds": false}' where id = tests.u('combat');
select tests.act_as('player');
select ok(not tests.has_number(tests.combat_view(), 29) and (tests.combat_view() #>> '{combat,settings,showMonsterOdds}') = 'false', 'T102: with monster odds off, still no armour class');
reset role;
select tests.act_as('outsider');
select throws_ok($$ select get_combat_view(tests.u('combat')) $$, '42501', null, 'T102: a stranger cannot open the view');
reset role;
select tests.act_as('dm');
select is((select count(*)::int from combatants where combat_id = tests.u('combat')), 4, 'T102: the DM reads every combatant');
select ok(get_combat_dm(tests.u('combat'))::text like '%STATBLOCK-CANARY%' and get_combat_dm(tests.u('combat'))::text like '%DMLOG-CANARY%', 'T102: the DM view has the stat blocks and the whole log');
select throws_ok($$ update combat_log set payload = '{}' where combat_id = tests.u('combat') $$, '42501', null, 'T102: the log cannot be changed');
select throws_ok($$ delete from combat_log where combat_id = tests.u('combat') $$, '42501', null, 'T102: or deleted');
select throws_ok($$ select combat_commit(tests.u('combat'), tests.u('campaign'), tests.u('user:dm'), 'dm-direct-1', 'x', 1) $$, '42501', null, 'T102: not even the DM calls combat_commit');
reset role;
select throws_ok($$ update combat_log set payload = '{}' where combat_id = tests.u('combat') $$, 'P0001', 'The combat log is append-only: entries cannot be changed or deleted', 'T102: the log is append-only for the table owner too');
select throws_ok($$ delete from combat_log where combat_id = tests.u('combat') $$, 'P0001', 'The combat log is append-only: entries cannot be changed or deleted', 'T102: and cannot be deleted while its combat exists');
select tests.act_as_service();
select is(combat_commit(tests.u('combat'), tests.u('campaign'), tests.u('user:dm'), 'stale-key-01', 'apply_damage', 7) ->> 'status', 'conflict', 'T102: a stale version is refused');
select is(combat_commit(tests.u('combat'), tests.u('campaign'), tests.u('user:dm'), 'damage-key-01', 'apply_damage', 1, null, '{}',
  (select jsonb_agg(to_jsonb(cb) || '{"hp_current": 12, "conditions": ["prone", "poisoned"]}') from combatants cb where cb.id = tests.u('cb:brannoc')),
  '{}', '[]', '[{"kind": "apply_damage", "payload": {"hp": 12}, "visibility": "public"}]', '{"hp": 12}') ->> 'version', '2', 'T102: a commit with the right version goes through and counts up');
select is(combat_commit(tests.u('combat'), tests.u('campaign'), tests.u('user:dm'), 'damage-key-01', 'apply_damage', 1) -> 'result', '{"hp": 12}'::jsonb, 'T102: the same key returns the stored result');
select is((select version from combats where id = tests.u('combat')), 2, 'T102: and writes nothing again');
select is((select max(seq) from combat_log where combat_id = tests.u('combat')), 12, 'T102: the log entry is appended after the last');
select is((select (sheet #>> '{hp,current}')::int from characters where id = tests.u('char:brannoc')), 12, 'T102: the character''s hit points follow while the combat runs');
select is((select conditions from characters where id = tests.u('char:brannoc')), array['prone', 'poisoned'], 'T102: and its conditions');
reset role;

-- T105: the end of a combat (P5-10). Death save pips reach only the character's player; the commit that ends the
-- combat writes the final numbers to the sheets (and later commits do not); a past combat is readable, and listed, by
-- the DM and by players who had a character in it; players cannot end a combat (T102: no direct access) or award XP
-- (T41).
insert into auth.users (id, email) values (tests.u('user:bystander'), 'bystander@test.local');
insert into members (campaign_id, user_id, role) values (tests.u('campaign'), tests.u('user:bystander'), 'player');
update combatants set death_saves = '{"status": "dying", "successes": 1, "failures": 2}' where id in (tests.u('cb:brannoc'), tests.u('cb:sera'));
select tests.act_as('player');
select is((select v -> 'deathSaves' from jsonb_array_elements(tests.combat_view() -> 'combatants') v where v ->> 'name' = 'Brannoc'),
  '{"status": "dying", "successes": 1, "failures": 2}'::jsonb, 'T105: a player sees their own character''s death saves');
select ok((select not v ? 'deathSaves' from jsonb_array_elements(tests.combat_view() -> 'combatants') v where v ->> 'name' = 'Pell'),
  'T105: but not another character''s');
reset role;
select tests.act_as_service();
select is(combat_commit(tests.u('combat'), tests.u('campaign'), tests.u('user:dm'), 'end-key-0001', 'end_combat', 2,
  null, '{"status": "ended", "ended_at": "2026-12-22T10:00:00Z"}',
  (select jsonb_agg(to_jsonb(cb) || '{"hp_current": 9, "hp_temp": 3}') from combatants cb where cb.id = tests.u('cb:brannoc'))) ->> 'status',
  'ok', 'T105: the DM''s end_combat commit goes through');
select is((select (sheet #>> '{hp,current}')::int from characters where id = tests.u('char:brannoc')), 9, 'T105: the final hit points go to the sheet');
select is((select (sheet #>> '{hp,temp}')::int from characters where id = tests.u('char:brannoc')), 3, 'T105: and the temporary hit points');
select is(combat_commit(tests.u('combat'), tests.u('campaign'), tests.u('user:dm'), 'late-key-0001', 'set_notes', 3,
  null, '{}',
  (select jsonb_agg(to_jsonb(cb) || '{"hp_current": 2}') from combatants cb where cb.id = tests.u('cb:brannoc'))) ->> 'status',
  'ok', 'T105: a later commit');
select is((select (sheet #>> '{hp,current}')::int from characters where id = tests.u('char:brannoc')), 9, 'T105: does not touch the sheet after the end');
reset role;
select tests.act_as('player');
select is(tests.combat_view() #>> '{combat,status}', 'ended', 'T105: a player who fought reads the past combat');
select is((select count(*)::int from list_combats(tests.u('campaign')) where id = tests.u('combat')), 1, 'T105: and finds it in the history');
reset role;
select tests.act_as('bystander');
select throws_ok($$ select get_combat_view(tests.u('combat')) $$, '42501', null, 'T105: a player who was not in it cannot read it');
select is((select count(*)::int from list_combats(tests.u('campaign'))), 0, 'T105: nor sees it listed');
reset role;
select tests.act_as('dm');
select is((select count(*)::int from list_combats(tests.u('campaign')) where id = tests.u('combat')), 1, 'T105: the DM lists every combat');
reset role;
select tests.act_as('outsider');
select throws_ok($$ select * from list_combats(tests.u('campaign')) $$, '42501', null, 'T105: a stranger lists nothing');
reset role;

-- T98: spectators (P4-10): they read what players read and write nowhere. The player of the fixture, who owns
-- characters, notes, messages and handouts by now, is turned into one.
-- A row of a table for tests.writes to try to insert again, the caller's own if there is one.
create function tests.sample(t text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r jsonb;
begin
  execute format('select to_jsonb(x) from %1$I x where coalesce(to_jsonb(x) ->> ''campaign_id'', %2$L) = %2$L order by (to_jsonb(x)::text like %3$L) desc limit 1', t, tests.u('campaign'), '%' || auth.uid() || '%') into r;
  return r;
end $$;
-- Every table with a policy that lets someone write, and what happens when the caller tries: 'refused', or what got
-- through. Each attempt is undone. Only rows of the fixture campaign count: the player has characters elsewhere too.
-- An insert that a trigger stops before row level security is asked (P0001, 22023, 23514) wrote nothing either; the
-- list of policies further down is what proves those.
create function tests.writes() returns table (tab text, cmd text, outcome text) language plpgsql as $$
declare
  t record;
  row_json jsonb;
  cols text;
  one text;
  here text;
  n int;
begin
  for t in select distinct p.tablename::text as name from pg_policies p where p.schemaname = 'public' and p.cmd <> 'SELECT' order by 1 loop
    select string_agg(quote_ident(attname), ', ' order by attnum), min(quote_ident(attname)) filter (where attnum = 1) into cols, one
      from pg_attribute where attrelid = ('public.' || t.name)::regclass and attnum > 0 and not attisdropped and attgenerated = '';
    row_json := tests.sample(t.name);
    here := case when cols like '%campaign_id%' then format(' where campaign_id = %L', tests.u('campaign')) else '' end;
    foreach cmd in array array['insert', 'update', 'delete'] loop
      tab := t.name;
      outcome := 'no sample';
      if cmd <> 'insert' or row_json is not null then
        begin
          if cmd = 'insert' then
            execute format('insert into %I (%s) overriding system value select %s from jsonb_populate_record(null::%I, $1)', t.name, cols, cols, t.name) using row_json;
          elsif cmd = 'update' then
            execute format('update %I set %s = %s', t.name, one, one) || here;
          else
            execute format('delete from %I', t.name) || here;
          end if;
          get diagnostics n = row_count;
          outcome := case when n = 0 then 'refused' else n || ' rows' end;
          raise exception 'undo' using errcode = 'ZZ001';
        exception
          when sqlstate 'ZZ001' then null;
          when insufficient_privilege then outcome := 'refused';
          when sqlstate 'P0001' or sqlstate '22023' or sqlstate '23514' then
            outcome := case when cmd = 'insert' then 'refused' else sqlerrm end;
          when others then outcome := sqlstate || ' ' || sqlerrm;
        end;
      end if;
      return next;
    end loop;
  end loop;
end $$;
-- How many rows the caller reads in each table of the campaign.
create function tests.reads() returns jsonb language plpgsql as $$
declare
  t text;
  n int;
  result jsonb := '{}';
begin
  for t in select c.relname from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'campaign_id' where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by 1 loop
    begin
      execute format('select count(*) from %I where campaign_id = %L', t, tests.u('campaign')) into n;
    exception when insufficient_privilege then n := 0;
    end;
    if n > 0 then result := result || jsonb_build_object(t, n); end if;
  end loop;
  return result;
end $$;
create table tests.kept (k text primary key, v jsonb);
grant select, insert on tests.kept to authenticated;
grant execute on all functions in schema tests to authenticated, service_role;

select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
insert into player_notes (campaign_id, user_id, body) values (tests.u('campaign'), tests.u('user:player'), 'A private note');
insert into messages (campaign_id, player_id, sender_id, body) values (tests.u('campaign'), tests.u('user:player'), tests.u('user:player'), 'Before');
insert into handouts (id, campaign_id, title, kind, body) values (tests.u('handout:s'), tests.u('campaign'), 'For everyone', 'text', 'Come at dusk');

select tests.act_as('player');
insert into tests.kept values ('player reads', tests.reads());
select ok((select v ?& array['messages', 'player_notes', 'characters', 'items', 'maps'] from tests.kept where k = 'player reads'), 'T98: the fixture gives the player something to read');
select ok((select string_agg(tab || ' ' || cmd, ', ') like '%characters update%' from tests.writes() where outcome like '% rows'), 'T98: the sweep notices a player''s writes');
select throws_ok($$ select set_member_role(tests.u('campaign'), tests.u('user:player'), 'spectator') $$, '42501', 'Only the DM can do that', 'T98: a player cannot change roles');
select is_empty($$ update members set role = 'spectator' where user_id = tests.u('user:player') returning user_id $$, 'T98: nor directly');
reset role;
select tests.act_as('dm');
select throws_ok($$ select set_member_role(tests.u('campaign'), tests.u('user:player'), 'dm') $$, '22023', 'A member is a player or a spectator', 'T98: nobody becomes a DM this way');
select throws_ok($$ select set_member_role(tests.u('campaign'), tests.u('user:dm'), 'spectator') $$, '22023', 'Only a player or a spectator can change role', 'T98: nor does a DM stop being one');
select throws_ok($$ update members set role = 'owner' where campaign_id = tests.u('campaign') and user_id = tests.u('user:player') $$, '23514', null, 'T98: there are three roles');
select lives_ok($$ select set_member_role(tests.u('campaign'), tests.u('user:player'), 'spectator') $$, 'T98: the DM makes the player a spectator');
reset role;
select tests.act_as('player');
select is(tests.reads(), (select v - 'character_drafts' from tests.kept where k = 'player reads'), 'T98: the spectator reads exactly what the player read');
select is((select coalesce(string_agg(tab || ' ' || cmd || ': ' || outcome, ', '), 'nothing') from tests.writes() where outcome not in ('refused', 'no sample') and tab not in ('profiles', 'campaigns')), 'nothing', 'T98: and writes to no table');
select is_empty($$ update campaigns set name = 'Mine' where id = tests.u('campaign') returning id $$, 'T98: nor to the campaign');
select throws_ok($$ insert into messages (campaign_id, player_id, sender_id, body) values (tests.u('campaign'), tests.u('user:player'), tests.u('user:player'), 'Hello') $$, null, null, 'T98: no message to the DM');
select throws_ok($$ select send_message(tests.u('campaign'), tests.u('user:player'), 'Hello') $$, '42501', null, 'T98: not through send_message either');
select throws_ok($$ insert into character_drafts (campaign_id, user_id) values (tests.u('campaign'), tests.u('user:player')) $$, '42501', null, 'T98: no new character is begun');
select throws_ok($$ select roll_ability_scores(tests.u('campaign')) $$, '42501', null, 'T98: no ability scores are rolled');
select throws_ok($$ select request_pause(tests.u('campaign')) $$, '42501', null, 'T98: no pause is asked for');
select throws_ok($$ select mark_thread_read(tests.u('campaign'), tests.u('user:player')) $$, '42501', null, 'T98: no thread is marked read');
select throws_ok($$ select send_realtime_event(tests.u('campaign'), 'campaign', 'ping', '{}') $$, '42501', null, 'T98: no ping is sent');
select throws_ok($$ select send_realtime_event(tests.u('campaign'), 'dm', 'dialogue_choice', '{}') $$, '42501', null, 'T98: no dialogue is answered');
select is(can_ping(tests.u('campaign')), false, 'T98: pings are off for a spectator');
select throws_ok($$ select use_feature(tests.u('char:tor'), 'Second Wind') $$, '42501', null, 'T98: their own character''s features are not spent');
select throws_ok($$ select cast_spell(tests.u('char:vex'), 'fire-bolt', 0) $$, '42501', null, 'T98: no spell is cast');
select throws_ok($$ select set_prepared_spells(tests.u('char:vex'), '{}') $$, '42501', null, 'T98: no spell is prepared');
select throws_ok($$ select roll_hit_die(tests.u('char:tor')) $$, '42501', null, 'T98: no Hit Point Die is rolled');
select throws_ok($$ select deposit_to_party(tests.u('char:brannoc'), '{"gp":1}', '') $$, '42501', null, 'T98: no coins are moved');
select throws_ok($$ select equip_item((select entity_id from items where owner_id = tests.u('char:brannoc') limit 1)) $$, '42501', null, 'T98: no item is put on');
select throws_ok($$ select offer_transfer((select entity_id from items where owner_id = tests.u('char:brannoc') limit 1), tests.u('char:kael')) $$, '42501', null, 'T98: no item is offered');
select lives_ok($$ select mark_seen(tests.u('campaign')) $$, 'T98: a spectator''s visit is noted');
select isnt((select last_seen_at from members where campaign_id = tests.u('campaign') and user_id = tests.u('user:player')), null, 'T98: as when they were last seen');
select is(realtime_can_read('campaign:' || tests.u('campaign')), true, 'T98: a spectator hears the campaign live');
select is(realtime_can_read('dm:' || tests.u('campaign')), false, 'T98: but not the DM''s channel');
reset role;
-- The whole list, so a function added later cannot forget spectators: whatever a player can call that changes data asks
-- can_play, plays_character or is_dm (or calls a function that does), never is_member or owns_character.
select is((select string_agg(p.proname, ', ' order by p.proname) from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.provolatile = 'v' and has_function_privilege('authenticated', p.oid, 'execute')
             and p.prosrc ~ '(is_member|owns_character)\('), 'mark_seen', 'T98: only mark_seen writes for any member');
select is((select string_agg(tablename || ': ' || policyname, ', ' order by tablename) from pg_policies where schemaname = 'public' and cmd <> 'SELECT'
           and coalesce(qual, '') || coalesce(with_check, '') !~ '(is_dm|can_play|plays_character)\('), 'campaigns: create own campaigns, profiles: update own profile', 'T98: only your own profile and a new campaign are written without a role');
select tests.act_as_service();
select is(member_role(tests.u('campaign'), tests.u('user:player')), 'spectator', 'T98: the Edge Functions see the role');
select throws_ok($$ select roll_d20(tests.u('user:player'), tests.u('campaign'), tests.u('char:tor'), 'check', 'Athletics', 0, 10, 'normal') $$, '42501', null, 'T98: a spectator rolls no dice');
select throws_ok($$ select create_character_from_wizard(tests.u('user:player'), tests.u('campaign'), 'Nia', '{}', '[]', 0) $$, '42501', null, 'T98: creates no character');
select throws_ok($$ select apply_level_up_from_function(tests.u('user:player'), tests.u('char:tor'), 2, '{}', '{}', 5) $$, '42501', null, 'T98: and levels none up');
reset role;
select tests.act_as('dm');
select ok(tests.u('user:player') = any (show_handout(tests.u('handout:s'), 'everyone')), 'T98: a handout for everyone is shown to spectators');
reset role;
select tests.act_as('player');
select is((select count(*)::int from handouts where id = tests.u('handout:s')), 1, 'T98: who can read it');
select is(mark_handout_seen(tests.u('handout:s')), false, 'T98: without a seen mark');
reset role;
select tests.act_as('dm');
select lives_ok($$ select set_member_role(tests.u('campaign'), tests.u('user:player'), 'player') $$, 'T98: and a player again');
reset role;
select tests.act_as('player');
select lives_ok($$ select send_message(tests.u('campaign'), tests.u('user:player'), 'Back') $$, 'T98: who can write');
reset role;

-- T99: the settings: checked, logged, the DM's alone
create function tests.gift() returns uuid language sql stable security definer set search_path = public as $$
  select i.entity_id from items i where i.owner_id = tests.u('char:brannoc') and not i.bound
    and not exists (select 1 from item_transfers t where t.item_id = i.entity_id and t.status = 'pending') order by 1 limit 1
$$;
grant execute on function tests.gift() to authenticated;
select tests.act_as('player');
select throws_ok($$ select set_campaign_setting(tests.u('campaign'), 'flanking', 'true') $$, '42501', 'Only the DM can do that', 'T99: a player cannot change a setting');
select is_empty($$ update campaigns set settings = '{}' where id = tests.u('campaign') returning id $$, 'T99: nor write the settings directly');
select is((select count(*)::int from settings_log), 0, 'T99: nor read the log');
select lives_ok($$ select cancel_transfer((offer_transfer(tests.gift(), tests.u('char:kael'), 1)).id) $$, 'T99: giving an item is allowed by default');
reset role;
select tests.act_as('dm');
select lives_ok($$ select set_campaign_setting(tests.u('campaign'), 'flanking', 'true') $$, 'T99: the DM changes one');
select lives_ok($$ select set_campaign_setting(tests.u('campaign'), 'flanking', 'true') $$, 'T99: twice the same');
select lives_ok($$ select set_campaign_setting(tests.u('campaign'), 'allowItemGifting', 'false') $$, 'T99: and another');
select is((select (settings ->> 'flanking') || ' ' || (settings ->> 'allowItemGifting') from campaigns where id = tests.u('campaign')), 'true false', 'T99: both are kept');
select is((select string_agg(key || ' ' || coalesce(old_value::text, '-') || ' ' || new_value::text || ' ' || (user_id = tests.u('user:dm'))::text, ', ' order by id) from settings_log where campaign_id = tests.u('campaign') and key in ('flanking', 'allowItemGifting')), 'flanking - true true, allowItemGifting - false true', 'T99: each change is logged once: who, which, from and to');
select lives_ok($$ select set_daylight_hours(tests.u('campaign'), 7, 19) $$, 'T99: the daylight function still works');
select is((select string_agg(key || ' ' || new_value::text, ', ' order by key) from settings_log where campaign_id = tests.u('campaign') and key like 'daylight%' and new_value in ('7', '19')), 'daylightEndHour 19, daylightStartHour 7', 'T99: and is logged too');
select throws_ok($$ select set_campaign_setting(tests.u('campaign'), 'flanking', '"yes"') $$, '22023', null, 'T99: a toggle is true or false');
select throws_ok($$ select set_campaign_setting(tests.u('campaign'), 'daylightStartHour', '24') $$, '22023', null, 'T99: an hour is 0 to 23');
select throws_ok($$ select set_campaign_setting(tests.u('campaign'), 'searchCooldownMinutes', '1441') $$, '22023', null, 'T99: a cooldown is at most a day');
select throws_ok($$ select set_campaign_setting(tests.u('campaign'), 'godMode', 'true') $$, '22023', 'That is not a valid value for the setting godMode', 'T99: an unknown setting is refused');
select throws_ok($$ update campaigns set settings = settings || '{"pingsEnabled": 3}' where id = tests.u('campaign') $$, '22023', null, 'T99: also when written directly');
select throws_ok($$ insert into settings_log (campaign_id, key) values (tests.u('campaign'), 'x') $$, '42501', null, 'T99: nobody writes the log');
select throws_ok($$ delete from settings_log $$, '42501', null, 'T99: nor empties it');
reset role;
select throws_ok($$ update settings_log set key = 'x' $$, 'P0001', 'The settings log is append-only: entries cannot be changed or deleted', 'T99: not even the database owner changes it');
select throws_ok($$ delete from settings_log $$, 'P0001', 'The settings log is append-only: entries cannot be changed or deleted', 'T99: or deletes from it');
select tests.act_as('player');
select throws_ok($$ select offer_transfer(tests.gift(), tests.u('char:kael'), 1) $$, '22023', 'The DM has turned off giving items to each other in this campaign', 'T99: players cannot give items when the rule is off');
reset role;

-- T103: the connection budget setting (P4-12)
select tests.act_as('dm');
select lives_ok($$ select set_campaign_setting(tests.u('campaign'), 'connectionBudget', '5') $$, 'T103: the DM sets the connection budget');
select lives_ok($$ select set_campaign_setting(tests.u('campaign'), 'connectionBudget', '200') $$, 'T103: up to the Free plan''s limit');
select throws_ok($$ select set_campaign_setting(tests.u('campaign'), 'connectionBudget', '4') $$, '22023', null, 'T103: not below 5');
select throws_ok($$ select set_campaign_setting(tests.u('campaign'), 'connectionBudget', '201') $$, '22023', null, 'T103: nor above 200');
reset role;
select tests.act_as('player');
select throws_ok($$ select set_campaign_setting(tests.u('campaign'), 'connectionBudget', '30') $$, '42501', 'Only the DM can do that', 'T103: a player cannot change it');
reset role;
select is((select settings -> 'connectionBudget' from campaigns where id = tests.u('campaign')), '200'::jsonb, 'T103: the last good value is kept');

-- T104: battle features (P5-8): the DM draws terrain and obstacles; members read them on maps they can read
select tests.act_as('dm');
select lives_ok($$ insert into battle_features (id, map_id, kind, points, label) values (tests.u('feature:bog'), tests.u('map:visible'), 'difficult_terrain', '[{"x":10,"y":10},{"x":40,"y":10},{"x":40,"y":40}]', 'Bog') $$, 'T104: the DM draws difficult terrain');
select lives_ok($$ insert into battle_features (map_id, kind, points, cover_level) values (tests.u('map:visible'), 'obstacle', '[{"x":50,"y":0},{"x":50,"y":90}]', 'half') $$, 'T104: and a wall as a line with half cover');
select lives_ok($$ insert into battle_features (map_id, kind, points, cover_level) values (tests.u('map:hidden'), 'obstacle', '[{"x":5,"y":5},{"x":9,"y":5},{"x":9,"y":9}]', 'total') $$, 'T104: and a pillar on the hidden map');
select throws_ok($$ insert into battle_features (map_id, kind, points) values (tests.u('map:visible'), 'obstacle', '[{"x":1,"y":1},{"x":2,"y":2}]') $$, '23514', null, 'T104: an obstacle needs a cover level');
select throws_ok($$ insert into battle_features (map_id, kind, points, cover_level) values (tests.u('map:visible'), 'difficult_terrain', '[{"x":1,"y":1},{"x":2,"y":2},{"x":3,"y":1}]', 'half') $$, '23514', null, 'T104: terrain gives no cover');
select throws_ok($$ insert into battle_features (map_id, kind, points) values (tests.u('map:visible'), 'difficult_terrain', '[{"x":1,"y":1},{"x":2,"y":2}]') $$, '23514', null, 'T104: terrain is a polygon of 3 points or more');
select throws_ok($$ insert into battle_features (map_id, kind, points) values (tests.u('map:visible'), 'difficult_terrain', '[{"x":1,"y":1},{"x":200,"y":2},{"x":3,"y":1}]') $$, '22023', null, 'T104: every point lies inside the map');
select throws_ok($$ insert into battle_features (map_id, kind, points) values (tests.u('map:visible'), 'difficult_terrain', '[{"x":1,"y":1},{"x":"a","y":2},{"x":3,"y":1}]') $$, '22023', null, 'T104: and is a pair of numbers');
select lives_ok($$ update battle_features set label = 'Deep bog' where id = tests.u('feature:bog') $$, 'T104: the DM edits a feature');
reset role;
select tests.act_as('player');
select is((select count(*)::int from battle_features where map_id = tests.u('map:visible')), 2, 'T104: a player reads the features of a map they can see');
select is((select count(*)::int from battle_features where map_id = tests.u('map:hidden')), 0, 'T104: but not of a hidden map');
select throws_ok($$ insert into battle_features (map_id, kind, points) values (tests.u('map:visible'), 'difficult_terrain', '[{"x":1,"y":1},{"x":2,"y":2},{"x":3,"y":1}]') $$, '42501', null, 'T104: a player cannot draw one');
update battle_features set label = 'Mine' where id = tests.u('feature:bog');
select is((select label from battle_features where id = tests.u('feature:bog')), 'Deep bog', 'T104: nor change one');
delete from battle_features where id = tests.u('feature:bog');
select is((select count(*)::int from battle_features where id = tests.u('feature:bog')), 1, 'T104: nor delete one');
reset role;
select tests.act_as('outsider');
select is((select count(*)::int from battle_features), 0, 'T104: a stranger reads none');
reset role;
select tests.act_as('dm');
select lives_ok($$ delete from battle_features where id = tests.u('feature:bog') $$, 'T104: the DM deletes a feature');
select is((select count(*)::int from battle_features where id = tests.u('feature:bog')), 0, 'T104: and it is gone');
reset role;

-- T100: the invite code, a removed member, and ownership
select tests.act_as('player');
select throws_ok($$ select rotate_invite_code(tests.u('campaign')) $$, '42501', null, 'T100: a player cannot rotate the invite code');
select throws_ok($$ select give_character(tests.u('char:tor'), tests.u('user:player')) $$, '42501', null, 'T100: nor hand out characters');
select throws_ok($$ select transfer_campaign(tests.u('campaign'), tests.u('user:player')) $$, '42501', null, 'T100: nor take the campaign');
select throws_ok($$ select delete_campaign(tests.u('campaign'), 'Fixture campaign') $$, '42501', null, 'T100: nor delete it');
reset role;
insert into tests.kept select 'code', to_jsonb(invite_code) from campaign_secrets where campaign_id = tests.u('campaign');
select tests.act_as('dm');
insert into tests.kept values ('new code', to_jsonb(rotate_invite_code(tests.u('campaign'))));
select is((select invite_code from campaign_secrets where campaign_id = tests.u('campaign')), (select v #>> '{}' from tests.kept where k = 'new code'), 'T100: the DM rotates the code');
reset role;
delete from members where campaign_id = tests.u('campaign') and user_id = tests.u('user:joiner');
select tests.act_as('joiner');
select throws_ok($$ select join_campaign((select v #>> '{}' from tests.kept where k = 'code')) $$, 'P0001', 'Invalid invite code', 'T100: the old code no longer works');
select lives_ok($$ select join_campaign((select v #>> '{}' from tests.kept where k = 'new code')) $$, 'T100: the new one does');
reset role;

select tests.act_as('dm');
select lives_ok($$ delete from members where campaign_id = tests.u('campaign') and user_id = tests.u('user:player') $$, 'T100: the DM removes the player');
select is((select count(*)::int from characters where id in (tests.u('char:tor'), tests.u('char:vex'), tests.u('char:brannoc')) and owner_id is null), 3, 'T100: their characters stay, with no owner');
reset role;
select tests.act_as('player');
select is(tests.reads(), '{}'::jsonb, 'T100: the removed player reads nothing of the campaign at once');
select is((select count(*)::int from campaigns where id = tests.u('campaign')), 0, 'T100: not even the campaign');
select is((select count(*)::int from handout_shares), 0, 'T100: nor what they were shown');
select is((select coalesce(string_agg(tab || ' ' || cmd || ': ' || outcome, ', '), 'nothing') from tests.writes() where outcome not in ('refused', 'no sample') and tab not in ('profiles', 'campaigns')), 'nothing', 'T100: and writes nothing');
select is(realtime_can_read('campaign:' || tests.u('campaign')), false, 'T100: nor joins the live channel');
-- owner_id is null now: each of these once asked "owner_id = me", which is then neither true nor false
select throws_ok($$ select get_here(tests.u('char:tor')) $$, '42501', null, 'T100: an unowned character is nobody''s to look around with');
select throws_ok($$ select roll_hit_die(tests.u('char:tor')) $$, '42501', null, 'T100: nor to roll for');
select throws_ok($$ select use_feature(tests.u('char:tor'), 'Second Wind') $$, '42501', null, 'T100: nor to play');
reset role;
select tests.act_as_service();
select throws_ok($$ select roll_d20(tests.u('user:joiner'), tests.u('campaign'), tests.u('char:tor'), 'check', 'Athletics', 0, 10, 'normal') $$, '42501', null, 'T100: another player cannot roll for it');
select throws_ok($$ select apply_level_up_from_function(tests.u('user:joiner'), tests.u('char:tor'), 2, '{}', '{}', 5) $$, '42501', null, 'T100: nor apply its level');
reset role;
select tests.act_as('dm');
select lives_ok($$ select offer_check(tests.u('campaign'), array[tests.u('char:tor')], 'athletics', 'check', 10, 'normal', null, true, 'Climb the wall', null) $$, 'T100: the DM can still offer it a check');
select throws_ok($$ select give_character(tests.u('char:tor'), tests.u('user:outsider')) $$, '22023', null, 'T100: a character is not given to a stranger');
select lives_ok($$ select give_character(tests.u('char:tor'), tests.u('user:joiner')) $$, 'T100: the DM gives it to another player');
select throws_ok($$ select give_character(tests.u('char:tor'), tests.u('user:roller')) $$, '22023', 'That character already has an owner', 'T100: only while it has no owner');
select throws_ok($$ update characters set owner_id = null where id = tests.u('char:tor') $$, 'P0001', 'A character keeps its owner and its campaign', 'T100: an owner is not taken away directly');
select throws_ok($$ select transfer_campaign(tests.u('campaign'), tests.u('user:outsider')) $$, '22023', null, 'T100: the campaign does not go to a stranger');
select lives_ok($$ select transfer_campaign(tests.u('campaign'), tests.u('user:joiner')) $$, 'T100: the owner transfers it');
select is((select string_agg(role, ' ') from members where campaign_id = tests.u('campaign') and user_id in (tests.u('user:dm'), tests.u('user:joiner'))), 'dm dm', 'T100: the new owner is a DM and the old one stays one');
select throws_ok($$ select transfer_campaign(tests.u('campaign'), tests.u('user:dm')) $$, '42501', 'Only the owner can transfer this campaign', 'T100: the old owner cannot take it back');
select throws_ok($$ delete from members where campaign_id = tests.u('campaign') and user_id = tests.u('user:joiner') $$, 'P0001', 'The owner stays a DM: transfer the campaign first', 'T100: nor remove the new owner');
select throws_ok($$ select delete_campaign(tests.u('campaign'), 'Fixture campaign') $$, '42501', 'Only the owner can delete this campaign', 'T100: nor delete it');
reset role;

-- T116: table music (0055). A DM shares a YouTube video; every member reads it, nobody else; only a DM sets or stops it,
-- and never by writing the table directly. Made-up video ids.
select tests.act_as('roller');
select throws_ok($$ select set_table_music(tests.u('campaign'), 'abcDEF12_-3', '', 0, 'Tavern', true, 0) $$, '42501', null, 'T116: a member who is not a DM shares no music');
select throws_ok($$ insert into table_music (campaign_id, video_id, updated_by) values (tests.u('campaign'), 'abcDEF12_-3', tests.u('user:roller')) $$, '42501', null, 'T116: nor writes the table');
select is(get_table_music(tests.u('campaign')) -> 'state', 'null'::jsonb, 'T116: before anything is shared, there is silence');
reset role;
select tests.act_as('dm');
select throws_ok($$ select set_table_music(tests.u('campaign'), 'javascript:', '', 0, null, true, 0) $$, '23514', null, 'T116: only a YouTube video id');
select throws_ok($$ select set_table_music(tests.u('campaign'), '', '', 0, null, true, 0) $$, '23514', null, 'T116: a video or a playlist');
select is((select set_table_music(tests.u('campaign'), 'abcDEF12_-3', '', 0, '  Tavern ', true, 42.5) ->> 'label'), 'Tavern', 'T116: the DM shares a video, its name trimmed');
select is((select set_table_music(tests.u('campaign'), 'abcDEF12_-3', 'PLfakeList0123', 2, null, false, 60) - 'updatedAt'),
  '{"videoId": "abcDEF12_-3", "playlistId": "PLfakeList0123", "index": 2, "label": null, "playing": false, "position": 60}'::jsonb,
  'T116: and changes it: one row a campaign');
select throws_ok($$ update table_music set playing = true where campaign_id = tests.u('campaign') $$, '42501', null, 'T116: the DM changes it only through the functions');
reset role;
select tests.act_as('roller');
select is(get_table_music(tests.u('campaign')) #>> '{state,playlistId}', 'PLfakeList0123', 'T116: a member hears what is shared');
select ok((get_table_music(tests.u('campaign')) ->> 'serverNow') is not null, 'T116: with the database''s clock');
reset role;
select tests.act_as('outsider');
select throws_ok($$ select get_table_music(tests.u('campaign')) $$, '42501', null, 'T116: a stranger hears nothing');
select is((select count(*)::int from table_music), 0, 'T116: nor reads the table');
select throws_ok($$ select stop_table_music(tests.u('campaign')) $$, '42501', null, 'T116: nor stops it');
reset role;
select tests.act_as('dm');
select lives_ok($$ select stop_table_music(tests.u('campaign')) $$, 'T116: the DM stops the music');
select is(get_table_music(tests.u('campaign')) -> 'state', 'null'::jsonb, 'T116: and it is silent again');
reset role;

-- T101: deleting a campaign: closed at once, restorable for 24 hours, then gone with everything in it
select tests.act_as('joiner');
select throws_ok($$ select delete_campaign(tests.u('campaign'), 'fixture') $$, '22023', 'Type the name of the campaign exactly as it is', 'T101: the name must match');
select is_empty($$ delete from campaigns where id = tests.u('campaign') returning id $$, 'T101: the row is not deleted directly');
select throws_ok($$ update campaigns set deleted_at = now() where id = tests.u('campaign') $$, 'P0001', 'Delete and restore a campaign from its settings', 'T101: nor marked directly');
select lives_ok($$ select delete_campaign(tests.u('campaign'), ' Fixture campaign ') $$, 'T101: the owner deletes it');
select is(tests.reads(), '{}'::jsonb, 'T101: the owner reads nothing in it');
select is((select count(*)::int from campaigns where id = tests.u('campaign')), 0, 'T101: nor lists it');
select throws_ok($$ select set_campaign_setting(tests.u('campaign'), 'flanking', 'false') $$, '42501', null, 'T101: nor changes it');
select is((select string_agg(name, ', ') from deleted_campaigns()), 'Fixture campaign', 'T101: it is among the campaigns to restore');
reset role;
select tests.act_as('outsider');
select is((select count(*)::int from deleted_campaigns()), 0, 'T101: for its DMs only');
select throws_ok($$ select restore_campaign(tests.u('campaign')) $$, '42501', null, 'T101: a stranger cannot restore it');
select throws_ok($$ select join_campaign((select v #>> '{}' from tests.kept where k = 'new code')) $$, 'P0001', 'Invalid invite code', 'T101: its invite code does not work');
reset role;
select tests.act_as_service();
select is(member_role(tests.u('campaign'), tests.u('user:dm')), null, 'T101: the Edge Functions see no members');
reset role;
select tests.act_as('dm');
select lives_ok($$ select restore_campaign(tests.u('campaign')) $$, 'T101: another DM restores it');
select ok((select count(*) from maps where campaign_id = tests.u('campaign')) > 0, 'T101: with everything in it');
reset role;
select tests.act_as('joiner');
select lives_ok($$ select delete_campaign(tests.u('campaign'), 'Fixture campaign') $$, 'T101: deleted again');
reset role;
select set_config('app.campaign_admin', 'on', true);
update campaigns set deleted_at = now() - interval '24 hours 1 minute' where id = tests.u('campaign');
select set_config('app.campaign_admin', '', true);
select tests.act_as('joiner');
select throws_ok($$ select restore_campaign(tests.u('campaign')) $$, '22023', 'This campaign can no longer be restored', 'T101: after 24 hours it cannot be restored');
select throws_ok($$ select purge_deleted_campaigns() $$, '42501', null, 'T101: nobody calls the clean-up directly');
select is((select count(*)::int from deleted_campaigns()), 0, 'T101: the campaign list clears it out');
reset role;
select is((select count(*)::int from campaigns where id = tests.u('campaign')), 0, 'T101: the row is gone');
select is(tests.reads(), '{}'::jsonb, 'T101: and nothing of it is left in any table');

select * from finish();
rollback;
