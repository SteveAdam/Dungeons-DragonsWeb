// An SRD weapon or armour as item fields: shared by the DM's item tools (P2-7) and finished downtime crafting (P6-4).
// A reference is "w:<weapon id>" or "a:<armour id>".
import { priceInCopper, type ItemDefinition, type ItemKind } from '@dnd-manager/rules-engine';
import type { SrdArmor, SrdWeapon } from '@dnd-manager/srd-data/schemas';

export interface SrdItem {
  ref: string;
  name: string;
  srdRef: string;
  kind: ItemKind;
  weightLb: number | null;
  priceCp: number;
  /** The weapon or armour part of the item's definition. */
  base: Pick<ItemDefinition, 'weapon' | 'armor'>;
}

export function weaponItem(w: SrdWeapon): SrdItem {
  return {
    ref: `w:${w.id}`,
    name: w.name,
    srdRef: w.id,
    kind: 'weapon',
    weightLb: w.weightLb,
    priceCp: priceInCopper(w.cost),
    base: {
      weapon: {
        category: w.category,
        kind: w.kind,
        damage: w.damage,
        properties: w.properties,
        ...(w.versatileDice ? { versatileDice: w.versatileDice } : {}),
        ...(w.range ? { range: w.range } : {}),
        ...(w.ammunition ? { ammunition: w.ammunition } : {}),
        mastery: w.mastery,
      },
    },
  };
}

export function armorItem(a: SrdArmor): SrdItem {
  return {
    ref: `a:${a.id}`,
    name: a.name,
    srdRef: a.id,
    kind: a.category === 'shield' ? 'shield' : 'armor',
    weightLb: a.weightLb,
    priceCp: priceInCopper(a.cost),
    base: {
      armor: {
        category: a.category,
        baseAc: a.baseAc,
        strength: a.strength,
        stealthDisadvantage: a.stealthDisadvantage,
      },
    },
  };
}

/** The item a reference names, from these lists; null when it names none of them. */
export function srdItem(ref: string, weapons: readonly SrdWeapon[], armor: readonly SrdArmor[]): SrdItem | null {
  const [type, id] = ref.split(':');
  if (type === 'w') {
    const w = weapons.find(x => x.id === id);
    return w ? weaponItem(w) : null;
  }
  if (type === 'a') {
    const a = armor.find(x => x.id === id);
    return a ? armorItem(a) : null;
  }
  return null;
}
