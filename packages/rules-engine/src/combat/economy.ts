// P5-1: the action economy. Every spend function returns { ok, error, resources } and never changes its input.
//
// This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast
// LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons
// Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
import { conditionEffects, type Condition } from '../conditions';
import { STANDARD_ACTION_INFO, type StandardActionName } from './actions';
import type { HelpTarget, ReadiedAction, SpendResult, TurnFlags, TurnResources } from './types';

const NO_FLAGS: TurnFlags = { dashes: 0, disengaged: false, dodging: false, helping: null, readied: null };

/** Incapacitated, or a condition that includes it (Paralyzed, Petrified, Stunned, Unconscious). */
export const cannotAct = (conditions: readonly Condition[] = []) =>
  conditionEffects({ conditions, exhaustion: 0 }, { role: 'self', kind: 'check' }).cannotAct;

/** A condition that sets Speed to 0 (Grappled, Restrained, Paralyzed and the like). */
const speedIsZero = (conditions: readonly Condition[] = []) =>
  conditionEffects({ conditions, exhaustion: 0 }, { role: 'self', kind: 'check' }).speedFactor === 0;

/**
 * A combatant's resources at the start of its own turn: one action, one Bonus Action, its Reaction back, and
 * movement equal to its Speed. speed is the sheet's figure, with effects and Exhaustion already taken off; a
 * condition that sets Speed to 0 is applied here. An Incapacitated combatant gets no action, Bonus Action or
 * Reaction. Everything that lasted "until the start of your next turn" (Dodge, Help, Ready) ends now.
 */
export function startTurnResources(
  combatant: { speed: number; conditions?: readonly Condition[] },
  attacksPerAction = 1,
): TurnResources {
  const inactive = cannotAct(combatant.conditions);
  const speedFt = speedIsZero(combatant.conditions) ? 0 : Math.max(0, combatant.speed);
  return {
    actions: inactive ? 0 : 1,
    bonusActions: inactive ? 0 : 1,
    reactions: inactive ? 0 : 1,
    movementRemainingFt: speedFt,
    attacksRemaining: 0,
    objectInteractionUsed: false,
    attacksPerAction: Math.max(1, attacksPerAction),
    speedFt,
    flags: NO_FLAGS,
  };
}

/** Before a combatant's first turn (and outside its turns) it has only its Reaction. */
export function outOfTurnResources(combatant: { speed: number; conditions?: readonly Condition[] }): TurnResources {
  return { ...startTurnResources(combatant), actions: 0, bonusActions: 0, movementRemainingFt: 0 };
}

/**
 * The end of the combatant's own turn: unused movement, actions and attacks are gone, and Disengage ends. Dodge,
 * Help, Ready and the Reaction carry on until the start of its next turn.
 */
export function endTurnResources(resources: TurnResources): TurnResources {
  return {
    ...resources,
    actions: 0,
    bonusActions: 0,
    movementRemainingFt: 0,
    attacksRemaining: 0,
    flags: { ...resources.flags, dashes: 0, disengaged: false },
  };
}

const ok = (resources: TurnResources): SpendResult => ({ ok: true, error: null, resources });
const no = (resources: TurnResources, error: string): SpendResult => ({ ok: false, error, resources });

export type ActionChoice =
  | { name: Exclude<StandardActionName, 'Help' | 'Ready'> }
  | { name: 'Help'; help: HelpTarget }
  | { name: 'Ready'; ready: ReadiedAction }
  /** An action a feature or stat block gives (Multiattack, Breath Weapon): it only uses the action. */
  | { name: 'feature'; label: string; attacks?: number };

