import { describe, expect, it } from 'vitest';
import { startTurnResources } from './economy';
import {
  castingCost,
  castingKind,
  cellsInTemplate,
  componentsText,
  creaturesInArea,
  durationRounds,
  hasMechanics,
  rangeLimitFt,
  resolveSpell,
  snapToIntersection,
  spellArea,
  spellAttackProfile,
  spellCondition,
  spellDice,
  spellRange,
  type CombatSpell,
} from './spells';

// Made-up spells, worded the way spell descriptions are.
const EMBERBURST: CombatSpell = {
  id: 'emberburst',
  name: 'Emberburst',
  level: 3,
  castingTime: 'Action',
  range: '120 feet',
  components: { v: true, s: true, m: true, materialText: 'a pinch of soot' },
  duration: 'Instantaneous',
  concentration: false,
  text: 'Sparks gather at a point you choose within range. Each creature in a 10-foot-radius Sphere centered on that point makes a Dexterity saving throw, taking 6d6 Fire damage on a failed save or half as much damage on a successful one.',
  mechanics: {
    damage: { dice: '6d6', type: 'fire', perSlotLevel: '1d6' },
    save: { ability: 'dex', onSuccess: 'half' },
  },
};
const FROSTLANCE: CombatSpell = {
  id: 'frostlance',
  name: 'Frostlance',
  level: 0,
  castingTime: 'Action',
  range: '60 feet',
  components: { v: true, s: true, m: false },
  duration: 'Instantaneous',
  concentration: false,
  text: 'You hurl a shard of ice. Make a ranged spell attack against the target. On a hit, it takes 1d8 Cold damage.',
  mechanics: { attack: true, damage: { dice: '1d8', type: 'cold' }, cantripScaling: true },
};
const MENDING_LIGHT: CombatSpell = {
  id: 'mending-light',
  name: 'Mending Light',
  level: 1,
  castingTime: 'Bonus Action',
  range: '60 feet',
  components: { v: true, s: false, m: false },
  duration: 'Instantaneous',
  concentration: false,
  text: 'A creature you can see regains Hit Points equal to 1d6 plus your spellcasting ability modifier.',
  mechanics: { healing: { dice: '1d6', addAbilityModifier: true, perSlotLevel: '1d6' } },
};
const STILLING_GAZE: CombatSpell = {
  id: 'stilling-gaze',
  name: 'Stilling Gaze',
  level: 2,
  castingTime: 'Action',
  range: '60 feet',
  components: { v: true, s: true, m: false },
  duration: 'Concentration, up to 1 minute',
  concentration: true,
  text: 'Choose a creature you can see within range. On a failed save, the target has the Paralyzed condition for the duration. At the end of each of its turns, the target repeats the save, ending the spell on itself on a success.',
  mechanics: { save: { ability: 'wis', onSuccess: 'other' } },
};
const grid = { squareFt: 5 };
const keys = (s: Set<string>) => [...s].sort();

describe('areas from the text', () => {
  it('reads every shape the way spells word them', () => {
    expect(spellArea(EMBERBURST.text)).toEqual({ shape: 'sphere', sizeFt: 10 });
    expect(spellArea('Each creature in a 15-foot Cone makes a save.')).toEqual({ shape: 'cone', sizeFt: 15 });
    expect(spellArea('A 60-foot-long, 5-foot-wide Line blasts out from you.')).toEqual({
      shape: 'line',
      sizeFt: 60,
      widthFt: 5,
    });
    expect(spellArea('A Line of wind 30 feet long and 10 feet wide blasts from you.')).toEqual({
      shape: 'line',
      sizeFt: 30,
      widthFt: 10,
    });
    expect(spellArea('Fire falls in a 10-foot-radius, 40-foot-high Cylinder centered on a point.')).toEqual({
      shape: 'cylinder',
      sizeFt: 10,
      heightFt: 40,
    });
    expect(spellArea('It takes the shape of a Cylinder that is 10 feet tall with a 30-foot radius.')).toEqual({
      shape: 'cylinder',
      sizeFt: 30,
      heightFt: 10,
    });
    expect(spellArea('Each creature in a 20-foot Cube originating from you makes a save.')).toEqual({
      shape: 'cube',
      sizeFt: 20,
    });
    expect(spellArea('An aura extends from you in a 10-foot Emanation for the duration.')).toEqual({
      shape: 'emanation',
      sizeFt: 10,
    });
    expect(spellArea(FROSTLANCE.text)).toBeNull();
  });
});

