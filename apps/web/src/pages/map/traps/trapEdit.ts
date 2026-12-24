// P6-11: the trap the DM is placing (id null) or changing, and what a click on the map does to it.
import { trapFromTemplate, type TrapDraft } from '@dnd-manager/rules-engine/traps';

export interface TrapEdit {
  id: string | null;
  draft: TrapDraft;
}

export const newTrapEdit = (): TrapEdit => ({ id: null, draft: trapFromTemplate('darts', { x: 0, y: 0 }) });

/**
 * A click on the map: a drawn area gains a corner (its middle follows the corners); a trap being changed moves there;
 * a new trap is ready to place there (`place` is then true).
 */
export function clickTrap(edit: TrapEdit, at: { x: number; y: number }): { edit: TrapEdit; place: boolean } {
  const point = { x: Math.round(at.x), y: Math.round(at.y) };
  if (edit.draft.shape === 'polygon') {
    const points = [...edit.draft.points, point].slice(-40);
    const x = Math.round(points.reduce((n, p) => n + p.x, 0) / points.length);
    const y = Math.round(points.reduce((n, p) => n + p.y, 0) / points.length);
    return { edit: { ...edit, draft: { ...edit.draft, points, x, y } }, place: false };
  }
  const draft = { ...edit.draft, ...point, points: [] };
  return { edit: { ...edit, draft }, place: edit.id === null };
}
