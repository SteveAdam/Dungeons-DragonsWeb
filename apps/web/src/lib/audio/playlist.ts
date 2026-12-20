// P4-9: playlists and scenes as plain data, and the order tracks play in. Nothing here touches the browser.

export type RepeatMode = 'off' | 'all' | 'one';
export type PlaylistKind = 'music' | 'ambience';

export interface Track {
  /** The file's name in its folder, which is unique there. */
  file: string;
  title: string;
  /** null until it has been measured. */
  seconds: number | null;
}

export interface SceneLink {
  campaignId: string;
  mapId: string;
  /** null links the whole map. */
  regionId: string | null;
  /** The place in words, for the list. */
  label: string;
}

export interface Scene {
  name: string;
  link: SceneLink | null;
}

export interface Playlist {
  id: string;
  userId: string;
  name: string;
  /** Which volume applies. */
  kind: PlaylistKind;
  /** The folder the DM picked, and the way from it to this playlist's own folder. */
  rootName: string;
  path: string[];
  tracks: Track[];
  shuffle: boolean;
  repeat: RepeatMode;
  /** Set when the DM has starred the playlist. */
  scene: Scene | null;
}

const AUDIO_FILE = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac|webm|weba)$/i;
export const isAudioFile = (name: string) => AUDIO_FILE.test(name) && !name.startsWith('.');

/** "03_The_Old Road.mp3" reads as "03 The Old Road". */
export const titleOf = (file: string) =>
  file
    .replace(/\.[^.]+$/, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || file;

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** A folder's audio files as tracks, in name order ("2" before "10"), keeping the durations already known. */
export function tracksFrom(files: readonly string[], known: readonly Track[] = []): Track[] {
  const seconds = new Map(known.map(t => [t.file, t.seconds]));
  return files
    .filter(isAudioFile)
    .sort(byName.compare)
    .map(file => ({ file, title: titleOf(file), seconds: seconds.get(file) ?? null }));
}

/**
 * The order to play `count` tracks in, as indexes. Shuffled, `first` (when given) goes to the front, so choosing a
 * track plays that track and then the rest; `avoidFirst` keeps a reshuffle from opening with the track just heard.
 */
export function playOrder(
  count: number,
  shuffle: boolean,
  { first, avoidFirst, random = Math.random }: { first?: number; avoidFirst?: number; random?: () => number } = {},
): number[] {
  const order = Array.from({ length: count }, (_, i) => i);
  if (!shuffle) return order;
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  if (first !== undefined) {
    const at = order.indexOf(first);
    if (at > 0) [order[0], order[at]] = [order[at], order[0]];
  } else if (count > 1 && order[0] === avoidFirst) {
    [order[0], order[count - 1]] = [order[count - 1], order[0]];
  }
  return order;
}

export type NextStep =
  | { kind: 'play'; position: number }
  /** The playlist is over and starts again (shuffled afresh when it is shuffled). */
  | { kind: 'again' }
  | { kind: 'stop' };

/** What follows a track. Repeating one track only applies when it ends by itself: Next always moves on. */
export function nextStep(position: number, count: number, repeat: RepeatMode, byHand = false): NextStep {
  if (count === 0) return { kind: 'stop' };
  if (repeat === 'one' && !byHand) return { kind: 'play', position };
  if (position + 1 < count) return { kind: 'play', position: position + 1 };
  return repeat === 'off' && !byHand ? { kind: 'stop' } : { kind: 'again' };
}

export interface Place {
  campaignId: string;
  mapId: string;
  regionId: string | null;
}

/** The scene for a place: one linked to the region itself, else one linked to the whole map. */
export function sceneForPlace<P extends Pick<Playlist, 'scene'>>(playlists: readonly P[], place: Place): P | null {
  const here = playlists.filter(
    p => p.scene?.link?.campaignId === place.campaignId && p.scene.link.mapId === place.mapId,
  );
  return (
    (place.regionId && here.find(p => p.scene?.link?.regionId === place.regionId)) ||
    here.find(p => p.scene?.link?.regionId === null) ||
    null
  );
}

/** "3:07", or "1:02:03" past an hour; a dash while unknown. */
export function durationText(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return '–';
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}
