// P5-1: rolling Initiative and ranking the combatants.
//
// This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast
// LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons
// Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
import { resolveRollMode, type ResolvedRollMode } from '../core';
import type { Combatant } from './types';

export const SURPRISED = 'Surprised';

/**
 * Advantage or Disadvantage on an Initiative roll. A surprised combatant has Disadvantage (SRD 5.2.1, "Combat":
 * Surprise). Other sources, such as the Invisible or Incapacitated conditions from conditionEffects with
 * initiative: true, are combined with it by resolveRollMode, so one Advantage cancels the surprise.
 */
export function initiativeMode(
  surprised: boolean,
  otherSources: { advantage: readonly string[]; disadvantage: readonly string[] } = { advantage: [], disadvantage: [] },
): ResolvedRollMode {
  return resolveRollMode({
    advantage: otherSources.advantage,
    disadvantage: surprised ? [SURPRISED, ...otherSources.disadvantage] : otherSources.disadvantage,
  });
}

/**
 * The combatants from highest to lowest Initiative. Ties go to the higher Dexterity score, then follow
 * manualOrder (the order the DM set for tied combatants: listed ids first, in that order), and are otherwise left
 * in the order given, so the result never changes between calls. Returns a new array.
 *
 * The SRD leaves ties to the table: the DM orders tied monsters, the players tied characters, the DM a mix. The
 * Dexterity step is this app's default for the DM to override with manualOrder.
 */
export function sortInitiative(combatants: readonly Combatant[], manualOrder: readonly string[] = []): Combatant[] {
  const manual = new Map(manualOrder.map((id, i) => [id, i]));
  const rank = (c: Combatant) => manual.get(c.id) ?? Number.POSITIVE_INFINITY;
  return combatants
    .map((c, given) => ({ c, given }))
    .sort(
      (a, b) =>
        b.c.initiative - a.c.initiative ||
        b.c.dexScore - a.c.dexScore ||
        (rank(a.c) === rank(b.c) ? 0 : rank(a.c) < rank(b.c) ? -1 : 1) ||
        a.given - b.given,
    )
    .map(({ c }) => c);
}
