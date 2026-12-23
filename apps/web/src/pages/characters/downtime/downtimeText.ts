// P6-4: downtime in words.
import { checkName } from '../../../components/dialogue/checkWords';
import {
  COINS,
  type ActivityOutcome,
  type ActivityStatus,
  type Coins,
  type DowntimeActivity,
  type DowntimeKind,
} from '../../../data/downtime';
import { plural } from '../features/featureUseText';

export const KIND_NAMES: Record<DowntimeKind, string> = {
  training: 'Training',
  crafting: 'Crafting',
  research: 'Research',
  work: 'Work',
  custom: 'Something else',
};

const STATUS_WORDS: Record<ActivityStatus, string> = {
  proposed: 'Waiting for the DM',
  approved: 'Approved',
  in_progress: 'Under way',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

/** "50 gp", "1 pp, 5 sp", or "free". */
export function coinsText(c: Coins): string {
  const parts = COINS.filter(k => (c[k] ?? 0) > 0).map(k => `${c[k]} ${k}`);
  return parts.length ? parts.join(', ') : 'free';
}

/** A copper amount as gold, silver and copper pieces (as prices are written). */
export const cpToCoins = (cp: number): Coins => ({
  gp: Math.floor(cp / 100),
  sp: Math.floor(cp / 10) % 10,
  cp: cp % 10,
});

export const daysText = (n: number) => plural(n, 'day');

/** Where an activity stands, from its owner's side. */
export function activityStatus(a: DowntimeActivity): string {
  if ((a.status === 'approved' || a.status === 'in_progress') && a.daysDone >= a.daysRequired) {
    if (a.check && a.checkRequestId) return `Days done: roll ${checkName(a.check.skill)} when asked`;
    return 'Days done: waiting for the DM to complete it';
  }
  return STATUS_WORDS[a.status];
}

/** The check in words: "Performance, DC 12" (the DC is left out when the DM hid the odds from players). */
export function checkText(check: NonNullable<DowntimeActivity['check']>, forDm: boolean): string {
  return check.showOdds || forDm ? `${checkName(check.skill)}, DC ${check.dc}` : checkName(check.skill);
}

/** What an activity came to, a sentence each. */
export function outcomeLines(o: ActivityOutcome): string[] {
  const lines: string[] = [];
  if (o.check) {
    lines.push(
      `${checkName(o.check.skill)} check: ${o.check.total} against DC ${o.check.dc}, ${o.check.success ? 'a success' : 'a failure'}.`,
    );
  }
  if (o.note) lines.push(o.note);
  if (o.itemName) lines.push(`Gained: ${o.itemName}.`);
  if (o.effectName) lines.push(`Effect: ${o.effectName}.`);
  return lines;
}
