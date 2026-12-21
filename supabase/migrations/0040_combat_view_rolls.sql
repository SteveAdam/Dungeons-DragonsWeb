-- P5-6: the combat screen's log shows the dice of each public roll: the d20s, the bonus and the total. The view
-- takes them from the roll itself, only when the roll is not hidden, and leaves its label out: a roll's label names
-- the roller, which may be a hidden combatant. Everything else is as 0039_combat.sql made it.

create or replace function public.get_combat_view(p_combat uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  c combats;
  me constant uuid := auth.uid();
  current_id uuid;
begin
  select * into c from combats where id = p_combat;
  if c.id is null or me is null or not is_member(c.campaign_id) then
    raise exception 'No such combat' using errcode = '42501';
  end if;
  current_id := case when c.status = 'active' then c.turn_order[c.turn_index + 1] end;
  return jsonb_build_object(
    'combat', jsonb_build_object(
      'id', c.id, 'name', c.name, 'status', c.status, 'round', c.round, 'version', c.version, 'mapId', c.map_id,
      'grid', c.grid,
      'settings', jsonb_build_object(
        'showMonsterOdds', coalesce((c.settings ->> 'showMonsterOdds')::boolean, true),
        'diagonalRule', coalesce(c.settings ->> 'diagonalRule', 'chebyshev')),
      -- a hidden combatant's turn shows as nobody's
      'currentCombatantId', (select cb.id from combatants cb where cb.id = current_id and not cb.hidden)),
    'combatants', coalesce((
      select jsonb_agg(v order by v ->> 'orderIndex', v ->> 'name')
      from (
        select jsonb_build_object(
          'id', cb.id, 'kind', cb.kind, 'name', cb.name, 'side', cb.side, 'size', cb.size,
          'x', cb.x, 'y', cb.y, 'initiative', cb.initiative,
          'orderIndex', lpad(coalesce(array_position(c.turn_order, cb.id), 9999)::text, 4, '0'),
          'conditions', cb.conditions, 'defeated', cb.defeated, 'characterId', cb.character_id
        ) || case
          when cb.kind = 'character' then jsonb_build_object(
            'hp', cb.hp_current, 'hpMax', cb.hp_max, 'hpTemp', cb.hp_temp,
            'deathSaves', cb.death_saves, 'mine', ch.owner_id = me)
            || case when ch.owner_id = me then jsonb_build_object(
                 'ac', cb.ac, 'speed', cb.speed, 'concentration', cb.concentration, 'resources', cb.resources)
               else '{}'::jsonb end
          else jsonb_build_object('healthBand', health_band(cb.hp_current, cb.hp_max), 'mine', false)
        end as v
        from combatants cb left join characters ch on ch.id = cb.character_id
        where cb.combat_id = c.id and not cb.hidden and not cb.removed
      ) rows), '[]'::jsonb),
    'log', coalesce((
      select jsonb_agg(jsonb_build_object('seq', l.seq, 'kind', l.kind, 'payload', l.payload, 'createdAt', l.created_at,
                                          -- P5-6: the dice of a roll anyone may see; never its label (it may name a
                                          -- hidden combatant) and never a hidden roll
                                          'roll', (select jsonb_build_object('dice', r.dice, 'kept', r.kept,
                                                                             'bonus', r.bonus, 'total', r.total,
                                                                             'mode', r.mode)
                                                   from rolls r where r.id = l.roll_id and not r.hidden))
                       order by l.seq)
      from (select * from combat_log where combat_id = c.id and visibility = 'public' order by seq desc limit 200) l
    ), '[]'::jsonb)
  );
end $$;
