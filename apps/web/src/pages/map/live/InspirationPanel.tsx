// P4-11: who has Inspiration, and the switch to give it or take it back. The player gets a toast either way.
import { Toggle } from '../../../components/ui';
import type { CharacterSummary } from '../../../data/characters';
import { friendlyMessage } from '../../../data/errors';
import { useInspired, useSetInspiration } from '../../../hooks/useInspiration';
import styles from './live.module.css';

export function InspirationPanel({
  campaignId,
  characters,
}: {
  campaignId: string;
  characters: readonly CharacterSummary[];
}) {
  const inspired = useInspired(campaignId);
  const set = useSetInspiration(campaignId);
  const has = new Set(inspired.data ?? []);
  const error = inspired.error ?? set.error;
  return (
    <>
      <h2 className={styles.sheetTitle}>Inspiration</h2>
      {error && (
        <p role="alert" className={styles.alert}>
          {friendlyMessage(error)}
        </p>
      )}
      {characters.length === 0 && <p className={styles.muted}>There are no characters yet.</p>}
      <ul className={styles.list}>
        {characters.map(c => (
          <li key={c.id}>
            <Toggle
              label={c.name}
              checked={set.isPending && set.variables.characterId === c.id ? set.variables.on : has.has(c.id)}
              disabled={!inspired.data || set.isPending}
              onChange={on => set.mutate({ characterId: c.id, on })}
            />
          </li>
        ))}
      </ul>
    </>
  );
}
