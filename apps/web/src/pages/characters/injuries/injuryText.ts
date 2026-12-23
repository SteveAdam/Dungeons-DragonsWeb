// P6-8: the words of the injury screens. Consequences come from the engine's vocabulary (consequenceText); this file
// adds what the DM picks from, and how each cure is described to the player with how near it is.
import {
  consequenceText,
  spellFirstLevel,
  type Consequence,
  type Cure,
  type CureVisibility,
  type PlayerCure,
  type TierClass,
} from '@dnd-manager/rules-engine';

/** The kinds of consequence the DM adds, with an example to start from. App vocabulary, no published table. */
export const CONSEQUENCE_KINDS: { kind: Consequence['kind']; label: string; start: Consequence }[] = [
  { kind: 'lock_items', label: 'Locks some items', start: { kind: 'lock_items', tags: ['two_handed'] } },
  {
    kind: 'disadvantage',
    label: 'Disadvantage on rolls',
    start: { kind: 'disadvantage', on: 'check', skill: 'athletics' },
  },
  { kind: 'speed_penalty', label: 'Slower', start: { kind: 'speed_penalty', ft: 10 } },
  {
    kind: 'ability_penalty',
    label: 'A lower ability score',
    start: { kind: 'ability_penalty', stat: 'str', amount: 2 },
  },
  { kind: 'note', label: 'A note in your own words', start: { kind: 'note', text: '' } },
];

export const VISIBILITY_LABELS: Record<CureVisibility, string> = {
  visible: 'Visible: the player sees it',
  hint: 'A hint only',
  hidden: 'Hidden: only you know',
};

/** The consequences as the player reads them, one line each. */
export const consequenceLines = (cs: readonly Consequence[]) => cs.map(consequenceText);

/** What the cure is called: the DM's label, else what it is. */
export function cureTitle(c: Cure, pathName?: string): string {
  if (c.label) return c.label;
  switch (c.kind) {
    case 'spell':
      return c.ref;
    case 'path':
      return pathName ?? 'An ability path';
    case 'item':
      return c.itemRef;
    case 'custom':
      return c.text;
  }
}

/** What the server adds to a visible path cure. */
export interface PathInfo {
  pathName?: string;
  pathStatus?: string;
  pathCharacterName?: string;
  stepsDone?: number;
  stepsTotal?: number;
}

export interface CureContext {
  /** SRD spells with their level and classes, when loaded. */
  spells?: readonly { name: string; level: number; classes: string[] }[];
  classes?: readonly TierClass[];
  /** The spells the character can cast. */
  knownSpells: readonly string[];
  /** The character's paths: id, name and status, with the steps done of the required ones. */
  paths: readonly { id: string; name: string; status: string; done: number; total: number }[];
  /** Names (and SRD refs) of the items the character carries. */
  items: readonly string[];
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * How near a visible cure is, in the player's words, e.g. "A level 7 spell. Needs a caster of level 13. Not yet
 * available." A hinted cure has no status: the player knows only the hint.
 */
export function cureStatus(c: PlayerCure & PathInfo, ctx: CureContext): string {
  if (!('kind' in c)) return '';
  switch (c.kind) {
    case 'spell': {
      const srd = ctx.spells?.find(s => same(s.name, c.ref));
      const first = srd && ctx.classes ? spellFirstLevel(srd, ctx.classes) : null;
      const what = srd
        ? `A level ${srd.level} spell.${first && srd.level > 0 ? ` Needs a caster of level ${first}.` : ''}`
        : 'A spell.';
      const ready = ctx.knownSpells.some(s => same(s, c.ref));
      return `${what} ${ready ? 'You can cast it.' : 'Not yet available.'}`;
    }
    case 'path': {
      if (c.pathName) {
        if (c.pathStatus === 'completed') return 'The path is complete.';
        return `On ${c.pathCharacterName ?? 'a'}’s path: ${c.stepsDone ?? 0} of ${c.stepsTotal ?? 0} steps done.`;
      }
      const p = ctx.paths.find(x => x.id === c.pathId);
      if (!p) return 'Not started.';
      if (p.status === 'completed') return 'The path is complete.';
      return `On the path: ${p.done} of ${p.total} steps done.`;
    }
    case 'item':
      return ctx.items.some(i => same(i, c.itemRef)) ? 'You carry it.' : 'Not found yet.';
    case 'custom':
      return '';
  }
}

/** "1 active", for the card's badge. */
export const activeCount = (n: number) => `${n} active`;
