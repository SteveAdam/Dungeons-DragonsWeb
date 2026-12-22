// P6-2: the class resources in data/resources.json against the rules engine's limitedFeatures, which the Edge
// Functions and the sheet use (the engine keeps its own copy: it runs without the SRD data). For every class, level
// 1 to 3 and a range of Charisma scores, the two must give the same features, maxima, rests, pools and effects. The
// database's feature_uses_max reads the same records from srd_resources.
import { abilityModifier, limitedFeatures, type FeatureRecovery } from '@dnd-manager/rules-engine';
import { describe, expect, it } from 'vitest';
import { SRD_CLASSES, SRD_RESOURCES } from './index';
import { convertResources, RESOURCE_SOURCES } from './resourceSources';
import { resourceSchema, type SrdClass, type SrdResource } from './schemas';

/** The data's maximum for a class at a level (0 when the class does not have it yet). */
function maxOf(r: SrdResource, c: SrdClass, level: number, cha: number): number {
  if (level < r.minLevel) return 0;
  const m = r.maxUses;
  switch (m.kind) {
    case 'column': {
      const v = c.levels.find(l => l.level === level)?.columns[m.column];
      return typeof v === 'number' ? v : 0;
    }
    case 'fixed':
      return m.value;
    case 'abilityMod':
      return Math.max(m.min, abilityModifier(m.ability === 'cha' ? cha : 10));
    case 'perLevel':
      return m.multiplier * level;
  }
}

const recovery = (r: SrdResource): FeatureRecovery =>
  r.recharge === 'long' ? 'long' : r.shortRestRegain === 'one' ? 'short-one' : 'short-all';

describe('class resources (data/resources.json)', () => {
  it('has the 16 features with limited uses at levels 1 to 3, each with its SRD text', () => {
    expect(SRD_RESOURCES).toHaveLength(16);
    for (const r of SRD_RESOURCES) {
      const c = SRD_CLASSES.find(k => k.id === r.classId)!;
      const f = c.levels.flatMap(l => l.features).find(x => x.name === r.name && x.level === r.minLevel);
      expect(f?.description, r.id).toBe(r.description);
    }
  });

  it('agrees with the rules engine for every class, level and Charisma score', () => {
    for (const c of SRD_CLASSES) {
      for (const level of [1, 2, 3]) {
        for (const cha of [3, 8, 10, 13, 16, 20]) {
          const engine = limitedFeatures({ className: c.name, level, abilityScores: { cha } });
          const data = SRD_RESOURCES.filter(r => r.classId === c.id)
            .sort((a, b) => a.order - b.order)
            .map(r => ({ r, max: maxOf(r, c, level, cha) }))
            .filter(x => x.max > 0);
          const label = `${c.name} ${level} (Cha ${cha})`;
          expect(
            data.map(({ r, max }) => ({
              name: r.name,
              max,
              recovery: recovery(r),
              pool: r.pool,
              unit: r.unit,
              effect: r.effect,
            })),
            label,
          ).toEqual(
            engine.map(f => ({
              name: f.name,
              max: f.max,
              recovery: f.recovery,
              pool: f.pool,
              unit: f.unit,
              effect: f.effect,
            })),
          );
        }
      }
    }
  });

  it('refuses a resource whose feature the class does not have', () => {
    const wrong = { ...RESOURCE_SOURCES[0]!, name: 'Raging Storm' };
    expect(() => convertResources([wrong], SRD_CLASSES)).toThrow('Barbarian has no Raging Storm at level 1');
  });

  it('needs shortRestRegain exactly when a Short Rest gives uses back', () => {
    const rage = SRD_RESOURCES.find(r => r.id === 'barbarian-rage')!;
    expect(resourceSchema.safeParse({ ...rage, shortRestRegain: undefined }).success).toBe(false);
    const smite = SRD_RESOURCES.find(r => r.id === 'paladin-smite')!;
    expect(resourceSchema.safeParse({ ...smite, shortRestRegain: 'one' }).success).toBe(false);
    expect(resourceSchema.safeParse({ ...smite, recharge: 'dawn' }).success).toBe(true);
  });

  it('only names classes that exist, and keeps the ids unique', () => {
    expect(new Set(SRD_RESOURCES.map(r => r.id)).size).toBe(SRD_RESOURCES.length);
    for (const r of SRD_RESOURCES) expect(SRD_CLASSES.some(c => c.id === r.classId)).toBe(true);
  });
});
