// P5-6: the odds of an attack before it is made, from preview_attack. When the DM hides monsters' odds the function
// sends no chances, and the tooltip shows only the bonus and the reasons.
import type { AttackPreview } from '../../data/combat';
import styles from './Combat.module.css';

const pct = (n: number) => `${Math.round(n * 100)}%`;

const BAND_WORDS: Record<AttackPreview['band'], string> = {
  reach: 'within reach',
  normal: 'normal range',
  long: 'long range (Disadvantage)',
  out: 'out of range',
};

const COVER_WORDS: Record<AttackPreview['cover'], string> = {
  none: 'no cover',
  half: 'half cover (+2 AC)',
  three_quarters: 'three-quarters cover (+5 AC)',
  total: 'total cover',
};

export function AttackTooltip({
  id,
  targetName,
  preview,
  loading,
  error,
}: {
  id: string;
  targetName: string;
  preview: AttackPreview | undefined;
  loading: boolean;
  error: string | null;
}) {
  const masked = !!preview && preview.chance === null;
  return (
    <div id={id} role="tooltip" className={styles.tooltip} aria-live="polite">
      {error ? (
        <p className={styles.error}>{error}</p>
      ) : loading || !preview ? (
        <p className={styles.muted}>Weighing the odds against {targetName}…</p>
      ) : (
        <>
          <p className={styles.tooltipHead}>
            <b>{preview.weapon}</b> · {preview.bonus >= 0 ? `+${preview.bonus}` : preview.bonus} to hit against{' '}
            {targetName}
          </p>
          {!preview.allowed && <p className={styles.error}>{preview.refusal ?? 'That attack cannot be made.'}</p>}
          {!masked && preview.allowed && (
            <dl className={styles.odds}>
              <dt>Hit chance</dt>
              <dd>{pct(preview.chance ?? 0)}</dd>
              <dt>Critical chance</dt>
              <dd>{pct(preview.critChance ?? 0)}</dd>
              <dt>Range</dt>
              <dd>
                {BAND_WORDS[preview.band]}, {preview.distanceFt} ft
              </dd>
              <dt>Cover</dt>
              <dd>{COVER_WORDS[preview.cover]}</dd>
            </dl>
          )}
          {masked && <p className={styles.muted}>The DM keeps the odds against monsters hidden.</p>}
          {(preview.mode.reasons.length > 0 || preview.notes.length > 0) && (
            <ul className={styles.reasons} aria-label="Reasons">
              {preview.mode.reasons.map(r => (
                <li key={`${r.kind}-${r.text}`}>
                  {r.kind === 'advantage' ? 'Advantage' : 'Disadvantage'}: {r.text}
                  {r.cancelled ? ' (cancelled out)' : ''}
                </li>
              ))}
              {preview.notes.map(n => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
          {preview.mode.reasons.length === 0 && preview.notes.length === 0 && (
            <p className={styles.muted}>A straight roll: no Advantage or Disadvantage.</p>
          )}
        </>
      )}
    </div>
  );
}
