import type { SrdArmor, SrdWeapon } from '@dnd-manager/srd-data/schemas';
import { describe, expect, it } from 'vitest';
import { srdItem } from './srdItem';

// made-up records in the SRD's shape
const weapons = [
  {
    id: 'test-blade',
    name: 'Test Blade',
    category: 'martial',
    kind: 'melee',
    damage: { dice: '1d8', type: 'slashing' },
    properties: ['versatile'],
    versatileDice: '1d10',
    mastery: 'sap',
    weightLb: 3,
    cost: { amount: 15, coin: 'gp' },
  },
] as unknown as SrdWeapon[];
const armor = [
  {
    id: 'test-shield',
    name: 'Test Shield',
    category: 'shield',
    baseAc: 2,
    strength: null,
    stealthDisadvantage: false,
    weightLb: 6,
    cost: { amount: 10, coin: 'gp' },
  },
] as unknown as SrdArmor[];

describe('srdItem', () => {
  it('turns an SRD weapon into item fields', () => {
    expect(srdItem('w:test-blade', weapons, armor)).toEqual({
      ref: 'w:test-blade',
      name: 'Test Blade',
      srdRef: 'test-blade',
      kind: 'weapon',
      weightLb: 3,
      priceCp: 1500,
      base: {
        weapon: {
          category: 'martial',
          kind: 'melee',
          damage: { dice: '1d8', type: 'slashing' },
          properties: ['versatile'],
          versatileDice: '1d10',
          mastery: 'sap',
        },
      },
    });
  });

  it('makes a shield a shield, and names nothing for an unknown reference', () => {
    expect(srdItem('a:test-shield', weapons, armor)).toMatchObject({ kind: 'shield', priceCp: 1000 });
    expect(srdItem('a:nothing', weapons, armor)).toBeNull();
    expect(srdItem('Lute', weapons, armor)).toBeNull();
  });
});
