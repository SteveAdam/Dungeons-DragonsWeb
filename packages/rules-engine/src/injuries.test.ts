import { describe, expect, it } from 'vitest';
import { resolveRollMode } from './core';
import { BRANNOC, BRANNOC_ITEMS, hillGiantStrength } from './fixtures';
import {
  consequenceText,
  cureMatches,
  cureText,
  injuryEffects,
  injuryRollReasons,
  itemTags,
  lockedItems,
  playerCures,
  type Injury,
} from './injuries';
import { computeSheet } from './sheet';

const clock = { seconds: 10_000 };
const equipped = BRANNOC_ITEMS.map(i => ({ ...i, equipped: i.id !== 'arrows' }));
const item = (id: string) => BRANNOC_ITEMS.find(i => i.id === id)!;

// made-up test injury in the shape of the mockup's "Lost left arm"
const lostArm: Injury = {
  id: 'inj-1',
  characterId: 'brannoc',
  name: 'Lost left arm',
  bodyPart: 'Arm',
  status: 'active',
  consequences: [
    { kind: 'lock_items', tags: ['two_handed', 'shield'] },
    { kind: 'disadvantage', on: 'check', skill: 'athletics' },
  ],
  cures: [
    { id: 'c1', kind: 'spell', ref: 'Regenerate', visibility: 'visible' },
    { id: 'c2', kind: 'path', pathId: 'path-mending', visibility: 'hint', hintText: 'Ask Tolin.' },
    { id: 'c3', kind: 'item', itemRef: 'Smith prosthetic', visibility: 'hidden' },
  ],
};
const cured: Injury = { ...lostArm, status: 'cured' };

describe('item tags (P6-8)', () => {
  it('a two-handed weapon, a shield and heavy armour carry their tags; a versatile weapon is not two-handed', () => {
    expect(itemTags(item('greatsword-drowned').definition)).toEqual(['two_handed']);
    expect(itemTags(item('shield').definition)).toEqual(['shield']);
    expect(itemTags(item('chain-mail').definition)).toEqual(['heavy_armour']);
    expect(itemTags(item('longsword').definition)).toEqual([]);
  });

  it('adds the tags the DM set on the definition, ignoring unknown ones', () => {
    expect(itemTags({ tags: ['shield', 'nonsense'] })).toEqual(['shield']);
  });
});

describe('a lost arm on Brannoc (P6-8)', () => {
  const s = computeSheet(BRANNOC, [hillGiantStrength(9_000)], clock, undefined, equipped, [lostArm]);
  const attack = (id: string) => s.attacks.find(a => a.id === id)!;

  it('locks the two-handed greatsword with the injury as the reason', () => {
    expect(attack('greatsword-drowned').usable).toBe(false);
    expect(attack('greatsword-drowned').lockReasons).toEqual(['Lost left arm']);
  });

  it('leaves the versatile longsword usable one-handed', () => {
    expect(attack('longsword').usable).toBe(true);
  });

  it('locks the shield: it no longer adds to the armour class', () => {
    const free = computeSheet(BRANNOC, [], clock, undefined, equipped);
    expect(s.armorClass.parts.map(p => p.label)).not.toContain('Shield');
    expect(s.armorClass.value).toBe(free.armorClass.value - 2);
  });

  it('lists the locked items for the pack', () => {
    expect(s.lockedItems).toEqual([
      { id: 'shield', name: 'Shield', reasons: ['Lost left arm'] },
      { id: 'greatsword-drowned', name: 'Greatsword of the Drowned', reasons: ['Lost left arm'] },
    ]);
  });

  it('gives Athletics checks disadvantage in the odds, and nothing else', () => {
    const reasons = injuryRollReasons([lostArm], { kind: 'check', ability: 'str', skill: 'athletics' });
    expect(resolveRollMode({ advantage: [], disadvantage: reasons })).toEqual({
      mode: 'disadvantage',
      reasons: [{ text: 'Lost left arm', kind: 'disadvantage', cancelled: false }],
    });
    expect(injuryRollReasons([lostArm], { kind: 'check', ability: 'str' })).toEqual([]);
    expect(injuryRollReasons([lostArm], { kind: 'save', ability: 'str' })).toEqual([]);
  });

  it('once cured, unlocks the greatsword (the Strength 17 is met by the potion) and drops the odds reason', () => {
    const after = computeSheet(BRANNOC, [hillGiantStrength(9_000)], clock, undefined, equipped, [cured]);
    expect(after.attacks.find(a => a.id === 'greatsword-drowned')!.usable).toBe(true);
    expect(after.lockedItems).toEqual([]);
    expect(injuryRollReasons([cured], { kind: 'check', ability: 'str', skill: 'athletics' })).toEqual([]);
  });

  it('once cured without the potion, the greatsword stays locked by its Strength requirement only', () => {
    const after = computeSheet(BRANNOC, [], clock, undefined, equipped, [cured]);
    const g = after.attacks.find(a => a.id === 'greatsword-drowned')!;
    expect(g.usable).toBe(false);
    expect(g.lockReasons).toEqual(['Strength 17 needed, you have 16']);
  });
});

