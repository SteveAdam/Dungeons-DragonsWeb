// P4-9: the drawer behind the mini player. A DM has the music library (folders as playlists, scenes) and the settings;
// a player has the settings for task sounds.
import { FolderPlus, Pause, Play, Star, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useMaps } from '../../hooks/useMaps';
import { useRegions } from '../../hooks/useRegions';
import { MAX_CROSSFADE_SECONDS } from '../../lib/audio/crossfade';
import type { Mix } from '../../lib/audio/engine';
import { canPickFolders, type StoredPlaylist } from '../../lib/audio/library';
import { durationText, type PlaylistKind, type RepeatMode, type Scene } from '../../lib/audio/playlist';
import { TASK_SOUND_NAMES, TASK_SOUNDS } from '../../lib/audio/taskSounds';
import { audioEngine, sceneName, useAudioPlayer } from '../../state/audioPlayer';
import { taskSoundsOn, useAudioSettings } from '../../state/audioSettings';
import { Button, ICON_PROPS, iconClasses, Input, Paper, RibbonTabs, Toggle } from '../ui';
import styles from './Audio.module.css';

function AddMusic() {
  const addFolder = useAudioPlayer(s => s.addFolder);
  const addFiles = useAudioPlayer(s => s.addFiles);
  if (canPickFolders()) {
    return (
      <Button onClick={() => void addFolder()}>
        <FolderPlus {...ICON_PROPS} /> Add a folder
      </Button>
    );
  }
  return (
    <label className={styles.field}>
      Add a folder
      <input
        type="file"
        multiple
        accept="audio/*"
        // a whole folder where the browser can do that; single files elsewhere
        {...{ webkitdirectory: '' }}
        className={styles.fileInput}
        onChange={e => {
          void addFiles([...(e.target.files ?? [])]);
          e.target.value = '';
        }}
      />
      <small>This browser cannot remember folders, so you will pick yours again after a reload.</small>
    </label>
  );
}

