// P4-10: /campaigns/:campaignId/settings, the DM's page for who is in the campaign and how the table plays. The list on
// the left leads to the five sections. Everyone else is sent back to the campaign; the database refuses them anyway.
import { ArrowLeft, Bot, FileDown } from 'lucide-react';
import { useEffect } from 'react';
import { Navigate, useLocation, useParams } from 'react-router-dom';
import { ErrorNotice } from '../../components/ErrorNotice';
import { Cell, IconLink, PageGrid, SectionTitle, Tag } from '../../components/ui';
import { useCampaign } from '../../hooks/useCampaigns';
import { useMyRole } from '../../hooks/useMembers';
import { ComingSoon } from './ComingSoon';
import { DangerZone } from './DangerZone';
import { MembersSection } from './MembersSection';
import { RulesSection } from './RulesSection';
import styles from './settings.module.css';

const SECTIONS = [
  { id: 'members', label: 'Members' },
  { id: 'rules', label: 'Rules' },
  { id: 'discord', label: 'Discord' },
  { id: 'export', label: 'Export' },
  { id: 'danger', label: 'Danger zone' },
];

export default function SettingsPage() {
  const { campaignId = '' } = useParams();
  const { hash } = useLocation();
  const campaign = useCampaign(campaignId);
  const role = useMyRole(campaignId);
  const current = SECTIONS.find(s => `#${s.id}` === hash)?.id ?? 'members';
  const ready = campaign.isSuccess && role.data === 'dm';

  // a link straight to a section: the sections are only there once the campaign has loaded
  useEffect(() => {
    if (ready && hash) document.getElementById(hash.slice(1))?.scrollIntoView?.();
  }, [ready, hash]);

  // no role at all means the campaign is gone, deleted from this page a moment ago perhaps: back to the list, not into it
  if (role.isSuccess && role.data === null) return <Navigate to="/campaigns" replace />;
  if (role.isSuccess && role.data !== 'dm') return <Navigate to={`/campaigns/${campaignId}`} replace />;
  const failed = [campaign, role].find(q => q.isError);
  return (
    <PageGrid className={styles.page}>
      <Cell className={styles.top}>
        <IconLink to={`/campaigns/${campaignId}`} end icon={ArrowLeft} className={styles.back}>
          {campaign.data?.name ?? 'The campaign'}
        </IconLink>
        {ready && <Tag>DM only</Tag>}
      </Cell>
      <Cell>
        <SectionTitle as="h1" onDesk>
          Settings
        </SectionTitle>
      </Cell>
      {failed ? (
        <Cell>
          <ErrorNotice error={failed.error} onRetry={() => failed.refetch()} />
        </Cell>
      ) : !ready ? (
        <Cell>
          <p role="status" className={styles.status}>
            Opening the rule book…
          </p>
        </Cell>
      ) : (
        <>
          <Cell as="nav" span={3} spanMd={6} aria-label="Settings sections" className={styles.nav}>
            <ul>
              {SECTIONS.map(s => (
                <li key={s.id}>
                  <a
                    href={`#${s.id}`}
                    aria-current={s.id === current ? 'true' : undefined}
                    className={s.id === 'danger' ? styles.navDanger : undefined}
                  >
                    {s.label}
                  </a>
                </li>
              ))}
            </ul>
          </Cell>
          <Cell span={9} spanMd={6} className={styles.sections}>
            <MembersSection campaignId={campaignId} ownerId={campaign.data.ownerId} />
            <RulesSection campaignId={campaignId} campaign={campaign.data} />
            <div className={styles.pair}>
              <ComingSoon id="discord" title="Discord" icon={Bot}>
                Connect your server: rolls posted to a channel of your choice, reminders before each session, and the
                recap afterwards.
              </ComingSoon>
              <ComingSoon id="export" title="Export" icon={FileDown}>
                Take your world with you as a JSON file: a full version for you, and a player-safe one without your
                secrets.
              </ComingSoon>
            </div>
            <DangerZone campaignId={campaignId} campaign={campaign.data} />
          </Cell>
        </>
      )}
    </PageGrid>
  );
}
