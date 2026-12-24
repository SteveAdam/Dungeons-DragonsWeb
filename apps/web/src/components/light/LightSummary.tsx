// P6-10: the map's light in words: the text description of the light layer.
import { Lightbulb } from 'lucide-react';
import type { MapLight } from '../../data/light';
import { ICON_PROPS } from '../ui';
import { lightSummary } from './lightText';
import styles from './light.module.css';

export function LightSummary({
  ambientText,
  lights,
  scaleMissing = false,
}: {
  ambientText: string;
  lights: readonly Pick<MapLight, 'label' | 'brightFt' | 'dimFt'>[];
  /** The light can be described but not drawn: the map has no scale yet. */
  scaleMissing?: boolean;
}) {
  return (
    <details className={styles.summary}>
      <summary>
        <Lightbulb {...ICON_PROPS} />
        Light on this map
      </summary>
      <p>{lightSummary(ambientText, lights)}</p>
      {scaleMissing && <p>Set the map’s scale (Calibrate scale) to draw how far each light reaches.</p>}
    </details>
  );
}
