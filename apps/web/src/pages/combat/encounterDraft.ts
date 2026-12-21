// P5-5: the encounter builder's list of combatants, as plain functions over an array (no React), so the rules for
// numbering, hiding and placing are tested on their own.
import { footprint, type CreatureSize, type Square } from '@dnd-manager/rules-engine';
import type { CombatSide, PlannedCombatant } from '../../data/combat';

export interface DraftCombatant {
  key: string;
  kind: 'character' | 'monster' | 'npc';
  characterId?: string;
  monsterRef?: string;
  /** The library name, before numbering: "Wolf". */
  baseName: string;
  /** What the combat will call it: "Wolf 2". */
  name: string;
  side: CombatSide;
  size: CreatureSize;
  hidden: boolean;
  /** The top-left cell of its space, or null until placed. */
  cell: Square | null;
  /** The monster's XP (0 for characters). */
  xp: number;
}

/** What a random encounter (P3-2) sends the builder, in the navigation state. */
export interface EncounterPreload {
  preload?: { monsterRef: string; count: number }[];
  /** Entries of the roll with no monster linked: named so the DM can add them by hand. */
  unlinked?: string[];
  mapId?: string | null;
  name?: string;
}

export interface LibraryCreature {
  ref: string;
  name: string;
  size: CreatureSize;
  xp: number;
}

let counter = 0;
const nextKey = () => `c${++counter}`;

/** Lower-case engine size from a stat block's ("Medium", or the first of "Medium or Small"). */
export function sizeOf(printed: readonly string[] | string | undefined): CreatureSize {
  const first = (Array.isArray(printed) ? printed[0] : printed)?.toLowerCase();
  return first === 'tiny' || first === 'small' || first === 'large' || first === 'huge' || first === 'gargantuan'
    ? first
    : 'medium';
}

/**
 * Gives monsters and allies their numbered names: alone, a creature keeps its name ("Bog Lurker"); two or more of the
 * same kind are numbered in the order they were added ("Wolf 1", "Wolf 2"). Characters keep their own names.
 */
export function renumber(list: readonly DraftCombatant[]): DraftCombatant[] {
  const totals = new Map<string, number>();
  for (const c of list) if (c.kind !== 'character') totals.set(c.baseName, (totals.get(c.baseName) ?? 0) + 1);
  const seen = new Map<string, number>();
  return list.map(c => {
    if (c.kind === 'character') return c;
    const n = (seen.get(c.baseName) ?? 0) + 1;
    seen.set(c.baseName, n);
    const name = (totals.get(c.baseName) ?? 0) > 1 ? `${c.baseName} ${n}` : c.baseName;
    return name === c.name ? c : { ...c, name };
  });
}

/** Adds characters that are not in the list yet. */
export function addCharacters(
  list: readonly DraftCombatant[],
  characters: readonly { id: string; name: string; size?: CreatureSize }[],
): DraftCombatant[] {
  const have = new Set(list.map(c => c.characterId).filter(Boolean));
  const fresh = characters
    .filter(c => !have.has(c.id))
    .map<DraftCombatant>(c => ({
      key: nextKey(),
      kind: 'character',
      characterId: c.id,
      baseName: c.name,
      name: c.name,
      side: 'party',
      size: c.size ?? 'medium',
      hidden: false,
      cell: null,
      xp: 0,
    }));
  return [...list, ...fresh];
}

/** Adds `count` of a creature on a side: enemies are monsters, allies fight with the party. */
export function addCreatures(
  list: readonly DraftCombatant[],
  creature: LibraryCreature,
  count: number,
  side: CombatSide = 'enemy',
): DraftCombatant[] {
  const n = Math.max(0, Math.min(40, Math.floor(count)));
  const fresh = Array.from({ length: n }, (): DraftCombatant => ({
    key: nextKey(),
    kind: side === 'enemy' ? 'monster' : 'npc',
    monsterRef: creature.ref,
    baseName: creature.name,
    name: creature.name,
    side,
    size: creature.size,
    hidden: false,
    cell: null,
    xp: creature.xp,
  }));
  return renumber([...list, ...fresh]);
}

