// P5-8: terrain and obstacles drawn on a battle map (0041_battle_features.sql). Points are in the map image's pixels.
// The DM writes them; members read those of maps they can read. The combat function reads them to price movement and
// work out cover, so the screen only draws them.
import type { CoverLevel } from '@dnd-manager/rules-engine';
import { supabase } from '../lib/supabase';
import { DataError, toDataError } from './errors';

export type FeatureKind = 'difficult_terrain' | 'obstacle';
export type FeatureCover = Exclude<CoverLevel, 'none'>;

export interface BattleFeatureRow {
  id: string;
  mapId: string;
  kind: FeatureKind;
  points: { x: number; y: number }[];
  /** Obstacles only. */
  cover: FeatureCover | null;
  label: string;
}

export interface NewBattleFeature {
  mapId: string;
  kind: FeatureKind;
  points: { x: number; y: number }[];
  cover: FeatureCover | null;
  label: string;
}

interface Row {
  id: string;
  map_id: string;
  kind: string;
  points: unknown;
  cover_level: string | null;
  label: string;
}

const COLUMNS = 'id, map_id, kind, points, cover_level, label';
const COVERS: readonly FeatureCover[] = ['half', 'three_quarters', 'total'];

const toFeature = (r: Row): BattleFeatureRow => ({
  id: r.id,
  mapId: r.map_id,
  kind: r.kind === 'obstacle' ? 'obstacle' : 'difficult_terrain',
  points: Array.isArray(r.points)
    ? (r.points as { x: unknown; y: unknown }[])
        .filter(p => typeof p?.x === 'number' && typeof p?.y === 'number')
        .map(p => ({ x: p.x as number, y: p.y as number }))
    : [],
  cover: COVERS.includes(r.cover_level as FeatureCover) ? (r.cover_level as FeatureCover) : null,
  label: r.label ?? '',
});

/** Checks a feature against the database's rules and returns it cleaned up (points rounded, label trimmed). */
export function validateFeature(f: NewBattleFeature, map: { width: number; height: number }): NewBattleFeature {
  const label = f.label.trim();
  if (label.length > 80) throw new DataError('validation', 'Keep the label to 80 characters.');
  const min = f.kind === 'obstacle' ? 2 : 3;
  if (f.points.length < min || f.points.length > 200) {
    throw new DataError(
      'validation',
      f.kind === 'obstacle'
        ? 'An obstacle needs two points (a line) or more (a shape).'
        : 'Difficult terrain needs at least three points.',
    );
  }
  if (f.kind === 'obstacle' && !f.cover) throw new DataError('validation', 'Choose the cover the obstacle gives.');
  const points = f.points.map(p => ({
    x: Math.round(Math.min(map.width, Math.max(0, p.x))),
    y: Math.round(Math.min(map.height, Math.max(0, p.y))),
  }));
  return { ...f, label, points, cover: f.kind === 'obstacle' ? f.cover : null };
}

export async function listBattleFeatures(mapId: string): Promise<BattleFeatureRow[]> {
  const { data, error } = await supabase
    .from('battle_features')
    .select(COLUMNS)
    .eq('map_id', mapId)
    .order('created_at');
  if (error) throw toDataError(error);
  return ((data ?? []) as Row[]).map(toFeature);
}

export async function createBattleFeature(f: NewBattleFeature): Promise<BattleFeatureRow> {
  const { data, error } = await supabase
    .from('battle_features')
    .insert({ map_id: f.mapId, kind: f.kind, points: f.points, cover_level: f.cover, label: f.label })
    .select(COLUMNS)
    .single();
  if (error) throw toDataError(error);
  return toFeature(data as Row);
}

export async function updateBattleFeature(
  id: string,
  changes: { label?: string; cover?: FeatureCover },
): Promise<BattleFeatureRow> {
  const patch: { label?: string; cover_level?: FeatureCover } = {};
  if (changes.label !== undefined) {
    patch.label = changes.label.trim();
    if (patch.label.length > 80) throw new DataError('validation', 'Keep the label to 80 characters.');
  }
  if (changes.cover !== undefined) patch.cover_level = changes.cover;
  const { data, error } = await supabase.from('battle_features').update(patch).eq('id', id).select(COLUMNS).single();
  if (error) throw toDataError(error);
  return toFeature(data as Row);
}

export async function deleteBattleFeature(id: string): Promise<void> {
  const { error } = await supabase.from('battle_features').delete().eq('id', id);
  if (error) throw toDataError(error);
}