/** Takes the combatant's action and applies what that action does to the turn. */
export function takeAction(resources: TurnResources, choice: ActionChoice): SpendResult {
  if (resources.actions < 1) return no(resources, 'No action left this turn.');
  const spent = { ...resources, actions: resources.actions - 1 };
  if (choice.name === 'feature') {
    return ok(choice.attacks ? { ...spent, attacksRemaining: spent.attacksRemaining + choice.attacks } : spent);
  }
  switch (STANDARD_ACTION_INFO[choice.name].rule) {
    case 'attacks':
      return ok({ ...spent, attacksRemaining: spent.attacksRemaining + spent.attacksPerAction });
    case 'extra_movement':
      // Dash adds the Speed as it is now, after any changes to it
      return ok({
        ...spent,
        movementRemainingFt: spent.movementRemainingFt + spent.speedFt,
        flags: { ...spent.flags, dashes: spent.flags.dashes + 1 },
      });
    case 'no_opportunity_attacks':
      return ok({ ...spent, flags: { ...spent.flags, disengaged: true } });
    case 'dodging':
      return ok({ ...spent, flags: { ...spent.flags, dodging: true } });
    case 'helping':
      if (choice.name !== 'Help' || !choice.help) return no(resources, 'Say whom you are helping.');
      return ok({ ...spent, flags: { ...spent.flags, helping: choice.help } });
    case 'readied':
      if (choice.name !== 'Ready' || !choice.ready?.trigger.trim())
        return no(resources, 'Say what you are waiting for.');
      return ok({ ...spent, flags: { ...spent.flags, readied: choice.ready } });
    default:
      return ok(spent);
  }
}

/** Only one Bonus Action a turn, and only when a feature or spell grants one: the caller checks that it does. */
export function takeBonusAction(resources: TurnResources): SpendResult {
  if (resources.bonusActions < 1) return no(resources, 'No Bonus Action left this turn.');
  return ok({ ...resources, bonusActions: resources.bonusActions - 1 });
}

/** One Reaction until the start of the combatant's next turn, on its own turn or anyone else's. */
export function takeReaction(resources: TurnResources): SpendResult {
  if (resources.reactions < 1) return no(resources, 'The Reaction is used until your next turn.');
  return ok({ ...resources, reactions: resources.reactions - 1 });
}

/** A readied action fires: it takes the Reaction, and the readied action is gone. */
export function fireReadied(resources: TurnResources): SpendResult {
  if (!resources.flags.readied) return no(resources, 'Nothing is readied.');
  const reacted = takeReaction(resources);
  if (!reacted.ok) return reacted;
  return ok({ ...reacted.resources, flags: { ...reacted.resources.flags, readied: null } });
}

/** Moves; feet must be a positive number no larger than what is left. Movement may be split around actions. */
export function spendMovement(resources: TurnResources, feet: number): SpendResult {
  if (!Number.isFinite(feet) || feet <= 0) return no(resources, 'Move a positive distance.');
  if (feet > resources.movementRemainingFt) {
    return no(resources, `Only ${resources.movementRemainingFt} ft of movement left.`);
  }
  return ok({ ...resources, movementRemainingFt: resources.movementRemainingFt - feet });
}

/** One attack from the Attack action (or a feature's attacks). */
export function spendAttack(resources: TurnResources): SpendResult {
  if (resources.attacksRemaining < 1) return no(resources, 'No attacks left: take the Attack action first.');
  return ok({ ...resources, attacksRemaining: resources.attacksRemaining - 1 });
}

/** The one free interaction with an object each turn. A second one needs the Utilize action. */
export function useObjectInteraction(resources: TurnResources): SpendResult {
  if (resources.objectInteractionUsed)
    return no(resources, 'The free object interaction is used: take the Utilize action.');
  return ok({ ...resources, objectInteractionUsed: true });
}

/** Dodge protects only while the combatant is not Incapacitated and its Speed is above 0. */
export function isDodging(
  resources: TurnResources,
  combatant: { speed: number; conditions?: readonly Condition[] },
): boolean {
  return (
    resources.flags.dodging &&
    !cannotAct(combatant.conditions) &&
    !speedIsZero(combatant.conditions) &&
    combatant.speed > 0
  );
}
