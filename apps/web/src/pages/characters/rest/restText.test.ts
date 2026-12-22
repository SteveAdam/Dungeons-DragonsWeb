import { describe, expect, it } from 'vitest';
import type { RestLogEntry, RestRequest } from '../../../data/rest';
import { describeLogEntry, describeResult, describeStatus, formatSpan, isFor, latestRestFor } from './restText';

const request = (over: Partial<RestRequest> = {}): RestRequest => ({
  id: 'r1',
  campaignId: 'c1',
  groupId: 'g1',
  characterId: null,
  kind: 'short',
  requestedBy: 'u1',
  status: 'pending',
  note: '',
  moveClock: true,
  members: ['a', 'b'],
  hitDiceChoices: {},
  startedAtSeconds: null,
  dueAt: null,
  createdAt: '2026-12-22T10:00:00Z',
  resolvedAt: null,
  ...over,
});

const entry = (over: Partial<RestLogEntry> = {}): RestLogEntry => ({
  id: 'l1',
  requestId: 'r1',
  groupName: 'The Lanterns',
  kind: 'short',
  startedAtSeconds: 0,
  endedAtSeconds: 3600,
  clockMoved: true,
  clockAdvancedSeconds: 3600,
  interrupted: false,
  characterIds: ['a'],
  results: { a: { name: 'Ann', benefit: 'short', hp: 16, healed: 8, perDie: [{ die: 'd10', roll: 6, healed: 8 }] } },
  encounter: null,
  createdAt: '2026-12-22T11:00:00Z',
  ...over,
});

describe('formatSpan', () => {
  it('says hours and minutes', () => {
    expect(formatSpan(3600)).toBe('1 hour');
    expect(formatSpan(8 * 3600)).toBe('8 hours');
    expect(formatSpan(5400)).toBe('1 hour 30 minutes');
    expect(formatSpan(900)).toBe('15 minutes');
  });
});

describe('describeStatus', () => {
  it('says where a request stands', () => {
    expect(describeStatus(request())).toBe('Waiting for the DM to approve the short rest.');
    expect(describeStatus(request({ status: 'awaiting_choices' }))).toBe(
      'Short rest under way: choose how many Hit Point Dice to spend.',
    );
    expect(describeStatus(request({ kind: 'long', status: 'approved', moveClock: false }))).toBe(
      'Long rest under way (the clock stays where it is).',
    );
    expect(describeStatus(request({ status: 'declined', note: 'Wolves are near' }))).toBe(
      'The DM declined the short rest: Wolves are near',
    );
  });
});

describe('describeResult', () => {
  it('a short rest: the dice and what they healed', () => {
    expect(
      describeResult({
        name: 'Ann',
        benefit: 'short',
        hp: 16,
        healed: 8,
        perDie: [{ die: 'd10', roll: 6, healed: 8 }],
        resourcesRestored: ['Action Surge', 'Second Wind'],
      }),
    ).toEqual([
      'Spent 1 Hit Point Die (rolled 6 on the d10): 8 hit points back, now 16.',
      'Back: Action Surge, Second Wind.',
    ]);
  });

  it('a long rest: everything it gave back', () => {
    expect(
      describeResult({
        name: 'Ann',
        benefit: 'long',
        hp: 30,
        healed: 22,
        hitDiceRestored: 2,
        exhaustionBefore: 2,
        exhaustion: 1,
        tempLost: 5,
        concentrationEnded: 'Bless',
        slotsRestored: 3,
        effectsEnded: 1,
      }),
    ).toEqual([
      'Hit points back to full (30): 22 hit points regained.',
      '2 Hit Point Dice back.',
      'Exhaustion down from 2 to 1.',
      '5 Temporary Hit Points gone.',
      'Concentration on Bless ended.',
      '3 spell slots back.',
      '1 effect ended.',
    ]);
  });

  it('no benefit: the reason', () => {
    expect(describeResult({ name: 'Cai', benefit: 'none', reason: 'At 0 Hit Points.' })).toEqual(['At 0 Hit Points.']);
  });
});

describe('describeLogEntry', () => {
  it('a rest that moved the clock', () => {
    expect(describeLogEntry(entry())).toBe('Short rest, The Lanterns (1 hour); the clock moved 1 hour.');
  });

  it('an interrupted rest, its encounter, and a clock that stayed', () => {
    expect(
      describeLogEntry(
        entry({
          kind: 'long',
          groupName: null,
          endedAtSeconds: 7200,
          interrupted: true,
          clockMoved: false,
          clockAdvancedSeconds: 0,
          encounter: { results: [{ name: 'Wolf', count: 2 }] },
        }),
      ),
    ).toBe('Long rest, Ann (interrupted after 2 hours); the clock stayed; encounter: Wolf ×2.');
  });
});

describe('latestRestFor and isFor', () => {
  it('finds the newest rest a character took part in', () => {
    const log = [entry({ id: 'new', characterIds: ['b'], results: {} }), entry({ id: 'old' })];
    expect(latestRestFor(log, 'a')?.id).toBe('old');
    expect(latestRestFor(log, 'z')).toBeNull();
  });

  it('knows whose request it is', () => {
    expect(isFor(request(), 'b')).toBe(true);
    expect(isFor(request({ groupId: null, characterId: 'z', members: [] }), 'z')).toBe(true);
    expect(isFor(request(), 'z')).toBe(false);
  });
});
