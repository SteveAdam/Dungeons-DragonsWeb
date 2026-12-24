// @dnd-manager/rules-engine: D&D 2024 rules (SRD 5.2) as pure functions. No runtime dependencies, no I/O,
// no randomness, and nothing imported from the apps.

/** Proves the web app can import this package (P0-1). */
export function rulesEngineInfo(): { name: string; editions: readonly ['2014', '2024'] } {
  return { name: '@dnd-manager/rules-engine', editions: ['2014', '2024'] };
}

export * from './calendar';
export * from './combat';
export * from './conditions';
export * from './core';
export * from './creation';
export * from './currency';
export * from './customContent';
export * from './dialogue';
export * from './downtime';
export * from './dice';
export * from './effects';
export * from './encounters';
export * from './environment';
export * from './equipment';
export * from './featureUses';
export * from './fixtures';
export * from './injuries';
export * from './travel';
export * from './vision';
export * from './senses';
export * from './hazards';
export * from './items';
export * from './legacy';
export * from './levelup';
export * from './monsters';
export * from './paths';
export * from './progression';
export * from './rest';
export * from './requirements';
export * from './sheet';
export * from './spellcasting';
export * from './spellTier';
export * from './weather';
export * from './weatherData';
// P6-11: traps are imported from '@dnd-manager/rules-engine/traps' (the Edge Functions: ./traps.ts), not from here,
// so the web app's main bundle does not carry the templates.
