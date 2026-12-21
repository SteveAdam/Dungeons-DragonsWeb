// P5-6: the public log, newest first, with the dice of each roll anyone may see.
import type { LogEntry, ViewCombatant } from '../../data/combat';
import { logText, rollText } from './combatLogText';
import styles from './Combat.module.css';

export function CombatLog({ log, combatants }: { log: readonly LogEntry[]; combatants: readonly ViewCombatant[] }) {
  const newest = [...log].sort((a, b) => b.seq - a.seq);
  return (
    <section className={styles.logCard} aria-labelledby="combat-log">
      <h2 id="combat-log" className={styles.cardTitle}>
        Log
      </h2>
      {newest.length === 0 ? (
        <p className={styles.muted}>Nothing has happened yet.</p>
      ) : (
        <div role="log" aria-label="Combat log" className={styles.logScroll}>
          <ol className={styles.log}>
            {newest.map(e => {
              const dice = rollText(e, combatants);
              return (
                <li key={e.seq}>
                  {logText(e)}
                  {dice && <span className={styles.dice}> {dice}</span>}
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </section>
  );
}
