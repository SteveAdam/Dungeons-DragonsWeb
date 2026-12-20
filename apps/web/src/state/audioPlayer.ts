// P4-9: the DM's music player: the library, what is playing, and what comes next. One store for the whole app, so the
// mini player, the library panel and a "Play scene" toast all drive the same two decks.
import { create } from 'zustand';
import { fadeLength, shouldStartNext } from '../lib/audio/crossfade';
import { AudioEngine, Superseded } from '../lib/audio/engine';
import {
  accessTo,
  askAccess,
  browserStore,
  fileFrom,
  groupFiles,
  measure,
  pickFolder,
  readFolder,
  type Access,
  type FolderHandle,
  type FoundFolder,
  type LibraryStore,
  type StoredPlaylist,
} from '../lib/audio/library';
import { nextStep, playOrder, sceneForPlace, tracksFrom, type Place, type Playlist } from '../lib/audio/playlist';
import { soundFor, type AppEvent } from '../lib/audio/taskSounds';
import { taskSoundsOn, useAudioSettings } from './audioSettings';

export type PlaylistChanges = Partial<Pick<Playlist, 'name' | 'kind' | 'shuffle' | 'repeat' | 'scene'>>;

interface AudioPlayerState {
  userId: string | null;
  playlists: StoredPlaylist[];
  access: Record<string, Access>;
  status: 'stopped' | 'playing' | 'paused';
  playlistId: string | null;
  /** The track being heard, as an index into its playlist. */
  track: number | null;
  /** Something the DM should know, in words. */
  problem: string | null;
  panelOpen: boolean;

  load: (userId: string | null) => Promise<void>;
  addFolder: () => Promise<void>;
  addFiles: (files: readonly File[]) => Promise<void>;
  allowAgain: (id: string) => Promise<boolean>;
  update: (id: string, changes: PlaylistChanges) => void;
  remove: (id: string) => void;
  measureTracks: (id: string) => Promise<void>;
  /** Plays a playlist or scene, crossing over from whatever is on now. */
  playPlaylist: (id: string, track?: number) => Promise<void>;
  toggle: () => Promise<void>;
  next: () => Promise<void>;
  stop: () => void;
  setPanelOpen: (open: boolean) => void;
}

export interface PlayerParts {
  engine: Pick<AudioEngine, 'play' | 'pause' | 'resume' | 'stop' | 'listen' | 'elements' | 'setMix' | 'playSound'>;
  store: LibraryStore;
  measure: (file: Blob) => Promise<number | null>;
  random: () => number;
}

const COULD_NOT_READ = 'That folder could not be read.';

