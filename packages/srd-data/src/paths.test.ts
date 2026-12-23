// P6-5: standard-mode unlock levels read from the SRD 5.2.1 class tables this package holds.
import { standardUnlockLevel } from '@dnd-manager/rules-engine';
import { describe, expect, it } from 'vitest';
import { SRD_CLASSES, SRD_SPELLS } from './index';

const spell = (name: string) => {
  const s = SRD_SPELLS.find(x => x.name === name);
  if (!s) throw new Error(`${name} is not in the SRD data`);
  return s;
};

describe('standard unlock levels from the SRD class tables (P6-5)', () => {
  it('a Cleric learns Regenerate (7th level) at character level 13', () => {
    expect(standardUnlockLevel(spell('Regenerate'), 'Cleric', SRD_CLASSES)).toBe(13);
  });

  it('a Paladin, a half caster, gets Revivify-level (3rd) spells at 9', () => {
    const revivify = spell('Revivify');
    expect(revivify.classes).toContain('Paladin');
    expect(standardUnlockLevel(revivify, 'Paladin', SRD_CLASSES)).toBe(9);
  });

  it('a Wizard cannot learn Regenerate: it is not on the Wizard list', () => {
    expect(standardUnlockLevel(spell('Regenerate'), 'Wizard', SRD_CLASSES)).toBeNull();
  });

  it('every SRD spell gets a level from 1 to 20 for each of its classes that has slots of its level', () => {
    for (const s of SRD_SPELLS) {
      for (const c of s.classes) {
        const at = standardUnlockLevel(s, c, SRD_CLASSES);
        if (at !== null) {
          expect(at).toBeGreaterThanOrEqual(1);
          expect(at).toBeLessThanOrEqual(20);
        }
      }
    }
  });
});
