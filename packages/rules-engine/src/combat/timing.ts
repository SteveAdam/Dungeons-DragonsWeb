// P5-1: effects that end, or prompt a saving throw, at the start or end of a particular combatant's turn.
//
// This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast
// LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons
// Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
import type { Ability } from '../core';
import type { Effect } from '../effects';
import type { CombatState, Combatant } from './types';

export type TurnEventType = 'round_start' | 'turn_start' | 'turn_end';

/** A saving throw the app must ask for now. On a success the effect ends on that combatant. */
export interface SavePrompt {
  effectId: string;
  effectName: string;
  combatantId: string;
  ability: Ability;
  dc: number;
}

/** What happens at one moment of combat, and what must be done about it. */
export interface TurnEvent {
  type: TurnEventType;
  round: number;
  /** Whose turn starts or ends. Null for round_start. */
  combatantId: string | null;
  /** Ids of effects that end now. */
  expire: string[];
  /** Saving throws to ask for now. */
  saves: SavePrompt[];
  /** A Death Saving Throw is due: a dying character's turn starts. */
  deathSave: boolean;
}

/** Whether a combatant still takes turns: not removed and not defeated. Dying characters do take turns. */
export const takesTurns = (c: Combatant | undefined): c is Combatant => !!c && !c.removed && !c.defeated;

/**
 * Which effects end and which saves are due at this event.
 *
 * - turn_start / turn_end of X: effects whose endsOn names that moment of X's turn expire; effects with an
 *   ongoingSave at that moment of X's turn (and not expiring) prompt a save.
 * - round_start: effects tied to a combatant who no longer takes turns expire, since that turn will never come
 *   (DECISION: the SRD does not say; without it a Dodge or a curse on a removed creature would never end).
 */
export function tickTurnEvents(
  state: CombatState,
  event: { type: TurnEventType; combatantId: string | null },
  effects: readonly Effect[],
): { expired: Effect[]; saves: SavePrompt[] } {
  if (event.type === 'round_start') {
    const gone = (id: string) => !takesTurns(state.combatants[id]);
    return {
      expired: effects.filter(
        e => (e.endsOn && gone(e.endsOn.combatantId)) || (e.ongoingSave && gone(e.ongoingSave.combatantId)),
      ),
      saves: [],
    };
  }
  const at = event.type === 'turn_start' ? 'start_of_turn' : 'end_of_turn';
  const now = (b: { at: string; combatantId: string } | undefined) =>
    !!b && b.at === at && b.combatantId === event.combatantId;
  const expired = effects.filter(e => now(e.endsOn));
  const saves = effects
    .filter(e => now(e.ongoingSave) && !expired.includes(e))
    .map(e => ({
      effectId: e.id,
      effectName: e.name,
      combatantId: e.ongoingSave!.combatantId,
      ability: e.ongoingSave!.ability,
      dc: e.ongoingSave!.dc,
    }));
  return { expired, saves };
}
