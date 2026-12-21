import type { CombatSpell } from '@dnd-manager/rules-engine';
import { describe, expect, it } from 'vitest';
import { toSpellOption } from './useCombatSpells';

// Made-up spells for the tests.
const spell = (over: Partial<CombatSpell>): CombatSpell => ({
  id: 'x',
  name: 'Emberburst',
  level: 3,
  castingTime: 'Action',
  range: '120 feet',
  components: { v: true, s: true, m: false },
  duration: 'Instantaneous',
  concentration: false,
  text: 'Each creature in a 10-foot-radius Sphere centered on that point makes a Dexterity saving throw.',
  mechanics: { save: { ability: 'dex', onSuccess: 'half' }, damage: { dice: '6d6', type: 'fire' } },
  ...over,
});

describe('toSpellOption', () => {
  it('reads what the screen needs: casting time, range, area, attack or healing', () => {
    expect(toSpellOption(spell({}))).toEqual({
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
    });
    const bolt = toSpellOption(
      spell({ name: 'Frostlance', level: 0, text: 'Make a ranged spell attack.', mechanics: { attack: true } }),
    );
    expect(bolt).toMatchObject({ attack: true, template: null, manual: false });
  });

  it('a spell with no mechanics is manual and has no area to place', () => {
    const ward = toSpellOption(
      spell({ name: 'Ward', castingTime: 'Bonus Action', mechanics: undefined, text: 'A 20-foot Cube of light.' }),
    );
    expect(ward).toMatchObject({ manual: true, template: null, castingKind: 'bonus' });
  });
});
