// P4-9: the pure parts of the audio: the crossfade curve, playing order, scenes, the event map and reading folders.
import { describe, expect, it } from 'vitest';
import type { RealtimeEvent } from '../realtime';
import { crossfadeGains, fadeCurve, fadeGain, fadeLength, shouldStartNext } from './crossfade';
import { groupFiles, LOOSE_FILES, readFolder, type FolderHandle } from './library';
import { durationText, nextStep, playOrder, sceneForPlace, titleOf, tracksFrom, type Scene } from './playlist';
import { RECIPES, soundFor, TASK_SOUNDS } from './taskSounds';

const ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
/** A repeatable stand-in for Math.random. */
const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

describe('the crossfade curve', () => {
  it('starts with only the old track and ends with only the new one', () => {
    expect(crossfadeGains(0)).toEqual({ out: 1, in: 0 });
    expect(crossfadeGains(1)).toEqual({ out: 0, in: 1 });
  });

  it('keeps the loudness steady all the way through', () => {
    const middle = crossfadeGains(0.5);
    expect(middle.out).toBeCloseTo(Math.SQRT1_2);
    expect(middle.in).toBeCloseTo(Math.SQRT1_2);
    for (const p of [0.1, 0.25, 0.5, 0.8]) {
      const g = crossfadeGains(p);
      expect(g.out ** 2 + g.in ** 2).toBeCloseTo(1);
    }
  });

  it('holds its ends outside the fade', () => {
    expect(crossfadeGains(-1)).toEqual({ out: 1, in: 0 });
    expect(crossfadeGains(7)).toEqual({ out: 0, in: 1 });
  });

  it('switches at once at 0 seconds', () => {
    expect(fadeGain({ from: 1, to: 0, start: 10, length: 0 }, 10)).toBe(0);
    expect(fadeGain({ from: 0, to: 1, start: 10, length: 0 }, 10)).toBe(1);
  });

  it('can fade out from partway, when a fade is cut short by another', () => {
    const fade = { from: 0.6, to: 0, start: 10, length: 4 };
    expect(fadeGain(fade, 10)).toBeCloseTo(0.6);
    expect(fadeGain(fade, 12)).toBeCloseTo(0.6 * Math.SQRT1_2);
    expect(fadeGain(fade, 14)).toBe(0);
  });

  it('gives the browser the same curve as samples', () => {
    const curve = fadeCurve(1, 0, 5);
    expect(curve).toHaveLength(5);
    expect(curve[0]).toBe(1);
    expect(curve[2]).toBeCloseTo(Math.SQRT1_2);
    expect(curve[4]).toBe(0);
  });

  it('never takes more than half of a short track, nor more than 12 seconds', () => {
    expect(fadeLength(4, 200)).toBe(4);
    expect(fadeLength(4, 6)).toBe(3);
    expect(fadeLength(40, 200)).toBe(12);
    expect(fadeLength(4, Infinity)).toBe(4);
  });

  it('starts the next track when the fade has to begin, and never by itself at 0 seconds', () => {
    expect(shouldStartNext(95.9, 100, 4)).toBe(false);
    expect(shouldStartNext(96, 100, 4)).toBe(true);
    expect(shouldStartNext(100, 100, 0)).toBe(false);
    expect(shouldStartNext(5, NaN, 4)).toBe(false);
  });
});

describe('playing order', () => {
  it('is the folder’s order unless shuffled', () => {
    expect(playOrder(4, false)).toEqual([0, 1, 2, 3]);
  });

  it('shuffles every track in exactly once', () => {
    const order = playOrder(20, true, { random: seeded(7) });
    expect([...order].sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i));
    expect(order).not.toEqual(Array.from({ length: 20 }, (_, i) => i));
  });

  it('begins a shuffle with the chosen track', () => {
    for (let seed = 1; seed < 30; seed++) expect(playOrder(6, true, { first: 4, random: seeded(seed) })[0]).toBe(4);
  });

  it('does not reshuffle into the track just heard', () => {
    for (let seed = 1; seed < 30; seed++) {
      expect(playOrder(3, true, { avoidFirst: 1, random: seeded(seed) })[0]).not.toBe(1);
    }
  });

  it('moves on, starts again or stops, by the repeat mode', () => {
    expect(nextStep(0, 3, 'off')).toEqual({ kind: 'play', position: 1 });
    expect(nextStep(2, 3, 'off')).toEqual({ kind: 'stop' });
    expect(nextStep(2, 3, 'all')).toEqual({ kind: 'again' });
    expect(nextStep(1, 3, 'one')).toEqual({ kind: 'play', position: 1 });
    expect(nextStep(0, 0, 'all')).toEqual({ kind: 'stop' });
  });

  it('lets Next leave a repeated track, and go round from the last one', () => {
    expect(nextStep(1, 3, 'one', true)).toEqual({ kind: 'play', position: 2 });
    expect(nextStep(2, 3, 'off', true)).toEqual({ kind: 'again' });
  });
});

