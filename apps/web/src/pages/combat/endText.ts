// P5-10: the words of the downed flow and the end of a combat: death save odds and pips, the XP split, and a past
// combat in the history list.
import type { CombatHistoryRow, DeathSaves, EndSummary } from '../../data/combat';

/** The odds of a death save: 10 or higher on a d20 succeeds; a 20 brings the creature back; a 1 is two failures. */
export const DEATH_SAVE_ODDS = { success: 11 / 20, twenty: 1 / 20, one: 1 / 20 } as const;

export const pct = (p: number) => `${Math.round(p * 100)}%`;

/** Pips in words and marks: "Successes ●●○, Failures ●○○". */
export function pipsText(d: DeathSaves): string {
  const row = (n: number) => '●'.repeat(Math.min(3, n)) + '○'.repeat(Math.max(0, 3 - n));
  return `Successes ${row(d.successes)}, failures ${row(d.failures)}`;
}

export const n = (v: number) => v.toLocaleString('en-GB');

/** The XP line: "50 XP: 16 each for 3 members (2 left over)". */
export function splitText(s: Pick<EndSummary, 'totalXp' | 'each' | 'members' | 'remainder'>): string {
  if (s.totalXp === 0) return 'No XP: no monster was defeated.';
  if (s.members === 0) return `${n(s.totalXp)} XP, but the Party has no members to share it.`;
  const left = s.remainder ? ` (${n(s.remainder)} left over, not awarded)` : '';
  return `${n(s.totalXp)} XP: ${n(s.each)} each for ${s.members} ${s.members === 1 ? 'member' : 'members'}${left}.`;
}

const STATUS: Record<CombatHistoryRow['status'], string> = {
  setup: 'being set up',
  active: 'under way',
  ended: 'over',
};

/** "21 Dec 2026" in the reader's own time zone. */
const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** One combat in words: its name, its state, how many rounds, and when. */
export function historyText(c: CombatHistoryRow): string {
  const rounds = c.round > 0 ? `, ${c.round} ${c.round === 1 ? 'round' : 'rounds'}` : '';
  const when = c.endedAt ?? c.startedAt ?? c.createdAt;
  return `${STATUS[c.status]}${rounds}, ${day(when)}`;
}
