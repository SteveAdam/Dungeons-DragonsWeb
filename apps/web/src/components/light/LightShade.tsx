// P6-10: the map's light drawn over its image. Where no source reaches, the ambient light shades the map (lightly
// for Dim Light, heavily for Darkness); each source cuts its Bright Light out of the shade and thins it in its Dim
// Light band. Drawn in the image's own pixels, so the caller puts it in an SVG whose viewBox is the image. It takes no
// clicks; LightSummary says the same thing in words.
import type { LightLevel } from '@dnd-manager/rules-engine';
import { useId } from 'react';
import type { MapLight } from '../../data/light';
import styles from './light.module.css';

export interface LightShadeProps {
  width: number;
  height: number;
  lights: readonly Pick<MapLight, 'id' | 'x' | 'y' | 'brightFt' | 'dimFt' | 'color' | 'label'>[];
  ambient: LightLevel;
  /** Feet per image pixel. */
  ftPerPx: number;
  /** Outline every source (the DM placing lights), even in Bright Light. */
  showSources?: boolean;
}

export function LightShade({ width, height, lights, ambient, ftPerPx, showSources = false }: LightShadeProps) {
  const id = useId().replace(/:/g, '');
  const px = (ft: number) => ft / ftPerPx;
  return (
    <g aria-hidden="true">
      {ambient !== 'bright' && (
        <>
          <defs>
            <mask id={`light-${id}`} maskUnits="userSpaceOnUse" x={0} y={0} width={width} height={height}>
              <rect x={0} y={0} width={width} height={height} fill="white" />
              {/* in Darkness a Dim Light band keeps half the shade; in Dim Light it is the same as the ambient light */}
              {lights.map(l => (
                <circle
                  key={`d-${l.id}`}
                  cx={l.x}
                  cy={l.y}
                  r={px(l.brightFt + l.dimFt)}
                  fill={ambient === 'dark' ? 'gray' : 'white'}
                />
              ))}
              {lights.map(l => (
                <circle key={`b-${l.id}`} cx={l.x} cy={l.y} r={px(l.brightFt)} fill="black" />
              ))}
            </mask>
          </defs>
          <rect
            className={styles.shade}
            data-ambient={ambient}
            x={0}
            y={0}
            width={width}
            height={height}
            mask={`url(#light-${id})`}
          />
        </>
      )}
      {(showSources || ambient !== 'bright') &&
        lights.map(l => (
          <g key={l.id} className={styles.source} data-color={l.color}>
            {l.dimFt > 0 && <circle cx={l.x} cy={l.y} r={px(l.brightFt + l.dimFt)} className={styles.dimRing} />}
            {l.brightFt > 0 && <circle cx={l.x} cy={l.y} r={px(l.brightFt)} className={styles.brightRing} />}
            <circle cx={l.x} cy={l.y} r={Math.max(4, px(1))} className={styles.flame} />
          </g>
        ))}
    </g>
  );
}
