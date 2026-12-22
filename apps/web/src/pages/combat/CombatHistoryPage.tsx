// P5-10: /campaigns/:campaignId/combats, the history of combats. The DM sees every combat of the campaign; a player
// sees the combats their characters fought in (list_combats decides). Each opens the combat screen, which shows a
// past combat read-only: its final positions and its public log.
import { ArrowLeft, Swords } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { ErrorNotice } from '../../components/ErrorNotice';
import { Cell, ICON_PROPS, IconLink, PageGrid, Paper, SectionTitle } from '../../components/ui';
import { useCampaign } from '../../hooks/useCampaigns';
import { useCombatHistory } from '../../hooks/useCombatEnd';
import { historyText } from './endText';
import styles from './EncounterBuilder.module.css';

export default function CombatHistoryPage() {
  const { campaignId = '' } = useParams();
  const campaign = useCampaign(campaignId);
  const history = useCombatHistory(campaignId);
  return (
    <PageGrid className={styles.page}>
      <Cell className={styles.top}>
        <IconLink to={`/campaigns/${campaignId}`} end icon={ArrowLeft} className={styles.back}>
          {campaign.data?.name ?? 'The campaign'}
        </IconLink>
      </Cell>
      <Cell>
        <SectionTitle as="h1" onDesk>
          Past combats
        </SectionTitle>
      </Cell>
      <Cell>
        <Paper as="section" texture="flat" aria-label="Combats">
          {history.error ? (
            <ErrorNotice error={history.error} onRetry={() => void history.refetch()} />
          ) : history.isPending ? (
            <p role="status">Opening the chronicle of battles…</p>
          ) : history.data.length === 0 ? (
            <p>No combats yet. The ones your characters fight in will be listed here.</p>
          ) : (
            <ul aria-label="Combats, newest first">
              {history.data.map(c => (
                <li key={c.id}>
                  <Swords {...ICON_PROPS} aria-hidden="true" />{' '}
                  <Link to={`/campaigns/${campaignId}/combat/${c.id}`}>{c.name}</Link>: {historyText(c)}
                </li>
              ))}
            </ul>
          )}
        </Paper>
      </Cell>
    </PageGrid>
  );
}
