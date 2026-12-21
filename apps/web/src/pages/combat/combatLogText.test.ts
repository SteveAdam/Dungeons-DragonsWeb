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
