-- P6-6: what the ability path screens need beyond 0046.
--   * hide_step and undo_step: the DM's reveal toggle and "undo" on a step ticked off by mistake.
--   * path_templates: the DM saves a path's shape (mode, requirements, steps, reward) to start the next one from.
--   * path_notices: what a player is told about their paths (approved, a step revealed or done, completed), written
--     from the path log. Players cannot read the path tables, so this is their live feed: it never names a hidden
--     step, and says nothing about drafts.
-- App rules: undoing a step does not undo what its check rolled; a template keeps no secrets and no step states.

-- the log gains the new actions (adding a check does not rewrite the rows already there)
alter table public.path_audit drop constraint path_audit_action_check;
alter table public.path_audit add constraint path_audit_action_check check (action in (
  'requested', 'approved', 'declined', 'created', 'updated', 'step_revealed', 'step_hidden', 'step_check',
  'step_completed', 'step_undone', 'opened', 'completed', 'cancelled'));

-- STEPS -------------------------------------------------------------------------------------------

-- DM only: hides a revealed step again (one under way or done stays as it is).
create function public.hide_step(p_step uuid) returns public.path_steps
language plpgsql security definer set search_path = public as $$
declare
  s path_steps;
  p paths;
begin
  select * into s from path_steps where id = p_step;
  if s.id is null then
    raise exception 'There is no such step' using errcode = 'P0002';
  end if;
  p := path_for_dm(s.path_id);
  if s.state <> 'revealed' then
    raise exception 'Only a revealed step that has not started can be hidden' using errcode = '22023';
  end if;
  update path_steps set state = 'hidden' where id = p_step returning * into s;
  perform path_log(p.campaign_id, p.id, null, p.character_id, 'step_hidden', jsonb_build_object('stepId', s.id));
  return s;
end $$;

-- DM only: undoes a step ticked off by mistake. It goes back to revealed (its check, if rolled, stays rolled), and
-- a ready path goes back to active.
create function public.undo_step(p_step uuid) returns public.path_steps
language plpgsql security definer set search_path = public as $$
declare
  s path_steps;
  p paths;
begin
  select * into s from path_steps where id = p_step for update;
  if s.id is null then
    raise exception 'There is no such step' using errcode = 'P0002';
  end if;
  p := path_for_dm(s.path_id);
  if p.status not in ('requested', 'active', 'ready') then
    raise exception 'That path is finished' using errcode = '22023';
  end if;
  if s.state <> 'done' then
    raise exception 'That step is not done' using errcode = '22023';
  end if;
  if exists (select 1 from path_steps d where d.path_id = s.path_id and s.id = any (d.depends_on) and d.state = 'done') then
    raise exception 'Undo the steps that wait on this one first' using errcode = '22023';
  end if;
  update path_steps set state = 'revealed', result = null, done_at = null, done_by = null
   where id = p_step returning * into s;
  perform path_refresh_status(p.id);
  perform path_log(p.campaign_id, p.id, null, p.character_id, 'step_undone',
                   jsonb_build_object('stepId', s.id, 'title', s.title));
  return s;
end $$;

-- TEMPLATES ---------------------------------------------------------------------------------------

