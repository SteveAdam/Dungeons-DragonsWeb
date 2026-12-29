// The table music a DM shares (0055_table_music.sql): read by every member, set and stopped by a DM.
import { supabase } from '../lib/supabase';
import { tableMusicStateSchema, type TableMusicState } from '../lib/tableMusic';
import { DataError, toDataError } from './errors';

export interface TableMusicRead {
  state: TableMusicState | null;
  /** How far the database's clock is ahead of this browser's, in milliseconds. */
  skewMs: number;
}

export async function getTableMusic(campaignId: string): Promise<TableMusicRead> {
  const asked = Date.now();
  const { data, error } = await supabase.rpc('get_table_music', { p_campaign: campaignId });
  if (error) throw toDataError(error);
  const answered = Date.now();
  const d = (data ?? {}) as { state?: unknown; serverNow?: unknown };
  const parsed = d.state == null ? null : tableMusicStateSchema.safeParse(d.state);
  if (parsed && !parsed.success) throw new DataError('unknown', 'The table music could not be read.');
  // the database stamped its clock about halfway through the round trip
  const skewMs = typeof d.serverNow === 'string' ? Date.parse(d.serverNow) - (asked + answered) / 2 : 0;
  return { state: parsed?.data ?? null, skewMs: Number.isFinite(skewMs) ? skewMs : 0 };
}

export interface TableMusicChoice {
  videoId: string | null;
  playlistId: string | null;
  index: number;
  label: string | null;
  playing: boolean;
  position: number;
}

/** DM only. Everyone at the table is told at once. */
export async function setTableMusic(campaignId: string, choice: TableMusicChoice): Promise<TableMusicState> {
  const { data, error } = await supabase.rpc('set_table_music', {
    p_campaign: campaignId,
    p_video: choice.videoId ?? '',
    p_playlist: choice.playlistId ?? '',
    p_index: choice.index,
    p_label: choice.label ?? '',
    p_playing: choice.playing,
    p_position: Math.max(0, Math.min(43200, choice.position)),
  });
  if (error) throw toDataError(error);
  const parsed = tableMusicStateSchema.safeParse(data);
  if (!parsed.success) throw new DataError('unknown', 'The table music could not be read.');
  return parsed.data;
}

/** DM only. */
export async function stopTableMusic(campaignId: string): Promise<void> {
  const { error } = await supabase.rpc('stop_table_music', { p_campaign: campaignId });
  if (error) throw toDataError(error);
}
