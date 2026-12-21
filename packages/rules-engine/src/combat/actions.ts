// P5-1: the standard actions of the 2024 rules, as data. The names are the SRD's; the summaries are our own words.
//
// This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast
// LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons
// Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
//
// The SRD 5.2.1 lists twelve actions ("Rules Glossary": Action). Casting a spell is not an action of its own: it
// is the Magic action.
import type { Ability } from '../core';

export const STANDARD_ACTIONS = [
  'Attack',
  'Dash',
  'Disengage',
  'Dodge',
  'Help',
  'Hide',
  'Influence',
  'Magic',
  'Ready',
  'Search',
  'Study',
  'Utilize',
] as const;
export type StandardActionName = (typeof STANDARD_ACTIONS)[number];

/** What taking the action does to the turn, apart from using the action. */
export type ActionRule =
  | 'attacks' // gives the Attack action's attacks
  | 'extra_movement' // Dash
  | 'no_opportunity_attacks' // Disengage
  | 'dodging' // Dodge
  | 'helping' // Help
  | 'readied' // Ready
  | 'check' // an ability check and nothing more for the engine
  | 'none';

export interface StandardAction {
  name: StandardActionName;
  summary: string;
  rule: ActionRule;
  /** The checks the action calls for, if any: each ability with a skill that usually applies, and a fixed DC. */
  checks?: readonly { ability: Ability; skill: string }[];
  dc?: number;
}

export const STANDARD_ACTION_INFO: Record<StandardActionName, StandardAction> = {
  Attack: {
    name: 'Attack',
    summary:
      'Make one attack with a weapon or an Unarmed Strike (more with Extra Attack). You may draw or stow one weapon with each attack.',
    rule: 'attacks',
  },
  Dash: {
    name: 'Dash',
    summary: 'Gain extra movement this turn equal to your Speed, after any changes to it.',
    rule: 'extra_movement',
  },
  Disengage: {
    name: 'Disengage',
    summary: 'For the rest of this turn, moving does not provoke Opportunity Attacks.',
    rule: 'no_opportunity_attacks',
  },
  Dodge: {
    name: 'Dodge',
    summary:
      'Until your next turn starts, attackers you can see roll with Disadvantage against you, and you have Advantage on Dexterity saves. Lost if you are Incapacitated or your Speed is 0.',
    rule: 'dodging',
  },
  Help: {
    name: 'Help',
    summary:
      'Give an ally Advantage on their next check with one of your skills or tools, or distract an enemy within 5 feet so an ally’s next attack on it has Advantage. Ends when your next turn starts.',
    rule: 'helping',
  },
  Hide: {
    name: 'Hide',
    summary:
      'While Heavily Obscured or behind Three-Quarters or Total Cover and out of every enemy’s sight, make a DC 15 Dexterity (Stealth) check. On a success you are Invisible while hidden.',
    rule: 'check',
    checks: [{ ability: 'dex', skill: 'Stealth' }],
    dc: 15,
  },
  Influence: {
    name: 'Influence',
    summary:
      'Urge a creature to do something. If it is hesitant, make the check the DM picks; the DC is 15 or its Intelligence score, whichever is higher.',
    rule: 'check',
    checks: [
      { ability: 'cha', skill: 'Deception' },
      { ability: 'cha', skill: 'Intimidation' },
      { ability: 'cha', skill: 'Performance' },
      { ability: 'cha', skill: 'Persuasion' },
      { ability: 'wis', skill: 'Animal Handling' },
    ],
  },
  Magic: {
    name: 'Magic',
    summary: 'Cast a spell with a casting time of an action, or use a magic item or feature that takes a Magic action.',
    rule: 'none',
  },
  Ready: {
    name: 'Ready',
    summary:
      'Choose a trigger you can perceive and a response: an action, or moving up to your Speed. When it happens before your next turn, you may use your Reaction to respond.',
    rule: 'readied',
  },
  Search: {
    name: 'Search',
    summary: 'Make a Wisdom check to notice something that is not obvious.',
    rule: 'check',
    checks: [
      { ability: 'wis', skill: 'Insight' },
      { ability: 'wis', skill: 'Medicine' },
      { ability: 'wis', skill: 'Perception' },
      { ability: 'wis', skill: 'Survival' },
    ],
  },
  Study: {
    name: 'Study',
    summary: 'Make an Intelligence check to recall or work out something important.',
    rule: 'check',
    checks: [
      { ability: 'int', skill: 'Arcana' },
      { ability: 'int', skill: 'History' },
      { ability: 'int', skill: 'Investigation' },
      { ability: 'int', skill: 'Nature' },
      { ability: 'int', skill: 'Religion' },
    ],
  },
  Utilize: {
    name: 'Utilize',
    summary: 'Use a nonmagical object that needs an action, such as a second object this turn.',
    rule: 'none',
  },
};
