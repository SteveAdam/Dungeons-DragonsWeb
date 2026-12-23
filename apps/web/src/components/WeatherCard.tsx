// P3-8: "Today's weather" for where a character's group is, in the Here tab and on the hub.
import { useCampaign } from '../hooks/useCampaigns';
import { useCalendar } from '../hooks/useCalendar';
import { useWeatherHere } from '../hooks/useWeather';
import { dayLabel } from '../lib/gameClock';
import { CONDITION_ICONS, CONDITION_LABELS, titled, TREND_TEXT } from '../lib/weatherText';
import styles from './WeatherCard.module.css';
import { ICON_PROPS, Paper } from './ui';
import { absoluteDayFromSeconds, type CalendarDefinition } from '@dnd-manager/rules-engine';
import type { HereWeather } from '../data/weather';

export function WeatherCard({ campaignId, characterId }: { campaignId: string; characterId: string | undefined }) {
  const campaign = useCampaign(campaignId);
  const calendar = useCalendar(campaignId);
  const day = absoluteDayFromSeconds(campaign.data?.gameSeconds ?? 0);
  const weather = useWeatherHere(campaignId, campaign.data ? characterId : undefined, day);
  if (!weather.data) return null;
  return <WeatherView weather={weather.data} calendar={calendar.data ?? null} />;
}

/** The card itself, for weather already worked out (P6-9: the DM's travel day shows where the group stops). */
export function WeatherView({
  weather: w,
  calendar,
  label = "Today's weather",
}: {
  weather: HereWeather;
  calendar: CalendarDefinition | null;
  label?: string;
}) {
  const Icon = CONDITION_ICONS[w.condition];
  const trend = TREND_TEXT[w.trend];
  return (
    <Paper as="section" texture="flat" aria-label={label} className={styles.card}>
      <Icon {...ICON_PROPS} size="2.5rem" className={styles.icon} />
      <div className={styles.text}>
        <h3 className={styles.title}>{`${label}: ${CONDITION_LABELS[w.condition]}`}</h3>
        <p>{`${titled(w.temperature)}, wind ${w.wind}. ${dayLabel(calendar, w.day)}`}</p>
        {trend && <p className={styles.trend}>{trend}</p>}
        {w.note && <p>{w.note}</p>}
      </div>
    </Paper>
  );
}
