import { describe, expect, it } from 'vitest';
import { groupPresence } from './presenceGroups';
import { isInScene, type PresenceEntry } from './realtime';

const person = (userId: string, groupId: string | null = null): PresenceEntry => ({
  userId,
  name: userId,
  characterId: null,
  groupId,
  status: 'active',
  since: '2026-01-01T00:00:00.000Z',
});
const groups = [
  { id: 'g2', name: 'Vanguard' },
  { id: 'g1', name: 'Rearguard' },
];
const members = [
  { userId: 'dee', role: 'dm' as const },
  { userId: 'ann', role: 'player' as const },
  { userId: 'bo', role: 'player' as const },
  { userId: 'sam', role: 'spectator' as const },
];
const shape = (list: ReturnType<typeof groupPresence>) =>
  list.map(g => `${g.name}: ${g.people.map(p => p.userId).join(' ')}`);

describe('groupPresence', () => {
  it('puts the DMs first, then the groups in their own order, then the rest', () => {
    const people = [person('sam'), person('bo', 'g1'), person('cy'), person('ann', 'g2'), person('dee')];
    expect(shape(groupPresence(people, groups, members))).toEqual([
      'Dungeon Master: dee',
      'Vanguard: ann',
      'Rearguard: bo',
      'Not in a group: cy',
      'Watching: sam',
    ]);
  });

  it('leaves out empty groups', () => {
    expect(shape(groupPresence([person('ann', 'g1')], groups, members))).toEqual(['Rearguard: ann']);
  });

  it('does not name a group the viewer cannot see, and loses nobody', () => {
    expect(shape(groupPresence([person('ann', 'hidden')], groups, members))).toEqual(['Another group: ann']);
  });

  it('a DM or a spectator is listed by role, whatever group they claim', () => {
    expect(shape(groupPresence([person('dee', 'g1'), person('sam', 'g1')], groups, members))).toEqual([
      'Dungeon Master: dee',
      'Watching: sam',
    ]);
  });
});

describe('isInScene', () => {
  it.each([
    ['the spotlight is enough', { spotlit: true, groupMapId: null, dmMapIds: [] }, true],
    ['another map than the DM', { spotlit: false, groupMapId: 'a', dmMapIds: ['b'] }, true],
    ['the same map', { spotlit: false, groupMapId: 'a', dmMapIds: ['a'] }, false],
    ['with one of two DMs', { spotlit: false, groupMapId: 'a', dmMapIds: ['b', 'a'] }, false],
    ['no DM has a map open', { spotlit: false, groupMapId: 'a', dmMapIds: [] }, false],
    ['the group is on no map', { spotlit: false, groupMapId: null, dmMapIds: ['b'] }, false],
  ])('%s', (_name, where, expected) => {
    expect(isInScene(where)).toBe(expected);
  });
});
