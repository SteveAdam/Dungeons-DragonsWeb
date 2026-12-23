// P6-7, DM only, in the Party tab: "Step completed automatically", with the play event that did it (an item given,
// a region entered, a line said, a level applied, a spell learned, a downtime activity finished, a check passed).
// The path log keeps these; an automatic step can be undone from the character's Paths tab.
import { useId } from 'react';
import { Link } from 'react-router-dom';
import { friendlyMessage } from '../../../../data/errors';
import { usePathFeed } from '../../../../hooks/usePaths';
import restStyles from '../../rest/rest.module.css';
import styles from '../paths.module.css';

const when = (at: string) =>
  new Date(at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function PathFeed({ campaignId }: { campaignId: string }) {
  const id = useId();
  const feed = usePathFeed(campaignId);
  const entries = feed.data ?? [];
  return (
    <section className={restStyles.box} aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className={restStyles.label}>
        Steps completed automatically
      </h3>
      {feed.isError ? (
        <p role="alert" className={restStyles.error}>
          {friendlyMessage(feed.error)}
        </p>
      ) : feed.isPending ? (
        <p role="status" className={restStyles.status}>
          Reading the path log…
        </p>
      ) : entries.length === 0 ? (
        <p className={restStyles.muted}>Nothing yet. Steps that play completes on its own show here.</p>
      ) : (
        <ul className={styles.lines}>
          {entries.map(e => (
            <li key={e.id} className={styles.line}>
              <span className={styles.lineMain}>
                <span className={styles.lineTitle}>
                  Step completed automatically: {e.characterName || 'A character'}, {e.pathName}:{' '}
                  {e.stepTitle || 'a step'}
                </span>
                <span className={styles.lineState}>{e.eventText}</span>
              </span>
              <span className={styles.lineState}>
                <time dateTime={e.at}>{when(e.at)}</time>{' '}
                <Link to={`/campaigns/${campaignId}/characters/${e.characterId}/paths`}>Open paths</Link>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
