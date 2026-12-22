import { describe, expect, it } from 'vitest';
import { DEATH_SAVE_ODDS, historyText, pct, pipsText, splitText } from './endText';

describe('endText', () => {
  it('reads death save odds and pips', () => {
    expect(pct(DEATH_SAVE_ODDS.success)).toBe('55%');
    expect(pipsText({ status: 'dying', successes: 2, failures: 1 })).toBe('Successes ●●○, failures ●○○');
  });

  it('says how the XP is shared, with the remainder', () => {
    expect(splitText({ totalXp: 50, each: 16, members: 3, remainder: 2 })).toBe(
      '50 XP: 16 each for 3 members (2 left over, not awarded).',
    );
    expect(splitText({ totalXp: 1800, each: 900, members: 2, remainder: 0 })).toBe('1,800 XP: 900 each for 2 members.');
    expect(splitText({ totalXp: 0, each: 0, members: 2, remainder: 0 })).toBe('No XP: no monster was defeated.');
    expect(splitText({ totalXp: 25, each: 0, members: 0, remainder: 25 })).toBe(
      '25 XP, but the Party has no members to share it.',
    );
  });

  it('describes a past combat', () => {
    expect(
      historyText({
        id: 'k1',
        name: 'Barrow',
        status: 'ended',
        round: 3,
        startedAt: '2026-12-20T10:00:00Z',
        endedAt: '2026-12-21T12:00:00Z',
        createdAt: '2026-12-20T09:00:00Z',
      }),
    ).toBe('over, 3 rounds, 21 Dec 2026');
    expect(
      historyText({
        id: 'k2',
        name: 'Ford',
        status: 'setup',
        round: 0,
        startedAt: null,
        endedAt: null,
        createdAt: '2026-12-22T09:00:00Z',
      }),
    ).toBe('being set up, 22 Dec 2026');
  });
});
