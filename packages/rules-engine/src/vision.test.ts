import { describe, expect, it } from 'vitest';
import { attackPreview, type AttackInput } from './combat/attack';
import { speciesSenses } from './creation';
import {
  ambientAt,
  canSee,
  LIGHT_PRESETS,
  lightAsSeen,
  lightLevelAt,
  obscurementOf,
  partOfDay,
  type LightSource,
} from './vision';
import { parseSenses, sensesText } from './senses';

const torch: LightSource = { x: 0, y: 0, ...LIGHT_PRESETS.torch };

describe('light levels', () => {
  it('a torch gives Bright Light to 20 feet, Dim Light 20 feet past it, then the ambient light', () => {
    expect(lightLevelAt({ x: 0, y: 0 }, [torch], 'dark')).toBe('bright');
    expect(lightLevelAt({ x: 20, y: 0 }, [torch], 'dark')).toBe('bright');
    expect(lightLevelAt({ x: 21, y: 0 }, [torch], 'dark')).toBe('dim');
    expect(lightLevelAt({ x: 40, y: 0 }, [torch], 'dark')).toBe('dim');
    expect(lightLevelAt({ x: 41, y: 0 }, [torch], 'dark')).toBe('dark');
  });

  it('takes the brightest source and never darkens the ambient light', () => {
    const lamp: LightSource = { x: 50, y: 0, ...LIGHT_PRESETS.lamp };
    expect(lightLevelAt({ x: 36, y: 0 }, [torch, lamp], 'dark')).toBe('bright');
    expect(lightLevelAt({ x: 100, y: 0 }, [torch], 'dim')).toBe('dim');
    expect(lightLevelAt({ x: 100, y: 0 }, [torch], 'bright')).toBe('bright');
  });

  it('converts map units to feet', () => {
    // 70 pixels to a 5-foot square: the torch's 20 feet is 280 pixels
    const px: LightSource = { x: 0, y: 0, ...LIGHT_PRESETS.torch };
    expect(lightLevelAt({ x: 280, y: 0 }, [px], 'dark', 5 / 70)).toBe('bright');
    expect(lightLevelAt({ x: 420, y: 0 }, [px], 'dark', 5 / 70)).toBe('dim');
    expect(lightLevelAt({ x: 600, y: 0 }, [px], 'dark', 5 / 70)).toBe('dark');
  });

  it('auto ambient light follows the clock (app default hours)', () => {
    const at = (h: number) => ambientAt('auto', 86400 * 3 + h * 3600);
    expect([at(2), at(5.5), at(12), at(19.5), at(22)]).toEqual(['dark', 'dim', 'bright', 'dim', 'dark']);
    expect(partOfDay(6 * 3600)).toBe('dawn');
    expect(ambientAt('dim', 12 * 3600)).toBe('dim');
  });

  it('Dim Light is Lightly Obscured and Darkness Heavily Obscured; fog can only add', () => {
    expect(obscurementOf('dim')).toBe('light');
    expect(obscurementOf('dark')).toBe('heavy');
    expect(obscurementOf('bright', 'heavy')).toBe('heavy');
    expect(obscurementOf('dark', 'light')).toBe('heavy');
  });
});

describe('senses', () => {
  it('reads monster senses and species traits', () => {
    expect(parseSenses(['Blindsight 30 ft. (blind beyond this radius)', 'Darkvision 60 ft.'])).toEqual({
      blindsight: 30,
      darkvision: 60,
    });
    expect(parseSenses(['You have Darkvision with a range of 120 feet.'])).toEqual({ darkvision: 120 });
    expect(sensesText({ darkvision: 60, tremorsense: 10 })).toBe('Darkvision 60 ft., Tremorsense 10 ft.');
    expect(
      speciesSenses({ traits: [{ name: 'Darkvision', description: 'You have Darkvision with a range of 60 feet.' }] }),
    ).toEqual({ darkvision: 60 });
    expect(speciesSenses({ traits: [{ name: 'Resourceful', description: 'Gain Heroic Inspiration.' }] })).toEqual({});
  });

  it('Darkvision sees Dim Light as Bright and Darkness as Dim, within range only', () => {
    expect(lightAsSeen('dim', { darkvision: 60 }, 30)).toBe('bright');
    expect(lightAsSeen('dark', { darkvision: 60 }, 60)).toBe('dim');
    expect(lightAsSeen('dark', { darkvision: 60 }, 65)).toBe('dark');
  });
});

