// P6-9: a player sees their group's journey only when the DM shares the route (the database returns no other).
import type { MapTools } from '../../../data/maps';
import type { PartyGroup } from '../../../data/partyGroups';
import type { Region } from '../../../data/regions';
import type { TravelRoute } from '../../../data/travel';
import type { ImageSize } from '../../../lib/mapCoordinates';
import styles from './travel.module.css';
import { planFor } from './travelText';

interface Props {
  routes: readonly TravelRoute[];
  groups: readonly PartyGroup[];
  size: ImageSize;
  tools: MapTools;
  regions: readonly Region[];
}

export function JourneyProgress({ routes, groups, size, tools, regions }: Props) {
  const shown = routes.filter(r => r.status !== 'planned');
  if (shown.length === 0) return null;
  return (
    <div className={styles.panel} role="status">
      {shown.map(r => {
        const days = planFor(r.points, regions, size, tools, r.pace, r.hoursPerDay)?.days.length ?? 0;
        const group = groups.find(g => g.id === r.groupId)?.name ?? 'Your group';
        const where =
          r.dayIndex >= days && days > 0
            ? 'arrived'
            : r.status === 'finished'
              ? 'ended'
              : `day ${r.dayIndex} of ${days} travelled`;
        const whose = /s$/i.test(group) ? `${group}’` : `${group}’s`;
        return <p key={r.id} className={styles.summary}>{`${whose} journey, ${r.name}: ${where}.`}</p>;
      })}
    </div>
  );
}
