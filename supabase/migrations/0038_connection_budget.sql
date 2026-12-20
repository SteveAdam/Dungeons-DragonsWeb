-- P4-12: one more campaign setting, connectionBudget: how many live connections the DM means to use (5 to 200, default
-- 25). It only decides when the DM is warned; nothing is refused because of it. The rest of the list is as in 0036, and
-- lib/campaignSettings.ts holds the same list (a test compares the two).

create or replace function public.campaign_setting_ok(p_key text, p_value jsonb) returns boolean
language sql immutable set search_path = public as $$
  select case
    when p_key in ('milestoneLevelling', 'flanking', 'optionalFeats', 'encumbrance', 'autoJoinParty',
                   'shareGroupPositions', 'pingsEnabled', 'allowItemGifting', 'itemStatRequirements',
                   'prepareAfterRestOnly') then jsonb_typeof(p_value) = 'boolean'
    when p_key in ('daylightStartHour', 'daylightEndHour') then p_value::text ~ '^([0-9]|1[0-9]|2[0-3])$'
    when p_key = 'searchCooldownMinutes' then
      p_value::text ~ '^([0-9]|[1-9][0-9]{1,2}|1[0-3][0-9]{2}|14[0-3][0-9]|1440)$'
    when p_key = 'connectionBudget' then p_value::text ~ '^([5-9]|[1-9][0-9]|1[0-9]{2}|200)$'
    else false
  end
$$;
