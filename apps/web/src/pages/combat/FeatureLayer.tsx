// P5-8: the battle features drawn over the grid: Difficult Terrain hatched, obstacles outlined with a badge for the
// cover they give, and the DM's shape in progress. Drawn in the map image's pixels and scaled with the board; it takes
// no clicks (the board does). Screen readers get the same features as text from FeatureList.
import { Shield, ShieldHalf } from 'lucide-react';
import type { BattleFeatureRow, FeatureCover } from '../../data/battleFeatures';
import { ICON_PROPS } from '../../components/ui';
import styles from './Combat.module.css';

const BADGE: Record<FeatureCover, string> = { half: '½', three_quarters: '¾', total: 'full' };

const centroid = (points: readonly { x: number; y: number }[]) => ({
  x: points.reduce((n, p) => n + p.x, 0) / points.length,
  y: points.reduce((n, p) => n + p.y, 0) / points.length,
});

export function FeatureLayer({
  features,
  draft,
  width,
  height,
  scale,
}: {
  features: readonly BattleFeatureRow[];
  /** The shape the DM is drawing, if any. */
  draft: { points: readonly { x: number; y: number }[]; kind: BattleFeatureRow['kind']; line: boolean } | null;
  /** The board in CSS pixels. */
  width: number;
  height: number;
  /** CSS pixels per image pixel. */
  scale: number;
}) {
  const pts = (points: readonly { x: number; y: number }[]) => points.map(p => `${p.x},${p.y}`).join(' ');
  return (
    <>
      <svg
        className={styles.featureLayer}
        width={width}
        height={height}
        viewBox={`0 0 ${width / scale} ${height / scale}`}
        aria-hidden="true"
        data-testid="feature-layer"
      >
        <defs>
          <pattern
            id="terrain-hatch"
            width="12"
            height="12"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <line x1="0" y1="0" x2="0" y2="12" className={styles.hatchLine} />
          </pattern>
        </defs>
        {features.map(f =>
          f.kind === 'difficult_terrain' ? (
            <polygon key={f.id} points={pts(f.points)} className={styles.terrainShape} data-kind={f.kind} />
          ) : f.points.length === 2 ? (
            <polyline
              key={f.id}
              points={pts(f.points)}
              className={styles.obstacleLine}
              data-cover={f.cover ?? undefined}
            />
          ) : (
            <polygon
              key={f.id}
              points={pts(f.points)}
              className={styles.obstacleShape}
              data-cover={f.cover ?? undefined}
            />
          ),
        )}
        {draft && draft.points.length > 0 && (
          <polyline
            points={pts(draft.line || draft.points.length < 3 ? draft.points : [...draft.points, draft.points[0]])}
            className={styles.draftShape}
            data-kind={draft.kind}
          />
        )}
        {draft?.points.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r={4 / scale} className={styles.draftPoint} />
        ))}
      </svg>
      {features
        .filter(f => f.kind === 'obstacle' && f.cover && f.points.length)
        .map(f => {
          const c = centroid(f.points);
          const Icon = f.cover === 'half' ? ShieldHalf : Shield;
          return (
            <span
              key={`badge-${f.id}`}
              className={styles.coverBadge}
              style={{ left: c.x * scale, top: c.y * scale }}
              aria-hidden="true"
            >
              <Icon {...ICON_PROPS} />
              {BADGE[f.cover!]}
            </span>
          );
        })}
    </>
  );
}
