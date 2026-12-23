// P6-8: injuries the DM applies (INJ-1..6, WPN-5), and the cures players may pursue. No published injury table is
// used: the DM names the injury and picks its consequences from the vocabulary below. Pure functions only.
import type { Ability } from './core';
import { ABILITY_LABELS } from './sheet';
import type { SkillKey } from './sheet';
import { SKILLS } from './sheet';
import type { Effect } from './effects';
import type { ItemDefinition, InventoryItem } from './items';

/** Tags an item can carry that an injury can lock. App vocabulary. */
export const ITEM_TAGS = ['two_handed', 'shield', 'heavy_armour'] as const;
export type ItemTag = (typeof ITEM_TAGS)[number];

export type Consequence =
  | { kind: 'lock_items'; tags: ItemTag[] }
  | { kind: 'disadvantage'; on: 'check' | 'attack' | 'save'; ability?: Ability; skill?: SkillKey }
  | { kind: 'speed_penalty'; ft: number }
  | { kind: 'ability_penalty'; stat: Ability; amount: number }
  | { kind: 'note'; text: string };

export type CureVisibility = 'hidden' | 'hint' | 'visible';

export type Cure = { id: string; visibility: CureVisibility; hintText?: string; label?: string } & (
  | { kind: 'spell'; ref: string }
  | { kind: 'path'; pathId: string }
  | { kind: 'item'; itemRef: string }
  | { kind: 'custom'; text: string }
);

export type InjuryStatus = 'active' | 'cured';

export interface Injury {
  id: string;
  characterId: string;
  name: string;
  bodyPart: string;
  consequences: Consequence[];
  cures: Cure[];
  status: InjuryStatus;
}

/** Something that happened in play that a cure may match. */
export type CureEvent =
  { kind: 'spell'; spell: string } | { kind: 'path'; pathId: string } | { kind: 'item'; itemRef: string };

const TAG_TEXT: Record<ItemTag, { plural: string; one: string }> = {
  two_handed: { plural: 'two-handed weapons', one: 'a two-handed weapon' },
  shield: { plural: 'a shield', one: 'a shield' },
  heavy_armour: { plural: 'heavy armour', one: 'heavy armour' },
};

/**
 * The tags an item has: from its definition, plus any the DM added. SRD "Two-Handed": the weapon "requires two
 * hands when you attack with it"; a Versatile weapon "can be used with one or two hands", so it is not two-handed.
 */
export function itemTags(definition: ItemDefinition): ItemTag[] {
  const tags = new Set<ItemTag>();
  if (definition.weapon?.properties.includes('two-handed')) tags.add('two_handed');
  if (definition.armor?.category === 'shield') tags.add('shield');
  if (definition.armor?.category === 'heavy') tags.add('heavy_armour');
  for (const t of definition.tags ?? []) if ((ITEM_TAGS as readonly string[]).includes(t)) tags.add(t as ItemTag);
  return [...tags];
}

const active = (injuries: readonly Injury[]) => injuries.filter(i => i.status === 'active');

/** A consequence in plain words, for the DM's preview and the player's card. */
export function consequenceText(c: Consequence): string {
  switch (c.kind) {
    case 'lock_items':
      return c.tags.length ? `Cannot use ${listText(c.tags.map(t => TAG_TEXT[t].plural))}` : 'Locks nothing';
    case 'disadvantage': {
      const what = c.skill
        ? `${SKILLS[c.skill].label} checks`
        : c.ability
          ? `${ABILITY_LABELS[c.ability].label} ${c.on === 'check' ? 'checks' : c.on === 'save' ? 'saving throws' : 'attacks'}`
          : c.on === 'check'
            ? 'ability checks'
            : c.on === 'save'
              ? 'saving throws'
              : 'attack rolls';
      return `Disadvantage on ${what}`;
    }
    case 'speed_penalty':
      return `Speed reduced by ${c.ft} ft`;
    case 'ability_penalty':
      return `${ABILITY_LABELS[c.stat].label} reduced by ${c.amount}`;
    case 'note':
      return c.text;
  }
}