describe('canSee', () => {
  const cases: [string, Parameters<typeof canSee>[0], boolean, string | null][] = [
    ['eyes in bright light', { senses: {}, distanceFt: 30, light: 'bright' }, true, null],
    ['eyes in dim light (Lightly Obscured, still seen)', { senses: {}, distanceFt: 30, light: 'dim' }, true, null],
    ['eyes in darkness', { senses: {}, distanceFt: 30, light: 'dark' }, false, 'darkness'],
    ['darkvision in range', { senses: { darkvision: 60 }, distanceFt: 30, light: 'dark' }, true, null],
    ['darkvision out of range', { senses: { darkvision: 60 }, distanceFt: 90, light: 'dark' }, false, 'darkness'],
    ['blindsight in range', { senses: { blindsight: 10 }, distanceFt: 5, light: 'dark' }, true, null],
    ['truesight in darkness', { senses: { truesight: 120 }, distanceFt: 60, light: 'dark' }, true, null],
    ['tremorsense is not sight', { senses: { tremorsense: 60 }, distanceFt: 10, light: 'dark' }, false, 'darkness'],
    [
      'heavy fog defeats darkvision',
      { senses: { darkvision: 60 }, distanceFt: 10, light: 'bright', area: 'heavy' },
      false,
      'obscured',
    ],
    [
      'blindsight through heavy fog',
      { senses: { blindsight: 30 }, distanceFt: 10, light: 'bright', area: 'heavy' },
      true,
      null,
    ],
  ];
  it.each(cases)('%s', (_name, input, sees, blockedBy) => {
    const s = canSee(input);
    expect(s.sees).toBe(sees);
    expect(s.blockedBy).toBe(blockedBy);
  });
});

describe('attack preview reasons', () => {
  const base: AttackInput = {
    attacker: { id: 'a', proficiencyBonus: 2 },
    target: { id: 't', ac: 13, size: 'medium' },
    attack: {
      name: 'Shortsword',
      kind: 'melee',
      attackBonus: 5,
      abilityModifier: 3,
      damage: [{ dice: '1d6', type: 'piercing', modifier: 3 }],
    },
    distanceFt: 5,
  };
  const vision = (attackerSenses: { darkvision?: number }, light: 'dark' | 'bright') => ({
    attackerSees: canSee({ senses: attackerSenses, distanceFt: 5, light }),
    targetSees: canSee({ senses: { darkvision: 60 }, distanceFt: 5, light }),
  });

  it('no darkvision, target in darkness: Disadvantage with the reason', () => {
    const p = attackPreview({ ...base, vision: vision({}, 'dark') });
    expect(p.mode.mode).toBe('disadvantage');
    expect(p.mode.reasons.map(r => r.text)).toContain('You cannot see the target in darkness');
  });

  it('darkvision within range: no Disadvantage', () => {
    const p = attackPreview({ ...base, vision: vision({ darkvision: 60 }, 'dark') });
    expect(p.mode.mode).toBe('normal');
  });

  it('a target that cannot see the attacker gives Advantage', () => {
    const p = attackPreview({
      ...base,
      vision: {
        attackerSees: canSee({ senses: { darkvision: 60 }, distanceFt: 5, light: 'dark' }),
        targetSees: canSee({ senses: {}, distanceFt: 5, light: 'dark' }),
      },
    });
    expect(p.mode.mode).toBe('advantage');
    expect(p.mode.reasons.map(r => r.text)).toContain('The target cannot see you in darkness');
  });
});
