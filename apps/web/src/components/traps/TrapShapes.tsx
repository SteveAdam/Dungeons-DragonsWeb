// P6-11: traps drawn over a map, in the image's own pixels (the caller puts them in an SVG whose viewBox is the image).
// The DM sees every trap, shaded by its state; a player sees only the traps their groups have found. Each shape names
// its trap in a <title>; the shapes take no clicks: the Traps panel lists the same traps with their buttons.
import type { TrapShape, TrapState } from '@dnd-manager/rules-engine/traps';
import styles from './traps.module.css';
import { STATE_WORDS } from './trapText';

export interface ShapeTrap {
  id: string;
  name: string;
  shape: TrapShape;
  x: number;
  y: number;
  radius: number;
  points: readonly { x: number; y: number }[];
  /** Null for a player's view: every trap they see is one they found. */
  state: TrapState | null;
}

export function TrapShapes({ traps, selectedId = null }: { traps: readonly ShapeTrap[]; selectedId?: string | null }) {
  return (
    <g data-testid="trap-layer">
      {traps.map(t => {
        const state = t.state ?? 'detected';
        const props = {
          className: styles.area,
          'data-state': state,
          'data-selected': t.id === selectedId ? 'true' : undefined,
        };
        const title = <title>{`${t.name} (${STATE_WORDS[state]})`}</title>;
        return (
          <g key={t.id}>
            {t.shape === 'circle' ? (
              <circle cx={t.x} cy={t.y} r={t.radius} {...props}>
                {title}
              </circle>
            ) : t.shape === 'polygon' && t.points.length >= 3 ? (
              <polygon points={t.points.map(p => `${p.x},${p.y}`).join(' ')} {...props}>
                {title}
              </polygon>
            ) : (
              <rect x={t.x - t.radius} y={t.y - t.radius} width={t.radius * 2} height={t.radius * 2} {...props}>
                {title}
              </rect>
            )}
            <text x={t.x} y={t.y} className={styles.mark} data-state={state} aria-hidden="true">
              !
            </text>
          </g>
        );
      })}
    </g>
  );
}
