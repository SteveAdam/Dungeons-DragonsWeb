// P6-3: rests in words, for the sheet's rest box, the result card, the DM's queue and the rest log.
import type { RestKind, RestLogEntry, RestRequest, RestResult } from '../../../data/rest';
import { plural } from '../features/featureUseText';

export const restName = (kind: RestKind) => (kind === 'short' ? 'short rest' : 'long rest');
export const RestName = (kind: RestKind) => (kind === 'short' ? 'Short rest' : 'Long rest');

/** 3600 -> "1 hour", 5400 -> "1 hour 30 minutes", 900 -> "15 minutes". */
export function formatSpan(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return plural(m, 'minute');
  return m === 0 ? plural(h, 'hour') : `${plural(h, 'hour')} ${plural(m, 'minute')}`;
}

/** Where an open request stands, for the people resting. */
export function describeStatus(r: RestRequest): string {
  const name = restName(r.kind);
  if (r.status === 'pending') return `Waiting for the DM to approve the ${name}.`;
  if (r.status === 'awaiting_choices') return `Short rest under way: choose how many Hit Point Dice to spend.`;
  if (r.status === 'approved') return `Long rest under way${r.moveClock ? '' : ' (the clock stays where it is)'}.`;
  if (r.status === 'declined') return `The DM declined the ${name}${r.note ? `: ${r.note}` : '.'}`;
  if (r.status === 'cancelled') return `The ${name} was cancelled.`;
  return r.status === 'interrupted' ? `The ${name} was interrupted.` : `The ${name} is over.`;
}

/** What one character got, a sentence each. */
export function describeResult(r: RestResult): string[] {
  if (r.benefit === 'none') return [r.reason ?? 'No benefit from this rest.'];
  const lines: string[] = [];
  if (r.benefit === 'short') {
    const dice = r.perDie ?? [];
    if (dice.length > 0) {
      const rolls = dice.map(d => `${d.roll} on the ${d.die}`).join(', ');
      lines.push(
        `Spent ${plural(dice.length, 'Hit Point Die', 'Hit Point Dice')} (rolled ${rolls}): ${plural(r.healed ?? 0, 'hit point')} back, now ${r.hp}.`,
      );
    } else {
      lines.push('No Hit Point Dice spent.');
    }
  } else {
    lines.push(`Hit points back to full (${r.hp}): ${plural(r.healed ?? 0, 'hit point')} regained.`);
    if (r.hitDiceRestored) lines.push(`${plural(r.hitDiceRestored, 'Hit Point Die', 'Hit Point Dice')} back.`);
    if (r.exhaustionBefore !== undefined && r.exhaustion !== undefined && r.exhaustion < r.exhaustionBefore) {
      lines.push(`Exhaustion down from ${r.exhaustionBefore} to ${r.exhaustion}.`);
    }
    if (r.tempLost) lines.push(`${plural(r.tempLost, 'Temporary Hit Point')} gone.`);
    if (r.concentrationEnded) lines.push(`Concentration on ${r.concentrationEnded} ended.`);
  }
  if (r.slotsRestored) lines.push(`${plural(r.slotsRestored, 'spell slot')} back.`);
  if (r.resourcesRestored?.length) lines.push(`Back: ${r.resourcesRestored.join(', ')}.`);
  if (r.effectsEnded) lines.push(`${plural(r.effectsEnded, 'effect')} ended.`);
  return lines;
}

/** One line of the DM's rest log. */
export function describeLogEntry(e: RestLogEntry): string {
  const who = e.groupName ?? Object.values(e.results)[0]?.name ?? 'A character';
  const span = formatSpan(e.endedAtSeconds - e.startedAtSeconds);
  const how = e.interrupted ? `interrupted after ${span}` : span;
  const clock = !e.clockMoved
    ? 'the clock stayed'
    : e.clockAdvancedSeconds > 0
      ? `the clock moved ${formatSpan(e.clockAdvancedSeconds)}`
      : 'the clock was already past it';
  const encounter = e.encounter?.results.length
    ? `; encounter: ${e.encounter.results.map(x => `${x.name} ×${x.count}`).join(', ')}`
    : e.encounter
      ? '; no encounter'
      : '';
  return `${RestName(e.kind)}, ${who} (${how}); ${clock}${encounter}.`;
}

/** The latest rest a character took part in, if any. */
export const latestRestFor = (log: readonly RestLogEntry[], characterId: string) =>
  log.find(e => e.characterIds.includes(characterId) && e.results[characterId]) ?? null;

/** Whether this request is about this character. */
export const isFor = (r: RestRequest, characterId: string) =>
  r.characterId === characterId || r.members.includes(characterId);
