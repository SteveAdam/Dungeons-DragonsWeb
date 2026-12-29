// Shared table music: what a DM shares (a YouTube video or playlist), how a link becomes that, and where the music
// should be at a moment. YouTube's rules (read 2026-12-29): the player stays visible, at least 200 by 200 pixels, with
// nothing over it, and nobody's browser starts it until that person chooses to listen.
import { z } from 'zod';

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID = /^[A-Za-z0-9_-]{2,64}$/;

export const tableMusicStateSchema = z
  .object({
    videoId: z.string().regex(VIDEO_ID).nullable(),
    playlistId: z.string().regex(PLAYLIST_ID).nullable(),
    index: z.number().int().min(0).max(199),
    label: z.string().max(120).nullable(),
    playing: z.boolean(),
    position: z.number().min(0).max(43200),
    updatedAt: z.string().datetime(),
  })
  .strict()
  .refine(s => s.videoId !== null || s.playlistId !== null);

export type TableMusicState = z.infer<typeof tableMusicStateSchema>;

/** What a pasted link points at. `index` counts from 0, as the player does. */
export interface YouTubeTarget {
  videoId: string | null;
  playlistId: string | null;
  index: number;
  start: number;
}

const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be']);

/** "90", "90s", "1m30s" or "1h2m3s" in seconds; 0 for anything else. */
function seconds(t: string | null): number {
  if (!t) return 0;
  if (/^\d+s?$/.test(t)) return Number.parseInt(t, 10);
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t);
  if (!m || !t) return 0;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

/** A YouTube link (or a bare video id) as a video, a playlist or both; null when it is neither. */
export function parseYouTubeLink(input: string): YouTubeTarget | null {
  const text = input.trim();
  if (VIDEO_ID.test(text)) return { videoId: text, playlistId: null, index: 0, start: 0 };
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (!HOSTS.has(url.hostname.toLowerCase())) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  let videoId: string | null = null;
  if (url.hostname === 'youtu.be') videoId = parts[0] ?? null;
  else if (parts[0] === 'watch') videoId = url.searchParams.get('v');
  else if (['embed', 'shorts', 'live', 'v'].includes(parts[0] ?? '')) videoId = parts[1] ?? null;
  if (videoId !== null && !VIDEO_ID.test(videoId)) videoId = null;
  const list = url.searchParams.get('list');
  const playlistId = list && PLAYLIST_ID.test(list) ? list : null;
  if (!videoId && !playlistId) return null;
  const index = Number.parseInt(url.searchParams.get('index') ?? '', 10);
  return {
    videoId,
    playlistId,
    index: playlistId && index >= 1 && index <= 200 ? index - 1 : 0,
    start: seconds(url.searchParams.get('t') ?? url.searchParams.get('start')),
  };
}

/** Where the music should be, in seconds, at `serverNow` (the database's clock, in milliseconds). */
export function expectedPosition(state: TableMusicState, serverNow: number): number {
  if (!state.playing) return state.position;
  return state.position + Math.max(0, serverNow - Date.parse(state.updatedAt)) / 1000;
}

/** How far ahead the database's clock is of this browser's, from a time it stamped and when that arrived. */
export const clockSkew = (serverStamp: string, receivedAt: number): number => Date.parse(serverStamp) - receivedAt;

/** Within this, a browser is in step and is left alone: seeking for less would stutter. */
export const DRIFT_SECONDS = 2;

/** Whether two states play the same thing (a playlist counts its place in the list). */
export function sameSource(a: Pick<TableMusicState, 'videoId' | 'playlistId' | 'index'>, b: typeof a): boolean {
  if (a.playlistId || b.playlistId) return a.playlistId === b.playlistId && a.index === b.index;
  return a.videoId === b.videoId;
}
