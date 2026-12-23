// P6-4: what the SRD 5.2.1 says about downtime work ("Crafting Nonmagical Items", Rules Glossary / Equipment).
// It gives numbers for crafting only. Training, research and work have none in the SRD: the DM sets their days and
// cost (app default), and this module offers nothing for them.

/** One day of crafting is 8 hours of work (SRD). */
export const CRAFTING_HOURS_PER_DAY = 8;

export interface CraftingPlan {
  /** Working days, 8 hours each, after dividing among the crafters. */
  days: number;
  /** Raw materials: half the purchase cost, rounded down (here to the copper piece). */
  materialsCp: number;
}

/**
 * SRD: "divide its purchase cost in GP by 10 (round a fraction up to a day)" and "you need raw materials worth half
 * its purchase cost (round down)". Characters working together divide the time by their number; normally only one
 * other character can assist (so 1 or 2 crafters), though the GM might allow more. Rounding up once, after dividing,
 * is an app reading of the two rules together. Returns null for a price that is not a positive whole number of cp.
 */
export function craftingPlan(priceCp: number, crafters = 1): CraftingPlan | null {
  if (!Number.isInteger(priceCp) || priceCp < 1) return null;
  if (!Number.isInteger(crafters) || crafters < 1) return null;
  const days = Math.max(1, Math.ceil(priceCp / 100 / 10 / crafters));
  return { days, materialsCp: Math.floor(priceCp / 2) };
}