export function createAudioPlayer({ engine, store, measure, random }: PlayerParts) {
  // files picked through a file input can only be read until the page closes
  const picked = new Map<string, Map<string, File>>();
  let order: number[] = [];
  let position = 0;
  let advancing = false;
  let loads = 0;
  let starts = 0;

  const usePlayer = create<AudioPlayerState>()((set, get) => {
    const find = (id: string | null) => get().playlists.find(p => p.id === id);

    async function save(playlist: StoredPlaylist) {
      try {
        await store.put(playlist);
      } catch {
        set({ problem: 'This browser would not save the library, so it will be gone after a reload.' });
      }
    }

    function replace(playlist: StoredPlaylist) {
      set(s => ({ playlists: s.playlists.map(p => (p.id === playlist.id ? playlist : p)) }));
      void save(playlist);
    }

    async function fileOf(playlist: StoredPlaylist, file: string): Promise<File> {
      const here = picked.get(playlist.id)?.get(file);
      if (here) return here;
      if (!playlist.root) throw new Error('not picked');
      return fileFrom(playlist.root, playlist.path, file);
    }

    /** Puts a folder in the library, or refreshes the playlist it already is (its scene and settings stay). */
    async function add(folder: FoundFolder, root: FolderHandle | null, files?: Map<string, File>) {
      const { userId, playlists } = get();
      if (!userId) return;
      let old: StoredPlaylist | undefined;
      for (const p of playlists) {
        if (p.rootName !== folder.rootName || p.path.join('/') !== folder.path.join('/')) continue;
        if (!root || !p.root || (await root.isSameEntry(p.root))) old = p;
      }
      const playlist: StoredPlaylist = {
        id: old?.id ?? crypto.randomUUID(),
        userId,
        name: old?.name ?? folder.path[folder.path.length - 1] ?? folder.rootName,
        kind: old?.kind ?? 'music',
        rootName: folder.rootName,
        path: folder.path,
        tracks: tracksFrom(folder.files, old?.tracks),
        shuffle: old?.shuffle ?? false,
        repeat: old?.repeat ?? 'all',
        scene: old?.scene ?? null,
        root: root ?? old?.root ?? null,
      };
      if (files) picked.set(playlist.id, files);
      // the files may have changed under the track being heard, whose index would then point elsewhere
      if (old && get().playlistId === old.id) get().stop();
      set(s => ({
        playlists: old ? s.playlists.map(p => (p.id === old.id ? playlist : p)) : [...s.playlists, playlist],
        access: { ...s.access, [playlist.id]: 'ready' },
      }));
      await save(playlist);
    }

    /** Plays the track at a place in the current order; files that will not play are passed over. */
    async function start(id: string, at: number): Promise<void> {
      const playlist = find(id);
      if (!playlist) return;
      const mine = ++starts;
      const settings = useAudioSettings.getState();
      const { playlistId, track, playlists } = get();
      const leaving = track === null ? null : playlists.find(p => p.id === playlistId)?.tracks[track]?.seconds;
      for (let tried = 0; tried < order.length; tried++) {
        const spot = (at + tried) % order.length;
        const entry = playlist.tracks[order[spot]];
        try {
          const file = await fileOf(playlist, entry.file);
          // something else was chosen, or play was paused, while the file was being opened
          if (mine !== starts) return;
          await engine.play(file, playlist.kind, fadeLength(settings.crossfade, leaving ?? Infinity));
        } catch (error) {
          if (error instanceof Superseded || mine !== starts) return;
          set({ problem: `“${entry.title}” could not be played, so it was skipped.` });
          continue;
        }
        position = spot;
        set({ status: 'playing', playlistId: id, track: order[spot] });
        return;
      }
      get().stop();
      set({ problem: `Nothing in “${playlist.name}” could be played. Has the folder moved?` });
    }

    async function advance(byHand: boolean) {
      const playlist = find(get().playlistId);
      if (!playlist || (advancing && !byHand)) return;
      const step = nextStep(position, order.length, playlist.repeat, byHand);
      if (step.kind === 'stop') return get().stop();
      advancing = true;
      try {
        if (step.kind === 'again') {
          order = playOrder(playlist.tracks.length, playlist.shuffle, { avoidFirst: get().track ?? undefined, random });
          await start(playlist.id, 0);
        } else await start(playlist.id, step.position);
      } finally {
        advancing = false;
      }
    }

    engine.listen({
      onProgress: (at, length) => {
        const playlist = find(get().playlistId);
        if (!playlist || get().status !== 'playing') return;
        // the last track of a playlist that does not repeat plays out to its end
        if (nextStep(position, order.length, playlist.repeat).kind === 'stop') return;
        if (shouldStartNext(at, length, useAudioSettings.getState().crossfade)) void advance(false);
      },
      onEnded: () => void advance(false),
    });

    return {
      userId: null,
      playlists: [],
      access: {},
      status: 'stopped',
      playlistId: null,
      track: null,
      problem: null,
      panelOpen: false,

      async load(userId) {
        if (userId === get().userId) return;
        const mine = ++loads;
        starts++;
        engine.stop();
        picked.clear();
        set({
          userId,
          playlists: [],
          access: {},
          status: 'stopped',
          playlistId: null,
          track: null,
          problem: null,
          panelOpen: false,
        });
        if (!userId) return;
        try {
          const playlists = await store.list(userId);
          const access = await Promise.all(playlists.map(async p => [p.id, await accessTo(p.root)] as const));
          if (mine === loads) set({ playlists, access: Object.fromEntries(access) });
        } catch {
          // no IndexedDB (some private windows): the library starts empty and lasts until the page closes
        }
      },

      async addFolder() {
        set({ problem: null });
        try {
          const root = await pickFolder();
          if (!root) return;
          const folders = await readFolder(root);
          if (folders.length === 0) return set({ problem: `No audio files were found in “${root.name}”.` });
          for (const folder of folders) await add(folder, root);
        } catch {
          set({ problem: COULD_NOT_READ });
        }
      },

      async addFiles(files) {
        const groups = groupFiles(files);
        set({ problem: files.length > 0 && groups.length === 0 ? 'None of those files are audio files.' : null });
        for (const { folder, files: own } of groups) await add(folder, null, own);
      },

      async allowAgain(id) {
        const playlist = find(id);
        if (!playlist?.root) return false;
        const allowed = await askAccess(playlist.root).catch(() => false);
        if (!allowed) return false;
        // one answer covers every playlist that came from the same folder
        const access = await Promise.all(get().playlists.map(async p => [p.id, await accessTo(p.root)] as const));
        // files picked by hand this session have no handle but are still at hand
        set({ access: Object.fromEntries(access.map(([key, a]) => [key, picked.has(key) ? 'ready' : a])) });
        return true;
      },

      update(id, changes) {
        const playlist = find(id);
        if (!playlist) return;
        replace({ ...playlist, ...changes });
        if (changes.shuffle === undefined || id !== get().playlistId) return;
        // carry on from the track being heard, in the new order
        const now = get().track ?? 0;
        order = playOrder(playlist.tracks.length, changes.shuffle, { first: now, random });
        position = order.indexOf(now);
      },

      remove(id) {
        if (get().playlistId === id) get().stop();
        picked.delete(id);
        set(s => ({ playlists: s.playlists.filter(p => p.id !== id) }));
        store.remove(id).catch(() => {});
      },

      async measureTracks(id) {
        const playlist = find(id);
        if (!playlist || get().access[id] !== 'ready') return;
        const lengths = new Map<string, number>();
        for (const { file, seconds } of playlist.tracks) {
          if (seconds !== null) continue;
          const length = await fileOf(playlist, file).then(measure, () => null);
          if (length !== null) lengths.set(file, length);
        }
        const now = find(id);
        if (lengths.size === 0 || !now) return;
        replace({ ...now, tracks: now.tracks.map(t => ({ ...t, seconds: lengths.get(t.file) ?? t.seconds })) });
      },

      async playPlaylist(id, track) {
        const playlist = find(id);
        if (!playlist || playlist.tracks.length === 0) return;
        set({ problem: null });
        if (get().access[id] === 'ask' && !(await get().allowAgain(id))) {
          return set({ problem: `“${playlist.name}” needs your permission to read its folder.` });
        }
        if (get().access[id] === 'missing') {
          return set({ problem: `Pick the folder “${playlist.rootName}” again to play “${playlist.name}”.` });
        }
        order = playOrder(playlist.tracks.length, playlist.shuffle, { first: track, random });
        await start(id, track === undefined ? 0 : order.indexOf(track));
      },

      async toggle() {
        const { status } = get();
        if (status === 'playing') {
          starts++;
          engine.pause();
          set({ status: 'paused' });
        } else if (status === 'paused') {
          set({ status: 'playing' });
          await engine.resume().catch(() => set({ status: 'paused' }));
        }
      },

      next: () => advance(true),

      stop() {
        starts++;
        engine.stop();
        set({ status: 'stopped', playlistId: null, track: null });
      },

      setPanelOpen: panelOpen => set({ panelOpen }),
    };
  });

  return {
    usePlayer,
    /** The scene to offer for a place the DM's group has entered: one that can play and is not already on. */
    sceneFor(place: Place): StoredPlaylist | null {
      const { playlists, playlistId, access } = usePlayer.getState();
      const scene = sceneForPlace(playlists, place);
      return scene && scene.id !== playlistId && access[scene.id] !== 'missing' ? scene : null;
    },
  };
}

// THE APP'S OWN PLAYER ------------------------------------------------------------------------------------------------

export const audioEngine = new AudioEngine();
const player = createAudioPlayer({ engine: audioEngine, store: browserStore, measure, random: Math.random });
export const useAudioPlayer = player.usePlayer;
export const sceneFor = player.sceneFor;

/** Makes the sound for something that happened, unless the person has it switched off. */
export function soundOut(happened: AppEvent): boolean {
  const sound = soundFor(happened);
  const settings = useAudioSettings.getState();
  if (sound === null || !taskSoundsOn(settings) || settings.silenced.includes(sound)) return false;
  try {
    return audioEngine.playSound(sound);
  } catch {
    return false; // no sound is never a reason to fail what was being done
  }
}

/** What the mini player and the table call it: the scene's name, or the playlist's. */
export const sceneName = (playlist: Playlist) => playlist.scene?.name || playlist.name;