describe('cellsInTemplate', () => {
  it('a Sphere includes its point of origin and reaches its radius', () => {
    // 5-foot radius from the corner where squares (1,1), (2,1), (1,2), (2,2) meet
    expect(keys(cellsInTemplate({ shape: 'sphere', sizeFt: 5 }, { x: 2, y: 2 }, 0, grid))).toEqual([
      '1,1',
      '1,2',
      '2,1',
      '2,2',
    ]);
    const ten = cellsInTemplate({ shape: 'sphere', sizeFt: 10 }, { x: 4, y: 4 }, 0, grid);
    // centres within 2 squares: the middle 2 by 2, plus two more on each side
    expect(ten.size).toBe(4 + 4 * 2);
    expect(ten.has('2,3')).toBe(true);
    expect(ten.has('2,2')).toBe(false);
  });

  it('a Cylinder covers the same squares as a Sphere of its radius', () => {
    const o = { x: 3, y: 3 };
    expect(keys(cellsInTemplate({ shape: 'cylinder', sizeFt: 10, heightFt: 40 }, o, 0, grid))).toEqual(
      keys(cellsInTemplate({ shape: 'sphere', sizeFt: 10 }, o, 0, grid)),
    );
  });

  it('a Cone widens as it goes and leaves out its origin', () => {
    // 15 feet east from the middle of the right edge of square (0,1)
    const cone = cellsInTemplate({ shape: 'cone', sizeFt: 15 }, { x: 1, y: 1.5 }, 0, grid);
    // one square wide in the first 5 feet, three at 15 feet (only centres within the width count)
    expect(keys(cone)).toEqual(['1,1', '2,1', '3,0', '3,1', '3,2']);
    expect(cone.has('0,1')).toBe(false);
  });

  it('a Cone points where it is turned', () => {
    const south = cellsInTemplate({ shape: 'cone', sizeFt: 15 }, { x: 1.5, y: 1 }, 90, grid);
    expect(keys(south)).toEqual(['0,3', '1,1', '1,2', '1,3', '2,3']);
  });

  it('a Line runs its length at its width', () => {
    const line = cellsInTemplate({ shape: 'line', sizeFt: 20, widthFt: 5 }, { x: 1, y: 0.5 }, 0, grid);
    expect(keys(line)).toEqual(['1,0', '2,0', '3,0', '4,0']);
    const wide = cellsInTemplate({ shape: 'line', sizeFt: 10, widthFt: 10 }, { x: 1, y: 1 }, 0, grid);
    expect(keys(wide)).toEqual(['1,0', '1,1', '2,0', '2,1']);
  });

  it('a Cube extends from a face, its origin on that face', () => {
    const cube = cellsInTemplate({ shape: 'cube', sizeFt: 10 }, { x: 1, y: 1 }, 0, grid);
    expect(keys(cube)).toEqual(['1,0', '1,1', '2,0', '2,1']);
  });

  it('an Emanation surrounds the creature, not its own space', () => {
    const aura = cellsInTemplate({ shape: 'emanation', sizeFt: 5 }, { x: 2.5, y: 2.5 }, 0, grid, {
      from: { position: { x: 2, y: 2 }, size: 'medium' },
    });
    expect(aura.size).toBe(8);
    expect(aura.has('2,2')).toBe(false);
    expect(aura.has('1,1')).toBe(true);
    expect(() => cellsInTemplate({ shape: 'emanation', sizeFt: 5 }, { x: 0, y: 0 }, 0, grid)).toThrow();
  });

  it('stays on the board, and catches any creature with a square in it', () => {
    const corner = cellsInTemplate({ shape: 'sphere', sizeFt: 5 }, { x: 0, y: 0 }, 0, grid, {
      board: { cols: 5, rows: 5 },
    });
    expect(keys(corner)).toEqual(['0,0']);
    const hit = creaturesInArea(new Set(['3,3']), [
      { id: 'big', position: { x: 2, y: 2 }, size: 'large' as const },
      { id: 'far', position: { x: 0, y: 0 }, size: 'medium' as const },
      { id: 'off', position: null, size: 'medium' as const },
    ]);
    expect(hit.map(c => c.id)).toEqual(['big']);
    expect(snapToIntersection({ x: 2.4, y: 3.6 })).toEqual({ x: 2, y: 4 });
  });
});

