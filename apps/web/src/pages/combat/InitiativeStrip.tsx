// P5-6: the order of play. The current turn says "now" in words, a defeated combatant says "down", and the sides
// differ by token shape as well as colour. Hidden combatants never reach a player's screen at all.
import type { ViewCombatant } from '../../data/combat';
import { TOKEN_SHAPE } from './combatGrid';
import { initials } from './encounterDraft';
import styles from './Combat.module.css';

export function InitiativeStrip({
  combatants,
  currentId,
  round,
  status,
}: {
  combatants: readonly ViewCombatant[];
  currentId: string | null;
  round: number;
  status: 'setup' | 'active' | 'ended';
}) {
  return (
    <section className={styles.strip} aria-labelledby="combat-round">
      <h2 id="combat-round" className={styles.round}>
        {status === 'active' ? `Round ${round}` : status === 'ended' ? 'The combat is over' : 'Not started'}
      </h2>
      <ol className={styles.order} aria-label="Initiative order">
        {combatants.map(c => {
          const now = c.id === currentId;
          return (
            <li
              key={c.id}
              className={styles.orderItem}
              aria-current={now ? 'true' : undefined}
              data-now={now || undefined}
              data-defeated={c.defeated || undefined}
              data-hidden={c.hidden || undefined}
            >
              <span aria-hidden="true" className={styles.token} data-side={c.side} data-shape={TOKEN_SHAPE[c.side]}>
                <span className={styles.tokenText}>{initials(c.name)}</span>
              </span>
              <span className={styles.orderName}>{c.name}</span>
              <span className={styles.orderMeta}>
                {c.initiative ?? '–'}
                {now && <b className={styles.nowLabel}> · now</b>}
                {c.defeated && <span className={styles.downLabel}> · down</span>}
                {c.hidden && <span className={styles.downLabel}> · hidden</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
