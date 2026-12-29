// Shared table music: a DM shares a YouTube video or playlist, and each person who chooses to listen plays it in a
// visible YouTube player, kept in step with the DM's. YouTube's rules (read 2026-12-29): the player stays on screen at
// 200 by 200 pixels or more with nothing over it, is never audio-only, and starts only when that person asks to listen.
// The DM's own player is the one that leads: what they play, pause, seek or skip is shared with the table.
import { MonitorPlay, Square, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { TableMusicRead } from '../../data/tableMusic';
import { useListening, useSetTableMusic, useStopTableMusic, useTableMusic } from '../../hooks/useTableMusic';
import {
  DRIFT_SECONDS,
  expectedPosition,
  parseYouTubeLink,
  sameSource,
  type TableMusicState,
} from '../../lib/tableMusic';
import { loadYouTubeApi, YOUTUBE_ORIGIN, YT_STATE, type YTPlayer } from '../../lib/youtubeApi';
import { useAudioPlayer } from '../../state/audioPlayer';
import { useAudioSettings } from '../../state/audioSettings';
import { ICON_PROPS } from '../ui';
import styles from './Audio.module.css';

/** How often a listening browser checks it is still in step. */
const CHECK_MS = 3000;

const ERRORS: Record<number, string> = {
  2: 'That link does not point at a video YouTube can play.',
  5: 'YouTube could not play this video in the browser.',
  100: 'That video is gone or private.',
  101: 'Its owner does not allow it to be played outside YouTube.',
  150: 'Its owner does not allow it to be played outside YouTube.',
};

type Source = Pick<TableMusicState, 'videoId' | 'playlistId' | 'index'>;

/** Starts what the state plays, at the place it should be now: playing, or ready to play when paused. */
function load(player: YTPlayer, state: TableMusicState, at: number) {
  const startSeconds = Math.floor(at);
  if (state.playlistId) {
    const options = { list: state.playlistId, listType: 'playlist' as const, index: state.index, startSeconds };
    if (state.playing) player.loadPlaylist(options);
    else player.cuePlaylist(options);
  } else if (state.videoId) {
    const options = { videoId: state.videoId, startSeconds };
    if (state.playing) player.loadVideoById(options);
    else player.cueVideoById(options);
  }
}

/** What a state plays, as one string: an error belongs to that, and a new choice clears it. */
const sourceKey = (state: TableMusicState | null) =>
  state ? `${state.videoId ?? ''} ${state.playlistId ?? ''} ${state.index}` : '';

interface FrameProps {
  read: TableMusicRead;
  lead: boolean;
  onLead: (change: { playing: boolean; position: number; index: number }) => void;
}

/** The visible YouTube player. A DM's leads; everyone else's follows. */
function YouTubeFrame({ read, lead, onLead }: FrameProps) {
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const loaded = useRef<Source | null>(null);
  const latest = useRef(read);
  const leadRef = useRef(onLead);
  // an error belongs to the state it happened with: a new choice clears it
  const [failure, setFailure] = useState<{ message: string; source: string } | null>(null);
  const [unreachable, setUnreachable] = useState<string | null>(null);
  const error = unreachable ?? (failure && failure.source === sourceKey(read.state) ? failure.message : null);
  const setError = (message: string) => setFailure({ message, source: sourceKey(latest.current.state) });
  const volume = useAudioSettings(s => s.volume);
  const muted = useAudioSettings(s => s.muted);

  useEffect(() => {
    latest.current = read;
    leadRef.current = onLead;
  });

  const now = () => Date.now() + latest.current.skewMs;

  /** A follower catches up with the state; a leader only loads something new (another DM changed it). */
  const follow = () => {
    const p = player.current;
    const state = latest.current.state;
    if (!p || !state) return;
    const at = expectedPosition(state, now());
    if (!loaded.current || !sameSource(loaded.current, state)) {
      loaded.current = { videoId: state.videoId, playlistId: state.playlistId, index: state.index };
      load(p, state, at);
      return;
    }
    if (lead) return;
    const playerState = p.getPlayerState();
    if (Math.abs(p.getCurrentTime() - at) > DRIFT_SECONDS) p.seekTo(at, true);
    if (state.playing && playerState !== YT_STATE.playing && playerState !== YT_STATE.buffering) p.playVideo();
    if (!state.playing && playerState === YT_STATE.playing) p.pauseVideo();
  };

  /** The leader tells the table what its player is doing, when that is not what the table already has. */
  const share = (playing: boolean) => {
    const p = player.current;
    const state = latest.current.state;
    if (!p || !state) return;
    const position = p.getCurrentTime();
    const index = state.playlistId ? Math.max(0, p.getPlaylistIndex()) : 0;
    if (loaded.current) loaded.current = { ...loaded.current, index };
    const drift = Math.abs(expectedPosition(state, now()) - position);
    if (playing === state.playing && index === state.index && drift <= DRIFT_SECONDS) return;
    leadRef.current({ playing, position, index });
  };

  useEffect(() => {
    let gone = false;
    const element = document.createElement('div');
    host.current?.append(element);
    loadYouTubeApi()
      .then(YT => {
        if (gone) return;
        player.current = new YT.Player(element, {
          width: '100%',
          height: '100%',
          host: YOUTUBE_ORIGIN,
          playerVars: {
            playsinline: 1,
            rel: 0,
            // the table follows the DM, so only the DM has the player's controls
            controls: lead ? 1 : 0,
            disablekb: lead ? 0 : 1,
            origin: window.location.origin,
          },
          events: {
            onReady: () => follow(),
            onError: e => setError(ERRORS[e.data] ?? 'YouTube could not play this.'),
            onStateChange: e => {
              if (!lead) return;
              if (e.data === YT_STATE.playing) share(true);
              else if (e.data === YT_STATE.paused || e.data === YT_STATE.ended) share(false);
            },
          },
        });
      })
      .catch((e: unknown) => setUnreachable(e instanceof Error ? e.message : 'YouTube could not be reached.'));
    return () => {
      gone = true;
      player.current?.destroy();
      player.current = null;
      loaded.current = null;
      element.remove();
    };
    // one player for as long as this person listens; changes reach it through the refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead]);

  // a new state: catch up at once
  useEffect(() => {
    follow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [read]);

  // and keep in step: a follower drifts, a leader may seek or skip without pausing
  useEffect(() => {
    const timer = window.setInterval(() => {
      const p = player.current;
      if (!p) return;
      if (lead) share(p.getPlayerState() === YT_STATE.playing);
      else follow();
    }, CHECK_MS);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead]);

  useEffect(() => {
    const p = player.current;
    if (!p) return;
    if (muted.master || muted.music) p.mute();
    else {
      p.unMute();
      p.setVolume(Math.round(volume.master * volume.music * 100));
    }
  }, [volume, muted, read]);

  return (
    <>
      <div ref={host} className={styles.video} data-testid="youtube-player" />
      {error && (
        <p role="alert" className={styles.musicError}>
          {error}
        </p>
      )}
    </>
  );
}

function ShareForm({ campaignId, onDone }: { campaignId: string; onDone: () => void }) {
  const set = useSetTableMusic(campaignId);
  const listen = useListening(s => s.listen);
  const [problem, setProblem] = useState<string | null>(null);
  const linkId = useId();
  const nameId = useId();

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const target = parseYouTubeLink(String(form.get('link') ?? ''));
    if (!target) {
      setProblem('Paste a link to a YouTube video or playlist.');
      return;
    }
    const label = String(form.get('label') ?? '').trim() || null;
    // the DM's own music stops: one thing plays at the table
    const local = useAudioPlayer.getState();
    if (local.status === 'playing') void local.toggle();
    // this click is what lets the DM's browser start the music
    listen(campaignId);
    // mutateAsync, not mutate's own callbacks: the 'music' event can land before the reply and move this form to
    // another place in the tree, and a mutate callback is dropped once the form that asked has unmounted
    set
      .mutateAsync({ ...target, label, playing: true, position: target.start })
      .then(onDone, () => setProblem('The music could not be shared. Try again.'));
  };

  return (
    <form className={styles.shareForm} onSubmit={submit} aria-label="Share YouTube music">
      <label htmlFor={linkId}>YouTube link</label>
      <input
        id={linkId}
        name="link"
        type="url"
        inputMode="url"
        required
        placeholder="https://www.youtube.com/watch?v=…"
        aria-invalid={problem ? true : undefined}
      />
      <label htmlFor={nameId}>Name for the table (optional)</label>
      <input id={nameId} name="label" maxLength={120} placeholder="Tavern at night" />
      {problem && (
        <p role="alert" className={styles.musicError}>
          {problem}
        </p>
      )}
      <div className={styles.shareActions}>
        <button type="submit" className={styles.musicButton} disabled={set.isPending}>
          Play for the table
        </button>
        <button type="button" className={styles.control} aria-label="Close" onClick={onDone}>
          <X {...ICON_PROPS} />
        </button>
      </div>
    </form>
  );
}

/**
 * While the YouTube player shows, how far its mini player reaches up from the bottom of the window, as
 * --table-music-top on the page, so the sound panel stops above it: nothing may cover YouTube's player.
 */
function useKeepClear() {
  const [element, setElement] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const box = element?.closest('section') ?? element;
    if (!box) return;
    const root = document.documentElement;
    const measure = () =>
      root.style.setProperty('--table-music-top', `${window.innerHeight - box.getBoundingClientRect().top}px`);
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(box);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      root.style.removeProperty('--table-music-top');
    };
  }, [element]);
  return setElement;
}