describe('casting', () => {
  const res = startTurnResources({ speed: 30 });

  it('reads the casting time and range', () => {
    expect(castingKind('Action or Ritual')).toBe('action');
    expect(castingKind('Bonus Action, which you take immediately after hitting a target')).toBe('bonus');
    expect(castingKind('Reaction, which you take when you fall')).toBe('reaction');
    expect(castingKind('1 minute')).toBe('long');
    expect(spellRange('120 feet')).toEqual({ kind: 'feet', feet: 120 });
    expect(spellRange('Self')).toEqual({ kind: 'self' });
    expect(spellRange('Touch')).toEqual({ kind: 'touch' });
    expect(spellRange('1 mile')).toEqual({ kind: 'other' });
    expect(rangeLimitFt({ kind: 'touch' })).toBe(5);
    expect(rangeLimitFt({ kind: 'other' })).toBe(Infinity);
  });

  it('takes the Magic action, a Bonus Action or the Reaction', () => {
    const a = castingCost(res, { castingTime: 'Action', usesSlot: true, slotSpentThisTurn: false });
    expect(a.ok && a.resources.actions).toBe(0);
    const b = castingCost(res, { castingTime: 'Bonus Action', usesSlot: false, slotSpentThisTurn: false });
    expect(b.ok && b.resources.bonusActions).toBe(0);
    const r = castingCost(res, { castingTime: 'Reaction, which you take…', usesSlot: false, slotSpentThisTurn: false });
    expect(r.ok && r.resources.reactions).toBe(0);
    expect(castingCost(a.resources, { castingTime: 'Action', usesSlot: false, slotSpentThisTurn: false }).error).toBe(
      'No action left this turn.',
    );
    expect(castingCost(res, { castingTime: '10 minutes', usesSlot: true, slotSpentThisTurn: false }).ok).toBe(false);
  });

  it('allows only one spell slot a turn: a cantrip still may follow', () => {
    const second = castingCost(res, { castingTime: 'Bonus Action', usesSlot: true, slotSpentThisTurn: true });
    expect(second.error).toBe('On a turn, you can expend only one spell slot to cast a spell.');
    expect(castingCost(res, { castingTime: 'Bonus Action', usesSlot: false, slotSpentThisTurn: true }).ok).toBe(true);
  });

  it('shows the components for the log', () => {
    expect(componentsText(EMBERBURST.components)).toBe('V, S, M (a pinch of soot)');
    expect(componentsText(MENDING_LIGHT.components)).toBe('V');
  });
});

describe('resolveSpell', () => {
  it('a save spell: one damage roll, half on a success, none on a miss of reach', () => {
    const out = resolveSpell({
      spell: EMBERBURST,
      saveDc: 14,
      abilityModifier: 3,
      targets: [
        { id: 'a', total: 9 },
        { id: 'b', total: 14 },
        { id: 'c', total: 20, autoFail: true },
        { id: 'd', total: null },
      ],
      rolled: { damage: 21 },
    });
    expect(out.map(o => [o.id, o.saved, o.damage])).toEqual([
      ['a', false, 21],
      ['b', true, 10],
      ['c', false, 21],
      ['d', null, 0],
    ]);
    expect(out[3].unreached).toBe(true);
  });

  it('upcasting adds the dice per slot level; cantrips grow with the character', () => {
    expect(spellDice(EMBERBURST, 3, 5).damage).toBe('6d6');
    expect(spellDice(EMBERBURST, 5, 9).damage).toBe('8d6');
    expect(spellDice(FROSTLANCE, null, 1).damage).toBe('1d8');
    expect(spellDice(FROSTLANCE, null, 11).damage).toBe('3d8');
    expect(spellDice(MENDING_LIGHT, 2, 3).healing).toBe('2d6');
  });

  it('healing adds the spellcasting modifier', () => {
    const out = resolveSpell({
      spell: MENDING_LIGHT,
      saveDc: 13,
      abilityModifier: 3,
      targets: [{ id: 'ally', total: null }],
      rolled: { healing: 4 },
    });
    expect(out[0]).toMatchObject({ saved: null, healing: 7, damage: 0, unreached: false });
  });

  it('a failed save gives the condition the text names, with its timer', () => {
    expect(spellCondition(STILLING_GAZE)).toEqual({
      condition: 'paralyzed',
      repeatSave: true,
      rounds: 10,
      untilCasterNextTurnEnd: false,
    });
    const out = resolveSpell({
      spell: STILLING_GAZE,
      saveDc: 13,
      abilityModifier: 3,
      targets: [
        { id: 'a', total: 5 },
        { id: 'b', total: 15 },
      ],
      rolled: {},
    });
    expect(out.map(o => o.condition)).toEqual(['paralyzed', null]);
    expect(out[0].damage).toBe(0);
    // worded the other way round: succeed "or have" the condition
    expect(
      spellCondition({
        ...STILLING_GAZE,
        text: 'Each creature in the area must succeed on a Wisdom saving throw or have the Incapacitated condition until the end of its next turn. If the target fails the second save, it has the Unconscious condition.',
      })?.condition,
    ).toBe('incapacitated');
    expect(durationRounds('Instantaneous')).toBeNull();
    expect(durationRounds('Concentration, up to 1 hour')).toBe(600);
  });

  it('an attack spell becomes an attack profile with one range', () => {
    const p = spellAttackProfile(FROSTLANCE, { attackBonus: 5, abilityModifier: 3, damageDice: '2d8' });
    expect(p).toMatchObject({
      name: 'Frostlance',
      kind: 'ranged',
      attackBonus: 5,
      damage: [{ dice: '2d8', type: 'cold', modifier: 0 }],
      range: { normal: 60, long: 60 },
    });
    expect(hasMechanics(FROSTLANCE)).toBe(true);
    expect(hasMechanics({ ...FROSTLANCE, mechanics: undefined })).toBe(false);
  });
});
