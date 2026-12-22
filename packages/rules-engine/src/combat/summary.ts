// P5-10: the end of a combat. What each combatant dealt and took (a tally kept on the target as damage lands), the
// XP of the defeated monsters, and its split among the Party. The split matches public.award_xp: each member gets
// the whole-number share, and what does not divide evenly is recorded as left over (nobody gets it).

/** Damage a combatant took, and from whom (combatant ids; null is damage with no source, such as the DM's). */
export interface DamageTally {
  taken: number;
  from: Record<string, number>;
}

export const NO_SOURCE = 'none';

/** The tally after a combatant takes some damage. */
export function addDamage(tally: DamageTally | null | undefined, sourceId: string | null, amount: number): DamageTally {
  const before = tally ?? { taken: 0, from: {} };
  if (!Number.isFinite(amount) || amount <= 0) return before;
  const key = sourceId ?? NO_SOURCE;
  return { taken: before.taken + amount, from: { ...before.from, [key]: (before.from[key] ?? 0) + amount } };
}

/** XP shared among members, as public.award_xp shares it. */
export function splitXp(total: number, members: number): { each: number; remainder: number } {
  if (!Number.isInteger(total) || total < 0) throw new RangeError(`XP cannot be ${total}`);
  if (members < 1) return { each: 0, remainder: total };
  const each = Math.floor(total / members);
  return { each, remainder: total - each * members };
}

export interface SummaryCombatant {
  id: string;
  name: string;
  kind: 'character' | 'monster' | 'npc';
  side: string;
  defeated: boolean;
  removed?: boolean;
  /** A monster's XP from its stat block. */
  xp?: number | null;
  tally?: DamageTally | null;
}

export interface CombatSummary {
  monsters: { id: string; name: string; xp: number }[];
  totalXp: number;
  members: number;
  each: number;
  remainder: number;
  combatants: { id: string; name: string; side: string; dealt: number; taken: number }[];
  /** Damage with no combatant behind it (the DM's). */
  unsourced: number;
}

/** The summary the DM confirms: defeated monsters and their XP, the split, and damage dealt and taken. */
export function combatSummary(list: readonly SummaryCombatant[], members: number): CombatSummary {
  const monsters = list
    .filter(c => c.kind !== 'character' && c.defeated && !c.removed && c.side !== 'party')
    .map(c => ({ id: c.id, name: c.name, xp: Math.max(0, Math.floor(c.xp ?? 0)) }));
  const totalXp = monsters.reduce((n, m) => n + m.xp, 0);
  const dealt = new Map<string, number>();
  let unsourced = 0;
  for (const c of list) {
    for (const [from, amount] of Object.entries(c.tally?.from ?? {})) {
      if (from === NO_SOURCE) unsourced += amount;
      else dealt.set(from, (dealt.get(from) ?? 0) + amount);
    }
  }
  return {
    monsters,
    totalXp,
    members,
    ...splitXp(totalXp, members),
    combatants: list
      .filter(c => !c.removed)
      .map(c => ({ id: c.id, name: c.name, side: c.side, dealt: dealt.get(c.id) ?? 0, taken: c.tally?.taken ?? 0 })),
    unsourced,
  };
}

/** The ledger note for the XP: the defeated monsters by name, with counts ("Wolf ×2, Skeleton"). */
export function xpNote(combatName: string, monsters: readonly { name: string }[]): string {
  const counts = new Map<string, number>();
  for (const m of monsters) {
    const base = m.name.replace(/ \d+$/, '');
    counts.set(base, (counts.get(base) ?? 0) + 1);
  }
  const names = [...counts].map(([n, k]) => (k > 1 ? `${n} ×${k}` : n)).join(', ');
  return `${combatName}: ${names || 'no monsters defeated'}`.slice(0, 500);
}
