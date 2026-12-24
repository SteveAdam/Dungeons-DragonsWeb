// P6-10: the hazards' names and the weather card's "Suggested hazard", kept apart from the hazard sums so that the
// weather card and the hub (both in the main bundle) do not carry the Hazards panel's code.
import type { HazardKind } from '../../data/hazardKinds';
import type { HereWeather } from '../../data/weather';

export const HAZARD_LABEL: Record<HazardKind, string> = {
  fall: 'Falling',
  suffocation: 'Suffocation',
  cold: 'Extreme cold',
  heat: 'Extreme heat',
  thirst: 'Thirst (dehydration)',
  hunger: 'Hunger (malnutrition)',
};

/**
 * App rule: the weather that suggests a hazard. The SRD's extreme cold is 0 °F or colder and its extreme heat 100 °F
 * or hotter; the weather's bands have no degrees, so freezing weather and blizzards suggest cold and scorching
 * weather suggests heat, for the DM to confirm.
 */
export function suggestedHazard(w: Pick<HereWeather, 'temperature' | 'condition'>): 'cold' | 'heat' | null {
  if (w.temperature === 'freezing' || w.condition === 'blizzard') return 'cold';
  if (w.temperature === 'scorching') return 'heat';
  return null;
}
