// P5-1: the shapes the combat engine works on. Pure data: nothing here does anything.
//
// This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast
// LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons
// Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
import type { Condition } from '../conditions';

export type Side = 'party' | 'enemy' | 'neutral';
export type CombatantKind = 'character' | 'monster' | 'npc';
export type CreatureSize = 'tiny' | 'small' | 'medium' | 'large' | 'huge' | 'gargantuan';

/** A square on the battle grid. A creature's position is the top-left square of its space. */
export interface Square {
  x: number;
  y: number;
}

export interface Combatant {
  id: string;
  name: string;
  side: Side;
  kind: CombatantKind;
  /** The Initiative count: the total of the Dexterity check rolled when combat starts. */
  initiative: number;
  dexScore: number;
  /** Speed in feet, after effects and Exhaustion, as the sheet already works it out. */
  speed: number;
  size: CreatureSize;
  /** Dead or destroyed. A defeated combatant no longer takes turns. */
  defeated: boolean;
  /** Taken out of the encounter by the DM (fled, dismissed). No longer takes turns. */
  removed: boolean;
  /**
   * At 0 Hit Points and not yet Stable. Such a character is Unconscious but still takes turns: each one starts with
   * a Death Saving Throw. A monster at 0 Hit Points is normally dead instead, so mark it defeated.
   */
  dying?: boolean;
  conditions?: readonly Condition[];
  /** Melee reach in feet. Default 5. */
  reachFt?: number;
  position?: Square;
}

export interface CombatState {
  /** Starts at 1. */
  round: number;
  /** Index into order of the combatant whose turn it is. */
  turnIndex: number;
  /** Combatant ids, highest Initiative first. The order stays the same from round to round. */
  order: string[];
  combatants: Record<string, Combatant>;
}

/** Whose next ability check or attack roll gets Advantage from a Help action. */
export type HelpTarget = { kind: 'check'; allyId: string; skillOrTool: string } | { kind: 'attack'; enemyId: string };

/** A Ready action: what sets it off, and what the combatant does then. */
export interface ReadiedAction {
  trigger: string;
  /** An action (by name) or 'move', moving up to its Speed. */
  response: string;
  /** A readied spell is cast now and held with Concentration until it is released or the next turn starts. */
  spell?: string;
}

export interface TurnFlags {
  /** How many times Dash was taken this turn. */
  dashes: number;
  /** Disengage: this combatant's movement provokes no Opportunity Attacks for the rest of the turn. */
  disengaged: boolean;
  /** Dodge: lasts until the start of this combatant's next turn. */
  dodging: boolean;
  /** Help: lasts until the start of this combatant's next turn, or until used. */
  helping: HelpTarget | null;
  /** Ready: lasts until the start of this combatant's next turn, or until it fires. */
  readied: ReadiedAction | null;
}

/** What a combatant may still do. Made at the start of its turn; the reaction carries into other turns. */
export interface TurnResources {
  actions: number;
  bonusActions: number;
  reactions: number;
  movementRemainingFt: number;
  /** Attacks left from the Attack action already taken (0 until the action is taken). */
  attacksRemaining: number;
  /** The one free object interaction of the turn is used. */
  objectInteractionUsed: boolean;
  /** Attacks one Attack action gives (Extra Attack and the like make it more than 1). */
  attacksPerAction: number;
  /** The Speed this turn began with, which Dash adds again. */
  speedFt: number;
  flags: TurnFlags;
}

export interface SpendResult {
  ok: boolean;
  /** Why it was refused, in words for the player. Null when ok. */
  error: string | null;
  /** Unchanged when refused. */
  resources: TurnResources;
}
