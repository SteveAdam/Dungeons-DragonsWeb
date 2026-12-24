// P6-9: the DM's journeys on this map. A planned route waits for a group; once it sets out, "Advance a day" travels
// one day: the group's token moves to the night's stop, the clock moves (a whole day, the travel hours, or not at
// all), each region crossed rolls its random encounters (P3-2) and the group notices what its passive scores reveal
// (P3-3). The day's weather where the group stops is shown with the results. Moving the clock while another group has
// the spotlight or a combat is under way asks first (P6-3). "Share route" lets the group's players see it.
import { useId, useState } from 'react';
import { WeatherView } from '../../../components/WeatherCard';
import { Button, Tag, Toggle } from '../../../components/ui';
import { clockWarnings } from '../../../data/downtime';
import { friendlyMessage } from '../../../data/errors';
import type { MapTools } from '../../../data/maps';
import type { PartyGroup } from '../../../data/partyGroups';
import type { Region } from '../../../data/regions';
import type { JourneyClock, TravelDayOutcome, TravelDayRecord, TravelRoute } from '../../../data/travel';
import { useCalendar } from '../../../hooks/useCalendar';
import { useAdvanceTravelDay, useRoutes, useTravelAction, useTravelDays } from '../../../hooks/useTravel';
import type { ImageSize } from '../../../lib/mapCoordinates';
import { formatDistance } from '../../../lib/mapGeometry';
import { RestWarningDialog } from '../../characters/rest/RestWarningDialog';
import styles from './travel.module.css';
import {
  CLOCK_CHOICES,
  encounterLine,
  forcedMarchText,
  milesSpan,
  paceOption,
  planFor,
  statusText,
} from './travelText';

const TRAVEL_WORDS = {
  kicker: 'Before this travel day',
  explain:
    'A travel day moves the game clock for the whole campaign. Travel without moving it, and move it later yourself, or move it now anyway.',
  withoutClock: 'Travel without moving the clock',
};

interface Props {
  campaignId: string;
  mapId: string;
  size: ImageSize;
  tools: MapTools;
  regions: readonly Region[];
  groups: readonly PartyGroup[];
}

export function JourneyPanel({ campaignId, mapId, size, tools, regions, groups }: Props) {
  const routes = useRoutes(mapId);
  const list = routes.data ?? [];
  return (
    <section className={styles.panel} aria-label="Journeys">
      <h3 className={styles.title}>Journeys</h3>
      {routes.isError && (
        <p role="alert" className={styles.error}>
          {friendlyMessage(routes.error)}
        </p>
      )}
      {list.length === 0 && !routes.isPending && (
        <p className={styles.muted}>No routes on this map yet. Draw one above and save it.</p>
      )}
      {list.map(route => (
        <RouteCard
          key={route.id}
          campaignId={campaignId}
          route={route}
          size={size}
          tools={tools}
          regions={regions}
          groups={groups}
        />
      ))}
    </section>
  );
}

