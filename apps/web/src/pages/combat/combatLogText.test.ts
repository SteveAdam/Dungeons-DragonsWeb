import { describe, expect, it } from 'vitest';
import type { LogEntry, ViewCombatant } from '../../data/combat';
import { logText, rollText } from './combatLogText';

const entry = (kind: string, payload: Record<string, unknown>, roll: LogEntry['roll'] = null): LogEntry => ({
  seq: 1,
  kind,
  payload,
  createdAt: '',
  roll,
});

describe('logText', () => {
  it('says what happened, with a monster’s health as a band and a character’s as hit points', () => {
    expect(logText(entry('turn', { round: 2, name: 'Aldric' }))).toBe('Round 2: Aldric’s turn.');
    expect(logText(entry('moved', { name: 'Aldric', feet: 10 }))).toBe('Aldric moved 10 ft.');
    expect(logText(entry('action', { name: 'Aldric', choice: 'dodge' }))).toBe('Aldric took the Dodge action.');
    const hit = { attacker: 'Aldric', target: 'Wolf 1', weapon: 'Longsword', hit: true, damage: 7 };
    expect(logText(entry('attack', { ...hit, healthBand: 'bloodied' }))).toBe(
      'Aldric attacked Wolf 1 with Longsword: a hit for 7 damage (Wolf 1 is bloodied).',
    );
    expect(logText(entry('attack', { ...hit, target: 'Brin', hp: 3 }))).toBe(
      'Aldric attacked Brin with Longsword: a hit for 7 damage (3 hit points left).',
    );
    expect(logText(entry('attack', { ...hit, critical: true, down: true }))).toBe(
      'Aldric attacked Wolf 1 with Longsword: a critical hit for 7 damage. Wolf 1 is down.',
    );
    expect(logText(entry('attack', { ...hit, hit: false }))).toBe('Aldric attacked Wolf 1 with Longsword: a miss.');
    expect(logText(entry('marks_ended', {}))).toBe('Marks ended.');
  });
});

describe('rollText', () => {
  const mine = { id: 'me', ac: 15 } as ViewCombatant;
  it('shows the d20s, the bonus and the total, and the armour class only when the viewer knows it', () => {
    const roll = { dice: [17, 4], kept: 17, bonus: 5, total: 22, mode: 'advantage' as const };
    expect(rollText(entry('attack', { targetId: 'wolf' }, roll), [mine])).toBe('d20 17, 4 (advantage) + 5 = 22');
    expect(rollText(entry('attack', { targetId: 'me' }, roll), [mine])).toBe(
      'd20 17, 4 (advantage) + 5 = 22 against AC 15',
    );
    expect(rollText(entry('initiative', {}, { ...roll, dice: [3], mode: 'normal', bonus: -1, total: 2 }), [])).toBe(
      'd20 3 − 1 = 2',
    );
    expect(rollText(entry('turn', {}), [])).toBeNull();
  });
});

describe('logText: the DM’s controls (P5-7)', () => {
  const e = (kind: string, payload: Record<string, unknown>) => ({ seq: 1, kind, payload, createdAt: '', roll: null });
  it('says what the DM did, with bands for monsters', () => {
    expect(logText(e('undo', { action: 'attack' }))).toBe('The DM undid the last action (attack).');
    expect(logText(e('apply_damage', { name: 'Wolf', healthBand: 'bloodied' }))).toBe('Wolf took damage (bloodied).');
    expect(logText(e('heal', { name: 'Aldric', hp: 9 }))).toBe('Aldric was healed (9 hit points).');
    expect(logText(e('apply_condition', { name: 'Aldric', condition: 'prone' }))).toBe('Aldric is prone.');
    expect(logText(e('condition_ended', { name: 'Aldric', condition: 'prone' }))).toBe('Aldric is no longer prone.');
    expect(logText(e('condition_save', { name: 'Aldric', condition: 'frightened', saved: true }))).toBe(
      'Aldric shook off frightened.',
    );
    expect(
      logText(
        e('save_result', { name: 'Aldric', action: 'Bog Breath', saved: false, damage: 7, conditions: ['poisoned'] }),
      ),
    ).toBe('Aldric failed against Bog Breath, taking 7 damage and is poisoned.');
    expect(logText(e('manual_action', { name: 'Mirehound', kind: 'bonus', action: 'Slink' }))).toBe(
      'Mirehound used a Bonus Action: Slink.',
    );
  });
});

describe('logText: the DM’s details (P5-7)', () => {
  const e = (kind: string, payload: Record<string, unknown>) => ({ seq: 1, kind, payload, createdAt: '', roll: null });
  it('reads the DM-only detail entries', () => {
    expect(logText(e('apply_damage_detail', { amount: 3, dealt: 3, hpAfter: 10 }))).toBe(
      '3 applied: 10 hit points left.',
    );
    expect(logText(e('set_hp_detail', { from: 13, to: 4 }))).toBe('Hit points 13 → 4.');
    expect(logText(e('save_action_detail', { dc: 12, ability: 'con' }))).toBe('DC 12 CON save.');
  });
});

