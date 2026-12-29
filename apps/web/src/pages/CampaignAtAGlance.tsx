import type { Campaign } from '../data/campaigns';
import { Link } from 'react-router-dom';
import { useCalendar } from '../hooks/useCalendar';
import { useMapImageUrl } from '../hooks/useMapView';
import { useMaps } from '../hooks/useMaps';
import { useMembers } from '../hooks/useMembers';
import { calendarClock } from '../lib/gameClock';
import styles from './CampaignListPage.module.css';

const SEALS_SHOWN = 5;

const hoursOfStory = (gameSeconds: number) => {
  const hours = Math.floor(gameSeconds / 3600);
  return hours === 1 ? '1 hour of story' : `${hours} hours of story`;
};

const nextSessionText = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  });

/**
 * The campaign to continue, at a glance: who sits at the table, where the world's clock stands, the next session, and
 * its first map when there is one. A player is only ever shown maps shared with the party.
 */
export function CampaignAtAGlance({ campaign, isDm }: { campaign: Campaign; isDm: boolean }) {
  const members = useMembers(campaign.id);
  const calendar = useCalendar(campaign.id);
  const maps = useMaps(campaign.id, isDm);
  const map = maps.data?.[0];
  const image = useMapImageUrl(map?.imagePath);

  const people = members.data ?? [];
  return (
    <aside aria-label={`${campaign.name} at a glance`} className={styles.glance}>
      {map && (
        <Link to={`/campaigns/${campaign.id}/maps/${map.id}`} className={styles.glanceMap}>
          {image.data ? <img src={image.data} alt="" loading="lazy" /> : <span aria-hidden="true" />}
          <span className={styles.glanceMapName}>{map.name}</span>
        </Link>
      )}
      <dl className={styles.glanceFacts}>
        <div>
          <dt>At the table</dt>
          <dd>
            {members.isSuccess ? (
              <span className={styles.people}>
                <span aria-hidden="true" className={styles.peopleSeals}>
                  {people.slice(0, SEALS_SHOWN).map(m => (
                    <span key={m.userId} title={m.displayName} data-dm={m.role === 'dm'}>
                      {m.displayName.trim().charAt(0).toUpperCase() || '?'}
                    </span>
                  ))}
                  {people.length > SEALS_SHOWN && <span>{`+${people.length - SEALS_SHOWN}`}</span>}
                </span>
                {people.length === 1 ? '1 person' : `${people.length} people`}
              </span>
            ) : members.isError ? (
              'not known just now'
            ) : (
              'counting…'
            )}
          </dd>
        </div>
        <div>
          <dt>In the world</dt>
          <dd>{calendarClock(campaign.gameSeconds, calendar.data)}</dd>
        </div>
        <div>
          <dt>So far</dt>
          <dd>{hoursOfStory(campaign.gameSeconds)}</dd>
        </div>
        <div>
          <dt>Next session</dt>
          <dd>{campaign.nextSessionAt ? nextSessionText(campaign.nextSessionAt) : 'Not set yet'}</dd>
        </div>
      </dl>
    </aside>
  );
}
