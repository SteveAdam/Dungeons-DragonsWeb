import { describe, expect, it } from 'vitest';
import { parseReceived, realtimeEventSchema, type RealtimeEvent } from './events';

const ID = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';

const VALID: RealtimeEvent[] = [
  { type: 'reveal', payload: { kind: 'pin', id: ID, mapId: ID2 } },
  { type: 'ping', payload: { mapId: ID, x: 1, y: 2.5, colour: 'gold', name: 'Aldric' } },
  {
    type: 'dialogue',
    payload: {
      npcId: ID,
      lineKey: ID2,
      logId: null,
      speaker: 'Mira',
      disposition: 'friendly',
      text: 'Well met',
      options: [
        { label: 'Ask about the wolves', kind: 'say' },
        { label: 'Haggle', kind: 'check', requestId: ID, check: { skill: 'persuasion', showOdds: false } },
      ],
    },
  },
  { type: 'check_offer', payload: { requestId: ID } },
  { type: 'dialogue_choice', payload: { npcId: ID, lineKey: ID2, optionIndex: 0, label: 'Ask about the wolves' } },
  { type: 'handout', payload: { handoutId: ID } },
  { type: 'message', payload: { messageId: ID, playerId: ID2, kind: 'whisper' } },
  { type: 'pause', payload: { state: 'requested', name: null } },
  { type: 'spotlight', payload: { groupId: ID, summary: 'In the vault' } },
  { type: 'turn', payload: { name: 'Sera', round: 2 } },
  { type: 'toast', payload: { message: 'Hello' } },
  { type: 'access', payload: { change: 'removed' } },
  {
    type: 'fog_stroke',
    payload: {
      mapId: ID,
      groupId: null,
      kind: 'partial',
      strokeKey: ID2,
      mode: 'reveal',
      radius: 20,
      points: [[1, 2]],
    },
  },
  { type: 'group_moved', payload: { groupId: ID, mapId: ID2, regionId: null, x: 5, y: null } },
  { type: 'combat_updated', payload: { combatId: ID, version: 7 } },
  { type: 'features_updated', payload: { mapId: ID } },
  // P6-11: never a trap's name or effect
  { type: 'traps_updated', payload: { trapId: ID, promptId: ID } },
  // the table music: what plays and where it was (made-up video id); null when it stops
  {
    type: 'music',
    payload: {
      state: {
        videoId: 'abcDEF12_-3',
        playlistId: null,
        index: 0,
        label: 'Tavern',
        playing: true,
        position: 4,
        updatedAt: '2026-12-29T12:00:00.000Z',
      },
    },
  },
];

const INVALID: [string, unknown][] = [
  ['an unknown type', { type: 'nonsense', payload: {} }],
  ['feature data riding along', { type: 'features_updated', payload: { mapId: ID, points: [] } }],
  [
    'a music link that is not a YouTube id',
    {
      type: 'music',
      payload: {
        state: {
          videoId: 'javascript:x',
          playlistId: null,
          index: 0,
          label: null,
          playing: true,
          position: 0,
          updatedAt: '2026-12-29T12:00:00.000Z',
        },
      },
    },
  ],
  ['a trap secret riding along', { type: 'traps_updated', payload: { trapId: ID, effect: 'darts' } }],
  ['combat data riding along', { type: 'combat_updated', payload: { combatId: ID, version: 2, hp: 12 } }],
  ['no payload', { type: 'toast' }],
  ['a missing field', { type: 'ping', payload: { mapId: ID, x: 1, y: 2, colour: 'gold' } }],
  ['a wrong field type', { type: 'turn', payload: { name: 'Sera', round: 'two' } }],
  ['a malformed id', { type: 'handout', payload: { handoutId: 'not-an-id' } }],
  ['a value outside the list', { type: 'pause', payload: { state: 'maybe', name: null } }],
  ['an infinite coordinate', { type: 'ping', payload: { mapId: ID, x: Infinity, y: 2, colour: 'g', name: 'A' } }],
  [
    'an empty stroke',
    {
      type: 'fog_stroke',
      payload: { mapId: ID, groupId: null, kind: 'final', strokeKey: ID, mode: 'cover', radius: 1, points: [] },
    },
  ],
];

describe('the event schemas', () => {
  it.each(VALID.map(e => [e.type, e] as const))('accepts a valid %s', (_type, event) => {
    expect(realtimeEventSchema.safeParse(event).success).toBe(true);
  });

  it('has a valid example of every event', () => {
    expect(new Set(VALID.map(e => e.type)).size).toBe(realtimeEventSchema.options.length);
  });

  it.each(INVALID)('refuses %s', (_label, event) => {
    expect(realtimeEventSchema.safeParse(event).success).toBe(false);
  });

  it.each(VALID.map(e => [e.type, e] as const))('refuses extra fields on %s', (_type, event) => {
    expect(realtimeEventSchema.safeParse({ ...event, payload: { ...event.payload, extra: 1 } }).success).toBe(false);
    expect(realtimeEventSchema.safeParse({ ...event, extra: 1 }).success).toBe(false);
  });
});

describe('parseReceived', () => {
  const body = { id: ID2, sender: ID, senderRole: 'dm', sentAt: '2026-01-01T00:00:00.000Z', data: { message: 'Hi' } };

  it('returns the event, with the sender from the envelope', () => {
    expect(parseReceived('toast', body)).toEqual({
      event: { type: 'toast', payload: { message: 'Hi' } },
      meta: { sender: ID, senderRole: 'dm', sentAt: '2026-01-01T00:00:00.000Z' },
    });
  });

  it('ignores something with no envelope, as a direct broadcast would be', () => {
    expect(parseReceived('toast', { message: 'Hi' })).toBeNull();
  });

  it('ignores a bad payload inside a good envelope', () => {
    expect(parseReceived('toast', { ...body, data: { message: 5 } })).toBeNull();
  });

  it('ignores an unknown event', () => {
    expect(parseReceived('mystery', body)).toBeNull();
  });

  it('ignores extra envelope fields', () => {
    expect(parseReceived('toast', { ...body, extra: 1 })).toBeNull();
  });
});
