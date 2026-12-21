import { describe, expect, it } from 'vitest';
import type { ViewCombatant } from '../../data/combat';
import type { CombatSpellOption } from '../../hooks/useCombatSpells';
import { aimAt, aimCells, aimTargets, aimText, defaultAim, edgePoint, startsFromCaster, turnAim } from './spellAim';

const who = (over: Partial<ViewCombatant>): ViewCombatant => ({
  id: 'me',
  kind: 'character',
  name: 'Ilse',
  side: 'party',
  size: 'medium',
  x: 2,
  y: 2,
  initiative: 10,
  conditions: [],
  defeated: false,
  characterId: 'ch',
  mine: true,
  ...over,
});
const base: CombatSpellOption = {
  name: 'Emberburst',
  level: 3,
  castingKind: 'action',
  concentration: false,
  range: { kind: 'feet', feet: 120 },
  rangeText: '120 feet',
  template: { shape: 'sphere', sizeFt: 10 },
  attack: false,
  healing: false,
  manual: false,
};
const cone: CombatSpellOption = {
  ...base,
  name: 'Gout',
  range: { kind: 'self' },
  template: { shape: 'cone', sizeFt: 15 },
};
const me = who({});

describe('placing an area', () => {
  it('a Sphere snaps to the nearest corner, and the shaded squares and targets follow', () => {
    expect(defaultAim(base, me)).toBeNull();
    const aim = aimAt(base, me, { x: 6.3, y: 5.8 }, null)!;
    expect(aim).toEqual({ origin: { x: 6, y: 6 }, direction: 0 });
    const cells = aimCells(base, me, aim, 5);
    expect(cells.has('5,5')).toBe(true);
    const hit = aimTargets(cells, [
      me,
      who({ id: 'wolf', x: 6, y: 6, side: 'enemy' }),
      who({ id: 'far', x: 12, y: 1 }),
    ]);
    expect(hit.map(c => c.id)).toEqual(['wolf']);
    expect(aimText(base, aim)).toBe('Centred on the corner at column 7, row 7.');
  });

  it('a Cone from the caster points where the click is, from the edge of its space', () => {
    expect(startsFromCaster(cone)).toBe(true);
    expect(defaultAim(cone, me)).toEqual({ origin: { x: 3, y: 2.5 }, direction: 0 });
    const south = aimAt(cone, me, { x: 2.5, y: 9 }, null)!;
    expect(south).toEqual({ origin: { x: 2.5, y: 3 }, direction: 90 });
    expect(turnAim(cone, me, south, 45)).toEqual({ origin: edgePoint(me, 135), direction: 135 });
    expect(edgePoint(me, 135)).toEqual({ x: 2, y: 3 });
    expect(aimText(cone, south)).toBe('Pointing south (90°) from you.');
    expect(aimCells(cone, me, south, 5).has('2,3')).toBe(true);
  });

  it('an Emanation surrounds the caster', () => {
    const aura = { ...base, range: { kind: 'self' as const }, template: { shape: 'emanation' as const, sizeFt: 5 } };
    const aim = defaultAim(aura, me)!;
    expect(aim.origin).toEqual({ x: 2.5, y: 2.5 });
    expect(aimAt(aura, me, { x: 9, y: 9 }, aim)).toEqual(aim);
    expect(aimCells(aura, me, aim, 5).size).toBe(8);
    expect(aimText(aura, aim)).toBe('Around you.');
  });

  it('nothing to place for a spell without an area', () => {
    const bolt = { ...base, template: null };
    expect(aimAt(bolt, me, { x: 1, y: 1 }, null)).toBeNull();
    expect(aimCells(bolt, me, null, 5).size).toBe(0);
  });
});
