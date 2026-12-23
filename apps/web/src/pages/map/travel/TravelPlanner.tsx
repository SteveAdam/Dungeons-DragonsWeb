// P6-9: the DM's travel planner. Clicks on the map add waypoints; the planner shows the distance, the hours and days
// at the chosen pace and travel hours (each stretch no faster than its terrain allows), where each day stops for the
// night and the regions crossed. Saved, the route waits in the journey panel for a group to set out on it.
import type { Pace } from '@dnd-manager/rules-engine';
import { Eraser, Save, Undo2 } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Button, ICON_PROPS, iconClasses, Input } from '../../../components/ui';
import { friendlyMessage } from '../../../data/errors';
import type { MapTools } from '../../../data/maps';
import type { PartyGroup } from '../../../data/partyGroups';
import type { Region } from '../../../data/regions';
import { validateRouteDraft } from '../../../data/travel';
import { useTravelAction } from '../../../hooks/useTravel';
import type { ImagePoint, ImageSize } from '../../../lib/mapCoordinates';
import styles from './travel.module.css';
import { dayLine, paceOption, planFor, planNotes, planSummary, regionsCrossed } from './travelText';

interface Props {
  campaignId: string;
  mapId: string;
  points: readonly ImagePoint[];
  size: ImageSize;
  tools: MapTools;
  regions: readonly Region[];
  groups: readonly PartyGroup[];
  onUndo: () => void;
  onClear: () => void;
}

export function TravelPlanner({ campaignId, mapId, points, size, tools, regions, groups, onUndo, onClear }: Props) {
  const id = useId();
  const [name, setName] = useState('');
  const [pace, setPace] = useState<Pace>('normal');
  const [hours, setHours] = useState('8');
  const [groupId, setGroupId] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  const action = useTravelAction(campaignId, mapId);
  const hoursPerDay = Number(hours);
  const hoursOk = Number.isInteger(hoursPerDay) && hoursPerDay >= 1 && hoursPerDay <= 24;
  const plan = hoursOk ? planFor(points, regions, size, tools, pace, hoursPerDay) : null;
  const draft = { name, points: [...points], pace, hoursPerDay, groupId: groupId || null };
  const problem = validateRouteDraft(draft);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (problem) return;
    setSaved(null);
    action.mutate(
      { kind: 'save', draft },
      {
        onSuccess: () => {
          setSaved(`Saved ${name.trim()}. Set a group out on it below.`);
          setName('');
          onClear();
        },
      },
    );
  }

  if (!tools.scaleWidth) {
    return (
      <section className={styles.panel} aria-label="Plan a journey">
        <h3 className={styles.title}>Plan a journey</h3>
        <p className={styles.muted}>Set the map’s scale first: use Calibrate scale, or the width in Map settings.</p>
      </section>
    );
  }

  return (
    <form className={styles.panel} aria-label="Plan a journey" onSubmit={submit}>
      <h3 className={styles.title}>Plan a journey</h3>
      <p className={styles.muted}>Click the map to add waypoints, from the start to the destination.</p>
      <div className={styles.row}>
        <span className={styles.field}>
          <label htmlFor={`${id}-name`}>Route name</label>
          <Input id={`${id}-name`} value={name} maxLength={80} onChange={e => setName(e.target.value)} />
        </span>
        <span className={styles.field}>
          <label htmlFor={`${id}-pace`}>Pace</label>
          <select
            id={`${id}-pace`}
            className={styles.select}
            value={pace}
            onChange={e => setPace(e.target.value as Pace)}
          >
            {(['slow', 'normal', 'fast'] as const).map(p => (
              <option key={p} value={p}>
                {paceOption(p)}
              </option>
            ))}
          </select>
        </span>
        <span className={styles.field}>
          <label htmlFor={`${id}-hours`}>Travel hours a day</label>
          <Input
            id={`${id}-hours`}
            type="number"
            min={1}
            max={24}
            className={styles.number}
            value={hours}
            onChange={e => setHours(e.target.value)}
          />
        </span>
        <span className={styles.field}>
          <label htmlFor={`${id}-group`}>Group (optional)</label>
          <select
            id={`${id}-group`}
            className={styles.select}
            value={groupId}
            onChange={e => setGroupId(e.target.value)}
          >
            <option value="">No group yet</option>
            {groups.map(g => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </span>
      </div>
      <div role="status" aria-live="polite" className={styles.field}>
        {plan && plan.days.length > 0 ? (
          <>
            <p className={styles.summary}>{planSummary(plan)}</p>
            <ol className={styles.list} aria-label="Stops for the night">
              {plan.days.map(d => (
                <li key={d.index}>{dayLine(d, regions)}</li>
              ))}
            </ol>
            <p className={styles.muted}>
              {regionsCrossed(plan).length > 0
                ? `Regions crossed: ${regionsCrossed(plan).join(', ')}.`
                : 'No regions crossed: no encounters will be rolled.'}
            </p>
            {planNotes(plan).map(n => (
              <p key={n} className={styles.muted}>
                {n}
              </p>
            ))}
          </>
        ) : (
          <p className={styles.muted}>
            {hoursOk ? `${points.length} of at least 2 points.` : 'Travel hours a day are 1 to 24.'}
          </p>
        )}
        {saved && <p>{saved}</p>}
      </div>
      <div className={styles.row}>
        <Button type="submit" className={iconClasses.host} disabled={!!problem || action.isPending}>
          <Save {...ICON_PROPS} className={iconClasses.icon} />
          Save route
        </Button>
        <Button
          type="button"
          variant="ghost"
          className={iconClasses.host}
          disabled={points.length === 0}
          onClick={onUndo}
        >
          <Undo2 {...ICON_PROPS} className={iconClasses.icon} />
          Undo point
        </Button>
        <Button
          type="button"
          variant="ghost"
          className={iconClasses.host}
          disabled={points.length === 0}
          onClick={onClear}
        >
          <Eraser {...ICON_PROPS} className={iconClasses.icon} />
          Clear
        </Button>
      </div>
      {action.isError && (
        <p role="alert" className={styles.error}>
          {friendlyMessage(action.error)}
        </p>
      )}
    </form>
  );
}