function RouteCard({ campaignId, route, size, tools, regions, groups }: Omit<Props, 'mapId'> & { route: TravelRoute }) {
  const id = useId();
  const action = useTravelAction(campaignId, route.mapId);
  const advance = useAdvanceTravelDay(campaignId, route.mapId);
  const [groupId, setGroupId] = useState(route.groupId ?? groups[0]?.id ?? '');
  const [clock, setClock] = useState<JourneyClock>('day');
  const [warnings, setWarnings] = useState<string[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<TravelDayOutcome | null>(null);
  const plan = planFor(route.points, regions, size, tools, route.pace, route.hoursPerDay);
  const days = plan?.days.length ?? 0;
  const group = groups.find(g => g.id === route.groupId);
  const travelled = useTravelDays(route.id, route.status !== 'planned');
  const busy = action.isPending || advance.isPending || checking;

  const send = (moveClock: JourneyClock) => {
    setWarnings(null);
    setProblem(null);
    advance.mutate({ routeId: route.id, clock: moveClock }, { onSuccess: setOutcome });
  };

  async function advanceDay() {
    setProblem(null);
    if (clock === 'none') return send('none');
    setChecking(true);
    try {
      const found = await clockWarnings(campaignId);
      if (found.length > 0) setWarnings(found);
      else send(clock);
    } catch (err) {
      setProblem(friendlyMessage(err));
    } finally {
      setChecking(false);
    }
  }

  return (
    <article className={styles.route} aria-label={route.name}>
      <div className={styles.routeHeader}>
        <h4 className={styles.routeName}>{route.name}</h4>
        <Tag>{statusText(route.status, route.dayIndex, days)}</Tag>
      </div>
      <p className={styles.muted}>
        {[
          plan ? formatDistance(plan.miles, 'mi') : null,
          `${paceOption(route.pace)} pace`,
          `${route.hoursPerDay} travel hours a day`,
          group ? `with ${group.name}` : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>

      {route.status === 'planned' && (
        <div className={styles.row}>
          <span className={styles.field}>
            <label htmlFor={`${id}-group`}>Group</label>
            <select
              id={`${id}-group`}
              className={styles.select}
              value={groupId}
              onChange={e => setGroupId(e.target.value)}
            >
              {groups.length === 0 && <option value="">No groups yet</option>}
              {groups.map(g => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </span>
          <Button
            disabled={!groupId || busy}
            onClick={() => action.mutate({ kind: 'start', routeId: route.id, groupId })}
          >
            Start journey
          </Button>
          <Button variant="ghost" disabled={busy} onClick={() => action.mutate({ kind: 'delete', routeId: route.id })}>
            Delete route
          </Button>
        </div>
      )}

      {route.status === 'active' && (
        <>
          <fieldset className={styles.clock}>
            <legend>The clock moves</legend>
            {CLOCK_CHOICES(route.hoursPerDay).map(c => (
              <label key={c.value}>
                <input
                  type="radio"
                  name={`${id}-clock`}
                  value={c.value}
                  checked={clock === c.value}
                  onChange={() => setClock(c.value)}
                />{' '}
                {c.label}
              </label>
            ))}
          </fieldset>
          <div className={styles.row}>
            <Button disabled={busy || route.dayIndex >= days} onClick={() => void advanceDay()}>
              Advance a day
            </Button>
            <Toggle
              checked={route.shared}
              disabled={busy}
              onChange={shared => action.mutate({ kind: 'share', routeId: route.id, shared })}
              label="Share route with the group"
            />
            <Button variant="ghost" disabled={busy} onClick={() => action.mutate({ kind: 'end', routeId: route.id })}>
              End journey
            </Button>
          </div>
        </>
      )}

      {route.status === 'finished' && (
        <div className={styles.row}>
          <Button variant="ghost" disabled={busy} onClick={() => action.mutate({ kind: 'delete', routeId: route.id })}>
            Delete route
          </Button>
        </div>
      )}

      {outcome && <DayReport outcome={outcome} campaignId={campaignId} />}
      {(travelled.data?.length ?? 0) > 0 && (
        <details>
          <summary>{`Travel days so far (${travelled.data!.length})`}</summary>
          <ol className={styles.list} aria-label={`Travel days of ${route.name}`}>
            {travelled.data!.map(d => (
              <li key={d.id}>{pastDayLine(d)}</li>
            ))}
          </ol>
        </details>
      )}
      {(problem || action.isError || advance.isError) && (
        <p role="alert" className={styles.error}>
          {problem ?? friendlyMessage(action.error ?? advance.error)}
        </p>
      )}
      {warnings && (
        <RestWarningDialog
          warnings={warnings}
          pending={advance.isPending}
          what={TRAVEL_WORDS}
          onClose={() => setWarnings(null)}
          onMoveClockAnyway={() => send(clock)}
          onRestWithoutClock={() => send('none')}
        />
      )}
    </article>
  );
}

const clockMoved = (seconds: number) => {
  if (seconds <= 0) return 'The clock stayed.';
  const hours = Math.round((seconds / 3600) * 10) / 10;
  return `The clock moved ${hours} ${hours === 1 ? 'hour' : 'hours'}.`;
};

function pastDayLine(d: TravelDayRecord): string {
  const parts = [`Day ${d.dayIndex + 1}: ${milesSpan(d.fromMile, d.toMile)}`, clockMoved(d.clockTo - d.clockFrom)];
  parts.push(...d.encounters.map(encounterLine));
  if (d.revealed.length > 0) parts.push(`Noticed: ${d.revealed.join(', ')}`);
  return parts.join(' · ');
}

/** What the last travel day did, for the DM: encounters by region, finds, the weather where the group stops. */
function DayReport({ outcome, campaignId }: { outcome: TravelDayOutcome; campaignId: string }) {
  const calendar = useCalendar(campaignId);
  const { day } = outcome;
  return (
    <section className={styles.report} aria-label={`Day ${day.index + 1} of ${day.of}`} role="status">
      <p className={styles.summary}>
        {`Day ${day.index + 1} of ${day.of}: ${milesSpan(day.fromMile, day.toMile)}. ${
          outcome.arrived ? 'They arrive.' : 'They stop for the night.'
        }`}
      </p>
      {outcome.encounters.length > 0 ? (
        <ul className={styles.list} aria-label="Encounter rolls">
          {outcome.encounters.map(e => (
            <li key={e.regionId}>{encounterLine(e)}</li>
          ))}
        </ul>
      ) : (
        <p className={styles.muted}>No region crossed today, so no encounter was rolled.</p>
      )}
      <p className={styles.muted}>
        {outcome.revealed.length > 0
          ? `Noticed along the way: ${outcome.revealed.join(', ')}.`
          : 'Nothing noticed along the way.'}
      </p>
      {outcome.forcedMarchDcs.length > 0 && <p className={styles.muted}>{forcedMarchText(outcome.forcedMarchDcs)}</p>}
      {outcome.weather && (
        <WeatherView
          weather={outcome.weather}
          calendar={calendar.data ?? null}
          label="Weather where they stop"
          suggestFor={campaignId}
        />
      )}
    </section>
  );
}
