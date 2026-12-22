// P5-6: the combat log in words. The payloads are what the function wrote for everyone (a hidden combatant is
// "Someone"); the dice come from the roll itself and never include its label.
import type { HealthBand, LogEntry, SpellOutcome, ViewCombatant } from '../../data/combat';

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
    // P5-9: spells
    case 'spell_cast': {
      const slot = typeof p.slotLevel === 'number' ? ` with a level ${p.slotLevel} slot` : '';
      return `${str(p.caster)} cast ${str(p.spell, 'a spell')}${slot}${p.manual ? ': the DM resolves it' : ''}.`;
    }
    case 'spell_result': {
      const spell = str(p.spell, 'The spell');
      const text = spellOutcomeText(spell, {
        combatantId: '',
        name: str(p.name),
        saved: typeof p.saved === 'boolean' ? p.saved : null,
        ...(typeof p.hit === 'boolean' ? { hit: p.hit, critical: !!p.critical } : {}),
        damage: Number(p.damage ?? 0),
        healing: Number(p.healing ?? 0),
        condition: typeof p.condition === 'string' ? p.condition : null,
        unreached: !!p.unreached,
      });
      return p.down ? `${text.slice(0, -1)}. ${str(p.name)} is down.` : text;
    }
    case 'spell_ended': {
      const freed = Array.isArray(p.freed) ? (p.freed as string[]) : [];
      return `${str(p.caster)}’s ${str(p.spell, 'spell')} ended${freed.length ? `: ${freed.join(', ')} ${freed.length > 1 ? 'are' : 'is'} free of it` : ''}.`;
    }
    case 'concentration':
      return `${str(p.name)} ${p.kept ? 'kept' : 'lost'} Concentration (DC ${String(p.dc ?? '?')}).`;
    case 'death_save':
      // P5-10: others see only that a save was made, or how the dying ended
      switch (p.outcome) {
        case 'stable':
          return `${str(p.name)} is stable after three successful death saves.`;
        case 'dead':
          return `${str(p.name)} died.`;
        case 'regains_1_hp':
          return `${str(p.name)} rolled a 20 and is back up with 1 hit point.`;
        default:
          return `${str(p.name)} made a death saving throw.`;
      }
    case 'stabilised':
      if (!p.by) return `${str(p.name)} was made stable.`;
      return p.ok
        ? `${str(p.by)} gave first aid: ${str(p.name)} is stable.`
        : `${str(p.by)} tried first aid on ${str(p.name)}, without success.`;
    case 'unarmed': {
      // P5-12: a grapple or a shove
      const who = str(p.attacker);
      const whom = str(p.target);
      const outcomes: Record<string, string> = {
        grappled: `${who} grappled ${whom}.`,
        escaped: `${whom} slipped ${who}’s grapple.`,
        prone: `${who} shoved ${whom} Prone.`,
        pushed: `${who} shoved ${whom} 5 feet away.`,
        blocked: `${who} shoved ${whom}, but there was no room to push it.`,
        resisted: `${whom} resisted ${who}’s shove.`,
      };
      return outcomes[str(p.outcome, '')] ?? `${who} tried an Unarmed Strike on ${whom}.`;
    }
    case 'revealed':
      return `${str(p.name)} was revealed.`;
    case 'combat_ended': {
      const xp = Number(p.xp ?? 0);
      return xp > 0
        ? `The combat ended. The Party earned ${xp.toLocaleString('en-GB')} XP (${Number(p.each ?? 0).toLocaleString('en-GB')} each).`
        : 'The combat ended.';
    }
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
      if (entry.kind === 'unarmed_detail') {
        return `DC ${String(p.dc)} ${str(p.ability, '').toUpperCase()} save: ${String(p.total)}.`;
      }
      if (entry.kind === 'death_save_detail') {
        const st = (p.state ?? {}) as { successes?: number; failures?: number };
        return `${str(p.name)}’s death save: ${String(p.total ?? '?')} (${st.successes ?? 0} successes, ${st.failures ?? 0} failures).`;
      }
      if (entry.kind === 'spell_detail') {
        const rolled = (p.rolled ?? {}) as { damage?: number; healing?: number };
        const dice = [
          typeof rolled.damage === 'number' ? `${rolled.damage} damage rolled` : '',
          typeof rolled.healing === 'number' ? `${rolled.healing} healing rolled` : '',
        ].filter(Boolean);
        return `${str(p.spell, 'Spell')}: DC ${String(p.dc)}${dice.length ? `, ${dice.join(', ')}` : ''}.`;
      }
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

/** One target's result in words. */
export function spellOutcomeText(spell: string, o: SpellOutcome): string {
  if (o.unreached) return `${spell} could not reach ${o.name} (total cover).`;
  if (o.hit !== undefined) {
    return o.hit
      ? `${spell} hit ${o.name}${o.critical ? ' (a critical hit)' : ''} for ${o.damage} damage.`
      : `${spell} missed ${o.name}.`;
  }
  const parts: string[] = [];
  if (o.saved === true) parts.push('saved');
  if (o.saved === false) parts.push('failed the save');
  if (o.damage > 0) parts.push(`took ${o.damage} damage`);
  if ((o.healing ?? 0) > 0) parts.push(`regained ${o.healing} hit points`);
  if (o.condition) parts.push(`is ${o.condition}`);
  if (typeof o.total === 'number') parts.push(`(rolled ${o.total})`);
  return `${o.name} ${parts.length ? parts.join(', ') : 'was not affected'}.`;
}
