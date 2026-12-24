// P6-10: light, special senses and whether one creature can see another, from SRD 5.2.1 ("Vision and Light" in
// Playing the Game, and the Rules Glossary entries for Blindsight, Darkvision, Truesight and Tremorsense).
//
//   * Bright Light lets most creatures see normally. Dim Light makes an area Lightly Obscured (Disadvantage on
//     Wisdom (Perception) checks that rely on sight). Darkness makes it Heavily Obscured: a creature has the Blinded
//     condition when trying to see something there.
//   * A light source sheds Bright Light in a radius and Dim Light "for an additional" distance beyond it (a Torch:
//     20 feet, then 20 more), so a source's dimFt is the band past its bright radius.
//   * Darkvision: within its range, Dim Light is seen as if it were Bright Light and Darkness as if it were Dim Light.
//   * Blindsight: within its range, a creature sees anything not behind Total Cover, even in Darkness.
//   * Truesight: within its range, a creature sees in normal and magical Darkness.
//   * Tremorsense pinpoints creatures but "doesn't count as a form of sight", so it never lets a creature see.
//   * The SRD's twilight and dawn are Dim Light and night outdoors is Darkness, but it names no hours: the hours in
//     AMBIENT_HOURS are an app default.

export type LightLevel = 'bright' | 'dim' | 'dark';
export type AmbientSetting = LightLevel | 'auto';
export type Obscurement = 'none' | 'light' | 'heavy';

import type { Senses, Sight } from './senses';

/** A light on the map, in any one unit (feet, or map pixels with ftPerUnit). */
export interface LightSource {
  x: number;
  y: number;
  /** The radius of Bright Light, in feet. */
  brightFt: number;
  /** How far Dim Light reaches past the bright radius, in feet. */
  dimFt: number;
}

const ORDER: Record<LightLevel, number> = { dark: 0, dim: 1, bright: 2 };
const brighter = (a: LightLevel, b: LightLevel): LightLevel => (ORDER[a] >= ORDER[b] ? a : b);

/** The SRD's light sources, from the equipment chapter (radius of Bright Light, then the Dim Light beyond it). */
export const LIGHT_PRESETS = {
  candle: { label: 'Candle', brightFt: 5, dimFt: 5 },
  torch: { label: 'Torch', brightFt: 20, dimFt: 20 },
  lamp: { label: 'Lamp', brightFt: 15, dimFt: 30 },
  hooded_lantern: { label: 'Hooded Lantern', brightFt: 30, dimFt: 30 },
} as const;
export type LightPreset = keyof typeof LIGHT_PRESETS;

/**
 * App default: the hours of the day for the 'auto' ambient light. Day is Bright Light; dawn and dusk are Dim Light
 * (the SRD's "twilight and dawn"); night is Darkness.
 */
export const AMBIENT_HOURS = { dawnFrom: 5, dayFrom: 7, duskFrom: 19, nightFrom: 21 } as const;

/** The light of the open air at a moment on the campaign clock (seconds since day 1 began). */
export function ambientAt(setting: AmbientSetting, gameSeconds: number): LightLevel {
  if (setting !== 'auto') return setting;
  const hour = (((gameSeconds % 86400) + 86400) % 86400) / 3600;
  const h = AMBIENT_HOURS;
  if (hour >= h.dayFrom && hour < h.duskFrom) return 'bright';
  if ((hour >= h.dawnFrom && hour < h.dayFrom) || (hour >= h.duskFrom && hour < h.nightFrom)) return 'dim';
  return 'dark';
}

/** The time of day the 'auto' setting reads, for the screen. */
export function partOfDay(gameSeconds: number): 'day' | 'dawn' | 'dusk' | 'night' {
  const hour = (((gameSeconds % 86400) + 86400) % 86400) / 3600;
  const h = AMBIENT_HOURS;
  if (hour >= h.dayFrom && hour < h.duskFrom) return 'day';
  if (hour >= h.dawnFrom && hour < h.dayFrom) return 'dawn';
  if (hour >= h.duskFrom && hour < h.nightFrom) return 'dusk';
  return 'night';
}

/**
 * The light at a point: the brightest of the ambient light and every source that reaches it. Points and sources share
 * a unit; ftPerUnit turns that unit into feet (1 when they are already in feet).
 */
export function lightLevelAt(
  point: { x: number; y: number },
  sources: readonly LightSource[],
  ambient: LightLevel,
  ftPerUnit = 1,
): LightLevel {
  let level = ambient;
  for (const s of sources) {
    if (level === 'bright') break;
    const ft = Math.hypot(point.x - s.x, point.y - s.y) * ftPerUnit;
    if (ft <= s.brightFt) level = 'bright';
    else if (ft <= s.brightFt + s.dimFt) level = brighter(level, 'dim');
  }
  return level;
}

/** Dim Light is Lightly Obscured; Darkness is Heavily Obscured. A fog or foliage can make it worse, never better. */
export function obscurementOf(light: LightLevel, area: Obscurement = 'none'): Obscurement {
  const fromLight: Obscurement = light === 'dark' ? 'heavy' : light === 'dim' ? 'light' : 'none';
  const rank = { none: 0, light: 1, heavy: 2 };
  return rank[area] > rank[fromLight] ? area : fromLight;
}

/** The light as a creature with these senses sees it from distanceFt away (Darkvision lifts it one step). */
export function lightAsSeen(light: LightLevel, senses: Senses, distanceFt: number): LightLevel {
  if ((senses.darkvision ?? 0) >= distanceFt && distanceFt >= 0) {
    if (light === 'dim') return 'bright';
    if (light === 'dark') return 'dim';
  }
  return light;
}

export interface SightInput {
  senses: Senses;
  distanceFt: number;
  /** The light where the target is. */
  light: LightLevel;
  /** What else obscures the target's area (heavy fog, dense foliage): 'heavy' blocks sight like Darkness. */
  area?: Obscurement;
}

/**
 * Whether a viewer can see a target, as far as light, obscurement and senses go. Conditions (Blinded, Invisible) are
 * the conditions module's business and are not counted here.
 */
export function canSee(input: SightInput): Sight {
  const { senses, distanceFt: d } = input;
  const within = (range: number | undefined) => (range ?? 0) > 0 && (range ?? 0) >= d;
  const area = input.area ?? 'none';
  if (area === 'heavy') {
    if (within(senses.blindsight)) return { sees: true, blockedBy: null, by: 'blindsight' };
    return { sees: false, blockedBy: 'obscured', by: null };
  }
  if (input.light !== 'dark') return { sees: true, blockedBy: null, by: null };
  if (within(senses.blindsight)) return { sees: true, blockedBy: null, by: 'blindsight' };
  if (within(senses.truesight)) return { sees: true, blockedBy: null, by: 'truesight' };
  if (within(senses.darkvision)) return { sees: true, blockedBy: null, by: 'darkvision' };
  return { sees: false, blockedBy: 'darkness', by: null };
}
