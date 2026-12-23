// P6-9: calibrating a map's scale. The DM clicks two points a known distance apart (two towns, the ends of the map's
// own scale bar) and says how far apart they really are; the map's width in that unit is saved as its scale.
import { Eraser, Ruler } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Button, ICON_PROPS, iconClasses, Input } from '../../../components/ui';
import { friendlyMessage } from '../../../data/errors';
import type { MapTools } from '../../../data/maps';
import type { ImagePoint, ImageSize } from '../../../lib/mapCoordinates';
import { formatDistance } from '../../../lib/mapGeometry';
import styles from './travel.module.css';
import { calibratedWidth } from './travelText';

interface Props {
  points: readonly ImagePoint[];
  size: ImageSize;
  tools: MapTools;
  busy: boolean;
  error: unknown;
  onClear: () => void;
  onSave: (scaleWidth: number, unit: 'mi' | 'ft') => void;
}

export function CalibrateBar({ points, size, tools, busy, error, onClear, onSave }: Props) {
  const id = useId();
  const [distance, setDistance] = useState('');
  const [unit, setUnit] = useState<'mi' | 'ft'>(tools.scaleUnit);
  const [a, b] = points;
  const width = a && b ? calibratedWidth(a, b, Number(distance), size.width) : null;
  const now = tools.scaleWidth
    ? `Now the map is ${formatDistance(tools.scaleWidth, tools.scaleUnit)} across.`
    : 'The map has no scale yet.';

  function submit(e: FormEvent) {
    e.preventDefault();
    if (width) onSave(width, unit);
  }

  return (
    <form className={styles.panel} aria-label="Calibrate the scale" onSubmit={submit}>
      <h3 className={styles.title}>Calibrate the scale</h3>
      <p className={styles.muted} role="status">
        {points.length < 2
          ? `Click two points on the map a known distance apart, such as two towns or the ends of a scale bar (${points.length} of 2). ${now}`
          : `Those points are ${Math.round(Math.hypot(b.x - a.x, b.y - a.y))} pixels apart. ${now}`}
      </p>
      {points.length >= 2 && (
        <div className={styles.row}>
          <span className={styles.field}>
            <label htmlFor={`${id}-distance`}>Real distance between them</label>
            <Input
              id={`${id}-distance`}
              type="number"
              min={0}
              step="any"
              className={styles.number}
              value={distance}
              onChange={e => setDistance(e.target.value)}
            />
          </span>
          <span className={styles.field}>
            <label htmlFor={`${id}-unit`}>Unit</label>
            <select
              id={`${id}-unit`}
              className={styles.select}
              value={unit}
              onChange={e => setUnit(e.target.value as 'mi' | 'ft')}
            >
              <option value="mi">Miles</option>
              <option value="ft">Feet</option>
            </select>
          </span>
          {width && <p className={styles.muted}>{`The map will be ${formatDistance(width, unit)} across.`}</p>}
        </div>
      )}
      <div className={styles.row}>
        <Button type="submit" className={iconClasses.host} disabled={!width || busy}>
          <Ruler {...ICON_PROPS} className={iconClasses.icon} />
          Save the scale
        </Button>
        <Button
          type="button"
          variant="ghost"
          className={iconClasses.host}
          disabled={points.length === 0}
          onClick={onClear}
        >
          <Eraser {...ICON_PROPS} className={iconClasses.icon} />
          Start again
        </Button>
      </div>
      {!!error && (
        <p role="alert" className={styles.error}>
          {friendlyMessage(error)}
        </p>
      )}
    </form>
  );
}
