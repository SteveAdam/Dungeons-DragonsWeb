// P5-9: placing an area spell on the grid, without React. A Sphere or Cylinder goes on a corner of the grid the caster
// picks (snapped to the nearest one). A Cone, Line or Cube that starts from the caster (range Self) points where the
// caster clicks, from the edge of its space. A Cube within range goes on a corner too, turned with the buttons. An
// Emanation is around the caster. The function checks the range and works out the targets again.
import {
  cellsInTemplate,
  creaturesInArea,
  footprint,
  POINT_SHAPES,
  snapToIntersection,
} from '@dnd-manager/rules-engine';
import type { SpellAim, ViewCombatant } from '../../data/combat';
import type { CombatSpellOption } from '../../hooks/useCombatSpells';

/** The caster's space in squares: its centre and half its side. */
function space(c: ViewCombatant) {
  const side = footprint({ x: 0, y: 0 }, c.size).reduce((n, f) => Math.max(n, f.x + 1), 1);
  return { cx: (c.x ?? 0) + side / 2, cy: (c.y ?? 0) + side / 2, half: side / 2 };
}

/** Whether the area starts from the caster's space (it points; it is not put down). */
export const startsFromCaster = (spell: CombatSpellOption) =>
  !!spell.template &&
  spell.template.shape !== 'emanation' &&
  !POINT_SHAPES.includes(spell.template.shape) &&
  spell.range.kind === 'self';

/** The point on the edge of the caster's space in a direction (degrees: 0 east, 90 south). */
export function edgePoint(caster: ViewCombatant, direction: number) {
  const { cx, cy, half } = space(caster);
  const rad = (direction * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  const t = half / Math.max(Math.abs(dx), Math.abs(dy));
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return { x: round(cx + dx * t), y: round(cy + dy * t) };
}

const STEP = 15;
const snapAngle = (deg: number) => (((Math.round(deg / STEP) * STEP) % 360) + 360) % 360;

/** Where the area is before the caster has placed it: around or in front of the caster, or nowhere yet. */
export function defaultAim(spell: CombatSpellOption, caster: ViewCombatant): SpellAim | null {
  if (!spell.template || caster.x === null || caster.y === null) return null;
  if (spell.template.shape === 'emanation') {
    const { cx, cy } = space(caster);
    return { origin: { x: cx, y: cy }, direction: 0 };
  }
  if (startsFromCaster(spell)) return { origin: edgePoint(caster, 0), direction: 0 };
  return null;
}

/** The aim after a click or a drag at a point on the grid (in squares). */
export function aimAt(
  spell: CombatSpellOption,
  caster: ViewCombatant,
  point: { x: number; y: number },
  current: SpellAim | null,
): SpellAim | null {
  if (!spell.template || caster.x === null || caster.y === null) return current;
  if (spell.template.shape === 'emanation') return defaultAim(spell, caster);
  if (startsFromCaster(spell)) {
    const { cx, cy } = space(caster);
    if (Math.hypot(point.x - cx, point.y - cy) < 0.01) return current;
    const direction = snapAngle((Math.atan2(point.y - cy, point.x - cx) * 180) / Math.PI);
    return { origin: edgePoint(caster, direction), direction };
  }
  return { origin: snapToIntersection(point), direction: current?.direction ?? 0 };
}

/** Turns the area by a number of degrees (a Cone, Line or Cube). */
export function turnAim(spell: CombatSpellOption, caster: ViewCombatant, aim: SpellAim, by: number): SpellAim {
  const direction = snapAngle(aim.direction + by);
  return startsFromCaster(spell) ? { origin: edgePoint(caster, direction), direction } : { ...aim, direction };
}

/** The squares the area covers, as the screen shades them (the engine's rule: a square whose centre is inside). */
export function aimCells(
  spell: CombatSpellOption,
  caster: ViewCombatant,
  aim: SpellAim | null,
  squareFt: number,
): Set<string> {
  if (!spell.template || !aim || caster.x === null || caster.y === null) return new Set();
  return cellsInTemplate(
    spell.template,
    aim.origin,
    aim.direction,
    { squareFt },
    {
      from: { position: { x: caster.x, y: caster.y }, size: caster.size },
    },
  );
}

/** The combatants with a square in the area. */
export function aimTargets(cells: ReadonlySet<string>, combatants: readonly ViewCombatant[]): ViewCombatant[] {
  return creaturesInArea(
    cells,
    combatants.map(c => ({ ...c, position: c.x === null || c.y === null ? null : { x: c.x, y: c.y } })),
  ).map(c => combatants.find(x => x.id === c.id)!);
}

const COMPASS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];

/** The aim in words, for the screen reader and the panel. */
export function aimText(spell: CombatSpellOption, aim: SpellAim | null): string {
  if (!spell.template) return '';
  if (!aim) return 'Not placed yet.';
  if (spell.template.shape === 'emanation') return 'Around you.';
  const near = COMPASS[Math.round(aim.direction / 45) % 8];
  const where = `the corner at column ${Math.round(aim.origin.x) + 1}, row ${Math.round(aim.origin.y) + 1}`;
  if (startsFromCaster(spell)) return `Pointing ${near} (${aim.direction}°) from you.`;
  return POINT_SHAPES.includes(spell.template.shape) ? `Centred on ${where}.` : `From ${where}, pointing ${near}.`;
}
