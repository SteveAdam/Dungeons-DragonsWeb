// P4-7: the timeline, in in-game order: world events from the calendar and the session logs dated by day. Shown only
// when the campaign has a calendar.
import type { CalendarDefinition } from '@dnd-manager/rules-engine';
import type { WorldEvent } from '../../../data/calendar';
import type { Page } from '../../../data/pages';
import { dayLabel } from '../../../lib/gameClock';
import { pageLabel, timelineEntries } from './pageLogic';
import styles from './notes.module.css';

export function Timeline({
  calendar,
  events,
  sessions,
  dmMode,
  onOpen,
}: {
  calendar: CalendarDefinition;
  events: readonly WorldEvent[];
  sessions: readonly Page[];
  dmMode: boolean;
  onOpen: (pageId: string) => void;
}) {
  const entries = timelineEntries(events, sessions);
  if (entries.length === 0) {
    return <p className={styles.hint}>Nothing on the timeline yet: date a session log or add a world event.</p>;
  }
  return (
    <ol className={styles.timeline} aria-label="Timeline">
      {entries.map(e => (
        <li key={e.key} className={styles.timelineRow}>
          <span className={styles.timelineDay}>{dayLabel(calendar, e.day)}</span>
          {e.kind === 'event' ? (
            <span>
              <strong>{e.event.title}</strong>
              {dmMode && !e.event.visibleToPlayers && <em className={styles.dmOnly}> · DM only</em>}
              {e.event.description && <span> · {e.event.description}</span>}
            </span>
          ) : (
            <span>
              <button type="button" className={styles.linkButton} onClick={() => onOpen(e.page.id)}>
                {pageLabel(e.page)}
              </button>
              {dmMode && !e.page.visibleToPlayers && <em className={styles.dmOnly}> · DM only</em>}
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}