describe('tracks', () => {
  it('keeps audio files only, in number order, with readable titles', () => {
    const tracks = tracksFrom(['10 End.mp3', 'cover.jpg', '2_The_Road.OGG', '._hidden.mp3']);
    expect(tracks.map(t => t.title)).toEqual(['2 The Road', '10 End']);
    expect(titleOf('.mp3')).toBe('.mp3');
  });

  it('keeps the lengths it already knows', () => {
    expect(tracksFrom(['a.mp3', 'b.mp3'], [{ file: 'b.mp3', title: 'b', seconds: 61 }]).map(t => t.seconds)).toEqual([
      null,
      61,
    ]);
  });

  it.each([
    [null, '–'],
    [5, '0:05'],
    [187.4, '3:07'],
    [3723, '1:02:03'],
  ])('writes %s seconds as %s', (seconds, text) => expect(durationText(seconds)).toBe(text));
});

describe('the scene for a place', () => {
  const list = (id: string, link: Partial<NonNullable<Scene['link']>> | null) => ({
    id,
    scene: { name: id, link: link && { campaignId: 'c', mapId: 'm', regionId: null, label: '', ...link } },
  });
  const playlists = [
    { id: 'plain', scene: null },
    list('unlinked', null),
    list('map', {}),
    list('region', { regionId: 'r' }),
    list('elsewhere', { campaignId: 'other', regionId: 'x' }),
  ];
  const at = (mapId: string, regionId: string | null) =>
    sceneForPlace(playlists, { campaignId: 'c', mapId, regionId })?.id ?? null;

  it('prefers the region, then the map, then nothing', () => {
    expect(at('m', 'r')).toBe('region');
    expect(at('m', 'another')).toBe('map');
    expect(at('m', null)).toBe('map');
    expect(at('far away', null)).toBeNull();
  });

  it('stays within the campaign', () => expect(at('m', 'x')).toBe('map'));
});

describe('the event map', () => {
  const live = (event: RealtimeEvent, mine = false) => soundFor({ type: 'live', event, mine });
  const fog = (kind: 'partial' | 'final', mode: 'reveal' | 'reveal_all' | 'hide_all') =>
    live({
      type: 'fog_stroke',
      payload: { mapId: ID, groupId: null, kind, strokeKey: ID, mode, radius: 1, points: [] },
    });

  it('covers every event the app has a sound for', () => {
    const heard = [
      soundFor({ type: 'roll', crit: false }),
      soundFor({ type: 'roll', crit: true }),
      live({ type: 'reveal', payload: { kind: 'entity', id: ID } }),
      live({ type: 'turn', payload: { name: 'Ann', round: 1 } }),
      soundFor({ type: 'level_up' }),
      live({ type: 'pause', payload: { state: 'requested', name: null } }),
      live({ type: 'handout', payload: { handoutId: ID } }),
      live({ type: 'message', payload: { messageId: ID, playerId: ID, kind: 'whisper' } }),
    ];
    expect(heard).toEqual(TASK_SOUNDS);
  });

  it('stays quiet for my own message, for the table resuming, and for everything else', () => {
    expect(live({ type: 'message', payload: { messageId: ID, playerId: ID, kind: 'message' } }, true)).toBeNull();
    expect(live({ type: 'pause', payload: { state: 'resumed', name: null } })).toBeNull();
    expect(live({ type: 'toast', payload: { message: 'Hi' } })).toBeNull();
  });

  it('hears the whole fog lifting, not each brush stroke', () => {
    expect(fog('final', 'reveal_all')).toBe('reveal');
    expect(fog('partial', 'reveal_all')).toBeNull();
    expect(fog('final', 'reveal')).toBeNull();
    expect(fog('final', 'hide_all')).toBeNull();
  });

  it('has a short, audible recipe for each sound', () => {
    for (const sound of TASK_SOUNDS) {
      const end = Math.max(...RECIPES[sound].map(v => v.at + v.length));
      expect(end, sound).toBeLessThanOrEqual(1.5);
      expect(RECIPES[sound].every(v => v.peak > 0 && v.peak <= 1 && v.length > 0)).toBe(true);
    }
  });
});

describe('reading folders', () => {
  type Tree = { [name: string]: Tree | null };
  const folder = (name: string, tree: Tree): FolderHandle =>
    ({
      kind: 'directory',
      name,
      async *values() {
        for (const [key, inside] of Object.entries(tree)) {
          yield inside ? folder(key, inside) : { kind: 'file' as const, name: key };
        }
      },
    }) as unknown as FolderHandle;

  it('finds each folder that has audio in it', async () => {
    const found = await readFolder(
      folder('Music', {
        'loose.mp3': null,
        'notes.txt': null,
        Battle: { 'a.ogg': null, Boss: { 'b.wav': null } },
        Art: {},
      }),
    );
    expect(found).toEqual([
      { rootName: 'Music', path: [], files: ['loose.mp3'] },
      { rootName: 'Music', path: ['Battle'], files: ['a.ogg'] },
      { rootName: 'Music', path: ['Battle', 'Boss'], files: ['b.wav'] },
    ]);
  });

  it('groups picked files by their folder, and loose ones together', () => {
    const file = (name: string, path = '') => {
      const f = new File(['x'], name);
      Object.defineProperty(f, 'webkitRelativePath', { value: path });
      return f;
    };
    const groups = groupFiles([
      file('a.mp3', 'Music/Battle/a.mp3'),
      file('b.mp3', 'Music/Battle/b.mp3'),
      file('cover.png', 'Music/Battle/cover.png'),
      file('c.mp3'),
    ]);
    expect(groups.map(g => g.folder)).toEqual([
      { rootName: 'Music', path: ['Battle'], files: ['a.mp3', 'b.mp3'] },
      { rootName: LOOSE_FILES, path: [], files: ['c.mp3'] },
    ]);
  });
});
