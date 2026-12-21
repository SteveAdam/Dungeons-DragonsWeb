import { describe, expect, it } from 'vitest';
import { STANDARD_ACTIONS, STANDARD_ACTION_INFO } from './actions';
import {
  endTurnResources,
  fireReadied,
  isDodging,
  outOfTurnResources,
  spendAttack,
  spendMovement,
  startTurnResources,
  takeAction,
  takeBonusAction,
  takeReaction,
  useObjectInteraction,
} from './economy';
import type { SpendResult, TurnResources } from './types';

const walker = { speed: 30 };
const fresh = (attacks = 1) => startTurnResources(walker, attacks);
const then = (r: SpendResult): TurnResources => {
  expect(r.error).toBeNull();
  return r.resources;
};

describe('startTurnResources', () => {
  it('gives one action, one Bonus Action, one Reaction and movement equal to the Speed', () => {
    expect(fresh()).toMatchObject({
      actions: 1,
      bonusActions: 1,
      reactions: 1,
      movementRemainingFt: 30,
      attacksRemaining: 0,
      objectInteractionUsed: false,
    });
  });

  it('takes the Speed as the sheet gives it, Exhaustion already off', () => {
    expect(startTurnResources({ speed: 20 }).movementRemainingFt).toBe(20);
  });

  it('gives an Incapacitated combatant no action, Bonus Action or Reaction', () => {
    const r = startTurnResources({ speed: 30, conditions: ['stunned'] });
    expect([r.actions, r.bonusActions, r.reactions]).toEqual([0, 0, 0]);
  });

  it('gives no movement to a Grappled combatant', () => {
    expect(startTurnResources({ speed: 30, conditions: ['grappled'] }).movementRemainingFt).toBe(0);
  });

  it('brings the Reaction back at the start of the combatant’s own turn, and not before', () => {
    const used = then(takeReaction(outOfTurnResources(walker)));
    expect(endTurnResources(used).reactions).toBe(0);
    expect(startTurnResources(walker).reactions).toBe(1);
  });
});

describe('spending', () => {
  it('refuses a second action', () => {
    const r = then(takeAction(fresh(), { name: 'Search' }));
    const again = takeAction(r, { name: 'Study' });
    expect(again.ok).toBe(false);
    expect(again.error).toBe('No action left this turn.');
    expect(again.resources).toBe(r);
  });

  it('refuses a second Bonus Action and a second Reaction', () => {
    expect(takeBonusAction(then(takeBonusAction(fresh()))).ok).toBe(false);
    expect(takeReaction(then(takeReaction(fresh()))).ok).toBe(false);
  });

  it('splits movement around actions and refuses to go further than is left', () => {
    let r = then(spendMovement(fresh(), 10));
    r = then(takeAction(r, { name: 'Utilize' }));
    r = then(spendMovement(r, 20));
    expect(r.movementRemainingFt).toBe(0);
    expect(spendMovement(r, 5)).toMatchObject({ ok: false, error: 'Only 0 ft of movement left.' });
    expect(spendMovement(fresh(), 0).ok).toBe(false);
  });

  it('makes attacks available only through the Attack action, as many as the combatant gets', () => {
    expect(spendAttack(fresh()).ok).toBe(false);
    let r = then(takeAction(fresh(2), { name: 'Attack' }));
    expect(r.attacksRemaining).toBe(2);
    r = then(spendAttack(then(spendAttack(r))));
    expect(spendAttack(r).ok).toBe(false);
  });

  it('lets a stat block action give its own attacks (Multiattack)', () => {
    expect(then(takeAction(fresh(), { name: 'feature', label: 'Multiattack', attacks: 3 })).attacksRemaining).toBe(3);
  });

  it('allows one free object interaction a turn', () => {
    const r = then(useObjectInteraction(fresh()));
    expect(useObjectInteraction(r).error).toMatch(/Utilize/);
  });
});

describe('standard actions', () => {
  it('lists the twelve actions of the 2024 rules, with no separate Cast a Spell', () => {
    expect(STANDARD_ACTIONS).toEqual([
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
    ]);
    expect(Object.keys(STANDARD_ACTION_INFO)).toEqual([...STANDARD_ACTIONS]);
    expect(STANDARD_ACTION_INFO.Hide.dc).toBe(15);
  });

  it('Dash adds the current Speed again, after a slow-down too', () => {
    const r = then(takeAction(startTurnResources({ speed: 15 }), { name: 'Dash' }));
    expect(r.movementRemainingFt).toBe(30);
    expect(r.flags.dashes).toBe(1);
  });

  it('Dash after moving adds to what is left', () => {
    const r = then(takeAction(then(spendMovement(fresh(), 25)), { name: 'Dash' }));
    expect(r.movementRemainingFt).toBe(35);
  });

  it('Disengage lasts for the rest of the turn only', () => {
    const r = then(takeAction(fresh(), { name: 'Disengage' }));
    expect(r.flags.disengaged).toBe(true);
    expect(endTurnResources(r).flags.disengaged).toBe(false);
  });

  it('Dodge lasts past the end of the turn until the next one starts', () => {
    const r = endTurnResources(then(takeAction(fresh(), { name: 'Dodge' })));
    expect(isDodging(r, walker)).toBe(true);
    expect(startTurnResources(walker).flags.dodging).toBe(false);
  });

  it('Dodge stops protecting while Incapacitated or at Speed 0', () => {
    const r = then(takeAction(fresh(), { name: 'Dodge' }));
    expect(isDodging(r, { speed: 30, conditions: ['incapacitated'] })).toBe(false);
    expect(isDodging(r, { speed: 30, conditions: ['restrained'] })).toBe(false);
    expect(isDodging(r, { speed: 0 })).toBe(false);
  });

  it('Help needs a target and lasts until the next turn starts', () => {
    const r = then(takeAction(fresh(), { name: 'Help', help: { kind: 'attack', enemyId: 'orc' } }));
    expect(endTurnResources(r).flags.helping).toEqual({ kind: 'attack', enemyId: 'orc' });
  });

  it('Ready uses the action and stores the trigger; firing it spends the Reaction', () => {
    const ready = { trigger: 'The cultist steps on the trapdoor', response: 'Utilize' };
    expect(takeAction(fresh(), { name: 'Ready', ready: { trigger: ' ', response: 'Attack' } }).ok).toBe(false);
    let r = then(takeAction(fresh(), { name: 'Ready', ready }));
    expect(r.actions).toBe(0);
    r = endTurnResources(r);
    expect(r.flags.readied).toEqual(ready);
    r = then(fireReadied(r));
    expect(r.reactions).toBe(0);
    expect(r.flags.readied).toBeNull();
    expect(fireReadied(r).ok).toBe(false);
  });

  it('a readied action cannot fire once the Reaction is gone', () => {
    let r = then(takeAction(fresh(), { name: 'Ready', ready: { trigger: 'An orc appears', response: 'Attack' } }));
    r = then(takeReaction(r));
    expect(fireReadied(r)).toMatchObject({ ok: false });
  });

  it('a readied action ends when the next turn starts', () => {
    expect(startTurnResources(walker).flags.readied).toBeNull();
  });
});
