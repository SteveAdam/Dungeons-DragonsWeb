// The rules engine's limited-use features against the SRD class tables and feature texts: every count the engine
// keeps for itself must match the class table's column, and every feature it tracks must be a real feature the
// class has by that level.
import { limitedFeatures } from '@dnd-manager/rules-engine';
import { describe, expect, it } from 'vitest';
import { SRD_CLASSES } from './index';

const scores = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
const COLUMN: Record<string, Record<string, string>> = {
  Barbarian: { Rage: 'rages' },
  Cleric: { 'Channel Divinity': 'channelDivinity' },
  Druid: { 'Wild Shape': 'wildShape' },
  Fighter: { 'Second Wind': 'secondWind' },
  Monk: { 'Monk’s Focus': 'focusPoints' },
  Paladin: { 'Channel Divinity': 'channelDivinity' },
  Ranger: { 'Favored Enemy': 'favoredEnemy' },
  Sorcerer: { 'Font of Magic': 'sorceryPoints' },
};

describe('limited-use features and the SRD class tables', () => {
  for (const c of SRD_CLASSES) {
    for (const l of c.levels) {
      const features = limitedFeatures({ className: c.name, level: l.level, abilityScores: scores });
      it(`${c.name} ${l.level}: ${features.map(f => f.name).join(', ') || 'none'}`, () => {
        const known = new Set(c.levels.filter(x => x.level <= l.level).flatMap(x => x.features.map(f => f.name)));
        for (const f of features) {
          expect(known, `${c.name} has ${f.name} by level ${l.level}`).toContain(f.name);
          const column = COLUMN[c.name]?.[f.name];
          if (column) expect(f.max, `${f.name} at ${c.name} ${l.level}`).toBe(l.columns[column]);
        }
        // every column the engine reads gives a feature once it has a number
        for (const [name, column] of Object.entries(COLUMN[c.name] ?? {})) {
          const n = l.columns[column];
          expect(features.some(f => f.name === name)).toBe(typeof n === 'number' && n > 0);
        }
      });
    }
  }
});
