// P4-9: the player's decisions (what plays next, what is skipped, what is kept) and the saved settings.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EngineEvents } from '../lib/audio/engine';
import type { FolderHandle, LibraryStore, StoredPlaylist } from '../lib/audio/library';
import { createAudioPlayer } from './audioPlayer';
import {
  audioSettingsKey,
  DEFAULT_AUDIO_SETTINGS,
  mixOf,
  readAudioSettings,
  taskSoundsOn,
  useAudioSettings,
} from './audioSettings';

const file = (path: string) => {
  const f = new File([path], path.split('/').pop()!);
  Object.defineProperty(f, 'webkitRelativePath', { value: path });
  return f;
};

function setUp(stored: StoredPlaylist[] = []) {
  const saved = new Map(stored.map(p => [p.id, p]));
  const store: LibraryStore = {
    list: async userId => [...saved.values()].filter(p => p.userId === userId),
    put: async p => void saved.set(p.id, p),
    remove: async id => void saved.delete(id),
  };
  let events!: EngineEvents;
  const engine = {
    elements: [],
    listen: (e: EngineEvents) => void (events = e),
    play: vi.fn<(file: Blob, kind: string, fade: number) => Promise<void>>(async () => {}),
    pause: vi.fn(),
    resume: vi.fn(async () => {}),
    stop: vi.fn(),
    setMix: vi.fn(),
    playSound: vi.fn(() => true),
  };
  const { usePlayer, sceneFor } = createAudioPlayer({ engine, store, measure: async () => 100, random: () => 0 });
  const get = usePlayer.getState;
  const playing = () => {
    const { playlists, playlistId, track } = get();
    return track === null ? null : playlists.find(p => p.id === playlistId)!.tracks[track].file;
  };
  return { engine, get, playing, sceneFor, saved, events: () => events };
}
type Setup = ReturnType<typeof setUp>;

async function withMusic(t: Setup) {
  await t.get().load('me');
  await t.get().addFiles(['Music/Battle/1.mp3', 'Music/Battle/2.mp3', 'Music/Tavern/jig.mp3'].map(file));
  const [battle, tavern] = t.get().playlists;
  return { battle, tavern };
}

beforeEach(() => {
  localStorage.clear();
  useAudioSettings.getState().loadFor(null);
});

describe('the player', () => {
  it('makes a playlist of each folder and keeps an index without the music', async () => {
    const t = setUp();
    await withMusic(t);
    expect(t.get().playlists.map(p => [p.name, p.tracks.length])).toEqual([
      ['Battle', 2],
      ['Tavern', 1],
    ]);
    expect([...t.saved.values()].map(p => p.tracks)).toEqual(t.get().playlists.map(p => p.tracks));
    expect(JSON.stringify([...t.saved.values()])).not.toContain('Music/Battle/1.mp3');
  });

  it('crosses into the next track as this one runs out, once', async () => {
    const t = setUp();
    const { battle } = await withMusic(t);
    await t.get().playPlaylist(battle.id);
    t.events().onProgress(90, 100);
    expect(t.engine.play).toHaveBeenCalledTimes(1);
    t.events().onProgress(96.1, 100);
    t.events().onProgress(96.3, 100);
    await vi.waitFor(() => expect(t.playing()).toBe('2.mp3'));
    expect(t.engine.play).toHaveBeenCalledTimes(2);
    expect(t.engine.play.mock.calls[1][2]).toBe(4);
  });

  it('crosses into another playlist with the chosen fade', async () => {
    const t = setUp();
    const { battle, tavern } = await withMusic(t);
    useAudioSettings.getState().change({ crossfade: 9 });
    await t.get().playPlaylist(battle.id);
    await t.get().playPlaylist(tavern.id);
    expect(t.playing()).toBe('jig.mp3');
    expect(t.engine.play.mock.lastCall![2]).toBe(9);
    expect(t.engine.stop).toHaveBeenCalledTimes(1); // only when the library was loaded
  });

  it('stops after the last track when nothing repeats, without cutting it short', async () => {
    const t = setUp();
    const { tavern } = await withMusic(t);
    t.get().update(tavern.id, { repeat: 'off' });
    await t.get().playPlaylist(tavern.id);
    t.events().onProgress(99, 100);
    expect(t.get().status).toBe('playing');
    t.events().onEnded();
    expect(t.get()).toMatchObject({ status: 'stopped', playlistId: null });
  });

  it('skips a file that will not play, and says so', async () => {
    const t = setUp();
    const { battle } = await withMusic(t);
    t.engine.play.mockRejectedValueOnce(new Error('bad'));
    await t.get().playPlaylist(battle.id);
    expect(t.playing()).toBe('2.mp3');
    expect(t.get().problem).toBe('“1” could not be played, so it was skipped.');
  });

  it('gives up when nothing in the playlist plays', async () => {
    const t = setUp();
    const { battle } = await withMusic(t);
    t.engine.play.mockRejectedValue(new Error('bad'));
    await t.get().playPlaylist(battle.id);
    expect(t.engine.play).toHaveBeenCalledTimes(2);
    expect(t.get()).toMatchObject({ status: 'stopped', problem: expect.stringContaining('Nothing in “Battle”') });
  });

  it('pauses, resumes and moves on by hand', async () => {
    const t = setUp();
    const { battle } = await withMusic(t);
    await t.get().playPlaylist(battle.id, 1);
    expect(t.playing()).toBe('2.mp3');
    await t.get().toggle();
    expect(t.get().status).toBe('paused');
    await t.get().toggle();
    expect(t.engine.resume).toHaveBeenCalled();
    await t.get().next();
    expect(t.playing()).toBe('1.mp3');
  });

  it('carries on from the same track when shuffle is switched', async () => {
    const t = setUp();
    const { battle } = await withMusic(t);
    await t.get().playPlaylist(battle.id, 1);
    t.get().update(battle.id, { shuffle: true });
    expect(t.playing()).toBe('2.mp3');
    await t.get().next();
    expect(t.playing()).toBe('1.mp3');
  });

  it('keeps a playlist’s scene when its folder is picked again', async () => {
    const t = setUp();
    const { battle } = await withMusic(t);
    t.get().update(battle.id, { scene: { name: 'Ambush!', link: null } });
    await t.get().addFiles(['Music/Battle/1.mp3', 'Music/Battle/3.mp3'].map(file));
    expect(t.get().playlists).toHaveLength(2);
    expect(t.get().playlists[0]).toMatchObject({ id: battle.id, scene: { name: 'Ambush!' } });
    expect(t.get().playlists[0].tracks.map(x => x.file)).toEqual(['1.mp3', '3.mp3']);
  });

  it('measures tracks once', async () => {
    const t = setUp();
    const { tavern } = await withMusic(t);
    await t.get().measureTracks(tavern.id);
    expect(t.saved.get(tavern.id)!.tracks[0].seconds).toBe(100);
  });

  it('keeps each person’s library to themselves', async () => {
    const t = setUp();
    await withMusic(t);
    await t.get().load('someone else');
    expect(t.get().playlists).toEqual([]);
    expect(t.engine.stop).toHaveBeenCalledTimes(2);
  });
});

