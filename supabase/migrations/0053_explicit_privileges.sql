-- P7-1 follow-up: privileges that every project states for itself.
--
-- The tables and most helper functions were created relying on the project's default privileges. The development
-- project (now staging) and the local stack grant anon and authenticated everything on each new table, sequence and
-- function in public. The production project, created later, does not: there signed-in players could not read or
-- write almost any table, and verify:config showed 564 differences. So this migration:
--   1. grants on every table and sequence exactly what staging and the local stack already have (no change there);
--   2. takes anon and authenticated off the helper and trigger functions that production never gave them (no change
--      in production; PUBLIC stays where it was, and these helpers are only called from security definer functions);
--   3. re-creates the maps storage policy as 0002 defines it: staging still had the version from before 0002 changed;
--   4. sets the same defaults for future objects everywhere, so a new table or function behaves the same in every
--      project. A new function still needs its own grant to authenticated, as before.

-- 1. tables and sequences ---------------------------------------------------------------------------------------------

grant select, insert, update, delete on public.ability_roll_uses to anon;
grant select, insert, update, delete on public.ability_roll_uses to authenticated;
grant select, insert, update, delete on public.battle_features to anon;
grant select, insert, update, delete on public.battle_features to authenticated;
grant select, insert, update, delete on public.calendars to authenticated;
grant select, insert, update, delete on public.campaign_secrets to anon;
grant select, insert, update, delete on public.campaign_secrets to authenticated;
grant select, insert, update, delete on public.campaign_spotlight to authenticated;
grant select, insert, update, delete on public.campaigns to anon;
grant select, insert, update, delete on public.campaigns to authenticated;
grant select, insert, update, delete on public.character_details to anon;
grant select, insert, update, delete on public.character_details to authenticated;
grant select, insert, update, delete on public.character_drafts to anon;
grant select, insert, update, delete on public.character_drafts to authenticated;
grant select on public.character_feature_uses to anon;
grant select on public.character_feature_uses to authenticated;
grant select on public.character_spell_state to anon;
grant select on public.character_spell_state to authenticated;
grant select, insert, update, delete on public.characters to anon;
grant select, insert, update, delete on public.characters to authenticated;
grant select, insert, update, delete on public.check_answers to authenticated;
grant select, insert, update, delete on public.check_requests to authenticated;
grant select on public.combat_actions to authenticated;
grant insert, select on public.combat_log to authenticated;
grant select, insert, update, delete on public.combatant_secrets to authenticated;
grant select, insert, update, delete on public.combatants to authenticated;
grant select, insert, update, delete on public.combats to authenticated;
grant select, insert, update, delete on public.content_discoveries to anon;
grant select, insert, update, delete on public.content_discoveries to authenticated;
grant select, insert, update, delete on public.content_links to anon;
grant select, insert, update, delete on public.content_links to authenticated;
grant insert, select, update on public.custom_content to authenticated;
grant select, insert, update, delete on public.dialogue_lines to authenticated;
grant select, insert, update, delete on public.dialogue_log to authenticated;
grant select, insert, update, delete on public.discovery_notices to anon;
grant select, insert, update, delete on public.discovery_notices to authenticated;
grant select on public.downtime_activities to authenticated;
grant select on public.downtime_periods to authenticated;
grant select, insert, update, delete on public.effect_secrets to anon;
grant select, insert, update, delete on public.effect_secrets to authenticated;
grant select, insert, update, delete on public.effects to anon;
grant select, insert, update, delete on public.effects to authenticated;
grant select, insert, update, delete on public.encounter_rolls to anon;
grant select, insert, update, delete on public.encounter_rolls to authenticated;
grant select, insert, update, delete on public.entities to anon;
grant select, insert, update, delete on public.entities to authenticated;
grant select, insert, update, delete on public.entity_folders to anon;
grant select, insert, update, delete on public.entity_folders to authenticated;
grant select, insert, update, delete on public.entity_links to anon;
grant select, insert, update, delete on public.entity_links to authenticated;
grant select, insert, update, delete on public.entity_page_secrets to anon;
grant select, insert, update, delete on public.entity_page_secrets to authenticated;
grant select, insert, update, delete on public.entity_pages to anon;
grant select, insert, update, delete on public.entity_pages to authenticated;
grant select on public.feature_use_log to anon;
grant select on public.feature_use_log to authenticated;
grant select, insert, update, delete on public.fog_strokes to authenticated;
grant select, insert, update, delete on public.folders to anon;
grant select, insert, update, delete on public.folders to authenticated;
grant select on public.game_clock_events to anon;
grant select on public.game_clock_events to authenticated;
grant select, insert, update, delete on public.graph_positions to anon;
grant select, insert, update, delete on public.graph_positions to authenticated;
grant select, insert, update, delete on public.handout_shares to authenticated;
grant select, insert, update, delete on public.handouts to authenticated;
grant select on public.hazard_log to anon;
grant select on public.hazard_log to authenticated;
grant select on public.injuries to anon;
grant select on public.injuries to authenticated;
grant select on public.injury_cure_offers to anon;
grant select on public.injury_cure_offers to authenticated;
grant select on public.injury_log to anon;
grant select on public.injury_log to authenticated;
grant select on public.injury_notices to anon;
grant select on public.injury_notices to authenticated;
grant select on public.injury_secrets to anon;
grant select on public.injury_secrets to authenticated;
grant select, insert, update, delete on public.item_secrets to anon;
grant select, insert, update, delete on public.item_secrets to authenticated;
grant select on public.item_transfers to anon;
grant select on public.item_transfers to authenticated;
grant delete, select, update on public.items to anon;
grant delete, select, update on public.items to authenticated;
grant select on public.ledger to anon;
grant select on public.ledger to authenticated;
grant select on public.level_up_events to anon;
grant select on public.level_up_events to authenticated;
grant select, insert, update, delete on public.links to anon;
grant select, insert, update, delete on public.links to authenticated;
grant select, insert, update, delete on public.map_lights to anon;
grant select, insert, update, delete on public.map_lights to authenticated;
grant select, insert, update, delete on public.maps to anon;
grant select, insert, update, delete on public.maps to authenticated;
grant select, insert, update, delete on public.members to anon;
grant select, insert, update, delete on public.members to authenticated;
grant select, insert, update, delete on public.messages to authenticated;
grant select, insert, update, delete on public.npc_profiles to authenticated;
grant select, insert, update, delete on public.page_secrets to anon;
grant select, insert, update, delete on public.page_secrets to authenticated;
grant select, insert, update, delete on public.pages to anon;
grant select, insert, update, delete on public.pages to authenticated;
grant select, insert, update, delete on public.parties to anon;
grant select, insert, update, delete on public.parties to authenticated;
grant select, insert, update, delete on public.party_group_members to anon;
grant select, insert, update, delete on public.party_group_members to authenticated;
grant select, insert, update, delete on public.party_groups to anon;
grant select, insert, update, delete on public.party_groups to authenticated;
grant select, insert, update, delete on public.party_members to anon;
grant select, insert, update, delete on public.party_members to authenticated;
grant select on public.path_audit to anon;
grant select on public.path_audit to authenticated;
grant select on public.path_events to authenticated;
grant select on public.path_notices to anon;
grant select on public.path_notices to authenticated;
grant select on public.path_requests to anon;
grant select on public.path_requests to authenticated;
grant select on public.path_secrets to anon;
grant select on public.path_secrets to authenticated;
grant select on public.path_steps to anon;
grant select on public.path_steps to authenticated;
grant select on public.path_templates to anon;
grant select on public.path_templates to authenticated;
grant select on public.paths to anon;
grant select on public.paths to authenticated;
grant select, insert, update, delete on public.pin_secrets to anon;
grant select, insert, update, delete on public.pin_secrets to authenticated;
grant select, insert, update, delete on public.ping_mutes to authenticated;
grant select, insert, update, delete on public.pins to anon;
grant select, insert, update, delete on public.pins to authenticated;
grant select, insert, update, delete on public.player_notes to authenticated;
grant select, insert, update, delete on public.profiles to anon;
grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.region_content to anon;
grant select, insert, update, delete on public.region_content to authenticated;
grant select, insert, update, delete on public.region_content_secrets to anon;
grant select, insert, update, delete on public.region_content_secrets to authenticated;
grant select, insert, update, delete on public.region_searches to anon;
grant select, insert, update, delete on public.region_searches to authenticated;
grant select, insert, update, delete on public.regions to anon;
grant select, insert, update, delete on public.regions to authenticated;
grant select on public.rest_events to anon;
grant select on public.rest_events to authenticated;
grant select on public.rest_log to anon;
grant select on public.rest_log to authenticated;
grant select on public.rest_requests to anon;
grant select on public.rest_requests to authenticated;
grant select on public.rolls to anon;
grant select on public.rolls to authenticated;
grant select, insert, update, delete on public.safety_events to authenticated;
grant select on public.settings_log to authenticated;
grant select, insert, update, delete on public.spawn_pins to anon;
grant select, insert, update, delete on public.spawn_pins to authenticated;
grant select on public.spell_casts to anon;
grant select on public.spell_casts to authenticated;
grant select on public.srd_armor to anon;
grant select on public.srd_armor to authenticated;
grant select on public.srd_backgrounds to anon;
grant select on public.srd_backgrounds to authenticated;
grant select on public.srd_classes to anon;
grant select on public.srd_classes to authenticated;
grant select on public.srd_monsters to anon;
grant select on public.srd_monsters to authenticated;
grant select on public.srd_resources to anon;
grant select on public.srd_resources to authenticated;
grant select on public.srd_species to anon;
grant select on public.srd_species to authenticated;
grant select on public.srd_spells to anon;
grant select on public.srd_spells to authenticated;
grant select on public.srd_weapons to anon;
grant select on public.srd_weapons to authenticated;
grant select on public.trap_detections to authenticated;
grant select on public.trap_disarms to authenticated;
grant select on public.trap_log to authenticated;
grant select on public.trap_prompts to authenticated;
grant select, insert, update, delete on public.trap_secrets to authenticated;
grant select, insert, update, delete on public.traps to authenticated;
grant select on public.travel_route_days to anon;
grant select on public.travel_route_days to authenticated;
grant select on public.travel_routes to anon;
grant select on public.travel_routes to authenticated;
grant select on public.wallets to anon;
grant select on public.wallets to authenticated;
grant select, insert, update, delete on public.weather_days to authenticated;
grant select, insert, update, delete on public.weather_zones to authenticated;
grant select, insert, update, delete on public.world_events to authenticated;