describe('logText: spells (P5-9)', () => {
  it('says who cast what and what it did to each target', () => {
    expect(logText(entry('spell_cast', { caster: 'Ilse', spell: 'Emberburst', slotLevel: 3 }))).toBe(
      'Ilse cast Emberburst with a level 3 slot.',
    );
    expect(logText(entry('spell_cast', { caster: 'Ilse', spell: 'Whispered Ward', slotLevel: 1, manual: true }))).toBe(
      'Ilse cast Whispered Ward with a level 1 slot: the DM resolves it.',
    );
    expect(
      logText(entry('spell_result', { name: 'Wolf 1', spell: 'Emberburst', saved: false, damage: 21, down: true })),
    ).toBe('Wolf 1 failed the save, took 21 damage. Wolf 1 is down.');
    expect(logText(entry('spell_result', { name: 'Brin', spell: 'Emberburst', saved: true, damage: 10 }))).toBe(
      'Brin saved, took 10 damage.',
    );
    expect(logText(entry('spell_result', { name: 'Wolf 1', spell: 'Frostlance', hit: true, damage: 6 }))).toBe(
      'Frostlance hit Wolf 1 for 6 damage.',
    );
    expect(logText(entry('spell_result', { name: 'Wolf 1', spell: 'Frostlance', hit: false, damage: 0 }))).toBe(
      'Frostlance missed Wolf 1.',
    );
    expect(
      logText(
        entry('spell_result', {
          name: 'Wolf 2',
          spell: 'Stilling Gaze',
          saved: false,
          damage: 0,
          condition: 'paralyzed',
        }),
      ),
    ).toBe('Wolf 2 failed the save, is paralyzed.');
    expect(logText(entry('spell_result', { name: 'Brin', spell: 'Mending Light', damage: 0, healing: 5 }))).toBe(
      'Brin regained 5 hit points.',
    );
    expect(logText(entry('spell_result', { name: 'Wolf 1', spell: 'Emberburst', unreached: true, damage: 0 }))).toBe(
      'Emberburst could not reach Wolf 1 (total cover).',
    );
  });

  it('says when Concentration and its spell end', () => {
    expect(logText(entry('concentration', { name: 'Ilse', kept: false, dc: 11 }))).toBe(
      'Ilse lost Concentration (DC 11).',
    );
    expect(logText(entry('spell_ended', { caster: 'Ilse', spell: 'Stilling Gaze', freed: ['Wolf 2'] }))).toBe(
      'Ilse’s Stilling Gaze ended: Wolf 2 is free of it.',
    );
    expect(logText(entry('spell_ended', { caster: 'Ilse', spell: 'Stilling Gaze', freed: [] }))).toBe(
      'Ilse’s Stilling Gaze ended.',
    );
    expect(logText(entry('spell_detail', { spell: 'Emberburst', dc: 13, rolled: { damage: 21 } }))).toBe(
      'Emberburst: DC 13, 21 damage rolled.',
    );
  });
});

describe('logText: the downed flow and the end (P5-10)', () => {
  it('tells others only that a save was made, or how it ended', () => {
    expect(logText(entry('death_save', { name: 'Brin', outcome: 'made' }))).toBe('Brin made a death saving throw.');
    expect(logText(entry('death_save', { name: 'Brin', outcome: 'stable' }))).toBe(
      'Brin is stable after three successful death saves.',
    );
    expect(logText(entry('death_save', { name: 'Brin', outcome: 'dead' }))).toBe('Brin died.');
    expect(logText(entry('death_save', { name: 'Brin', outcome: 'regains_1_hp' }))).toBe(
      'Brin rolled a 20 and is back up with 1 hit point.',
    );
  });

  it('says who stabilised whom, and the XP at the end', () => {
    expect(logText(entry('stabilised', { name: 'Brin', by: 'Aldric', ok: true }))).toBe(
      'Aldric gave first aid: Brin is stable.',
    );
    expect(logText(entry('stabilised', { name: 'Brin', by: 'Aldric', ok: false }))).toBe(
      'Aldric tried first aid on Brin, without success.',
    );
    expect(logText(entry('stabilised', { name: 'Brin', by: null, ok: true }))).toBe('Brin was made stable.');
    expect(logText(entry('combat_ended', { xp: 1800, each: 900 }))).toBe(
      'The combat ended. The Party earned 1,800 XP (900 each).',
    );
    expect(logText(entry('combat_ended', { xp: 0 }))).toBe('The combat ended.');
    expect(logText(entry('death_save_detail', { name: 'Brin', total: 7, state: { successes: 1, failures: 2 } }))).toBe(
      'Brin’s death save: 7 (1 successes, 2 failures).',
    );
  });
});

describe('logText: grapple and shove (P5-12)', () => {
  it('says how it went', () => {
    const e = (outcome: string) => entry('unarmed', { attacker: 'Brin', target: 'Wolf', outcome });
    expect(logText(e('grappled'))).toBe('Brin grappled Wolf.');
    expect(logText(e('escaped'))).toBe('Wolf slipped Brin’s grapple.');
    expect(logText(e('prone'))).toBe('Brin shoved Wolf Prone.');
    expect(logText(e('pushed'))).toBe('Brin shoved Wolf 5 feet away.');
    expect(logText(e('resisted'))).toBe('Wolf resisted Brin’s shove.');
    expect(logText(entry('unarmed_detail', { dc: 14, ability: 'str', total: 9 }))).toBe('DC 14 STR save: 9.');
  });
});
