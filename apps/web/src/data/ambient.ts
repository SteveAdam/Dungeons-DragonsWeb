// P6-10: the light where no source reaches on a map ('auto' follows the campaign clock). A module of its own so that
// maps.ts (in the first download) and light.ts (loaded with the map and combat screens) share it without either
// pulling in the other.
export const AMBIENT_SETTINGS = ['bright', 'dim', 'dark', 'auto'] as const;
export type AmbientSetting = (typeof AMBIENT_SETTINGS)[number];
