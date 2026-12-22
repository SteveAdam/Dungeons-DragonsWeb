// P6-2: the class features with limited uses, levels 1 to 3, as the SRD 5.2.1 describes them (each feature's text is
// in data/classes.json). convertResources adds each feature's SRD text as its description and checks that the
// feature exists; scripts/data.ts writes data/resources.json from these.
//
// This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast
// LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons
// Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
import type { SrdClass, SrdResource } from './schemas';

export type ResourceSource = Omit<SrdResource, 'source' | 'description' | 'order'>;

export const RESOURCE_SOURCES: ResourceSource[] = [
  // "You regain one expended use when you finish a Short Rest, and you regain all expended uses when you finish a
  // Long Rest."
  {
    id: 'barbarian-rage',
    name: 'Rage',
    classId: 'barbarian',
    minLevel: 1,
    maxUses: { kind: 'column', column: 'rages' },
    recharge: 'short-or-long',
    shortRestRegain: 'one',
    pool: false,
    unit: 'use',
  },
  // "a number of times equal to your Charisma modifier (minimum of once). You regain all expended uses when you
  // finish a Long Rest." Cutting Words (College of Lore) spends a use.
  {
    id: 'bard-bardic-inspiration',
    name: 'Bardic Inspiration',
    classId: 'bard',
    minLevel: 1,
    maxUses: { kind: 'abilityMod', ability: 'cha', min: 1 },
    recharge: 'long',
    pool: false,
    unit: 'use',
    spentBy: ['Cutting Words'],
  },
  // "You regain one of its expended uses when you finish a Short Rest, and you regain all expended uses when you
  // finish a Long Rest." Preserve Life (Life Domain) spends a use.
  {
    id: 'cleric-channel-divinity',
    name: 'Channel Divinity',
    classId: 'cleric',
    minLevel: 2,
    maxUses: { kind: 'column', column: 'channelDivinity' },
    recharge: 'short-or-long',
    shortRestRegain: 'one',
    pool: false,
    unit: 'use',
    spentBy: ['Preserve Life'],
  },
  // Wild Shape: one use back on a Short Rest, all on a Long Rest. Wild Companion and Land's Aid spend a use.
  {
    id: 'druid-wild-shape',
    name: 'Wild Shape',
    classId: 'druid',
    minLevel: 2,
    maxUses: { kind: 'column', column: 'wildShape' },
    recharge: 'short-or-long',
    shortRestRegain: 'one',
    pool: false,
    unit: 'use',
    spentBy: ['Wild Companion', 'Land’s Aid'],
  },
  // "regain Hit Points equal to 1d10 plus your Fighter level ... You regain one expended use when you finish a Short
  // Rest". Tactical Mind spends a use (not if the check still fails).
  {
    id: 'fighter-second-wind',
    name: 'Second Wind',
    classId: 'fighter',
    minLevel: 1,
    maxUses: { kind: 'column', column: 'secondWind' },
    recharge: 'short-or-long',
    shortRestRegain: 'one',
    pool: false,
    unit: 'use',
    effect: 'second_wind',
    spentBy: ['Tactical Mind'],
  },
  // "Once you use this feature, you can't do so again until you finish a Short or Long Rest."
  {
    id: 'fighter-action-surge',
    name: 'Action Surge',
    classId: 'fighter',
    minLevel: 2,
    maxUses: { kind: 'fixed', value: 1 },
    recharge: 'short-or-long',
    shortRestRegain: 'all',
    pool: false,
    unit: 'use',
  },
  // "You regain all expended Focus Points when you finish a Short or Long Rest."
  {
    id: 'monk-focus',
    name: 'Monk’s Focus',
    classId: 'monk',
    minLevel: 2,
    maxUses: { kind: 'column', column: 'focusPoints' },
    recharge: 'short-or-long',
    shortRestRegain: 'all',
    pool: true,
    unit: 'point',
  },
  // "you can regain all expended Focus Points ... roll your Martial Arts die, and regain a number of Hit Points equal
  // to your Monk level plus the number rolled. Once you use this feature, you can't use it again until you finish a
  // Long Rest."
  {
    id: 'monk-uncanny-metabolism',
    name: 'Uncanny Metabolism',
    classId: 'monk',
    minLevel: 2,
    maxUses: { kind: 'fixed', value: 1 },
    recharge: 'long',
    pool: false,
    unit: 'use',
    effect: 'uncanny_metabolism',
  },
  // "a pool of healing power that replenishes when you finish a Long Rest. With that pool, you can restore a total
  // number of Hit Points equal to five times your Paladin level."
  {
    id: 'paladin-lay-on-hands',
    name: 'Lay On Hands',
    classId: 'paladin',
    minLevel: 1,
    maxUses: { kind: 'perLevel', multiplier: 5 },
    recharge: 'long',
    pool: true,
    unit: 'hit point',
  },
  // Divine Smite "once without expending a spell slot, but you must finish a Long Rest before you can cast it in this
  // way again".
  {
    id: 'paladin-smite',
    name: 'Paladin’s Smite',
    classId: 'paladin',
    minLevel: 2,
    maxUses: { kind: 'fixed', value: 1 },
    recharge: 'long',
    pool: false,
    unit: 'use',
  },
  {
    id: 'paladin-channel-divinity',
    name: 'Channel Divinity',
    classId: 'paladin',
    minLevel: 3,
    maxUses: { kind: 'column', column: 'channelDivinity' },
    recharge: 'short-or-long',
    shortRestRegain: 'one',
    pool: false,
    unit: 'use',
  },
  // Hunter's Mark "a certain number of times without expending a spell slot ... You regain all expended uses of this
  // ability when you finish a Long Rest."
  {
    id: 'ranger-favored-enemy',
    name: 'Favored Enemy',
    classId: 'ranger',
    minLevel: 1,
    maxUses: { kind: 'column', column: 'favoredEnemy' },
    recharge: 'long',
    pool: false,
    unit: 'use',
  },
  // "You can use Innate Sorcery twice, and you regain all expended uses of it when you finish a Long Rest."
  {
    id: 'sorcerer-innate-sorcery',
    name: 'Innate Sorcery',
    classId: 'sorcerer',
    minLevel: 1,
    maxUses: { kind: 'fixed', value: 2 },
    recharge: 'long',
    pool: false,
    unit: 'use',
  },
  // Sorcery Points: "You regain all expended Sorcery Points when you finish a Long Rest."
  {
    id: 'sorcerer-font-of-magic',
    name: 'Font of Magic',
    classId: 'sorcerer',
    minLevel: 2,
    maxUses: { kind: 'column', column: 'sorceryPoints' },
    recharge: 'long',
    pool: true,
    unit: 'point',
  },
  // "you regain expended Pact Magic spell slots but no more than a number equal to half your maximum (round up).
  // Once you use this feature, you can't do so again until you finish a Long Rest."
  {
    id: 'warlock-magical-cunning',
    name: 'Magical Cunning',
    classId: 'warlock',
    minLevel: 2,
    maxUses: { kind: 'fixed', value: 1 },
    recharge: 'long',
    pool: false,
    unit: 'use',
    effect: 'magical_cunning',
  },
  // "When you finish a Short Rest, you can choose expended spell slots to recover. The spell slots can have a
  // combined level equal to no more than half your Wizard level (round up), and none of the slots can be level 6 or
  // higher. ... Once you use this feature, you can't do so again until you finish a Long Rest."
  {
    id: 'wizard-arcane-recovery',
    name: 'Arcane Recovery',
    classId: 'wizard',
    minLevel: 1,
    maxUses: { kind: 'fixed', value: 1 },
    recharge: 'long',
    pool: false,
    unit: 'use',
    effect: 'arcane_recovery',
  },
];

/** The resources with their SRD text; throws when a source names a feature its class does not have by that level. */
export function convertResources(sources: readonly ResourceSource[], classes: readonly SrdClass[]): SrdResource[] {
  const order = new Map<string, number>();
  return sources.map(s => {
    const c = classes.find(k => k.id === s.classId);
    if (!c) throw new Error(`${s.id}: no class ${s.classId}`);
    const feature = c.levels
      .filter(l => l.level <= s.minLevel)
      .flatMap(l => l.features)
      .find(f => f.name === s.name && f.level === s.minLevel);
    if (!feature) throw new Error(`${s.id}: ${c.name} has no ${s.name} at level ${s.minLevel}`);
    const n = (order.get(s.classId) ?? 0) + 1;
    order.set(s.classId, n);
    return { ...s, order: n, source: 'srd-5.2' as const, description: feature.description };
  });
}
