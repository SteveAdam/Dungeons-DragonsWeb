// P6-10: the light sources the DM places on a map, and the map's ambient light (0051_light_hazards.sql). Anyone who
// can see a map reads its lights; only the DM writes them (row-level security).
import { supabase } from '../lib/supabase';
import { DataError, toDataError } from './errors';

import { AMBIENT_SETTINGS, type AmbientSetting } from './ambient';
export { AMBIENT_SETTINGS, type AmbientSetting };

/** A light's colour on the map, as a name the theme turns into one of its colours. */
export const LIGHT_COLORS = ['flame', 'moon', 'arcane', 'pale'] as const;
export type LightColor = (typeof LIGHT_COLORS)[number];

export interface MapLight {
  id: string;
  mapId: string;
  /** Where the light is, in the map image's pixels. */
  x: number;
  y: number;
  /** The radius of Bright Light, in feet. */
  brightFt: number;
  /** How far Dim Light reaches past the bright radius, in feet. */
  dimFt: number;
  label: string;
  color: LightColor;
}

export type LightDraft = Omit<MapLight, 'id' | 'mapId'>;

interface LightRow {
  id: string;
  map_id: string;
  x: number;
  y: number;
  bright_ft: number;
  dim_ft: number;
  label: string;
  color: string;
}

const COLUMNS = 'id, map_id, x, y, bright_ft, dim_ft, label, color';

const toLight = (r: LightRow): MapLight => ({
  id: r.id,
  mapId: r.map_id,
  x: Number(r.x),
  y: Number(r.y),
  brightFt: Number(r.bright_ft),
  dimFt: Number(r.dim_ft),
  label: r.label,
  color: LIGHT_COLORS.includes(r.color as LightColor) ? (r.color as LightColor) : 'flame',
});

export async function listLights(mapId: string): Promise<MapLight[]> {
  const { data, error } = await supabase.from('map_lights').select(COLUMNS).eq('map_id', mapId).order('created_at');
  if (error) throw toDataError(error);
  return ((data ?? []) as LightRow[]).map(toLight);
}

/** The draft's problem in words, or null when it can be saved. */
export function lightProblem(d: Pick<LightDraft, 'brightFt' | 'dimFt' | 'label'>): string | null {
  const whole = (n: number) => Number.isInteger(n) && n >= 0 && n <= 1000;
  if (!d.label.trim()) return 'Name the light (a torch, a brazier).';
  if (d.label.trim().length > 60) return 'Keep the name under 60 characters.';
  if (!whole(d.brightFt) || !whole(d.dimFt)) return 'Each radius is a whole number of feet from 0 to 1,000.';
  if (d.brightFt + d.dimFt === 0) return 'A light needs some Bright or Dim Light.';
  return null;
}

const refusal = (error: { code?: string; message: string }) =>
  error.code === '23514' || error.code === '22023' || error.code === '23503'
    ? new DataError('validation', error.message)
    : toDataError(error);

export async function addLight(campaignId: string, mapId: string, d: LightDraft): Promise<MapLight> {
  const problem = lightProblem(d);
  if (problem) throw new DataError('validation', problem);
  const { data, error } = await supabase
    .from('map_lights')
    .insert({
      campaign_id: campaignId,
      map_id: mapId,
      x: Math.round(d.x),
      y: Math.round(d.y),
      bright_ft: d.brightFt,
      dim_ft: d.dimFt,
      label: d.label.trim(),
      color: d.color,
    })
    .select(COLUMNS)
    .single();
  if (error) throw refusal(error);
  return toLight(data as LightRow);
}

export async function updateLight(
  lightId: string,
  changes: Pick<LightDraft, 'brightFt' | 'dimFt' | 'label' | 'color'>,
): Promise<MapLight> {
  const problem = lightProblem(changes);
  if (problem) throw new DataError('validation', problem);
  const { data, error } = await supabase
    .from('map_lights')
    .update({ bright_ft: changes.brightFt, dim_ft: changes.dimFt, label: changes.label.trim(), color: changes.color })
    .eq('id', lightId)
    .select(COLUMNS)
    .maybeSingle();
  if (error) throw refusal(error);
  if (!data) throw new DataError('forbidden', 'Only the DM can change lights.');
  return toLight(data as LightRow);
}

export async function removeLight(lightId: string): Promise<void> {
  const { error } = await supabase.from('map_lights').delete().eq('id', lightId);
  if (error) throw toDataError(error);
}

export async function setAmbientLight(mapId: string, ambient: AmbientSetting): Promise<void> {
  if (!AMBIENT_SETTINGS.includes(ambient)) throw new DataError('validation', 'Pick an ambient light from the list.');
  const { data, error } = await supabase.from('maps').update({ ambient_light: ambient }).eq('id', mapId).select('id');
  if (error) throw refusal(error);
  if (!data?.length) throw new DataError('forbidden', 'Only the DM can change the map’s light.');
}
