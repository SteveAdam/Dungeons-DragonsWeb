import {
  ArrowLeft,
  BookMarked,
  CalendarDays,
  Feather,
  Library,
  Map as MapIcon,
  Scroll,
  ScrollText,
  Settings,
  Swords,
  Tent,
  Users,
  Waypoints,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ErrorNotice } from '../components/ErrorNotice';
import { Band, Cell, IconLink, PageGrid, RibbonTabs } from '../components/ui';
import { toDataError } from '../data/errors';
import { ClockWidget } from '../components/ClockWidget';
import { WeatherCard } from '../components/WeatherCard';
import { HAZARDS, type HazardKind } from '../data/hazardKinds';

// P6-10: the DM's Hazards panel loads only when it is opened, keeping it out of the main bundle
// the Notes and Calendar tabs load when they are opened
const NotesTab = lazy(() => import('./hub/notes/NotesTab').then(m => ({ default: m.NotesTab })));
const CalendarTab = lazy(() => import('./hub/calendar/CalendarTab').then(m => ({ default: m.CalendarTab })));
const HazardsPanel = lazy(() => import('../components/hazards/HazardsPanel').then(m => ({ default: m.HazardsPanel })));
import { useAuth } from '../auth/authContext';
import { useCharacters } from '../hooks/useCharacters';
import { useCampaign, useInviteCode } from '../hooks/useCampaigns';
import { useDmMode } from '../hooks/useDmMode';
import { useMembers } from '../hooks/useMembers';
import { useCalendar } from '../hooks/useCalendar';
import { calendarClock } from '../lib/gameClock';
import { useMedia } from '../hooks/useMedia';
import { usePlayerShell } from '../hooks/usePlayerShell';
import { useShowDmIndicator } from '../state/dmIndicator';
import { isResume, useLastTabStore } from '../state/lastTab';
import styles from './CampaignHubPage.module.css';
import { CharactersTab } from './hub/CharactersTab';
import { CodexTab } from './hub/codex/CodexTab';
import { HandoutsTab } from './hub/handouts/HandoutsTab';
import { MapsTab } from './hub/MapsTab';
import { PartyTab } from './hub/party/PartyTab';
import { PeopleTab } from './hub/PeopleTab';
import { SealedInviteCard } from './hub/SealedInviteCard';

const TABS = [
  { id: 'maps', label: 'Maps', icon: MapIcon },
  { id: 'characters', label: 'Characters', icon: ScrollText },
  { id: 'party', label: 'Party', icon: Tent },
  { id: 'entities', label: 'Codex', icon: BookMarked },
  { id: 'notes', label: 'Notes', icon: Feather },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays },
  { id: 'web', label: 'Web', icon: Waypoints },
  { id: 'people', label: 'People', icon: Users },
] as const;
// P4-4: the DM's handouts library, a tab of the hub in DM mode only
const HANDOUTS_TAB = { id: 'handouts', label: 'Handouts', icon: Scroll } as const;
// the DM's library is a page of its own at /campaigns/:id/library, so the ribbon simply leads there
const LIBRARY_TAB = { id: 'library', label: 'Library', icon: Library };
type TabId = (typeof TABS)[number]['id'] | typeof HANDOUTS_TAB.id;
const isTab = (value: string | undefined): value is TabId =>
  value === HANDOUTS_TAB.id || TABS.some(t => t.id === value);

