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
