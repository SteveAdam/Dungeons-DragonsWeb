// P4-1: the root layout. It stays mounted while the screens inside it change, so the header, the live connection, the
// toasts and the audio keep running across navigation.
import { lazy, Suspense } from 'react';
import { ChevronDown, DoorOpen, Menu, SlidersHorizontal, Swords } from 'lucide-react';
import { Link, Outlet, useMatch, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/authContext';
import { useLiveCampaign } from '../hooks/useLiveCampaign';
import { usePartyGroups } from '../hooks/useHere';
import { useMedia } from '../hooks/useMedia';
import { useMembers } from '../hooks/useMembers';
import { useMenuDismiss } from '../hooks/useMenuDismiss';
import { usePresence, useConnectionState } from '../hooks/useRealtime';
import { groupPresence } from '../lib/presenceGroups';
import styles from '../App.module.css';
import { AudioProvider } from './audio/AudioProvider';
import { ConnectionBudgetWarning, ConnectionMeter } from './connections/ConnectionBudget';
import { ConnectionIndicator } from './ConnectionIndicator';
import { DisplaySettingsControls } from './DisplaySettingsControls';
import { DmModeIndicator } from './DmModeIndicator';
import { DialogueLayer } from './dialogue/DialogueLayer';
import { HandoutPopup } from './handouts/HandoutPopup';
import { MessagePanel } from './messages/MessagePanel';
import { MessagesButton } from './messages/MessagesButton';
import { PlayerNav } from './player/PlayerNav';
import { PauseBanner } from './safety/PauseBanner';
import { SafetyControls } from './safety/SafetyControls';
import { HeaderClock } from './HeaderClock';
import { HeaderPresence } from './PresenceList';
import { SpotlightBanner } from './SpotlightBanner';
import { SrdAttribution } from './SrdAttribution';
import { ToastRegion } from './ToastRegion';
import { WakeLockToggle } from './WakeLockToggle';
import { DeskFrame, GameIcon, ICON_PROPS, IconLink, iconClasses } from './ui';

// a constant condition, so that a production build has neither the panel nor its code
const Diagnostics = import.meta.env.DEV ? lazy(() => import('./Diagnostics')) : null;
// P7-2: development and staging builds only, to check the error tracker
const TestErrorButton =
  import.meta.env.DEV || import.meta.env.VITE_APP_ENV === 'staging' ? lazy(() => import('./TestErrorButton')) : null;
// P6-6: a player's path news as toasts, loaded on its own
const PathNoticeListener = lazy(() => import('./paths/PathNoticeListener'));
// P6-8: injuries applied and mended, and the DM's cure prompts
const InjuryListener = lazy(() => import('./injuries/InjuryListener'));

function LiveCampaign({ campaignId }: { campaignId: string }) {
  const navigate = useNavigate();
  useLiveCampaign(campaignId, () => navigate('/campaigns', { replace: true }));
  return null;
}

function Presence({ campaignId }: { campaignId: string }) {
  const people = usePresence();
  const members = useMembers(campaignId);
  const groups = usePartyGroups(campaignId, people.length > 0);
  return (
    <HeaderPresence people={people} groups={groupPresence(people, groups.data ?? [], members.data ?? [])}>
      <ConnectionMeter campaignId={campaignId} />
    </HeaderPresence>
  );
}

function Connection() {
  const connection = useConnectionState();
  return connection && <ConnectionIndicator state={connection} />;
}

function HeaderActions({ campaignId }: { campaignId: string | undefined }) {
  const { session, signOut } = useAuth();
  const navigate = useNavigate();
  const compact = useMedia('below-wide');
  const live = session && campaignId;
  const campaigns = (
    <IconLink to="/campaigns" end icon={Swords} className={styles.navButton}>
      Campaigns
    </IconLink>
  );
  const diagnostics = (
    <>
      {live && Diagnostics && (
        <Suspense fallback={null}>
          <Diagnostics />
        </Suspense>
      )}
      {TestErrorButton && (
        <Suspense fallback={null}>
          <TestErrorButton />
        </Suspense>
      )}
    </>
  );
  const signOutButton = session && (
    <button
      type="button"
      className={`${styles.signOut} ${iconClasses.host}`}
      onClick={async () => {
        await signOut();
        navigate('/login');
      }}
    >
      <DoorOpen {...ICON_PROPS} className={iconClasses.icon} />
      Sign out
    </button>
  );

  const initial = (session?.user.email ?? '?').charAt(0).toUpperCase();
  // the session plate: everything about the live table, always in the bar
  const sessionPlate = live && (
    <div role="group" aria-label="This session" className={styles.plate}>
      <HeaderClock campaignId={campaignId} />
      <span className={styles.plateCell}>
        <Presence campaignId={campaignId} />
      </span>
      <span className={styles.iconRow}>
        <Connection />
        <MessagesButton campaignId={campaignId} />
        <SafetyControls campaignId={campaignId} />
        <WakeLockToggle />
      </span>
    </div>
  );

  // Narrower than the whole row (P4-11 on a phone, and up to `wide`): the session plate and the DM's switch stay in the
  // bar, because they are what the table needs one press away; Campaigns, Display and the account fold into the menu.
  if (compact) {
    return (
      <nav aria-label="Main" className={`${styles.nav} ${styles.compactNav}`}>
        {sessionPlate}
        <DmModeIndicator />
        <details data-menu className={styles.display}>
          <summary className={`${iconClasses.host} ${styles.menuButton}`} aria-label="Menu">
            <Menu {...ICON_PROPS} className={iconClasses.icon} />
          </summary>
          <div className={`${styles.displayMenu} ${styles.card} ${styles.phoneMenu}`}>
            {campaigns}
            <p className={styles.cardTitle}>Display</p>
            <DisplaySettingsControls />
            {diagnostics}
            {session && (
              <>
                <p className={styles.cardTitle}>Signed in</p>
                <p className={styles.who}>{session.user.email}</p>
              </>
            )}
            {signOutButton}
          </div>
        </details>
      </nav>
    );
  }

  // One row: the session plate (everything about the live table), the DM's switch, then the way back to the campaigns,
  // the Display menu and your portrait. The menus close on a press outside them or Escape (useMenuDismiss).
  return (
    <nav aria-label="Main" className={styles.nav}>
      {sessionPlate}
      <DmModeIndicator />
      <span aria-hidden="true" className={styles.divider} />
      {campaigns}
      <details data-menu className={styles.display}>
        <summary className={`${iconClasses.host} ${styles.navButton}`}>
          <SlidersHorizontal {...ICON_PROPS} className={iconClasses.icon} />
          Display
          <ChevronDown {...ICON_PROPS} className={styles.chevron} />
        </summary>
        <div className={`${styles.displayMenu} ${styles.card}`}>
          <p className={styles.cardTitle}>Display</p>
          <DisplaySettingsControls />
          {diagnostics}
        </div>
      </details>
      {session && (
        <details data-menu className={styles.display}>
          <summary className={styles.account} aria-label="Your account">
            <span aria-hidden="true" className={styles.accountSeal}>
              {initial}
            </span>
            <ChevronDown {...ICON_PROPS} className={styles.chevron} />
          </summary>
          <div className={`${styles.displayMenu} ${styles.card} ${styles.accountMenu}`}>
            <p className={styles.cardTitle}>Signed in</p>
            <p className={styles.who}>{session.user.email}</p>
            {signOutButton}
          </div>
        </details>
      )}
    </nav>
  );
}

export function AppShell() {
  const { session } = useAuth();
  useMenuDismiss();
  const campaignId = useMatch('/campaigns/:campaignId/*')?.params.campaignId;
  // on a phone the header's one row is for the campaign's own buttons
  const iconOnly = useMedia('phone') && !!campaignId;
  return (
    <>
      <DeskFrame
        brand={
          <Link to="/">
            <GameIcon name="d20" size="1.2rem" />
            <span className={iconOnly ? 'visually-hidden' : undefined}>D&D MANAGER</span>
          </Link>
        }
        actions={<HeaderActions campaignId={campaignId} />}
        footer={<SrdAttribution />}
      >
        {session && campaignId && <PauseBanner campaignId={campaignId} />}
        {session && campaignId && <ConnectionBudgetWarning campaignId={campaignId} />}
        {session && campaignId && <SpotlightBanner campaignId={campaignId} />}
        <Outlet />
      </DeskFrame>
      {session && campaignId && <LiveCampaign campaignId={campaignId} />}
      {session && campaignId && <HandoutPopup campaignId={campaignId} />}
      {session && campaignId && <MessagePanel campaignId={campaignId} />}
      {session && campaignId && <DialogueLayer campaignId={campaignId} />}
      {session && campaignId && <PlayerNav campaignId={campaignId} />}
      {session && campaignId && (
        <Suspense fallback={null}>
          <PathNoticeListener campaignId={campaignId} />
          <InjuryListener campaignId={campaignId} />
        </Suspense>
      )}
      <ToastRegion />
      <AudioProvider campaignId={campaignId} />
    </>
  );
}
