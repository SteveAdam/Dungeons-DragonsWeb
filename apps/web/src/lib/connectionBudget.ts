// P4-12 (LRG-5): how many live connections a campaign should use. Every open tab is one connection. The limits belong
// to the whole Supabase project, so a table that stays inside its budget leaves room for the others.

export type BudgetLevel = 'ok' | 'near' | 'full';

/** The DM is warned from here: four fifths of the budget, so 20 of 25. */
export const warnAt = (budget: number) => Math.ceil((budget * 4) / 5);

export function budgetLevel(connections: number, budget: number): BudgetLevel {
  if (connections >= budget) return 'full';
  return connections >= warnAt(budget) ? 'near' : 'ok';
}

/** Supabase's Realtime limits for a project on the Free plan (read on 2026-12-20). */
export const FREE_PLAN = { connections: 200, messagesPerSecond: 100 } as const;
export const PLAN_LIMITS_URL = 'https://supabase.com/docs/guides/realtime/limits';