-- the sequences behind bigint ids: players insert fog strokes and safety events directly
grant usage, select, update on all sequences in schema public to anon, authenticated;

-- 2. functions ------------------------------------------------------------------------------------------------------

revoke execute on function
  public.check_unique_name(),
  public.custom_content_touch(),
  public.dialogue_check_key_valid(text),
  public.dialogue_options_valid(jsonb),
  public.entity_pages_fill(),
  public.fog_points_valid(jsonb, integer),
  public.fog_strokes_check(),
  public.graph_positions_fill(),
  public.handouts_keep_owner(),
  public.health_band(integer, integer),
  public.injury_consequence_valid(jsonb),
  public.injury_consequences_valid(jsonb),
  public.injury_cure_valid(jsonb),
  public.injury_cures_valid(jsonb, boolean),
  public.injury_cures_valid(jsonb),
  public.injury_for_dm(uuid),
  public.injury_player_cures(jsonb),
  public.link_end_readable(text, uuid),
  public.link_names(text),
  public.links_drop_source(),
  public.links_follow_names(),
  public.links_from_body(),
  public.name_key(text),
  public.page_campaign(uuid),
  public.pages_legacy_date_guard(),
  public.party_groups_clear_position(),
  public.path_event_from_character(),
  public.path_event_from_check(),
  public.path_event_from_dialogue(),
  public.path_event_from_downtime(),
  public.path_event_from_group_move(),
  public.path_event_from_item(),
  public.path_events_frozen(),
  public.path_known_spells(jsonb),
  public.path_num(text),
  public.path_progress_after_log(),
  public.path_step_matches(text, jsonb, uuid, uuid, text[], integer),
  public.rest_requests_check(),
  public.touch_updated_at(),
  public.trap_detect_valid(jsonb),
  public.trap_disarm_valid(jsonb),
  public.trap_effect_valid(jsonb),
  public.weather_zones_check(),
  public.world_events_check()
from anon, authenticated;

-- 3. the maps storage policy ----------------------------------------------------------------------------------------

drop policy if exists "maps: read what the map policy lets you read" on storage.objects;
create policy "maps: read what the map policy lets you read" on storage.objects for select to authenticated
  using (bucket_id = 'maps' and (is_dm(folder_campaign(name)) or can_read_map_image(name)));

-- 4. defaults for what later migrations create ----------------------------------------------------------------------

alter default privileges for role postgres in schema public
  grant select, insert, update, delete on tables to anon, authenticated;
alter default privileges for role postgres in schema public
  grant usage, select, update on sequences to anon, authenticated;
alter default privileges for role postgres in schema public
  revoke execute on functions from anon, authenticated;
