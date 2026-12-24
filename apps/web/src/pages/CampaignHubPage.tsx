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
import { Band, Cell, Dice, IconLink, PageGrid, Paper, RibbonTabs, Toggle } from '../components/ui';
import { toDataError } from '../data/errors';
import { ClockWidget } from '../components/ClockWidget';
import { WeatherCard } from '../components/WeatherCard';
import { HAZARDS, type HazardKind } from '../data/hazardKinds';

// P6-10: the DM's Hazards panel loads only when it is opened, keeping it out of the main bundle
const HazardsPanel = lazy(() => import('../components/hazards/HazardsPanel').then(m => ({ default: m.HazardsPanel })));
import { useAuth } from '../auth/authContext';
import { useCharacters } from '../hooks/useCharacters';
import { useCampaign, useInviteCode } from '../hooks/useCampaigns';
import { useDmMode } from '../hooks/useDmMode';
import { useMembers } from '../hooks/useMembers';
import { useCalendar } from '../hooks/useCalendar';
import { calendarClock } from '../lib/gameClock';
import { usePlayerShell } from '../hooks/usePlayerShell';
import { useShowDmIndicator } from '../state/dmIndicator';
import { isResume, useLastTabStore } from '../state/lastTab';
import styles from './CampaignHubPage.module.css';
import { CalendarTab } from './hub/calendar/CalendarTab';
import { NotesTab } from './hub/notes/NotesTab';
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
  const { isDm, dmMode, setDmMode } = useDmMode(campaignId);
  const invite = useInviteCode(campaignId, dmMode);
  useShowDmIndicator(dmMode);
  // P4-11: coming from the list of campaigns, open the tab this person left; a plain address opens what it says
  const resuming = isResume(useLocation().state) && tab === undefined;
  // P6-10: a weather card's "Suggested hazard" link opens the Hazards panel with that hazard chosen
  const [search] = useSearchParams();
  const suggested = HAZARDS.find(h => h === search.get('hazard')) as HazardKind | undefined;
  const [hazardsOpen, setHazardsOpen] = useState(!!suggested);
  const [lastSuggested, setLastSuggested] = useState(suggested);
  if (suggested !== lastSuggested) {
    setLastSuggested(suggested);
    if (suggested) setHazardsOpen(true);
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
  // In DM mode the desk (invitation and clock) takes the right third of the grid, two rows tall; the DM's controls sit
  // under the chronicle. Without the desk the chronicle spans the page.
  const desk = dmMode;
  const compact = !!shell && tab !== undefined;

  return (
    <>
      <PageGrid className={styles.page}>
        <Cell>
          <IconLink to="/campaigns" end icon={ArrowLeft} className={styles.back}>
            All campaigns
          </IconLink>
        </Cell>

        {/* The chronicle spread: the campaign's title page, left-aligned on the grid. In the phone shell a tab opens on
            its own contents instead (P4-11): the title page stays on the campaign's own address. */}
        {compact ? (
          <h1 className="visually-hidden">{campaign.data.name}</h1>
        ) : (
          <Cell as="header" span={desk ? 8 : 12} spanMd={6} className={styles.spreadCell}>
            <Paper className={styles.spread}>
              <p className={styles.kicker}>The chronicle of</p>
              <h1 className={styles.name}>{campaign.data.name}</h1>
              <p aria-hidden="true" className={styles.ornament}>
                <span>✦</span>
              </p>
              <ul className={styles.chips} aria-label="About this campaign">
                <li>{`D&D 5e · ${campaign.data.rulesEdition} rules`}</li>
                <li>{memberLabel}</li>
                <li>{calendarClock(campaign.data.gameSeconds, calendar.data)}</li>
              </ul>
            </Paper>
            <Dice style={{ left: '-0.5rem', bottom: '-1.2rem', transform: 'rotate(-14deg)' }} />
          </Cell>
        )}

        {desk && (
          <Cell as="aside" span={4} spanMd={6} aria-label="DM desk" className={styles.desk}>
            <SealedInviteCard code={invite.data ?? null} loading={invite.isPending} error={invite.error} />
            <ClockWidget campaignId={campaignId} />
          </Cell>
        )}

        {isDm && (
          // the switches sit on parchment: ink text never goes straight onto the brick
          <Cell span={desk ? 8 : 12} spanMd={6} className={styles.rulesCell}>
            <Paper as="section" texture="flat" aria-label="DM controls" className={styles.rules}>
              <div className={styles.dmSwitch}>
                <Toggle checked={dmMode} onChange={setDmMode} label="DM mode" />
                <p className={styles.dmHint}>
                  {dmMode ? 'Switch off to see exactly what players see.' : 'You are previewing the player view.'}
                </p>
              </div>
              {dmMode && (
                <div className={styles.dmSwitch}>
                  <IconLink to={`/campaigns/${campaignId}/settings`} icon={Settings}>
                    Campaign settings
                  </IconLink>
                  <p className={styles.dmHint}>Members, the rules of your table, and the danger zone.</p>
                </div>
              )}
              {dmMode && (
                <div className={styles.dmSwitch}>
                  <IconLink to={`/campaigns/${campaignId}/combat/new`} icon={Swords}>
                    New encounter
                  </IconLink>
                  <p className={styles.dmHint}>Build a fight from the party and the library, and start it.</p>
                </div>
              )}
            </Paper>
          </Cell>
        )}

        {!compact && (
          <Cell>
            <Band
              items={[
                nextSession ? `Next session: ${nextSession}` : null,
                `In the world it is ${calendarClock(campaign.data.gameSeconds, calendar.data)}`,
              ]}
            />
          </Cell>
        )}

        {myCharacter && !compact && (
          <Cell>
            <WeatherCard campaignId={campaignId} characterId={myCharacter.id} suggestHazards={dmMode} />
          </Cell>
        )}

        {dmMode && (
          <Cell>
            <details className={styles.hazards} open={hazardsOpen} onToggle={e => setHazardsOpen(e.currentTarget.open)}>
              <summary>Hazards: falls, suffocation, cold, heat, thirst and hunger</summary>
              {hazardsOpen && (
                <Suspense fallback={<p>Loading the hazards…</p>}>
                  <HazardsPanel campaignId={campaignId} initial={suggested ?? 'fall'} />
                </Suspense>
              )}
            </details>
          </Cell>
        )}

        <Cell>
          <RibbonTabs
            aria-label="Campaign sections"
            tabs={dmMode ? [...TABS, HANDOUTS_TAB, LIBRARY_TAB] : [...TABS]}
            value={activeTab}
            onChange={id => navigate(`/campaigns/${campaignId}/${id}`)}
          />
          <Paper as="section" texture="flat" role="tabpanel" aria-label={tabLabel} className={styles.panel}>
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
            {activeTab === 'notes' && <NotesTab campaignId={campaignId} dmMode={dmMode} />}
            {activeTab === 'calendar' && <CalendarTab campaignId={campaignId} dmMode={dmMode} />}
            {activeTab === 'web' && (
              <div className={styles.webTab}>
                <p>Every NPC, place, faction and secret in the codex, and how they are tied together.</p>
                <IconLink to={`/campaigns/${campaignId}/graph`} icon={Waypoints}>
                  Open the relationship web
                </IconLink>
              </div>
            )}
            {activeTab === 'handouts' && <HandoutsTab campaignId={campaignId} />}
          </Paper>
        </Cell>
        <Cell as="p" aria-hidden="true" className={styles.motto}>
          What is hidden shall be found
        </Cell>
      </PageGrid>
    </>
  );
}
