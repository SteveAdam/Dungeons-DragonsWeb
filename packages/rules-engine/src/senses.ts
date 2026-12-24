// P6-10: a creature's special senses, read from text, and the words an attack uses when light keeps one creature from
// seeing another. Apart from vision.ts so that the attack and creation code (in the app's first download) does not
// carry the light rules, which only the map and combat screens use. See vision.ts for the SRD rules.

export interface Senses {
  darkvision?: number;
  blindsight?: number;
  truesight?: number;
  tremorsense?: number;
}

export interface Sight {
  sees: boolean;
  /** Why not: the target is in Darkness, or in an area made Heavily Obscured by something else (fog, foliage). */
  blockedBy: 'darkness' | 'obscured' | null;
  /** The sense that let the viewer see when its eyes alone would not have. */
  by: 'darkvision' | 'blindsight' | 'truesight' | null;
}

const SENSE_NAMES = ['darkvision', 'blindsight', 'truesight', 'tremorsense'] as const;

/**
 * Reads senses from text: a monster's "Darkvision 60 ft." or "Blindsight 30 ft. (blind beyond this radius)", or a
 * species trait's "You have Darkvision with a range of 120 feet". The longest range of each sense wins.
 */
export function parseSenses(texts: readonly string[]): Senses {
  const out: Senses = {};
  for (const text of texts) {
    for (const name of SENSE_NAMES) {
      const m = new RegExp(`${name}\\D{0,40}?(\\d+)\\s*(?:ft|feet|foot)`, 'i').exec(text);
      if (m) out[name] = Math.max(out[name] ?? 0, Number(m[1]));
    }
  }
  return out;
}

/** Senses as words, for a sheet or a tooltip: "Darkvision 60 ft., Blindsight 10 ft." (empty when none). */
export function sensesText(senses: Senses): string {
  return SENSE_NAMES.filter(n => (senses[n] ?? 0) > 0)
    .map(n => `${n[0].toUpperCase()}${n.slice(1)} ${senses[n]} ft.`)
    .join(', ');
}

const AT: Record<NonNullable<Sight['blockedBy']>, string> = {
  darkness: 'in darkness',
  obscured: 'in the Heavily Obscured area',
};

/** The reason an attack roll gets Disadvantage because the attacker cannot see the target. */
export const unseenTargetReason = (s: Sight) => `You cannot see the target ${AT[s.blockedBy ?? 'darkness']}`;
/** The reason an attack roll gets Advantage because the target cannot see the attacker. */
export const unseenAttackerReason = (s: Sight) => `The target cannot see you ${AT[s.blockedBy ?? 'darkness']}`;