function listText(parts: string[]): string {
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} or ${parts[parts.length - 1]}`;
}

/** The tags locked by the active injuries, each with the names of the injuries that lock it. */
export function lockedTags(injuries: readonly Injury[]): Map<ItemTag, string[]> {
  const locked = new Map<ItemTag, string[]>();
  for (const injury of active(injuries))
    for (const c of injury.consequences)
      if (c.kind === 'lock_items')
        for (const t of c.tags) locked.set(t, [...new Set([...(locked.get(t) ?? []), injury.name])]);
  return locked;
}

/** Why an item is locked: the names of the injuries that lock one of its tags (empty when it is free to use). */
export function itemLockReasons(definition: ItemDefinition, injuries: readonly Injury[]): string[] {
  const locked = lockedTags(injuries);
  return [...new Set(itemTags(definition).flatMap(t => locked.get(t) ?? []))];
}

/** The carried items an injury locks, for the pack. */
export function lockedItems(
  items: readonly InventoryItem[],
  injuries: readonly Injury[],
): { id: string; name: string; reasons: string[] }[] {
  return items
    .map(i => ({ id: i.id, name: i.name, reasons: itemLockReasons(i.definition, injuries) }))
    .filter(i => i.reasons.length > 0);
}

/** Ability and speed penalties as permanent effects named after the injury, so they show where effects show. */
export function injuryEffects(injuries: readonly Injury[]): Effect[] {
  return active(injuries).flatMap(injury =>
    injury.consequences.flatMap((c, n): Effect[] => {
      const base = { id: `injury:${injury.id}:${n}`, name: injury.name, source: 'Injury', mode: 'add' as const };
      if (c.kind === 'ability_penalty')
        return [{ ...base, stat: c.stat, value: -c.amount, duration: { kind: 'permanent' } }];
      if (c.kind === 'speed_penalty')
        return [{ ...base, stat: 'speed', value: -c.ft, duration: { kind: 'permanent' } }];
      return [];
    }),
  );
}

/**
 * The injuries that give a roll disadvantage, as reasons for resolveRollMode. A consequence naming a skill applies to
 * that skill's checks only; one naming an ability applies to that ability's checks (its skills too), saves or
 * attacks; one naming neither applies to every roll of its kind.
 */
export function injuryRollReasons(
  injuries: readonly Injury[],
  roll: { kind: 'check' | 'attack' | 'save'; ability: Ability; skill?: SkillKey },
): string[] {
  const reasons: string[] = [];
  for (const injury of active(injuries))
    for (const c of injury.consequences) {
      if (c.kind !== 'disadvantage' || c.on !== roll.kind) continue;
      if (c.skill && c.skill !== roll.skill) continue;
      if (!c.skill && c.ability && c.ability !== roll.ability) continue;
      reasons.push(injury.name);
    }
  return [...new Set(reasons)];
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The cure that something in play matches, or null: a spell cast, a path completed or an item used. */
export function cureMatches(injury: Injury, event: CureEvent): Cure | null {
  if (injury.status !== 'active') return null;
  return (
    injury.cures.find(c => {
      if (event.kind === 'spell') return c.kind === 'spell' && same(c.ref, event.spell);
      if (event.kind === 'path') return c.kind === 'path' && c.pathId === event.pathId;
      return c.kind === 'item' && same(c.itemRef, event.itemRef);
    }) ?? null
  );
}

/** A cure in plain words, e.g. "The spell Regenerate". */
export function cureText(c: Cure): string {
  if (c.label) return c.label;
  switch (c.kind) {
    case 'spell':
      return `The spell ${c.ref}`;
    case 'path':
      return 'Complete an ability path';
    case 'item':
      return `Use ${c.itemRef}`;
    case 'custom':
      return c.text;
  }
}

/** A cure as a player may see it: a hinted cure is its hint and nothing more. */
export type PlayerCure = Cure | { id: string; visibility: 'hint'; hintText: string };

/** What a player may see of the cures: visible ones whole, hinted ones as their hint only, hidden ones not at all. */
export function playerCures(cures: readonly Cure[]): PlayerCure[] {
  return cures.flatMap((c): PlayerCure[] =>
    c.visibility === 'hidden'
      ? []
      : c.visibility === 'hint'
        ? [{ id: c.id, visibility: 'hint', hintText: c.hintText || 'There may be a way to mend this.' }]
        : [c],
  );
}
