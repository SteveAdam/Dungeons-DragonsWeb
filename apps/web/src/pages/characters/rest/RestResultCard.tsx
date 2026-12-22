// P6-3: what a character got from their last rest, from the rest log.
import type { RestLogEntry } from '../../../data/rest';
import { describeResult, formatSpan, RestName } from './restText';
import styles from './rest.module.css';

export function RestResultCard({ entry, characterId }: { entry: RestLogEntry; characterId: string }) {
  const result = entry.results[characterId];
  if (!result) return null;
  const span = formatSpan(entry.endedAtSeconds - entry.startedAtSeconds);
  return (
    <section aria-label="Last rest" className={styles.result}>
      <p className={styles.subLabel}>
        {`Last rest: ${RestName(entry.kind)}, ${entry.interrupted ? `interrupted after ${span}` : span}`}
      </p>
      <ul>
        {describeResult(result).map(line => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  );
}
