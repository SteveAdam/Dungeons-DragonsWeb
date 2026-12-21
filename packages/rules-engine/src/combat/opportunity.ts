// P5-1: who may make an Opportunity Attack when a combatant moves from one square to the next.
//
// This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast
// LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons
// Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
import { cannotAct } from './economy';
import type { Combatant, CreatureSize, Square } from './types';

export interface Grid {
  /** Feet per square. The SRD's grid uses 5. */
  squareFt: number;
}
export const DEFAULT_GRID: Grid = { squareFt: 5 };

/** Squares along one side of a creature's space. A Tiny creature fits in one square (four to a square). */
export const SPACE_SQUARES: Record<CreatureSize, number> = {
  tiny: 1,
  small: 1,
  medium: 1,
  large: 2,
  huge: 3,
  gargantuan: 4,
};

/**
 * Squares between two creatures' spaces, counted the shortest way: diagonal steps cost one square like the others
 * (SRD 5.2.1, "Playing on a Grid"). Two creatures side by side are 1 square apart.
 */
export function squaresBetween(a: Square, aSize: CreatureSize, b: Square, bSize: CreatureSize): number {
  const gap = (aStart: number, aLen: number, bStart: number, bLen: number) =>
    Math.max(0, bStart - (aStart + aLen - 1), aStart - (bStart + bLen - 1));
  return Math.max(
    gap(a.x, SPACE_SQUARES[aSize], b.x, SPACE_SQUARES[bSize]),
    gap(a.y, SPACE_SQUARES[aSize], b.y, SPACE_SQUARES[bSize]),
  );
}

export interface MoveContext {
  /**
   * How the mover goes: 'move' uses its own movement (or an action, Bonus Action or Reaction that moves it);
   * 'teleport' and 'forced' (pushed, thrown, falling) never provoke.
   */
  how: 'move' | 'teleport' | 'forced';
  /** The mover took Disengage this turn. */
  disengaged: boolean;
  /** Reactions each combatant has left, by id. A combatant missing from the map is taken to have one. */
  reactionsLeft?: Readonly<Record<string, number>>;
  /** Whether a combatant can see the mover. Default: everyone can. */
  canSee?: (observerId: string, moverId: string) => boolean;
}

/**
 * The combatants whose reach the mover leaves by going from one square to the next, and who could make an
 * Opportunity Attack for it: they can see the mover, can take Reactions, have one left, and are on another side.
 * Empty when the mover Disengaged, teleports, or is moved without using its own movement. Call it for each step
 * of a move; the attack happens right before the mover leaves the reach.
 *
 * DECISION: the SRD lets any creature that sees the mover leave its reach make the attack; this lists only those
 * on another side than the mover (allies do not attack each other unless the DM says so).
 */
export function provokesOpportunityAttacks(
  moverId: string,
  from: Square,
  to: Square,
  combatants: readonly Combatant[],
  grid: Grid = DEFAULT_GRID,
  context: MoveContext = { how: 'move', disengaged: false },
): Combatant[] {
  const mover = combatants.find(c => c.id === moverId);
  if (!mover || context.how !== 'move' || context.disengaged) return [];
  const canSee = context.canSee ?? (() => true);
  return combatants.filter(c => {
    if (c.id === moverId || c.removed || c.defeated || c.dying || !c.position) return false;
    if (c.side === mover.side) return false;
    if (cannotAct(c.conditions)) return false;
    if ((context.reactionsLeft?.[c.id] ?? 1) < 1) return false;
    if (!canSee(c.id, moverId)) return false;
    const reach = Math.max(1, Math.floor((c.reachFt ?? 5) / grid.squareFt));
    const before = squaresBetween(c.position, c.size, from, mover.size);
    const after = squaresBetween(c.position, c.size, to, mover.size);
    return before <= reach && after > reach;
  });
}