export const removeCombatant = (list: readonly DraftCombatant[], key: string) =>
  renumber(list.filter(c => c.key !== key));

export const setHidden = (list: readonly DraftCombatant[], key: string, hidden: boolean) =>
  list.map(c => (c.key === key ? { ...c, hidden } : c));

const cellKey = (s: Square) => `${s.x},${s.y}`;

/** The cells taken by everyone placed, apart from `except`. */
function taken(list: readonly DraftCombatant[], except?: string): Set<string> {
  const cells = new Set<string>();
  for (const c of list)
    if (c.cell && c.key !== except) for (const s of footprint(c.cell, c.size)) cells.add(cellKey(s));
  return cells;
}

/** Whether a combatant's whole space fits at this cell: on the board and on nobody else. */
export function canPlace(
  list: readonly DraftCombatant[],
  key: string,
  cell: Square,
  board: { cols: number; rows: number },
): boolean {
  const c = list.find(x => x.key === key);
  if (!c) return false;
  const others = taken(list, key);
  return footprint(cell, c.size).every(
    s => s.x >= 0 && s.y >= 0 && s.x < board.cols && s.y < board.rows && !others.has(cellKey(s)),
  );
}

/** Puts a combatant on a cell (its top-left), or takes it off the board with null. Refused moves change nothing. */
export function place(
  list: readonly DraftCombatant[],
  key: string,
  cell: Square | null,
  board: { cols: number; rows: number },
): DraftCombatant[] {
  if (cell && !canPlace(list, key, cell, board)) return [...list];
  return list.map(c => (c.key === key ? { ...c, cell } : c));
}

/**
 * Places everyone not yet placed in rows: the party and its allies from the left edge, the enemies from the right,
 * each filling columns top to bottom, leaving placed combatants where they are. Those that do not fit stay off.
 */
export function autoPlace(list: readonly DraftCombatant[], board: { cols: number; rows: number }): DraftCombatant[] {
  let out = [...list];
  for (const fromRight of [false, true]) {
    for (const c of out.filter(x => !x.cell && (x.side === 'enemy') === fromRight)) {
      const span = Math.sqrt(footprint({ x: 0, y: 0 }, c.size).length);
      search: for (let i = 0; i < board.cols; i++) {
        const x = fromRight ? board.cols - span - i : i;
        if (x < 0) break;
        for (let y = 0; y + span <= board.rows; y++) {
          if (canPlace(out, c.key, { x, y }, board)) {
            out = out.map(o => (o.key === c.key ? { ...o, cell: { x, y } } : o));
            break search;
          }
        }
      }
    }
  }
  return out;
}

/** The grid's squares across and down for a map image. */
export function boardFor(width: number, height: number, pxPerSquare: number): { cols: number; rows: number } {
  const px = Math.max(1, pxPerSquare);
  return { cols: Math.max(1, Math.floor(width / px)), rows: Math.max(1, Math.floor(height / px)) };
}

/** Pixels per square from a drag across `squares` squares of the image (in image pixels), within what the server takes. */
export function calibrate(dragPx: number, squares: number): number | null {
  if (!(squares > 0) || !(dragPx > 0)) return null;
  return Math.min(1000, Math.max(8, Math.round(dragPx / squares)));
}

/** What the combat function is sent for each combatant. */
export function toPlanned(list: readonly DraftCombatant[]): PlannedCombatant[] {
  return list.map(c => {
    const spot = { x: c.cell?.x ?? null, y: c.cell?.y ?? null, hidden: c.hidden };
    return c.kind === 'character'
      ? { ...spot, characterId: c.characterId! }
      : { ...spot, monsterRef: c.monsterRef!, name: c.name, side: c.side, kind: c.kind };
  });
}

/** "Wolf 2" → "W2", "Brannoc" → "Br". */
export function initials(name: string): string {
  const number = /\s(\d+)$/.exec(name)?.[1];
  const words = name
    .replace(/\s\d+$/, '')
    .split(/\s+/)
    .filter(Boolean);
  const letters = number ? (words[0]?.[0] ?? '') : words.length > 1 ? words.map(w => w[0]).join('') : name.slice(0, 2);
  return `${letters.slice(0, 2)}${number ?? ''}`;
}
