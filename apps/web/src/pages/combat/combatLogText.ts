// P5-6: the combat log in words. The payloads are what the function wrote for everyone (a hidden combatant is
// "Someone"); the dice come from the roll itself and never include its label.
import type { HealthBand, LogEntry, ViewCombatant } from '../../data/combat';

const BAND_WORDS: Record<HealthBand, string> = {
  unhurt: 'unhurt',
  wounded: 'wounded',
  bloodied: 'bloodied',
  near_death: 'near death',
  down: 'down',
};

const CHOICE_WORDS: Record<string, string> = {
  dash: 'took the Dash action',
  disengage: 'took the Disengage action',
  dodge: 'took the Dodge action',
  help: 'took the Help action',
  hide: 'tried to hide',
  ready: 'readied an action',
  other: 'used a feature',
};

const str = (v: unknown, d = 'Someone') => (typeof v === 'string' && v ? v : d);

/** One entry in a sentence. */
export function logText(entry: LogEntry): string {
  const p = entry.payload;
  switch (entry.kind) {
    case 'combat_created':
      return 'The combat was set up.';
    case 'combatants_added':
      return 'Combatants joined the fight.';
    case 'combatant_removed':
      return 'A combatant left the fight.';
    case 'initiative':
      return `${str(p.name)} rolled ${String(p.total)} for Initiative.`;
    case 'combat_started':
      return 'The combat began.';
    case 'turn':
      return `Round ${String(p.round)}: ${str(p.name)}’s turn.`;
    case 'moved':
      return `${str(p.name)} moved ${String(p.feet)} ft.`;
    case 'pushed':
      return `${str(p.name)} was moved ${String(p.feet)} ft.`;
    case 'action':
      return `${str(p.name)} ${CHOICE_WORDS[str(p.choice, 'other')] ?? 'acted'}.`;
    case 'attack': {
      const head = `${str(p.attacker)} attacked ${str(p.target)} with ${str(p.weapon, 'a weapon')}`;
      if (!p.hit) return `${head}: a miss${p.fumble ? ' (a natural 1)' : ''}.`;
      const hit = `${head}: ${p.critical ? 'a critical hit' : 'a hit'} for ${String(p.damage ?? 0)} damage`;
      if (p.down) return `${hit}. ${str(p.target)} is down.`;
      if (typeof p.hp === 'number') return `${hit} (${p.hp} hit points left).`;
      if (typeof p.healthBand === 'string' && p.healthBand in BAND_WORDS)
        return `${hit} (${str(p.target)} is ${BAND_WORDS[p.healthBand as HealthBand]}).`;
      return `${hit}.`;
    }
    case 'concentration_started':
      return `${str(p.name)} began concentrating on ${str(p.spell, 'a spell')}.`;
    case 'death_save':
      return `${str(p.name)} made a death saving throw.`;
    case 'revealed':
      return `${str(p.name)} was revealed.`;
    case 'combat_ended':
      return 'The combat ended.';
    // P5-7: the DM's controls
    case 'undo':
      return `The DM undid the last action (${str(p.action, 'an action').replace(/_/g, ' ')}).`;
    case 'apply_damage':
    case 'heal':
    case 'set_temp_hp':
    case 'set_hp': {
      const what = {
        apply_damage: 'took damage',
        heal: 'was healed',
        set_temp_hp: 'gained temporary hit points',
        set_hp: 'had their hit points set',
      }[entry.kind];
      if (typeof p.hp === 'number') return `${str(p.name)} ${what} (${p.hp} hit points).`;
      if (typeof p.healthBand === 'string' && p.healthBand in BAND_WORDS)
        return `${str(p.name)} ${what} (${BAND_WORDS[p.healthBand as HealthBand]}).`;
      return `${str(p.name)} ${what}.`;
    }
    case 'apply_condition':
      return `${str(p.name)} is ${str(p.condition, 'affected')}.`;
    case 'remove_condition':
    case 'condition_ended':
      return `${str(p.name)} is no longer ${str(p.condition, 'affected')}.`;
    case 'condition_save':
      return `${str(p.name)} ${p.saved ? 'shook off' : 'is still'} ${str(p.condition, 'the condition')}${p.saved ? '' : ' (a failed save)'}.`;
    case 'save_action':
      return `${str(p.attacker)} used ${str(p.action, 'an action')}.`;
    case 'save_result': {
      const head = `${str(p.name)} ${p.saved ? 'saved' : 'failed'} against ${str(p.action, 'it')}`;
      const harm = Number(p.damage) > 0 ? `, taking ${String(p.damage)} damage` : '';
      const conds = Array.isArray(p.conditions) && p.conditions.length ? ` and is ${p.conditions.join(', ')}` : '';
      return `${head}${harm}${conds}${p.down ? `. ${str(p.name)} is down` : ''}.`;
    }
    case 'manual_action': {
      const kind = {
        legendary: 'a legendary action',
        lair: 'a lair action',
        bonus: 'a Bonus Action',
        reaction: 'a reaction',
      }[str(p.kind, 'other')];
      return `${str(p.name)} used ${kind ? `${kind}: ` : ''}${str(p.action, 'an action')}.`;
    }
    case 'opportunity':
      return `${str(p.mover)} left the reach of ${((p.attackers ?? []) as { name: string }[]).map(x => x.name).join(', ')}.`;
    case 'save_due':
      return `${str(p.name)} owes a DC ${String(p.dc)} save against ${str(p.condition, 'a condition')}.`;
    case 'notes':
      return 'The DM updated their notes.';
    default:
      // the DM's own record of what an action did (only the DM reads these)
      if (entry.kind === 'set_hp_detail') return `Hit points ${String(p.from)} → ${String(p.to)}.`;
      if (entry.kind === 'save_action_detail') return `DC ${String(p.dc)} ${str(p.ability, '').toUpperCase()} save.`;
      if (entry.kind.endsWith('_detail') && typeof p.hpAfter === 'number') {
        return `${String(p.dealt ?? p.amount ?? 0)} applied: ${p.hpAfter} hit points left.`;
      }
      return `${entry.kind.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase())}.`;
  }
}

/** The dice of an entry, e.g. "d20 17, 4 (advantage) + 5 = 22 against AC 15". AC only when the viewer knows it. */
export function rollText(entry: LogEntry, combatants: readonly ViewCombatant[]): string | null {
  const r = entry.roll;
  if (!r) return null;
  const dice = r.mode === 'normal' ? `d20 ${r.dice.join(', ')}` : `d20 ${r.dice.join(', ')} (${r.mode})`;
  const bonus = r.bonus === 0 ? '' : r.bonus > 0 ? ` + ${r.bonus}` : ` − ${-r.bonus}`;
  const targetId = entry.kind === 'attack' ? entry.payload.targetId : null;
  const ac = typeof targetId === 'string' ? combatants.find(c => c.id === targetId)?.ac : undefined;
  return `${dice}${bonus} = ${r.total}${typeof ac === 'number' ? ` against AC ${ac}` : ''}`;
}