interface TableMusicProps {
  campaignId: string | undefined;
  isDm: boolean;
  /** The mini player is folded: the way to share is hidden, but a player already listening stays on screen. */
  minimised: boolean;
}

export function TableMusic({ campaignId, isDm, minimised }: TableMusicProps) {
  const music = useTableMusic(campaignId);
  const listening = useListening(s => (campaignId !== undefined && s.campaignId === campaignId ? true : false));
  const listen = useListening(s => s.listen);
  const set = useSetTableMusic(campaignId ?? '');
  const stop = useStopTableMusic(campaignId ?? '');
  const [sharing, setSharing] = useState(false);
  const read = music.data;
  const state = read?.state ?? null;

  // when music that was playing stops, nobody keeps listening: starting it again asks again
  const hadMusic = useRef(false);
  const keepClear = useKeepClear();
  useEffect(() => {
    if (state) hadMusic.current = true;
    else if (hadMusic.current) {
      hadMusic.current = false;
      listen(null);
    }
  }, [state, listen]);

  if (!campaignId) return null;
  const name = state?.label ?? 'music';

  const form = sharing && isDm && <ShareForm campaignId={campaignId} onDone={() => setSharing(false)} />;

  if (!state || !read || (!listening && form)) {
    if (form) return form;
    if (!isDm || minimised) return null;
    return (
      <button type="button" className={styles.musicButton} onClick={() => setSharing(true)}>
        <MonitorPlay {...ICON_PROPS} />
        Share YouTube music
      </button>
    );
  }

  if (!listening) {
    return (
      <div className={styles.musicInvite}>
        <p className={styles.track}>{isDm ? `Table music: ${name}` : `The DM is playing ${name} for the table`}</p>
        <button type="button" className={styles.musicButton} onClick={() => listen(campaignId)}>
          <MonitorPlay {...ICON_PROPS} />
          {isDm ? 'Open the table music' : 'Listen'}
        </button>
      </div>
    );
  }

  return (
    <div className={styles.music} ref={keepClear}>
      <YouTubeFrame
        read={read}
        lead={isDm}
        onLead={change =>
          set.mutate({
            videoId: state.videoId,
            playlistId: state.playlistId,
            label: state.label,
            ...change,
          })
        }
      />
      {form || (
        <div className={styles.musicBar}>
          <p className={styles.track}>{state.label ?? 'Table music'}</p>
          {isDm ? (
            <>
              <button type="button" className={styles.musicButton} onClick={() => setSharing(true)}>
                Change
              </button>
              <button
                type="button"
                className={styles.control}
                aria-label="Stop the music for everyone"
                onClick={() => stop.mutate()}
              >
                <Square {...ICON_PROPS} />
              </button>
            </>
          ) : (
            <button type="button" className={styles.control} aria-label="Stop listening" onClick={() => listen(null)}>
              <X {...ICON_PROPS} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
