// P5-5: /campaigns/:campaignId/combat/:combatId, a placeholder until the combat screen (P5-6). It shows what every
// member may see: the order of play, the round, and whose turn it is.
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { ErrorNotice } from '../../components/ErrorNotice';
import { Cell, IconLink, PageGrid, Paper, SectionTitle } from '../../components/ui';
import { getCombatOverview } from '../../data/combat';
import { queryKeys } from '../../hooks/queryKeys';
import styles from './EncounterBuilder.module.css';

export default function CombatPage() {
  const { campaignId = '', combatId = '' } = useParams();
  const combat = useQuery({
    queryKey: queryKeys.combat(combatId),
    queryFn: () => getCombatOverview(combatId),
    enabled: !!combatId,
  });
  return (
    <PageGrid className={styles.page}>
      <Cell className={styles.top}>
        <IconLink to={`/campaigns/${campaignId}`} end icon={ArrowLeft} className={styles.back}>
          The campaign
        </IconLink>
      </Cell>
      <Cell>
        <SectionTitle as="h1" onDesk>
          {combat.data?.name ?? 'Combat'}
        </SectionTitle>
      </Cell>
      <Cell span={6} spanMd={6}>
        {combat.isError ? (
          <ErrorNotice error={combat.error} onRetry={() => combat.refetch()} />
        ) : !combat.data ? (
          <p role="status" className={styles.status}>
            Drawing steel…
          </p>
        ) : (
          <Paper as="section" texture="flat" className={styles.card} aria-labelledby="combat-order">
            <h2 id="combat-order" className={styles.title}>
              {combat.data.status === 'active' ? `Round ${combat.data.round}` : 'Order of play'}
            </h2>
            <ol className={styles.order} aria-label="Initiative order">
              {combat.data.combatants.map(c => (
                <li key={c.id} aria-current={c.id === combat.data.currentCombatantId ? 'true' : undefined}>
                  <b>{c.name}</b>
                  <span className={styles.meta}>
                    {c.initiative === null ? 'not rolled' : `Initiative ${c.initiative}`}
                  </span>
                </li>
              ))}
            </ol>
            <p className={styles.hint}>
              The full combat screen, with the map and every action, comes in the next update.
            </p>
          </Paper>
        )}
      </Cell>
    </PageGrid>
  );
}
