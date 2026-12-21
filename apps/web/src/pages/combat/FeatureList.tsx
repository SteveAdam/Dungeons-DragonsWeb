// P5-8: the battle features as text, for a screen reader or anyone who would rather read than look: what each one is
// and the squares it spans.
import type { BattleFeatureRow } from '../../data/battleFeatures';
import { describeFeature } from './combatGrid';
import styles from './Combat.module.css';

export function FeatureList({ features, pxPerSquare }: { features: readonly BattleFeatureRow[]; pxPerSquare: number }) {
  return (
    <section aria-labelledby="battle-features" className={styles.featureList}>
      <h2 id="battle-features" className={styles.cardTitle}>
        Terrain and obstacles
      </h2>
      {features.length === 0 ? (
        <p className={styles.muted}>None on this map.</p>
      ) : (
        <ul className={styles.textList}>
          {features.map(f => (
            <li key={f.id}>{describeFeature(f, pxPerSquare)}</li>
          ))}
        </ul>
      )}
      <p className={styles.muted}>
        Difficult terrain costs double to cross. Obstacles block the way and give cover to anyone behind them.
      </p>
    </section>
  );
}
