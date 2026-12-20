// P4-10: members in words: their role, when they were last here, and the link that brings someone new.
import type { Role } from '../data/members';

export const ROLE_LABELS: Record<Role, string> = { dm: 'DM', player: 'Player', spectator: 'Spectator' };

const DAY_MS = 24 * 3600 * 1000;
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** "here now", "last seen today", "last seen yesterday", "last seen 3 days ago", or the date after a month. */
export function lastSeenText(lastSeenAt: string | null | undefined, hereNow: boolean, now: Date = new Date()): string {
  if (hereNow) return 'here now';
  const seen = lastSeenAt ? new Date(lastSeenAt) : null;
  if (!seen || Number.isNaN(seen.getTime())) return 'not seen yet';
  // whole calendar days, rounded because a day can be 23 or 25 hours long when the clocks change
  const days = Math.round((midnight(now) - midnight(seen)) / DAY_MS);
  if (days <= 0) return 'last seen today';
  if (days === 1) return 'last seen yesterday';
  if (days <= 30) return `last seen ${days} days ago`;
  return `last seen on ${seen.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}`;
}

/** The campaign list with the code already filled in. Joining still takes a press of the button. */
export const inviteLink = (code: string, origin: string = window.location.origin) =>
  `${origin}/campaigns?join=${encodeURIComponent(code)}`;
