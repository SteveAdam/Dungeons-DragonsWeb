// P4-1: the root layout. It stays mounted while the screens inside it change, so the header, the live connection, the
// toasts and the audio keep running across navigation.
import { DoorOpen, Menu, SlidersHorizontal, Swords } from 'lucide-react';
import { Link, Outlet, useMatch, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/authContext';
import { useLiveCampaign } from '../hooks/useLiveCampaign';
import { useMedia } from '../hooks/useMedia';
import { usePresence, useConnectionState } from '../hooks/useRealtime';
import styles from '../App.module.css';
import { AudioProvider } from './audio/AudioProvider';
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

function LiveCampaign({ campaignId }: { campaignId: string }) {
  const navigate = useNavigate();
  useLiveCampaign(campaignId, () => navigate('/campaigns', { replace: true }));
  return null;
}

function Presence() {
  return <HeaderPresence people={usePresence()} />;
}

function Connection() {
  const connection = useConnectionState();
  return connection && <ConnectionIndicator state={connection} />;
}

function HeaderActions({ campaignId }: { campaignId: string | undefined }) {
  const { session, signOut } = useAuth();
  const navigate = useNavigate();
  const phone = useMedia('phone');
  const live = session && campaignId;
  const campaigns = (
    <IconLink to="/campaigns" icon={Swords}>
      Campaigns
    </IconLink>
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

  // P4-11: one slim row on a phone. What must be one press away (messages, the pause button and the X-card, keeping the
  // screen on) is a row of icons; the rest is in the menu.
  if (phone) {
    return (
      <nav aria-label="Main" className={`${styles.nav} ${styles.phoneNav}`}>
        <span className={styles.iconRow}>
          <Connection />
          {live && <MessagesButton campaignId={campaignId} />}
          {live && <SafetyControls campaignId={campaignId} />}
          {live && <WakeLockToggle />}
        </span>
        <details className={styles.display}>
          <summary className={`${iconClasses.host} ${styles.menuButton}`} aria-label="Menu">
            <Menu {...ICON_PROPS} className={iconClasses.icon} />
          </summary>
          <div className={`${styles.displayMenu} ${styles.phoneMenu}`}>
            {live && <HeaderClock campaignId={campaignId} />}
            <DmModeIndicator />
            <Presence />
            {campaigns}
            <DisplaySettingsControls />
            {signOutButton}
          </div>
        </details>
      </nav>
    );
  }

  return (
    <nav aria-label="Main" className={styles.nav}>
      {live && <HeaderClock campaignId={campaignId} />}
      {live && <MessagesButton campaignId={campaignId} />}
      {live && <SafetyControls campaignId={campaignId} />}
      <DmModeIndicator />
      <Presence />
      <Connection />
      {live && <WakeLockToggle />}
      {campaigns}
      <details className={styles.display}>
        <summary className={iconClasses.host}>
          <SlidersHorizontal {...ICON_PROPS} className={iconClasses.icon} />
          Display
        </summary>
        <div className={styles.displayMenu}>
          <DisplaySettingsControls />
        </div>
      </details>
      {signOutButton}
    </nav>
  );
}

export function AppShell() {
  const { session } = useAuth();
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
        {session && campaignId && <SpotlightBanner campaignId={campaignId} />}
        <Outlet />
      </DeskFrame>
      {session && campaignId && <LiveCampaign campaignId={campaignId} />}
      {session && campaignId && <HandoutPopup campaignId={campaignId} />}
      {session && campaignId && <MessagePanel campaignId={campaignId} />}
      {session && campaignId && <DialogueLayer campaignId={campaignId} />}
      {session && campaignId && <PlayerNav campaignId={campaignId} />}
      <ToastRegion />
      <AudioProvider campaignId={campaignId} />
    </>
  );
}
