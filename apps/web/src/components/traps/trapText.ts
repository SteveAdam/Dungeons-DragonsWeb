// P6-11: traps in words, for the DM's panel and the players' list.
import { ABILITY_LABELS, CONDITIONS } from '@dnd-manager/rules-engine';
import {
  TRAP_TEMPLATES,
  type TrapEffect,
  type TrapTemplateKey,
  type TrapState,
  type TrapTrigger,
} from '@dnd-manager/rules-engine/traps';
import { checkName } from '../dialogue/checkWords';

export const TRIGGER_WORDS: Record<TrapTrigger, string> = {
  enter: 'Stepping into it',
  touch: 'Touching it',
  open: 'Opening it',
  manual: 'Only when the DM sets it off',
};

export const TEMPLATE_WORDS: Record<TrapTemplateKey, string> = {
  pit: TRAP_TEMPLATES.pit.name,
  darts: TRAP_TEMPLATES.darts.name,
  net: TRAP_TEMPLATES.net.name,
  ceiling: TRAP_TEMPLATES.ceiling.name,
  gas: TRAP_TEMPLATES.gas.name,
  alarm: TRAP_TEMPLATES.alarm.name,
};

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const conditionName = (c: string) => capital(c);
export const CONDITION_OPTIONS = CONDITIONS.map(c => ({ value: c, label: conditionName(c) }));

/** "DC 13 Dexterity save: 2d4 Piercing, half on a success" — the DM's summary of an effect. */
export function effectText(effect: TrapEffect): string {
  const damage = effect.damage.map(d => `${d.dice} ${capital(d.type)}`).join(' + ');
  const conditions = effect.conditions.map(conditionName).join(', ');
  const hit = [damage, conditions].filter(Boolean).join('; ') || 'no damage';
  if (!effect.save) return hit;
  const save = `DC ${effect.save.dc} ${ABILITY_LABELS[effect.save.ability].label} save`;
  return `${save}: ${hit}, ${effect.save.onSuccess === 'half' ? 'half damage on a success' : 'nothing on a success'}`;
}

/** How a player might disarm a found trap ("Sleight of Hand with Thieves' Tools"), never with its DC. */
export function disarmWords(check: string | null, tool: string | null): string {
  if (!check) return 'No check disarms it: tell the DM what you do.';
  return `${checkName(check)}${tool ? ` with ${tool}` : ''}`;
}

const EVENT_WORDS: Record<string, string> = {
  placed: 'placed',
  changed: 'changed',
  removed: 'removed',
  duplicated: 'copied',
  reset: 'reset to armed',
  detected: 'found',
  triggered: 'set off',
  applied: 'applied',
  dismissed: 'let go',
  disarm_tried: 'disarm tried',
  disarmed: 'disarmed',
  disarm_failed: 'disarm failed',
};

/** One log entry in words: "Dart trap: applied to Sera, 7 damage (failed the save)". */
export function logText(e: { trapName: string; event: string; details: Record<string, unknown> }): string {
  const d = e.details;
  const what = EVENT_WORDS[e.event] ?? e.event;
  if (e.event === 'applied' && typeof d.name === 'string') {
    const save = d.save as { success?: boolean } | null | undefined;
    const saved = save ? (save.success ? ' (made the save)' : ' (failed the save)') : '';
    return `${e.trapName}: applied to ${d.name}, ${String(d.damage ?? 0)} damage${saved}`;
  }
  if (e.event === 'detected') {
    return `${e.trapName}: found by ${d.how === 'search' ? 'a search' : `passive score ${String(d.score ?? '')}`.trim()}`;
  }
  if (e.event === 'triggered' && typeof d.reason === 'string') return `${e.trapName}: set off (${d.reason})`;
  return `${e.trapName}: ${what}`;
}

/** A trap's state in words. */
export const STATE_WORDS: Record<TrapState, string> = {
  armed: 'armed, not found',
  detected: 'found',
  triggered: 'gone off',
  disarmed: 'disarmed',
};
