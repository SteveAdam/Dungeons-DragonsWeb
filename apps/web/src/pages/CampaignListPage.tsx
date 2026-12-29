import { useState, type CSSProperties, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/authContext';
import { EmptyState } from '../components/EmptyState';
import { ErrorNotice } from '../components/ErrorNotice';
import { Button, Cell, Input, PageGrid, Paper, SectionTitle, Tag } from '../components/ui';
import type { Campaign } from '../data/campaigns';
import { friendlyMessage } from '../data/errors';
import {
  useCampaigns,
  useCreateCampaign,
  useDeletedCampaigns,
  useJoinCampaign,
  useRestoreCampaign,
} from '../hooks/useCampaigns';
import { useLean } from '../hooks/usePointerLean';
import { campaignToContinue, RESUME, useLastTabStore } from '../state/lastTab';
import { CampaignAtAGlance } from './CampaignAtAGlance';
import styles from './CampaignListPage.module.css';

const restoreUntil = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: 'long', hour: '2-digit', minute: '2-digit' });

/** Each card rises a moment after the one before it. */
const rise = (i: number) => ({ '--i': i }) as CSSProperties;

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
  const me = useAuth().session?.user.id;
  const last = useLastTabStore(s => s.last);
  const lean = useLean();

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

  const list = campaigns.isSuccess ? campaigns.data : [];
  const hero = campaignToContinue(list, last);
  const isDm = (c: Campaign) => !!me && c.ownerId === me;

  return (
    <PageGrid className={styles.page}>
      <Cell>
        <SectionTitle as="h1" onDesk className={styles.title}>
          Your campaigns
        </SectionTitle>
      </Cell>

      {hero && (
        <Cell as="section" aria-labelledby="continue" className={`${styles.lift} ${styles.heroLift}`} style={rise(0)}>
          <Paper texture="painted" className={styles.hero} {...lean}>
            <div className={styles.heroText}>
              <h2 id="continue" className={styles.kicker}>
                Continue where you left off
              </h2>
              <p className={styles.heroName}>{hero.name}</p>
              <p className={styles.meta}>
                <span>{isDm(hero) ? 'You are the DM' : 'You play at this table'}</span>
                <Tag>{`${hero.rulesEdition} rules`}</Tag>
              </p>
              <Link to={`/campaigns/${hero.id}`} state={RESUME} className={styles.wax}>
                Open the campaign
              </Link>
            </div>
            <CampaignAtAGlance campaign={hero} isDm={isDm(hero)} />
          </Paper>
        </Cell>
      )}

      <Cell as="section" aria-labelledby="my-campaigns">
        <h2 id="my-campaigns" className={styles.sectionTitle}>
          The tables you sit at
        </h2>
        {campaigns.isPending && (
          <p role="status" className={styles.status}>
            Unrolling the scrolls…
          </p>
        )}
        {campaigns.isError && <ErrorNotice error={campaigns.error} onRetry={() => campaigns.refetch()} />}

        <div className={styles.tables}>
          {campaigns.isSuccess && list.length === 0 && (
            <div className={styles.lift} style={rise(1)}>
              <Paper texture="painted" className={styles.card}>
                <EmptyState title="No campaigns yet" icon="tower">
                  Start your own below, or join one with the code your DM gave you.
                </EmptyState>
              </Paper>
            </div>
          )}
          {list.length > 0 && (
            // the cards share one even grid; the list keeps its semantics
            <ul role="list" className={styles.list}>
              {list.map((c, i) => (
                <li key={c.id} className={styles.lift} style={rise(i + 1)}>
                  <Paper texture="painted" className={styles.card} {...lean}>
                    <Link to={`/campaigns/${c.id}`} state={RESUME} className={styles.cardLink}>
                      <span className={styles.seal} aria-hidden="true">
                        {c.name.trim().charAt(0).toUpperCase()}
                      </span>
                      {isDm(c) && <Tag tone="wax">DM</Tag>}
                      <span className={styles.name}>{c.name}</span>
                      <span className={styles.cardMeta}>
                        <Tag>{`${c.rulesEdition} rules`}</Tag>
                      </span>
                      <span className={styles.open} aria-hidden="true">
                        Open ›
                      </span>
                    </Link>
                  </Paper>
                </li>
              ))}
            </ul>
          )}
        </div>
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

      {/* starting or joining a table is set apart from the tables themselves: its own heading, under a rule */}
      <Cell as="section" aria-labelledby="begin" className={styles.begin}>
        <h2 id="begin" className={styles.sectionTitle}>
          Start or join a table
        </h2>
        <div className={styles.beginForms}>
          <div className={styles.lift} style={rise(list.length + 2)}>
            <Paper as="section" texture="painted" aria-labelledby="new-campaign" className={styles.card}>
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
          </div>

          <div className={styles.lift} style={rise(list.length + 3)}>
            <Paper as="section" texture="painted" aria-labelledby="join-campaign" className={styles.card}>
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
          </div>
        </div>
      </Cell>
    </PageGrid>
  );
}
