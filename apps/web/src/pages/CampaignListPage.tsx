import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { EmptyState } from '../components/EmptyState';
import { ErrorNotice } from '../components/ErrorNotice';
import { Button, Cell, Input, PageGrid, Paper, SectionTitle, Tag } from '../components/ui';
import { friendlyMessage } from '../data/errors';
import {
  useCampaigns,
  useCreateCampaign,
  useDeletedCampaigns,
  useJoinCampaign,
  useRestoreCampaign,
} from '../hooks/useCampaigns';
import { RESUME } from '../state/lastTab';
import styles from './CampaignListPage.module.css';

const restoreUntil = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: 'long', hour: '2-digit', minute: '2-digit' });

export function CampaignListPage() {
  const navigate = useNavigate();
  const campaigns = useCampaigns();
  const create = useCreateCampaign();
  const join = useJoinCampaign();
  const [name, setName] = useState('');
  // P4-10: an invite link carries the code; joining still takes a press of the button
  const [params] = useSearchParams();
  const [code, setCode] = useState(params.get('join') ?? '');
  const deleted = useDeletedCampaigns();
  const restore = useRestoreCampaign();

  function onCreate(e: FormEvent) {
    e.preventDefault();
    create.mutate(name, {
      onSuccess: campaign => {
        setName('');
        navigate(`/campaigns/${campaign.id}`);
      },
    });
  }

  function onJoin(e: FormEvent) {
    e.preventDefault();
    join.mutate(code, {
      onSuccess: campaignId => {
        setCode('');
        navigate(`/campaigns/${campaignId}`);
      },
    });
  }

  return (
    <PageGrid className={styles.page}>
      <Cell>
        <SectionTitle as="h1" onDesk>
          Your campaigns
        </SectionTitle>
      </Cell>

      <Cell as="section" span={8} spanMd={6} aria-labelledby="my-campaigns">
        <h2 id="my-campaigns" className={styles.sectionTitle}>
          The tables you sit at
        </h2>
        {campaigns.isPending && (
          <p role="status" className={styles.status}>
            Unrolling the scrolls…
          </p>
        )}
        {campaigns.isError && <ErrorNotice error={campaigns.error} onRetry={() => campaigns.refetch()} />}
        {campaigns.isSuccess && campaigns.data.length === 0 && (
          <EmptyState title="No campaigns yet" icon="tower">
            Start your own below, or join one with the code your DM gave you.
          </EmptyState>
        )}
        {campaigns.isSuccess && campaigns.data.length > 0 && (
          <ul className={styles.list}>
            {campaigns.data.map(c => (
              <li key={c.id}>
                <Link to={`/campaigns/${c.id}`} state={RESUME} className={styles.card}>
                  <span className={styles.name}>{c.name}</span>
                  <Tag>{`${c.rulesEdition} rules`}</Tag>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {deleted.data && deleted.data.length > 0 && (
          <Paper as="section" texture="flat" aria-labelledby="deleted-campaigns" className={styles.deleted}>
            <h2 id="deleted-campaigns" className={styles.panelTitle}>
              Deleted campaigns
            </h2>
            <p className={styles.hint}>A deleted campaign can be restored for 24 hours. After that it is gone.</p>
            {restore.isError && (
              <p role="alert" className={styles.error}>
                {friendlyMessage(restore.error)}
              </p>
            )}
            <ul className={styles.deletedList}>
              {deleted.data.map(c => (
                <li key={c.id}>
                  <span className={styles.name}>{c.name}</span>
                  <span className={styles.until}>{`until ${restoreUntil(c.restoreUntil)}`}</span>
                  <Button
                    variant="ghost"
                    aria-label={`Restore ${c.name}`}
                    disabled={restore.isPending}
                    onClick={() => restore.mutate(c.id)}
                  >
                    Restore
                  </Button>
                </li>
              ))}
            </ul>
          </Paper>
        )}
      </Cell>

      <Cell as="aside" span={4} spanMd={6} aria-label="Start or join a campaign" className={styles.forms}>
        <Paper as="section" texture="flat" aria-labelledby="new-campaign" className={styles.panel}>
          <h2 id="new-campaign" className={styles.panelTitle}>
            New campaign
          </h2>
          <p className={styles.hint}>You become the DM.</p>
          <form onSubmit={onCreate} className={styles.form}>
            <label htmlFor="campaign-name">Campaign name</label>
            <Input
              id="campaign-name"
              value={name}
              maxLength={120}
              autoComplete="off"
              required
              onChange={e => setName(e.target.value)}
            />
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? 'Creating…' : 'Create campaign'}
            </Button>
            {create.isError && (
              <p role="alert" className={styles.error}>
                {friendlyMessage(create.error)}
              </p>
            )}
          </form>
        </Paper>

        <Paper as="section" texture="flat" aria-labelledby="join-campaign" className={styles.panel}>
          <h2 id="join-campaign" className={styles.panelTitle}>
            Join with a code
          </h2>
          <p className={styles.hint}>Your DM can give you a sealed invitation code.</p>
          <form onSubmit={onJoin} className={styles.form}>
            <label htmlFor="invite-code">Invite code</label>
            <Input
              id="invite-code"
              value={code}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              required
              onChange={e => setCode(e.target.value)}
            />
            <Button type="submit" disabled={join.isPending}>
              {join.isPending ? 'Joining…' : 'Join campaign'}
            </Button>
            {join.isError && (
              <p role="alert" className={styles.error}>
                {friendlyMessage(join.error)}
              </p>
            )}
          </form>
        </Paper>
      </Cell>
    </PageGrid>
  );
}
