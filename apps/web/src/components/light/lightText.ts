// P6-10: light in words, for the map's text description and the DM's light tools. The rules are the engine's
// (vision.ts); this only turns them into sentences.
import { ambientAt, LIGHT_PRESETS, partOfDay, type LightLevel, type LightPreset } from '@dnd-manager/rules-engine';
import type { AmbientSetting, LightColor, LightDraft, MapLight } from '../../data/light';
import type { MapTools } from '../../data/maps';

export const LIGHT_LEVEL_LABEL: Record<LightLevel, string> = {
  bright: 'Bright Light',
  dim: 'Dim Light',
  dark: 'Darkness',
};

export const AMBIENT_LABEL: Record<AmbientSetting, string> = {
  bright: 'Bright Light',
  dim: 'Dim Light',
  dark: 'Darkness',
  auto: 'Follow the clock (day, dawn and dusk, night)',
};

export const LIGHT_COLOR_LABEL: Record<LightColor, string> = {
  flame: 'Flame',
  moon: 'Moonlight',
  arcane: 'Arcane',
  pale: 'Pale',
};

/** The ambient light now, and why: "Darkness (night, following the clock)". */
export function ambientNow(setting: AmbientSetting, gameSeconds: number): { level: LightLevel; text: string } {
  const level = ambientAt(setting, gameSeconds);
  const text =
    setting === 'auto'
      ? `${LIGHT_LEVEL_LABEL[level]} (${partOfDay(gameSeconds)}, following the clock)`
      : LIGHT_LEVEL_LABEL[level];
  return { level, text };
}

/** Feet per image pixel, from the map's scale; null while the map has none. */
export function feetPerPixel(tools: Pick<MapTools, 'scaleWidth' | 'scaleUnit'>, width: number): number | null {
  if (!tools.scaleWidth || !width) return null;
  return (tools.scaleUnit === 'mi' ? tools.scaleWidth * 5280 : tools.scaleWidth) / width;
}

/** "Torch: Bright Light 20 ft., then Dim Light 20 ft. more". */
export function lightLine(l: Pick<MapLight, 'label' | 'brightFt' | 'dimFt'>): string {
  const parts = [
    l.brightFt > 0 ? `Bright Light ${l.brightFt} ft.` : null,
    l.dimFt > 0 ? `${l.brightFt > 0 ? 'then ' : ''}Dim Light ${l.dimFt} ft.${l.brightFt > 0 ? ' more' : ''}` : null,
  ].filter(Boolean);
  return `${l.label}: ${parts.join(', ')}`;
}

/** The whole map's light in a sentence or two, for screen readers and anyone who wants it in words. */
export function lightSummary(ambientText: string, lights: readonly Pick<MapLight, 'label' | 'brightFt' | 'dimFt'>[]) {
  const sources =
    lights.length === 0
      ? 'No light sources are placed.'
      : `${lights.length} light ${lights.length === 1 ? 'source' : 'sources'}: ${lights.map(lightLine).join('; ')}.`;
  return `Where no light reaches: ${ambientText}. ${sources}`;
}

/** The light being drawn in the DM's Light panel. */
export type LightForm = Pick<LightDraft, 'label' | 'brightFt' | 'dimFt' | 'color'> & { preset: LightPreset | 'custom' };

/** A preset's radii, from the SRD's table of light sources. */
export function pickPreset(preset: LightPreset) {
  const p = LIGHT_PRESETS[preset];
  return { brightFt: p.brightFt, dimFt: p.dimFt };
}

/** A Torch, the light most often carried. */
export const DEFAULT_LIGHT_FORM: LightForm = {
  preset: 'torch',
  label: 'Torch',
  ...pickPreset('torch'),
  color: 'flame',
};