/** Where a scene belongs: a map of the open campaign, or one region of it. */
function SceneLinkFields({
  scene,
  campaignId,
  onChange,
}: {
  scene: Scene;
  campaignId: string;
  onChange: (s: Scene) => void;
}) {
  const link = scene.link?.campaignId === campaignId ? scene.link : null;
  const maps = useMaps(campaignId, true);
  const regions = useRegions(link?.mapId, true);
  const mapName = maps.data?.find(m => m.id === link?.mapId)?.name;
  return (
    <>
      <label className={styles.field}>
        Offer it on this map
        <select
          className={styles.select}
          value={link?.mapId ?? ''}
          onChange={e => {
            const map = maps.data?.find(m => m.id === e.target.value);
            onChange({ ...scene, link: map ? { campaignId, mapId: map.id, regionId: null, label: map.name } : null });
          }}
        >
          <option value="">Nowhere</option>
          {(maps.data ?? []).map(m => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      {link && (
        <label className={styles.field}>
          Region
          <select
            className={styles.select}
            value={link.regionId ?? ''}
            onChange={e => {
              const region = regions.data?.find(r => r.id === e.target.value);
              const place = mapName ?? link.label;
              onChange({
                ...scene,
                link: {
                  ...link,
                  regionId: region?.id ?? null,
                  label: region ? `${region.name || 'A region'}, ${place}` : place,
                },
              });
            }}
          >
            <option value="">Anywhere on the map</option>
            {(regions.data ?? []).map(r => (
              <option key={r.id} value={r.id}>
                {r.name || 'Unnamed region'}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  );
}

function PlaylistDetail({ playlist, campaignId }: { playlist: StoredPlaylist; campaignId: string | undefined }) {
  const { update, remove, playPlaylist, measureTracks, playlistId, track, access } = useAudioPlayer();
  const [search, setSearch] = useState('');
  const [removing, setRemoving] = useState(false);
  const ready = access[playlist.id] === 'ready';
  useEffect(() => {
    if (ready) void measureTracks(playlist.id);
  }, [ready, playlist.id, measureTracks]);

  const wanted = search.trim().toLowerCase();
  const rows = playlist.tracks.map((t, index) => ({ ...t, index })).filter(t => t.title.toLowerCase().includes(wanted));
  const scene = playlist.scene;
  const setScene = (next: Scene | null) => update(playlist.id, { scene: next });

  return (
    <div className={styles.detail}>
      <div className={styles.fields}>
        <Toggle checked={playlist.shuffle} onChange={shuffle => update(playlist.id, { shuffle })} label="Shuffle" />
        <label className={styles.field}>
          Repeat
          <select
            className={styles.select}
            value={playlist.repeat}
            onChange={e => update(playlist.id, { repeat: e.target.value as RepeatMode })}
          >
            <option value="all">The whole playlist</option>
            <option value="one">One track</option>
            <option value="off">Nothing</option>
          </select>
        </label>
        <label className={styles.field}>
          Volume it follows
          <select
            className={styles.select}
            value={playlist.kind}
            onChange={e => update(playlist.id, { kind: e.target.value as PlaylistKind })}
          >
            <option value="music">Music</option>
            <option value="ambience">Ambience</option>
          </select>
        </label>
      </div>

      <div className={styles.fields}>
        <Toggle
          checked={!!scene}
          onChange={on => setScene(on ? { name: playlist.name, link: null } : null)}
          label="Star as a scene"
        />
        {scene && (
          <>
            <label className={styles.field}>
              Scene name
              <Input value={scene.name} maxLength={80} onChange={e => setScene({ ...scene, name: e.target.value })} />
            </label>
            {campaignId && <SceneLinkFields scene={scene} campaignId={campaignId} onChange={setScene} />}
          </>
        )}
      </div>

      <label className={styles.field}>
        Search these tracks
        <Input type="search" value={search} onChange={e => setSearch(e.target.value)} />
      </label>
      {rows.length === 0 ? (
        <p className={styles.muted}>No track matches.</p>
      ) : (
        <ol className={styles.tracks} aria-label={`Tracks in ${playlist.name}`}>
          {rows.map(t => {
            const current = playlist.id === playlistId && t.index === track;
            return (
              <li key={t.file}>
                <button
                  type="button"
                  className={styles.trackRow}
                  aria-current={current || undefined}
                  onClick={() => void playPlaylist(playlist.id, t.index)}
                >
                  <Play {...ICON_PROPS} />
                  <span className={styles.trackTitle}>{t.title}</span>
                  <span>{durationText(t.seconds)}</span>
                </button>
              </li>
            );
          })}
        </ol>
      )}

      {removing ? (
        <p className={styles.confirm}>
          Take “{playlist.name}” out of the library? Your files stay where they are.{' '}
          <Button variant="danger" onClick={() => remove(playlist.id)}>
            Remove it
          </Button>{' '}
          <Button variant="ghost" onClick={() => setRemoving(false)}>
            Keep it
          </Button>
        </p>
      ) : (
        <Button variant="ghost" onClick={() => setRemoving(true)}>
          <Trash2 {...ICON_PROPS} /> Remove from the library
        </Button>
      )}
    </div>
  );
}

function Library({ campaignId }: { campaignId: string | undefined }) {
  const { playlists, access, playlistId, status, playPlaylist, toggle, allowAgain } = useAudioPlayer();
  const [open, setOpen] = useState<string | null>(null);
  // scenes first: they are what a DM reaches for mid-session
  const rows = [...playlists].sort(
    (a, b) => Number(!!b.scene) - Number(!!a.scene) || sceneName(a).localeCompare(sceneName(b)),
  );
  return (
    <>
      <AddMusic />
      {rows.length === 0 && (
        <p className={styles.muted}>
          Pick a folder of music on this device. Each folder inside it with audio files becomes a playlist. The files
          stay on your device.
        </p>
      )}
      <ul className={styles.playlists} aria-label="Playlists">
        {rows.map(playlist => {
          const here = playlist.id === playlistId;
          const name = sceneName(playlist);
          return (
            <li key={playlist.id} className={styles.playlist}>
              <div className={styles.playlistHead}>
                <button
                  type="button"
                  className={styles.control}
                  aria-label={here && status === 'playing' ? `Pause ${name}` : `Play ${name}`}
                  onClick={() => void (here ? toggle() : playPlaylist(playlist.id))}
                >
                  {here && status === 'playing' ? <Pause {...ICON_PROPS} /> : <Play {...ICON_PROPS} />}
                </button>
                <button
                  type="button"
                  className={styles.playlistName}
                  aria-expanded={open === playlist.id}
                  onClick={() => setOpen(o => (o === playlist.id ? null : playlist.id))}
                >
                  <span>
                    {playlist.scene && <Star {...ICON_PROPS} aria-hidden={undefined} aria-label="Scene:" role="img" />}{' '}
                    {name}
                  </span>
                  <small>
                    {playlist.tracks.length === 1 ? '1 track' : `${playlist.tracks.length} tracks`}
                    {playlist.scene?.link && `, for ${playlist.scene.link.label}`}
                  </small>
                </button>
              </div>
              {access[playlist.id] === 'ask' && (
                <p className={styles.notice}>
                  The browser needs your permission to read “{playlist.rootName}” again.{' '}
                  <Button variant="ghost" onClick={() => void allowAgain(playlist.id)}>
                    Allow
                  </Button>
                </p>
              )}
              {access[playlist.id] === 'missing' && (
                <p className={styles.notice}>Pick the folder “{playlist.rootName}” again to play this.</p>
              )}
              {open === playlist.id && <PlaylistDetail playlist={playlist} campaignId={campaignId} />}
            </li>
          );
        })}
      </ul>
    </>
  );
}

const STAGES: { stage: keyof Mix; name: string }[] = [
  { stage: 'master', name: 'Everything' },
  { stage: 'music', name: 'Music' },
  { stage: 'ambience', name: 'Ambience' },
  { stage: 'effects', name: 'Task sounds' },
];

function SoundSettings({ canPlayMusic }: { canPlayMusic: boolean }) {
  const settings = useAudioSettings();
  const { volume, muted, setVolume, setMuted, change, crossfade, silenced, shareNowPlaying } = settings;
  const taskSounds = taskSoundsOn(settings);
  const stages = canPlayMusic ? STAGES : STAGES.filter(s => s.stage === 'master' || s.stage === 'effects');
  return (
    <>
      <h3 className={styles.heading}>Volume</h3>
      {stages.map(({ stage, name }) => (
        <div key={stage} className={styles.volumeRow}>
          <label className={styles.field}>
            {name}
            <input
              type="range"
              className={styles.slider}
              min={0}
              max={100}
              value={Math.round(volume[stage] * 100)}
              onChange={e => setVolume(stage, Number(e.target.value) / 100)}
            />
          </label>
          <Toggle checked={muted[stage]} onChange={on => setMuted(stage, on)} label={`Mute ${name.toLowerCase()}`} />
        </div>
      ))}

      {canPlayMusic && (
        <>
          <h3 className={styles.heading}>Music</h3>
          <label className={styles.field}>
            {crossfade === 0 ? 'Crossfade: none' : `Crossfade: ${crossfade} ${crossfade === 1 ? 'second' : 'seconds'}`}
            <input
              type="range"
              className={styles.slider}
              min={0}
              max={MAX_CROSSFADE_SECONDS}
              value={crossfade}
              onChange={e => change({ crossfade: Number(e.target.value) })}
            />
          </label>
          <Toggle
            checked={shareNowPlaying}
            onChange={on => change({ shareNowPlaying: on })}
            label="Share now playing"
          />
          <p className={styles.muted}>Players then see the title of the track. They never receive the music itself.</p>
          <p className={styles.notice}>
            Music plays on this device only. Players hear it through Discord or your screen share. You are responsible
            for having the right to use your tracks.
          </p>
        </>
      )}

      <h3 className={styles.heading}>Task sounds</h3>
      <Toggle checked={taskSounds} onChange={on => change({ taskSounds: on })} label="Play task sounds" />
      {taskSounds && (
        <ul className={styles.sounds} aria-label="Task sounds">
          {TASK_SOUNDS.map(sound => (
            <li key={sound} className={styles.soundRow}>
              <Toggle
                checked={!silenced.includes(sound)}
                onChange={on => change({ silenced: on ? silenced.filter(s => s !== sound) : [...silenced, sound] })}
                label={TASK_SOUND_NAMES[sound]}
              />
              <Button
                variant="ghost"
                aria-label={`Hear ${TASK_SOUND_NAMES[sound].toLowerCase()}`}
                onClick={() => audioEngine.playSound(sound)}
              >
                <Play {...ICON_PROPS} />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function SoundPanel({
  campaignId,
  canPlayMusic,
}: {
  /** The open campaign, when this person runs it: its maps can be linked to scenes. */
  campaignId: string | undefined;
  canPlayMusic: boolean;
}) {
  const [tab, setTab] = useState<'library' | 'settings'>('library');
  const { problem, setPanelOpen } = useAudioPlayer();
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    close.current?.focus();
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && setPanelOpen(false);
    // a press anywhere else closes it, as the header's menus do; the mini player is where it is opened and closed
    const onPress = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || !e.target.isConnected) return;
      if (!e.target.closest('[data-sound-panel], [data-mini-player]')) setPanelOpen(false);
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPress);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPress);
      before?.focus?.();
    };
  }, [setPanelOpen]);

  const title = canPlayMusic ? 'Music and sound' : 'Sound';
  return (
    <Paper as="aside" texture="full" aria-label={title} className={styles.panel} data-sound-panel>
      <div className={styles.head}>
        <h2 className={styles.title}>{title}</h2>
        <Button
          ref={close}
          variant="ghost"
          aria-label="Close the sound panel"
          className={iconClasses.host}
          onClick={() => setPanelOpen(false)}
        >
          <X {...ICON_PROPS} />
        </Button>
      </div>
      {canPlayMusic && (
        <RibbonTabs
          aria-label="Sound panel"
          tabs={[
            { id: 'library', label: 'Library' },
            { id: 'settings', label: 'Settings' },
          ]}
          value={tab}
          onChange={id => setTab(id as 'library' | 'settings')}
        />
      )}
      <div className={styles.body}>
        {problem && (
          <p role="alert" className={styles.problem}>
            {problem}
          </p>
        )}
        {canPlayMusic && tab === 'library' ? (
          <Library campaignId={campaignId} />
        ) : (
          <SoundSettings canPlayMusic={canPlayMusic} />
        )}
      </div>
    </Paper>
  );
}
