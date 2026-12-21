// P5-1: starting combat and moving from turn to turn. There is no going back a turn here: undo is P5-4's job.
//
// This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast
// LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons
// Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
import type { Effect } from '../effects';
import { sortInitiative } from './initiative';
import { takesTurns, tickTurnEvents, type TurnEvent, type TurnEventType } from './timing';
import type { CombatState, Combatant } from './types';

export interface TurnResult {
  state: CombatState;
  /** In the order they happen. */
  events: TurnEvent[];
}

function event(
  state: CombatState,
  type: TurnEventType,
  combatantId: string | null,
  effects: readonly Effect[],
): TurnEvent {
  const { expired, saves } = tickTurnEvents(state, { type, combatantId }, effects);
  const who = combatantId === null ? undefined : state.combatants[combatantId];
  return {
    type,
    round: state.round,
    combatantId,
    expire: expired.map(e => e.id),
    saves,
    // SRD 5.2.1, "Death Saving Throws": made whenever a creature starts its turn with 0 Hit Points
    deathSave: type === 'turn_start' && !!who?.dying,
  };
}

/** The id of the combatant whose turn it is. */
export const currentCombatantId = (state: CombatState): string => state.order[state.turnIndex];

/**
 * Starts combat: ranks everyone by Initiative (see sortInitiative) and begins round 1 with the first combatant who
 * takes turns. Throws if nobody can take a turn.
 */
export function startCombat(
  combatants: readonly Combatant[],
  options: { manualOrder?: readonly string[]; effects?: readonly Effect[] } = {},
): TurnResult {
  const order = sortInitiative(combatants, options.manualOrder).map(c => c.id);
  const byId = Object.fromEntries(combatants.map(c => [c.id, c]));
  const turnIndex = order.findIndex(id => takesTurns(byId[id]));
  if (turnIndex < 0) throw new Error('Combat needs at least one combatant who can take a turn.');
  const state: CombatState = { round: 1, turnIndex, order, combatants: byId };
  const effects = options.effects ?? [];
  return {
    state,
    events: [event(state, 'round_start', null, effects), event(state, 'turn_start', order[turnIndex], effects)],
  };
}

/**
 * Ends the current turn and starts the next combatant's. Removed and defeated combatants are skipped; dying
 * characters are not (their turn is a Death Saving Throw). Passing the end of the order starts a new round.
 * Throws if nobody can take a turn any more: end the combat instead.
 */
export function nextTurn(state: CombatState, effects: readonly Effect[] = []): TurnResult {
  if (!state.order.some(id => takesTurns(state.combatants[id]))) {
    throw new Error('Nobody in this combat can take a turn: end the combat.');
  }
  const events = [event(state, 'turn_end', currentCombatantId(state), effects)];
  let round = state.round;
  let index = state.turnIndex;
  do {
    index += 1;
    if (index >= state.order.length) {
      index = 0;
      round += 1;
      events.push(event({ ...state, round }, 'round_start', null, effects));
    }
  } while (!takesTurns(state.combatants[state.order[index]]));
  const next: CombatState = { ...state, round, turnIndex: index };
  events.push(event(next, 'turn_start', state.order[index], effects));
  return { state: next, events };
}
