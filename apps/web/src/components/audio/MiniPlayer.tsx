// P4-9: the small player in the bottom corner, on every screen. A DM plays music with it; a player has the same corner
// for task sounds and for what the DM says is playing.
import type { CSSProperties } from 'react';
import { Music, Pause, Play, SkipForward, SlidersHorizontal, Volume2, VolumeX } from 'lucide-react';
import { useMembers } from '../../hooks/useMembers';
import { useSlipUnderFooter } from '../../hooks/useSlipUnderFooter';
import { usePresence } from '../../hooks/useRealtime';
import { sceneName, useAudioPlayer } from '../../state/audioPlayer';
import { useAudioSettings } from '../../state/audioSettings';
import { ICON_PROPS, Paper } from '../ui';
import styles from './Audio.module.css';
import { TableMusic } from './TableMusic';

/** The title a DM at the table is sharing. Presence says who is who, so only a DM's entry counts. */
function useSharedTitle(campaignId: string | undefined): string | null {
  const people = usePresence();
  const members = useMembers(campaignId);
  const dms = new Set((members.data ?? []).filter(m => m.role === 'dm').map(m => m.userId));
  return people.find(p => dms.has(p.userId) && p.nowPlaying)?.nowPlaying ?? null;
}

interface MiniPlayerProps {
  campaignId: string | undefined;
  canPlayMusic: boolean;
  /** Only a DM shares table music; anyone may listen to it. */
  isDm?: boolean;
}

export function MiniPlayer({ campaignId, canPlayMusic, isDm = false }: MiniPlayerProps) {
  const { status, playlistId, playlists, track, toggle, next, setPanelOpen, panelOpen } = useAudioPlayer();
  const { minimised, change, volume, muted, setVolume, setMuted } = useAudioSettings();
  const sharedTitle = useSharedTitle(canPlayMusic ? undefined : campaignId);
  // folded, it slips behind the footer at the bottom of the page
  useSlipUnderFooter('[data-mini-player]', minimised);

  const playlist = playlists.find(p => p.id === playlistId);
  const title = (playlist && track !== null && playlist.tracks[track]?.title) || null;
  const scene = playlist ? sceneName(playlist) : null;
  const heading = canPlayMusic ? (scene ?? 'No music playing') : (sharedTitle ?? 'Sounds');
  const playing = status === 'playing';

  const playButton = canPlayMusic && playlist && (
    <button
      type="button"
      className={styles.control}
      aria-label={playing ? 'Pause music' : 'Play music'}
      onClick={() => void toggle()}
    >
      {playing ? <Pause {...ICON_PROPS} /> : <Play {...ICON_PROPS} />}
    </button>
  );

  return (
    <Paper
      as="section"
      texture="flat"
      aria-label="Sound"
      className={styles.mini}
      data-minimised={minimised}
      data-mini-player
    >
      <TableMusic campaignId={campaignId} isDm={isDm} minimised={minimised} />
      <div className={styles.miniHead}>
        <button
          type="button"
          className={styles.medallion}
          data-muted={muted.master}
          aria-expanded={!minimised}
          aria-label={minimised ? 'Open the player' : 'Minimise the player'}
          onClick={() => change({ minimised: !minimised })}
        >
          {muted.master ? <VolumeX {...ICON_PROPS} /> : <Music {...ICON_PROPS} />}
        </button>
        {(!minimised || playlist || sharedTitle) && (
          <p className={styles.now}>
            <span className={styles.scene}>{heading}</span>
            {!minimised && title && <span className={styles.track}>{title}</span>}
            {!minimised && sharedTitle && <span className={styles.track}>Now playing at the table</span>}
          </p>
        )}
        {playButton}
        {!minimised && canPlayMusic && playlist && (
          <button type="button" className={styles.control} aria-label="Next track" onClick={() => void next()}>
            <SkipForward {...ICON_PROPS} />
          </button>
        )}
      </div>
      {!minimised && (
        <div className={styles.miniFoot}>
          <button
            type="button"
            className={styles.control}
            aria-pressed={muted.master}
            aria-label="Mute all sound"
            onClick={() => setMuted('master', !muted.master)}
          >
            {muted.master ? <VolumeX {...ICON_PROPS} /> : <Volume2 {...ICON_PROPS} />}
          </button>
          <input
            type="range"
            aria-label="Volume"
            className={styles.slider}
            style={{ '--fill': `${Math.round(volume.master * 100)}%` } as CSSProperties}
            min={0}
            max={100}
            value={Math.round(volume.master * 100)}
            onChange={e => setVolume('master', Number(e.target.value) / 100)}
          />
          <button
            type="button"
            className={styles.control}
            aria-expanded={panelOpen}
            aria-label={canPlayMusic ? 'Music and sound settings' : 'Sound settings'}
            onClick={() => setPanelOpen(!panelOpen)}
          >
            <SlidersHorizontal {...ICON_PROPS} />
          </button>
        </div>
      )}
    </Paper>
  );
}