create table public.path_templates (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  -- { goal?, mode, requirements, reward, steps: [{ kind, title, params, dependsOn ("#n"), optional, revealed }] }
  definition jsonb not null check (jsonb_typeof(definition) = 'object'),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index path_templates_name on public.path_templates (campaign_id, lower(name));
alter table public.path_templates enable row level security;
revoke insert, update, delete, truncate on public.path_templates from anon, authenticated;
create policy "dm reads path templates" on public.path_templates for select to authenticated using (is_dm(campaign_id));

-- DM only: saves a template under a name, replacing one of the same name.
create function public.save_path_template(p_campaign uuid, p_name text, p_definition jsonb)
returns public.path_templates
language plpgsql security definer set search_path = public as $$
declare
  t path_templates;
  def jsonb := coalesce(p_definition, '{}');
begin
  perform require_dm(p_campaign);
  if jsonb_typeof(def) <> 'object' then
    raise exception 'The template is an object' using errcode = '22023';
  end if;
  if def ? 'requirements' and not path_requirements_valid(def -> 'requirements') then
    raise exception 'The template''s requirements are not valid' using errcode = '22023';
  end if;
  if def ? 'reward' and not path_reward_valid(def -> 'reward') then
    raise exception 'The template''s reward is not valid' using errcode = '22023';
  end if;
  if def ? 'steps' and (jsonb_typeof(def -> 'steps') <> 'array' or jsonb_array_length(def -> 'steps') > 50) then
    raise exception 'Steps are a list of at most 50' using errcode = '22023';
  end if;
  insert into path_templates (campaign_id, name, definition)
  values (p_campaign, btrim(coalesce(p_name, '')), def - 'dmNotes' - 'hiddenDetails')
  on conflict (campaign_id, lower(name)) do update set definition = excluded.definition, updated_at = now()
  returning * into t;
  return t;
end $$;

-- DM only.
create function public.delete_path_template(p_template uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c uuid;
begin
  select campaign_id into c from path_templates where id = p_template;
  if c is null then
    raise exception 'There is no such template' using errcode = 'P0002';
  end if;
  perform require_dm(c);
  delete from path_templates where id = p_template;
end $$;

-- NOTICES -----------------------------------------------------------------------------------------

create table public.path_notices (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  character_id uuid not null references public.characters (id) on delete cascade,
  path_id uuid references public.paths (id) on delete cascade,
  kind text not null check (kind in ('approved', 'declined', 'opened', 'step_revealed', 'step_completed',
                                     'step_undone', 'completed', 'cancelled')),
  message text not null check (char_length(message) between 1 and 400),
  created_at timestamptz not null default now(),
  seen_at timestamptz
);
create index path_notices_character_idx on public.path_notices (character_id, created_at desc);
alter table public.path_notices enable row level security;
revoke insert, update, delete, truncate on public.path_notices from anon, authenticated;
create policy "players read their path notices" on public.path_notices for select to authenticated
  using (owns_character(character_id));
alter publication supabase_realtime add table public.path_notices;

-- What the player is told, written as the log is. Drafts tell nothing; a hidden step is never named (a step is only
-- named once it is revealed or done, when the player sees it anyway).
create function public.path_notice_from_log() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  p paths;
  step_title text;
  goal_text text;
  msg text;
  k text := new.action;
begin
  if new.path_id is not null then
    select * into p from paths where id = new.path_id;
    if p.status = 'requested' then
      return new;
    end if;
  end if;
  if new.action in ('step_revealed', 'step_completed', 'step_undone') then
    select nullif(btrim(title), '') into step_title from path_steps where id = (new.details ->> 'stepId')::uuid;
  end if;
  case new.action
    when 'approved' then msg := format('The DM approved your path: %s.', p.name);
    when 'created' then msg := format('The DM opened a path for you: %s.', p.name); k := 'opened';
    when 'opened' then msg := format('A new path is open: %s.', p.name);
    when 'declined' then
      select coalesce(r.goal ->> 'text', r.goal ->> 'ref') || coalesce(': ' || nullif(r.decision_note, ''), '')
        into goal_text from path_requests r where r.id = new.request_id;
      msg := format('The DM declined your request for %s.', coalesce(goal_text, 'a path'));
    when 'step_revealed' then msg := format('A new step on %s: %s.', p.name, coalesce(step_title, 'a step'));
    when 'step_completed' then msg := format('Step done on %s: %s.', p.name, coalesce(step_title, 'a step'));
    when 'step_undone' then msg := format('A step on %s is no longer done: %s.', p.name, coalesce(step_title, 'a step'));
    when 'completed' then msg := format('Path complete: %s.', p.name);
    when 'cancelled' then msg := format('The DM ended the path %s.', p.name);
    else return new;
  end case;
  insert into path_notices (campaign_id, character_id, path_id, kind, message)
  values (new.campaign_id, new.character_id, new.path_id, k, left(msg, 400));
  return new;
end $$;
create trigger path_notice_from_log after insert on public.path_audit
  for each row execute function public.path_notice_from_log();

-- The character's player marks their notices seen.
create function public.mark_path_notices_seen(p_character uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not plays_character(p_character) then
    raise exception 'Only the character''s player can do that' using errcode = '42501';
  end if;
  update path_notices set seen_at = now() where character_id = p_character and seen_at is null;
  get diagnostics n = row_count;
  return n;
end $$;

-- GRANTS ------------------------------------------------------------------------------------------

revoke execute on function public.hide_step(uuid), public.undo_step(uuid),
  public.save_path_template(uuid, text, jsonb), public.delete_path_template(uuid), public.path_notice_from_log(),
  public.mark_path_notices_seen(uuid)
from public, anon, authenticated;
grant execute on function public.hide_step(uuid), public.undo_step(uuid),
  public.save_path_template(uuid, text, jsonb), public.delete_path_template(uuid), public.mark_path_notices_seen(uuid)
to authenticated;
