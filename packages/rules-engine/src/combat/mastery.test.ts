import { describe, expect, it } from 'vitest';
import type { WeaponMastery } from '../equipment';
import { canUseMastery, masteryOutcome, slowReductionFt, type MasteryInput } from './mastery';
import {
  canGrapple,
  canShove,
  dragCostPerFoot,
  escapeGrapple,
  grappleEnds,
  resolveGrapple,
  resolveShove,
  unarmedSaveDc,
  unarmedStrike,
} from './unarmed';

const after = (mastery: WeaponMastery, extra: Partial<MasteryInput> = {}) =>
  masteryOutcome({
    mastery,
    masteries: [mastery],
    attackerId: 'sera',
    targetId: 'orc',
    targetSize: 'medium',
    melee: true,
    hit: true,
    dealtDamage: true,
    abilityModifier: 3,
    proficiencyBonus: 2,
    damageType: 'slashing',
    ...extra,
  });

describe('Weapon Mastery', () => {
  it('is used only when the attacker has unlocked it, and none are unlocked by default', () => {
    expect(canUseMastery('sap', ['sap', 'vex'])).toBe(true);
    expect(canUseMastery('sap')).toBe(false);
    expect(after('sap', { masteries: [] })).toBeNull();
    expect(after('sap', { masteries: ['vex'] })).toBeNull();
  });

  it('Cleave: after a melee hit, one more attack near the target, without a positive modifier', () => {
    expect(after('cleave')).toEqual({
      kind: 'cleave',
      extraAttack: { nearTargetId: 'orc', withinFt: 5, damageModifier: 0 },
      oncePerTurn: true,
    });
    expect(after('cleave', { abilityModifier: -1 })).toMatchObject({ extraAttack: { damageModifier: -1 } });
    expect(after('cleave', { hit: false })).toBeNull();
    expect(after('cleave', { melee: false })).toBeNull();
  });

  it('Graze: on a miss, damage equal to the ability modifier, of the weapon’s type', () => {
    expect(after('graze', { hit: false })).toEqual({ kind: 'graze', damage: { amount: 3, type: 'slashing' } });
    expect(after('graze', { hit: false, abilityModifier: 0 })).toEqual({ kind: 'graze', damage: null });
    expect(after('graze')).toBeNull();
  });

  it('Nick: the Light extra attack can be part of the Attack action, once a turn', () => {
    expect(after('nick')).toEqual({ kind: 'nick', extraLightAttackInAttackAction: true, oncePerTurn: true });
  });

  it('Push: up to 10 feet straight away, for a Large or smaller creature only', () => {
    expect(after('push', { targetSize: 'large' })).toEqual({
      kind: 'push',
      targetId: 'orc',
      upToFt: 10,
      straightAway: true,
    });
    expect(after('push', { targetSize: 'huge' })).toBeNull();
  });

  it('Sap: Disadvantage on the target’s next attack before the start of the attacker’s next turn', () => {
    expect(after('sap')).toEqual({
      kind: 'sap',
      targetId: 'orc',
      disadvantageOnNextAttack: true,
      until: { at: 'start_of_turn', combatantId: 'sera', turnsFromNow: 0 },
    });
    expect(after('sap', { hit: false })).toBeNull();
  });

  it('Slow: 10 feet off its Speed until the start of the attacker’s next turn, only if the hit did damage', () => {
    expect(after('slow')).toMatchObject({ kind: 'slow', speedReductionFt: 10, until: { at: 'start_of_turn' } });
    expect(after('slow', { dealtDamage: false })).toBeNull();
    expect([slowReductionFt(0), slowReductionFt(1), slowReductionFt(3)]).toEqual([0, 10, 10]);
  });

  it('Topple: a Constitution save at DC 8 + modifier + Proficiency, or Prone', () => {
    expect(after('topple')).toEqual({
      kind: 'topple',
      targetId: 'orc',
      save: { ability: 'con', dc: 13 },
      onFail: 'prone',
    });
  });

  it('Vex: Advantage on the next attack against that creature before the end of the attacker’s next turn', () => {
    expect(after('vex')).toEqual({
      kind: 'vex',
      targetId: 'orc',
      advantageOnNextAttackAgainst: 'orc',
      until: { at: 'end_of_turn', combatantId: 'sera', turnsFromNow: 1 },
    });
    expect(after('vex', { dealtDamage: false })).toBeNull();
  });
});

describe('Unarmed Strike, grapple and shove', () => {
  it('hits with Strength and Proficiency for 1 + Strength Bludgeoning damage', () => {
    expect(unarmedStrike(3, 2)).toMatchObject({
      attackBonus: 5,
      damage: [{ dice: '1', type: 'bludgeoning', modifier: 3 }],
    });
  });

  it('sets the save DC at 8 + Strength modifier + Proficiency Bonus', () => {
    expect(unarmedSaveDc(3, 2)).toBe(13);
  });

  it('grapples a creature at most one size larger, within 5 feet, with a free hand', () => {
    const medium = { attackerSize: 'medium' as const, distanceFt: 5 };
    expect(canGrapple({ ...medium, targetSize: 'large' }).ok).toBe(true);
    expect(canGrapple({ ...medium, targetSize: 'huge' })).toEqual({
      ok: false,
      reason: 'The target is more than one size larger.',
    });
    expect(canGrapple({ ...medium, targetSize: 'small', handFree: false }).ok).toBe(false);
    expect(canGrapple({ ...medium, targetSize: 'small', distanceFt: 10 }).ok).toBe(false);
  });

  it('shoves under the same size limit, with no free hand needed', () => {
    expect(canShove({ attackerSize: 'small', targetSize: 'medium', distanceFt: 5 }).ok).toBe(true);
    expect(canShove({ attackerSize: 'small', targetSize: 'large', distanceFt: 5 }).ok).toBe(false);
  });

  it('grapples on a failed save, and the same DC is the escape DC', () => {
    expect(resolveGrapple(13, 12)).toEqual({ grappled: true, condition: 'grappled', escapeDc: 13 });
    expect(resolveGrapple(13, 13)).toEqual({ grappled: false, condition: null, escapeDc: 13 });
  });

  it('pushes 5 feet or knocks Prone on a failed save, as the attacker chose', () => {
    expect(resolveShove(13, 9, 'push')).toEqual({ succeeded: true, pushFt: 5, condition: null });
    expect(resolveShove(13, 9, 'prone')).toEqual({ succeeded: true, pushFt: 0, condition: 'prone' });
    expect(resolveShove(13, 15, 'prone')).toEqual({ succeeded: false, pushFt: 0, condition: null });
  });

  it('ends the grapple on an escape check, an Incapacitated grappler, or too much distance', () => {
    expect(escapeGrapple(13, 13)).toBe(true);
    expect(escapeGrapple(13, 12)).toBe(false);
    expect(grappleEnds({ grapplerIncapacitated: true, distanceFt: 5 })).toBe(true);
    expect(grappleEnds({ grapplerIncapacitated: false, distanceFt: 10 })).toBe(true);
    expect(grappleEnds({ grapplerIncapacitated: false, distanceFt: 5 })).toBe(false);
  });

  it('makes dragging cost double unless the grappled creature is Tiny or two sizes smaller', () => {
    expect(dragCostPerFoot('medium', 'medium')).toBe(2);
    expect(dragCostPerFoot('medium', 'small')).toBe(2);
    expect(dragCostPerFoot('large', 'small')).toBe(1);
    expect(dragCostPerFoot('medium', 'tiny')).toBe(1);
  });
});
