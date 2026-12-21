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
    default:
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
