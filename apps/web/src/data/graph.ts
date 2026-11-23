// P4-8: the relationship web's own data: where the DM placed (and pinned) nodes, and revealing to players. Entities
// and relationships themselves come from data/entities.
import { supabase } from '../lib/supabase';
import { DataError, toDataError } from './errors';

export interface NodePosition {
  entityId: string;
  x: number;
  y: number;
  /** Pinned positions are kept by the layout; unpinned ones are only where the DM last left them. */
  pinned: boolean;
}

/** Positions saved for this campaign (a player gets those of visible entities only). */
export async function listPositions(campaignId: string): Promise<NodePosition[]> {
  const { data, error } = await supabase
    .from('graph_positions')
    .select('entity_id, x, y, pinned')
    .eq('campaign_id', campaignId);
  if (error) throw toDataError(error);
  return (data ?? []).map(r => ({ entityId: r.entity_id, x: r.x, y: r.y, pinned: r.pinned }));
}

const LIMIT = 100000;

/** DM only: where a node sits, and whether it is pinned there. */
export async function savePosition(campaignId: string, position: NodePosition): Promise<void> {
  const { entityId, x, y, pinned } = position;
  if (![x, y].every(v => Number.isFinite(v) && Math.abs(v) <= LIMIT))
    throw new DataError('validation', 'That position is off the canvas.');
  const { error } = await supabase
    .from('graph_positions')
    .upsert({ entity_id: entityId, campaign_id: campaignId, x: Math.round(x), y: Math.round(y), pinned });
  if (error) throw toDataError(error);
}

/** DM only: pins many nodes at once (where they are drawn now), in one request. */
export async function savePositions(campaignId: string, positions: readonly NodePosition[]): Promise<void> {
  if (positions.length === 0) return;
  const rows = positions.map(({ entityId, x, y, pinned }) => {
    if (![x, y].every(v => Number.isFinite(v) && Math.abs(v) <= LIMIT))
      throw new DataError('validation', 'A position is off the canvas.');
    return { entity_id: entityId, campaign_id: campaignId, x: Math.round(x), y: Math.round(y), pinned };
  });
  const { error } = await supabase.from('graph_positions').upsert(rows);
  if (error) throw toDataError(error);
}

/** DM only: shows a hidden entity or relationship to the players and tells everyone connected. */
export async function revealInWeb(kind: 'entity' | 'link', id: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('reveal_in_web', { p_kind: kind, p_id: id });
  if (error) throw toDataError(error);
  return data === true;
}
