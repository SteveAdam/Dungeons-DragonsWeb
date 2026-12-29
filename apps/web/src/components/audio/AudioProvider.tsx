// P4-9: the audio, mounted once in the app shell and outside every route, so it carries on across navigation. It holds
// the two <audio> elements and joins the player to the rest of the app: whose settings apply, the live events that make
// a sound, the system's media controls, and the title the table sees when the DM shares it.
import { lazy, Suspense, useEffect, useRef } from 'react';
import { useAuth } from '../../auth/authContext';
import { useMyRole } from '../../hooks/useMembers';
import { useRealtime, useRealtimeEvent } from '../../hooks/useRealtime';
import type { EventMeta, RealtimeEvent } from '../../lib/realtime';
import { audioEngine, sceneName, soundOut, useAudioPlayer } from '../../state/audioPlayer';
import { mixOf, useAudioSettings } from '../../state/audioSettings';
import { MiniPlayer } from './MiniPlayer';

const SoundPanel = lazy(() => import('./SoundPanel'));

function useTaskSounds(me: string | undefined) {
  const hear = (event: RealtimeEvent, meta: EventMeta) =>
    void soundOut({ type: 'live', event, mine: meta.sender === me });
  useRealtimeEvent('reveal', (payload, meta) => hear({ type: 'reveal', payload }, meta));
  useRealtimeEvent('fog_stroke', (payload, meta) => hear({ type: 'fog_stroke', payload }, meta));
  useRealtimeEvent('turn', (payload, meta) => hear({ type: 'turn', payload }, meta));
  useRealtimeEvent('pause', (payload, meta) => hear({ type: 'pause', payload }, meta));
  useRealtimeEvent('handout', (payload, meta) => hear({ type: 'handout', payload }, meta));
  useRealtimeEvent('message', (payload, meta) => hear({ type: 'message', payload }, meta));
}

/** The title and the buttons on the lock screen, the keyboard's media keys and the browser's own media menu. */
function useMediaSession(title: string | null, album: string | null, status: 'stopped' | 'playing' | 'paused') {
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const session = navigator.mediaSession;
    session.metadata = title ? new MediaMetadata({ title, album: album ?? '', artist: 'DM Manager' }) : null;
    session.playbackState = status === 'stopped' ? 'none' : status;
  }, [title, album, status]);
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const session = navigator.mediaSession;
    const player = useAudioPlayer.getState;
    const toggle = () => void player().toggle();
    session.setActionHandler('play', toggle);
    session.setActionHandler('pause', toggle);
    session.setActionHandler('nexttrack', () => void player().next());
    return () => {
      for (const action of ['play', 'pause', 'nexttrack'] as const) session.setActionHandler(action, null);
    };
  }, []);
}

export function AudioProvider({ campaignId }: { campaignId: string | undefined }) {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const role = useMyRole(campaignId);
  const isDm = role.data === 'dm';
  const realtime = useRealtime();
  const slot = useRef<HTMLDivElement>(null);

  // the engine made the elements and keeps them; being on the page only makes them visible to developer tools
  useEffect(() => slot.current?.append(...audioEngine.elements), []);

  useEffect(() => {
    useAudioSettings.getState().loadFor(userId);
    void useAudioPlayer.getState().load(userId);
  }, [userId]);
  useEffect(() => useAudioSettings.getState().setIsDm(isDm), [isDm]);

  const volume = useAudioSettings(s => s.volume);
  const muted = useAudioSettings(s => s.muted);
  useEffect(() => audioEngine.setMix(mixOf({ volume, muted })), [volume, muted]);

  const status = useAudioPlayer(s => s.status);
  const playlist = useAudioPlayer(s => s.playlists.find(p => p.id === s.playlistId));
  const track = useAudioPlayer(s => s.track);
  const panelOpen = useAudioPlayer(s => s.panelOpen);
  const title = (playlist && track !== null && playlist.tracks[track]?.title) || null;
  useMediaSession(title, playlist ? sceneName(playlist) : null, status);
  useTaskSounds(session?.user.id);

  const share = useAudioSettings(s => s.shareNowPlaying);
  const shared = isDm && share && status === 'playing' ? title : null;
  useEffect(() => realtime?.setNowPlaying(shared), [realtime, shared]);

  return (
    <>
      <div ref={slot} data-testid="audio-slot" hidden />
      {/* a DM's music goes on outside the campaign, and so does the way to stop it */}
      {session && (role.data || playlist) && (
        <>
          <MiniPlayer campaignId={campaignId} canPlayMusic={isDm || !!playlist} isDm={isDm} />
          {panelOpen && (
            <Suspense fallback={null}>
              <SoundPanel campaignId={isDm ? campaignId : undefined} canPlayMusic={isDm || !!playlist} />
            </Suspense>
          )}
        </>
      )}
    </>
  );
}