describe('after a reload', () => {
  const stored = (id: string, root: FolderHandle | null): StoredPlaylist => ({
    id,
    userId: 'me',
    name: id,
    kind: 'music',
    rootName: 'Music',
    path: [],
    tracks: [{ file: 'a.mp3', title: 'a', seconds: null }],
    shuffle: false,
    repeat: 'all',
    scene: { name: id, link: { campaignId: 'c', mapId: 'm', regionId: null, label: 'Map' } },
    root,
  });
  function handle(answer: PermissionState) {
    let state: PermissionState = 'prompt';
    return {
      name: 'Music',
      queryPermission: async () => state,
      requestPermission: async () => (state = answer),
      getFileHandle: async () => ({ getFile: async () => new File(['x'], 'a.mp3') }),
    } as unknown as FolderHandle;
  }

  it('asks for the folder again when play is pressed', async () => {
    const t = setUp([stored('one', handle('granted'))]);
    await t.get().load('me');
    expect(t.get().access).toEqual({ one: 'ask' });
    await t.get().playPlaylist('one');
    expect(t.get()).toMatchObject({ status: 'playing', access: { one: 'ready' } });
  });

  it('says what is missing when the DM refuses', async () => {
    const t = setUp([stored('one', handle('denied'))]);
    await t.get().load('me');
    await t.get().playPlaylist('one');
    expect(t.get()).toMatchObject({ status: 'stopped', problem: expect.stringContaining('needs your permission') });
  });

  it('wants the folder picked again where the browser cannot keep it', async () => {
    const t = setUp([stored('one', null)]);
    await t.get().load('me');
    await t.get().playPlaylist('one');
    expect(t.get().problem).toBe('Pick the folder “Music” again to play “one”.');
    expect(t.sceneFor({ campaignId: 'c', mapId: 'm', regionId: null })).toBeNull();
  });

  it('offers a scene for a place, but not the one already on', async () => {
    const t = setUp([stored('one', handle('granted'))]);
    await t.get().load('me');
    const place = { campaignId: 'c', mapId: 'm', regionId: 'r' };
    expect(t.sceneFor(place)?.id).toBe('one');
    expect(t.engine.play).not.toHaveBeenCalled();
    await t.get().playPlaylist('one');
    expect(t.sceneFor(place)).toBeNull();
  });
});

describe('audio settings', () => {
  it('are saved for each person apart', () => {
    const s = useAudioSettings.getState();
    s.loadFor('ann');
    s.setVolume('music', 0.3);
    s.setMuted('effects', true);
    s.change({ crossfade: 7, silenced: ['dice'] });
    s.loadFor('bo');
    expect(useAudioSettings.getState()).toMatchObject(DEFAULT_AUDIO_SETTINGS);
    s.loadFor('ann');
    expect(useAudioSettings.getState()).toMatchObject({
      volume: { music: 0.3, master: 0.8 },
      muted: { effects: true, music: false },
      crossfade: 7,
      silenced: ['dice'],
    });
  });

  it('fall back one by one when what was saved is damaged', () => {
    localStorage.setItem(audioSettingsKey('ann'), '{"crossfade":99,"volume":{"music":0.1,"effects":"loud"}}');
    expect(readAudioSettings('ann')).toEqual({
      ...DEFAULT_AUDIO_SETTINGS,
      volume: { ...DEFAULT_AUDIO_SETTINGS.volume, music: 0.1 },
    });
    localStorage.setItem(audioSettingsKey('ann'), 'not json');
    expect(readAudioSettings('ann')).toEqual(DEFAULT_AUDIO_SETTINGS);
  });

  it('turn into gains, with a mute as silence', () => {
    const { volume, muted } = DEFAULT_AUDIO_SETTINGS;
    expect(mixOf({ volume: { ...volume, master: 0.5 }, muted: { ...muted, music: true } })).toMatchObject({
      master: 0.25,
      music: 0,
    });
  });

  it('leave task sounds off for a player and on for a DM until they choose', () => {
    expect(taskSoundsOn({ taskSounds: null, isDm: false })).toBe(false);
    expect(taskSoundsOn({ taskSounds: null, isDm: true })).toBe(true);
    expect(taskSoundsOn({ taskSounds: true, isDm: false })).toBe(true);
    expect(taskSoundsOn({ taskSounds: false, isDm: true })).toBe(false);
  });
});
