import { describe, expect, it, vi } from 'vitest';
import { emitCombatCue, onCombatCue, type CombatCue } from './combatCues';

const cue: CombatCue = { type: 'your_turn', combatId: 'k1', combatantId: 'a', name: 'Aldric' };

describe('combat cues', () => {
  it('reaches every listener until it stops listening', () => {
    const a = vi.fn();
    const b = vi.fn();
    const stopA = onCombatCue(a);
    const stopB = onCombatCue(b);
    emitCombatCue(cue);
    stopA();
    emitCombatCue(cue);
    stopB();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(2);
    expect(b).toHaveBeenCalledWith(cue);
  });

  it('a listener that throws does not stop the others', () => {
    const after = vi.fn();
    const stops = [
      onCombatCue(() => {
        throw new Error('no audio');
      }),
      onCombatCue(after),
    ];
    expect(() => emitCombatCue(cue)).not.toThrow();
    expect(after).toHaveBeenCalledOnce();
    stops.forEach(s => s());
  });
});