export function CampaignHubPage() {
  const { campaignId, tab } = useParams();
  const navigate = useNavigate();
  const campaign = useCampaign(campaignId);
  const calendar = useCalendar(campaignId);
  const { session } = useAuth();
  const characters = useCharacters(campaignId);
  const myCharacter = characters.data?.find(c => c.ownerId === session?.user.id);
  const members = useMembers(campaignId);
  const { isDm, dmMode } = useDmMode(campaignId);
  const invite = useInviteCode(campaignId, dmMode);
  useShowDmIndicator(dmMode);
  // P4-11: coming from the list of campaigns, open the tab this person left; a plain address opens what it says
  const resuming = isResume(useLocation().state) && tab === undefined;
  // P6-10: a weather card's "Suggested hazard" link opens the Hazards panel with that hazard chosen
  const [search] = useSearchParams();
  const suggested = HAZARDS.find(h => h === search.get('hazard')) as HazardKind | undefined;
  const [hazardsOpen, setHazardsOpen] = useState(!!suggested);
  const [lastSuggested, setLastSuggested] = useState(suggested);
  // on a phone the hazards sit in the chronicle's folded drawer, which a suggested hazard opens too
  const phone = useMedia('phone');
  const [moreOpen, setMoreOpen] = useState(!!suggested);
  if (suggested !== lastSuggested) {
    setLastSuggested(suggested);
    if (suggested) {
      setHazardsOpen(true);
      setMoreOpen(true);
    }
  }
  const { shell, pending: shellPending } = usePlayerShell(campaignId);
  const lastTab = useLastTabStore(s => (campaignId ? s.tabs[campaignId]?.hub : undefined));
  const remember = useLastTabStore(s => s.remember);
  useEffect(() => {
    if (campaignId && isTab(tab)) remember(campaignId, 'hub', tab);
  }, [campaignId, tab, remember]);

  if (!campaignId) return <Navigate to="/campaigns" replace />;
  if (tab !== undefined && !isTab(tab)) return <Navigate to={`/campaigns/${campaignId}/maps`} replace />;
  if (resuming && !shellPending) {
    if (shell) return <Navigate to={shell.links[shell.last]} replace />;
    if (isTab(lastTab)) return <Navigate to={`/campaigns/${campaignId}/${lastTab}`} replace />;
  }
  // the handouts tab is the DM's: anyone else (or the DM previewing the player view) lands on the maps
  const activeTab: TabId = isTab(tab) && (tab !== HANDOUTS_TAB.id || dmMode) ? tab : 'maps';

  if (campaign.isPending)
    return (
      <p role="status" className={styles.status}>
        Unrolling the chronicle…
      </p>
    );
  if (campaign.isError) {
    return (
      <PageGrid className={styles.page}>
        <Cell>
          <IconLink to="/campaigns" end icon={ArrowLeft} className={styles.back}>
            All campaigns
          </IconLink>
        </Cell>
        <Cell>
          <ErrorNotice
            error={campaign.error}
            onRetry={toDataError(campaign.error).kind === 'not-found' ? undefined : () => campaign.refetch()}
          />
        </Cell>
      </PageGrid>
    );
  }

  const memberLabel = members.isSuccess
    ? `${members.data.length} ${members.data.length === 1 ? 'member' : 'members'}`
    : members.isError
      ? 'members unavailable'
      : 'counting members…';
  const tabLabel = [...TABS, HANDOUTS_TAB].find(t => t.id === activeTab)?.label ?? '';

  const nextSession = campaign.data.nextSessionAt
    ? new Date(campaign.data.nextSessionAt).toLocaleString(undefined, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;
  // P4-11: in the phone shell a tab opens on its own contents; the title page stays on the campaign's own address
  const compact = !!shell && tab !== undefined;

  // the rest of the chronicle: on a phone it folds away under the header, so the chosen section shows without scrolling
  const chronicleMore = (
    <>
      {dmMode && (
        <div aria-label="DM desk" role="group" className={styles.desk}>
          <SealedInviteCard code={invite.data ?? null} loading={invite.isPending} error={invite.error} />
          <ClockWidget campaignId={campaignId} />
          <ul className={styles.dmLinks} aria-label="DM controls">
            <li>
              <IconLink to={`/campaigns/${campaignId}/settings`} icon={Settings}>
                Campaign settings
              </IconLink>
              <span className={styles.dmHint}>Members, the rules of your table, and the danger zone.</span>
            </li>
            <li>
              <IconLink to={`/campaigns/${campaignId}/combat/new`} icon={Swords}>
                New encounter
              </IconLink>
              <span className={styles.dmHint}>Build a fight from the party and the library, and start it.</span>
            </li>
          </ul>
        </div>
      )}
      {isDm && !dmMode && (
        <p className={styles.dmHint}>You are previewing the player view. Switch DM mode on to see it all.</p>
      )}

      {myCharacter && <WeatherCard campaignId={campaignId} characterId={myCharacter.id} suggestHazards={dmMode} />}

      {dmMode && (
        <details className={styles.hazards} open={hazardsOpen} onToggle={e => setHazardsOpen(e.currentTarget.open)}>
          <summary>Hazards: falls, suffocation, cold, heat, thirst and hunger</summary>
          {hazardsOpen && (
            <Suspense fallback={<p>Loading the hazards…</p>}>
              <HazardsPanel campaignId={campaignId} initial={suggested ?? 'fall'} />
            </Suspense>
          )}
        </details>
      )}
    </>
  );
  const hasMore = dmMode || isDm || !!myCharacter;

  return (
    <>
      <PageGrid className={styles.page}>
        <Cell>
          <IconLink to="/campaigns" end icon={ArrowLeft} className={styles.back}>
            All campaigns
          </IconLink>
        </Cell>

        {/* The campaign journal: a leather cover open on two pages, the chronicle on the left and the chosen section on
            the right, with cloth bookmarks down its side (only their icons on narrower screens). */}
        <Cell className={styles.journalCell}>
          {compact && <h1 className="visually-hidden">{campaign.data.name}</h1>}
          <div className={`${styles.journal} ${compact ? styles.single : ''}`}>
            <span aria-hidden="true" className={styles.ribbon} />
            <RibbonTabs
              aria-label="Campaign sections"
              variant="bookmark"
              orientation="vertical"
              className={styles.marks}
              tabs={dmMode ? [...TABS, HANDOUTS_TAB, LIBRARY_TAB] : [...TABS]}
              value={activeTab}
              onChange={id => navigate(`/campaigns/${campaignId}/${id}`)}
            />
            <div className={styles.pages}>
              {!compact && (
                <section
                  aria-label="The chronicle"
                  className={`${styles.leaf} ${styles.left} ${phone ? styles.head : ''}`}
                >
                  <p className={styles.kicker}>The chronicle of</p>
                  <h1 className={styles.name}>{campaign.data.name}</h1>
                  <ul className={styles.chips} aria-label="About this campaign">
                    <li>{`D&D 5e · ${campaign.data.rulesEdition} rules`}</li>
                    <li>{memberLabel}</li>
                    <li>{calendarClock(campaign.data.gameSeconds, calendar.data)}</li>
                  </ul>
                  <Band
                    items={[
                      nextSession ? `Next session: ${nextSession}` : null,
                      phone ? null : `In the world it is ${calendarClock(campaign.data.gameSeconds, calendar.data)}`,
                    ]}
                  />

                  {phone
                    ? hasMore && (
                        <details
                          className={styles.more}
                          open={moreOpen}
                          onToggle={e => setMoreOpen(e.currentTarget.open)}
                        >
                          <summary>{dmMode ? 'DM desk and hazards' : 'More of the chronicle'}</summary>
                          {chronicleMore}
                        </details>
                      )
                    : chronicleMore}
                  {!phone && (
                    <p aria-hidden="true" className={styles.folio}>
                      ✦
                    </p>
                  )}
                </section>
              )}

              <section role="tabpanel" aria-label={tabLabel} className={`${styles.leaf} ${styles.right}`}>
                <p className={styles.kicker}>Section</p>
                <h2 className={styles.section}>{tabLabel}</h2>
                {activeTab === 'maps' && <MapsTab campaignId={campaignId} includeHidden={dmMode} />}
                {activeTab === 'characters' && <CharactersTab campaignId={campaignId} />}
                {activeTab === 'party' && (
                  <>
                    <PartyTab campaignId={campaignId} dmMode={dmMode} />
                    <IconLink to={`/campaigns/${campaignId}/combats`} icon={Swords}>
                      Past combats
                    </IconLink>
                  </>
                )}
                {activeTab === 'entities' && <CodexTab campaignId={campaignId} dmMode={dmMode} />}
                {activeTab === 'people' && <PeopleTab campaignId={campaignId} canManage={dmMode} />}
                {(activeTab === 'notes' || activeTab === 'calendar') && (
                  <Suspense fallback={<p role="status">Turning the page…</p>}>
                    {activeTab === 'notes' ? (
                      <NotesTab campaignId={campaignId} dmMode={dmMode} />
                    ) : (
                      <CalendarTab campaignId={campaignId} dmMode={dmMode} />
                    )}
                  </Suspense>
                )}
                {activeTab === 'web' && (
                  <div className={styles.webTab}>
                    <p>Every NPC, place, faction and secret in the codex, and how they are tied together.</p>
                    <IconLink to={`/campaigns/${campaignId}/graph`} icon={Waypoints}>
                      Open the relationship web
                    </IconLink>
                  </div>
                )}
                {activeTab === 'handouts' && <HandoutsTab campaignId={campaignId} />}
              </section>
              {!compact && <span aria-hidden="true" className={styles.spine} />}
            </div>
          </div>
        </Cell>
        <Cell as="p" aria-hidden="true" className={styles.motto}>
          What is hidden shall be found
        </Cell>
      </PageGrid>
    </>
  );
}
