import { useId, type ReactNode } from 'react';
import type { PresenceGroup } from '../lib/presenceGroups';
import type { PresenceEntry, PresenceStatus } from '../lib/realtime';
import shell from '../App.module.css';
import styles from './LiveHeader.module.css';

const STATUS_TEXT: Record<PresenceStatus, string> = { active: 'Active', away: 'Away', 'in-scene': 'In scene' };
const LEGEND: [PresenceStatus, string][] = [
  ['active', 'at the table now'],
  ['in-scene', 'their group has the spotlight, or is on another map than the DM'],
  ['away', 'nothing pressed for three minutes'],
];
/** The header shows this many avatars; the rest are a number, and everyone is in the list. */
const MOST_AVATARS = 6;

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(word => word[0]?.toUpperCase() ?? '')
    .join('');

/** A round avatar. The dot's shape, as well as its colour, says the status. */
function Avatar({ person, label }: { person: PresenceEntry; label?: string }) {
  return (
    <span className={styles.avatar} {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      {initials(person.name)}
      <span className={styles.dot} data-status={person.status} />
    </span>
  );
}

function Group({ group }: { group: PresenceGroup }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h3 id={id} className={styles.groupName}>
        {group.name}
      </h3>
      <ul className={styles.people} aria-labelledby={id}>
        {group.people.map(person => (
          <li key={person.userId} className={styles.person}>
            <Avatar person={person} />
            <span className={styles.name}>{person.name}</span>
            <span className={styles.status}>{STATUS_TEXT[person.status]}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Everyone at the table, by party group, with their status in words and what the statuses mean. */
export function PresenceList({ groups }: { groups: readonly PresenceGroup[] }) {
  return (
    <div role="group" aria-label="At the table" className={styles.presence}>
      {groups.map(group => (
        <Group key={group.key} group={group} />
      ))}
      <dl className={styles.legend} aria-label="What the marks mean">
        {LEGEND.map(([status, meaning]) => (
          <div key={status}>
            <dt>
              <span className={styles.legendDot} data-status={status} aria-hidden="true" />
              {STATUS_TEXT[status]}
            </dt>
            <dd>{meaning}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** The header's row of avatars; opening it shows the list. `children` go under the list (the DM's connection meter). */
export function HeaderPresence({
  people,
  groups,
  children,
}: {
  people: PresenceEntry[];
  groups: readonly PresenceGroup[];
  children?: ReactNode;
}) {
  if (people.length === 0) return null;
  const shown = people.length > MOST_AVATARS ? people.slice(0, MOST_AVATARS - 1) : people;
  return (
    <details data-menu className={shell.display}>
      <summary className={styles.avatars} aria-label={`${people.length} at the table`}>
        {shown.map(person => (
          <Avatar key={person.userId} person={person} label={`${person.name}, ${STATUS_TEXT[person.status]}`} />
        ))}
        {shown.length < people.length && (
          <span className={styles.avatar} aria-hidden="true">{`+${people.length - shown.length}`}</span>
        )}
      </summary>
      <div className={`${shell.displayMenu} ${styles.presenceMenu}`}>
        <PresenceList groups={groups} />
        {children}
      </div>
    </details>
  );
}
