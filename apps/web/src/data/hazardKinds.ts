// P6-10: the hazards the DM can apply. A module of its own so the hub can read a ?hazard= link without loading the
// hazards data layer.
export const HAZARDS = ['fall', 'suffocation', 'cold', 'heat', 'thirst', 'hunger'] as const;
export type HazardKind = (typeof HAZARDS)[number];
