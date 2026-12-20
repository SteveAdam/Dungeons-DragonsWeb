// P4-12: the people at the table, by party group.
import type { PresenceEntry } from './realtime';

export interface PresenceGroup {
  key: string;
  name: string;
  people: PresenceEntry[];
}

interface Roles {
  userId: string;
  role: 'dm' | 'player' | 'spectator';
}

/**
 * The DMs first, then each party group in its own order, then whoever is in no group, then spectators. Empty parts are
 * left out. Roles come from the member list: what presence says about a person is only their own word. A group the
 * viewer may not see is not named.
 */
export function groupPresence(
  people: readonly PresenceEntry[],
  groups: readonly { id: string; name: string }[],
  members: readonly Roles[],
): PresenceGroup[] {
  const roleOf = new Map(members.map(m => [m.userId, m.role]));
  const known = new Set(groups.map(g => g.id));
  const inRole = (p: PresenceEntry) => roleOf.get(p.userId) ?? 'player';
  const players = people.filter(p => inRole(p) === 'player');
  return [
    { key: 'dm', name: 'Dungeon Master', people: people.filter(p => inRole(p) === 'dm') },
    ...groups.map(g => ({ key: g.id, name: g.name, people: players.filter(p => p.groupId === g.id) })),
    { key: 'other', name: 'Another group', people: players.filter(p => p.groupId && !known.has(p.groupId)) },
    { key: 'none', name: 'Not in a group', people: players.filter(p => !p.groupId) },
    { key: 'spectator', name: 'Watching', people: people.filter(p => inRole(p) === 'spectator') },
  ].filter(g => g.people.length > 0);
}
