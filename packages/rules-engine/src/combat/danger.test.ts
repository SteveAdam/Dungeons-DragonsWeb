import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { BRANNOC, BRANNOC_ITEMS } from '../fixtures';
import { computeSheet } from '../sheet';
import {
  characterDangerStats,
  DANGER_DISCLAIMER,
  dangerEstimate,
  encounterXp,
  hitChance,
  monsterDangerStats,
  xpPerCharacter,
  type DangerStats,
} from './danger';

// The SRD 5.2.1 Wolf, as packages/srd-data holds it: AC 12, HP 11, Bite +4 for 1d6 + 2, 50 XP.
const WOLF_BLOCK = {
  armourClass: 12,
  hitPoints: 11,
  proficiencyBonus: 2,
  actions: [{ name: 'Bite', description: 'Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Piercing damage.' }],
  attacks: [{ name: 'Bite', attackBonus: 4, damage: [{ dice: '1d6 + 2' }] }],
};
const WOLF = monsterDangerStats(WOLF_BLOCK);

// characters reduced by hand, the way characterDangerStats reduces a sheet
const level5 = (): DangerStats => ({ hp: 44, ac: 18, attackBonus: 7, damagePerRound: 8.5 });
const level1 = (): DangerStats => ({ hp: 12, ac: 16, attackBonus: 5, damagePerRound: 7.5 });
const LEVEL_5_PARTY = [level5(), level5(), level5(), level5()];
const LEVEL_1_PAIR = [level1(), level1()];

describe('encounter XP', () => {
  it('adds up the monsters and shares it out, rounding down', () => {
    expect(encounterXp([{ xp: 50 }, { xp: 50 }, { xp: 50 }, { xp: 200 }])).toBe(350);
    expect(xpPerCharacter(350, 4)).toBe(87);
    expect(xpPerCharacter(350, 0)).toBe(0);
    expect(encounterXp([])).toBe(0);
  });
});

describe('hit chance', () => {
  it('needs the armour class on the d20 plus the bonus, with 1 and 20 deciding at the ends', () => {
    expect(hitChance(4, 12)).toBeCloseTo(0.65);
    expect(hitChance(0, 40)).toBe(0.05);
    expect(hitChance(30, 5)).toBe(0.95);
  });
});

describe('the stats it reads', () => {
  it('a monster: its armour class, hit points, best attack and damage per round', () => {
    expect(WOLF).toEqual({ hp: 11, ac: 12, attackBonus: 4, damagePerRound: 5.5 });
  });

  it('a monster with only a saving throw attack counts its DC - 8 as the bonus', () => {
    const block = {
      ...WOLF_BLOCK,
      actions: [{ name: 'Spit', description: '' }],
      attacks: [{ name: 'Spit', saveDc: 13, damage: [{ dice: '2d6' }] }],
    };
    expect(monsterDangerStats(block).attackBonus).toBe(5);
  });

  it('a character: its best usable attack from the computed sheet', () => {
    const items = BRANNOC_ITEMS.map(i => ({ ...i, equipped: true }));
    const sheet = computeSheet(BRANNOC, [], { seconds: 0 }, undefined, items);
    expect(sheet.attacks.length).toBeGreaterThan(0);
    const stats = characterDangerStats(sheet);
    const best = sheet.attacks.filter(a => a.usable).map(a => a.bonus);
    expect(stats.hp).toBe(sheet.hp.current + sheet.hp.temp);
    expect(stats.ac).toBe(sheet.armorClass.value);
    expect(best).toContain(stats.attackBonus);
    expect(stats.damagePerRound).toBeGreaterThan(0);
  });

  it('a character with no weapon falls back to an Unarmed Strike', () => {
    const sheet = computeSheet(BRANNOC, [], { seconds: 0 }, undefined, []);
    const stats = characterDangerStats({ ...sheet, attacks: [] });
    expect(stats.attackBonus).toBe(sheet.abilities.str.modifier + sheet.proficiencyBonus);
    expect(stats.damagePerRound).toBe(Math.max(1, 1 + sheet.abilities.str.modifier));
  });
});

describe('dangerEstimate', () => {
  it('one wolf against a level 5 party is light', () => {
    const e = dangerEstimate(LEVEL_5_PARTY, [WOLF]);
    expect(e.band).toBe('light');
    expect(e.roundsToWin).toBeLessThan(1);
    expect(e.disclaimer).toBe(DANGER_DISCLAIMER);
    expect(e.disclaimer).toMatch(/Guidance only/);
  });

  it('ten wolves against a level 1 pair are a deadly risk', () => {
    const e = dangerEstimate(
      LEVEL_1_PAIR,
      Array.from({ length: 10 }, () => WOLF),
    );
    expect(e.band).toBe('deadly risk');
    expect(e.roundsToLose).toBeLessThan(e.roundsToWin);
    expect(e.sentence).toMatch(/deadly risk/);
  });

  it('runs from light to deadly as the pack grows', () => {
    const bands = [1, 2, 3, 4, 6].map(n => dangerEstimate(LEVEL_1_PAIR, Array(n).fill(WOLF)).band);
    expect(bands[0]).toBe('light');
    expect(bands).toContain('moderate');
    expect(bands.at(-1)).toBe('deadly risk');
  });

  it('no monsters is no danger; a party that cannot hurt them is a deadly risk', () => {
    expect(dangerEstimate(LEVEL_1_PAIR, [])).toMatchObject({ ratio: 0, band: 'light' });
    const harmless = LEVEL_1_PAIR.map(p => ({ ...p, damagePerRound: 0 }));
    expect(dangerEstimate(harmless, [WOLF])).toMatchObject({ band: 'deadly risk', roundsToWin: Infinity });
    expect(dangerEstimate(harmless, [{ ...WOLF, damagePerRound: 0 }]).band).toBe('light');
  });

  it('adding monsters never lowers the danger', () => {
    const stats = fc.record({
      hp: fc.integer({ min: 1, max: 300 }),
      ac: fc.integer({ min: 5, max: 25 }),
      attackBonus: fc.integer({ min: -2, max: 15 }),
      damagePerRound: fc.integer({ min: 0, max: 80 }),
    });
    fc.assert(
      fc.property(
        fc.array(stats, { minLength: 1, maxLength: 6 }),
        fc.array(stats, { maxLength: 8 }),
        stats,
        (party, monsters, extra) => {
          const before = dangerEstimate(party, monsters).ratio;
          const after = dangerEstimate(party, [...monsters, extra]).ratio;
          return after >= before - 1e-9;
        },
      ),
    );
  });
});