describe('injury penalties and roll reasons (P6-8)', () => {
  const limp: Injury = {
    ...lostArm,
    id: 'inj-2',
    name: 'Shattered knee',
    consequences: [
      { kind: 'speed_penalty', ft: 10 },
      { kind: 'ability_penalty', stat: 'dex', amount: 2 },
      { kind: 'disadvantage', on: 'save', ability: 'dex' },
      { kind: 'disadvantage', on: 'attack' },
      { kind: 'note', text: 'Cannot run' },
    ],
  };

  it('turns speed and ability penalties into permanent effects named after the injury', () => {
    expect(injuryEffects([limp]).map(e => [e.stat, e.value, e.name, e.source])).toEqual([
      ['speed', -10, 'Shattered knee', 'Injury'],
      ['dex', -2, 'Shattered knee', 'Injury'],
    ]);
    const s = computeSheet(BRANNOC, [], clock, undefined, undefined, [limp]);
    expect(s.speed.value).toBe(BRANNOC.speed - 10);
    expect(s.abilities.dex.score).toBe(BRANNOC.abilityScores.dex - 2);
    expect(injuryEffects([{ ...limp, status: 'cured' }])).toEqual([]);
  });

  it('matches the ability of a save, and every attack when none is named', () => {
    expect(injuryRollReasons([limp], { kind: 'save', ability: 'dex' })).toEqual(['Shattered knee']);
    expect(injuryRollReasons([limp], { kind: 'save', ability: 'con' })).toEqual([]);
    expect(injuryRollReasons([limp], { kind: 'attack', ability: 'str' })).toEqual(['Shattered knee']);
  });

  it('puts every consequence in plain words', () => {
    expect([...lostArm.consequences, ...limp.consequences].map(consequenceText)).toEqual([
      'Cannot use two-handed weapons or a shield',
      'Disadvantage on Athletics checks',
      'Speed reduced by 10 ft',
      'Dexterity reduced by 2',
      'Disadvantage on Dexterity saving throws',
      'Disadvantage on attack rolls',
      'Cannot run',
    ]);
  });

  it('lockedItems is empty with no injury', () => {
    expect(lockedItems(equipped, [])).toEqual([]);
  });
});

describe('cureMatches (P6-8)', () => {
  it('matches a cast spell by name, whatever the case', () => {
    expect(cureMatches(lostArm, { kind: 'spell', spell: 'regenerate' })?.id).toBe('c1');
    expect(cureMatches(lostArm, { kind: 'spell', spell: 'Cure Wounds' })).toBeNull();
  });

  it('matches a completed path by id, and a used item by name', () => {
    expect(cureMatches(lostArm, { kind: 'path', pathId: 'path-mending' })?.id).toBe('c2');
    expect(cureMatches(lostArm, { kind: 'path', pathId: 'other' })).toBeNull();
    expect(cureMatches(lostArm, { kind: 'item', itemRef: 'Smith Prosthetic' })?.id).toBe('c3');
  });

  it('matches nothing once the injury is cured', () => {
    expect(cureMatches(cured, { kind: 'spell', spell: 'Regenerate' })).toBeNull();
  });
});

describe('what a player sees of the cures (P6-8)', () => {
  it('shows visible cures whole, hinted cures as the hint only, and never hidden cures', () => {
    expect(playerCures(lostArm.cures)).toEqual([
      lostArm.cures[0],
      { id: 'c2', visibility: 'hint', hintText: 'Ask Tolin.' },
    ]);
    expect(JSON.stringify(playerCures(lostArm.cures))).not.toContain('prosthetic');
    expect(JSON.stringify(playerCures(lostArm.cures))).not.toContain('path-mending');
  });

  it('describes a cure in plain words, or by the label the DM gave it', () => {
    expect(cureText(lostArm.cures[0])).toBe('The spell Regenerate');
    expect(cureText({ id: 'x', kind: 'custom', text: 'A Moonwell rite', visibility: 'visible' })).toBe(
      'A Moonwell rite',
    );
    expect(cureText({ ...lostArm.cures[0], label: 'Regenerate' })).toBe('Regenerate');
  });
});
