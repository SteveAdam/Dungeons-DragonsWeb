import { describe, expect, it, vi } from 'vitest';
import { loadEngine } from './engine';

const made: { selector: string; config: Record<string, unknown> }[] = [];
vi.mock('@3d-dice/dice-box-threejs', () => ({
  default: class {
    constructor(selector: string, config: Record<string, unknown>) {
      made.push({ selector, config });
    }
    initialize = vi.fn(async () => {});
    roll = vi.fn(async (notation: string) => ({ notation }));
    clearDice = vi.fn();
  },
}));

describe('loadEngine', () => {
  it('sets the dice box up quietly in the theme’s colours, with nothing fetched', async () => {
    document.documentElement.style.setProperty('--paper', 'paper-colour');
    document.documentElement.style.setProperty('--desk', 'desk-colour');
    document.documentElement.style.setProperty('--gold', 'gold-colour');
    const engine = await loadEngine('tray-id');
    expect(made[0].selector).toBe('#tray-id');
    expect(made[0].config).toMatchObject({
      sounds: false,
      theme_customColorset: {
        foreground: 'paper-colour',
        background: 'desk-colour',
        outline: 'gold-colour',
        texture: 'none',
      },
    });
    expect(await engine.roll('1d20@17')).toEqual({ notation: '1d20@17' });
  });
});
