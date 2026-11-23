// P4-8: the relationship web's logic, apart from any drawing: which entities and relationships a filter keeps, the
// neighbours of a node, and the elements handed to Cytoscape (with each type's shape, and the saved positions).
import type { Entity, EntityFolder, EntityLink, EntityType } from '../data/entities';
import type { NodePosition } from '../data/graph';
import { descendantIds } from './entityTree';

/** Each type has its own shape, so type never depends on colour alone. */
export const TYPE_SHAPES: Record<EntityType, string> = {
  npc: 'ellipse',
  player: 'octagon',
  party: 'pentagon',
  location: 'round-rectangle',
  item: 'diamond',
  faction: 'hexagon',
  lore: 'star',
  session: 'triangle',
};

export interface GraphFilter {
  /** Types to show; empty shows every type. */
  types: readonly EntityType[];
  /** A folder (and everything under it), or null for all. */
  folderId: string | null;
  /** Tags an entity must all have. */
  tags: readonly string[];
  /** Part of a name. */
  search: string;
  /** Only this node and its neighbours, to this depth. */
  around: { id: string; depth: 1 | 2 } | null;
}

export const NO_FILTER: GraphFilter = { types: [], folderId: null, tags: [], search: '', around: null };

export interface GraphData {
  entities: Entity[];
  links: EntityLink[];
}

/** The ids within `depth` relationships of `id` (itself included). */
export function neighbourIds(id: string, links: readonly EntityLink[], depth: number): Set<string> {
  const seen = new Set([id]);
  let frontier = [id];
  for (let d = 0; d < depth; d++) {
    const next: string[] = [];
    for (const l of links) {
      for (const [from, to] of [
        [l.aId, l.bId],
        [l.bId, l.aId],
      ]) {
        if (frontier.includes(from) && !seen.has(to)) {
          seen.add(to);
          next.push(to);
        }
      }
    }
    frontier = next;
  }
  return seen;
}

/**
 * What the filter keeps: entities that pass every condition, and the relationships between two kept entities. A
 * relationship to an entity that is not there (hidden, for a player) is never kept.
 */
export function filterGraph(
  { entities, links }: GraphData,
  filter: GraphFilter,
  folders: readonly EntityFolder[] = [],
): GraphData {
  const inFolder = filter.folderId ? descendantIds(filter.folderId, folders) : null;
  const words = filter.search.toLowerCase().split(/\s+/).filter(Boolean);
  const present = new Set(entities.map(e => e.id));
  const usable = links.filter(l => present.has(l.aId) && present.has(l.bId));
  const near = filter.around ? neighbourIds(filter.around.id, usable, filter.around.depth) : null;
  const kept = entities.filter(
    e =>
      (filter.types.length === 0 || filter.types.includes(e.type)) &&
      (!inFolder || (e.folderId !== null && inFolder.has(e.folderId))) &&
      filter.tags.every(t => e.tags.includes(t)) &&
      words.every(w => e.name.toLowerCase().includes(w)) &&
      (!near || near.has(e.id)),
  );
  const keptIds = new Set(kept.map(e => e.id));
  return { entities: kept, links: usable.filter(l => keptIds.has(l.aId) && keptIds.has(l.bId)) };
}

/** How a relationship reads along its edge: both sides, the first one the arrow's direction. */
export const edgeLabel = (l: EntityLink) => `${l.labelAb} / ${l.labelBa}`;

export interface NodeData {
  id: string;
  label: string;
  type: EntityType;
  shape: string;
  hidden: boolean;
  pinned: boolean;
}

export interface EdgeData {
  id: string;
  source: string;
  target: string;
  label: string;
  hidden: boolean;
}

export type GraphElement =
  | { group: 'nodes'; data: NodeData; position?: { x: number; y: number }; classes: string }
  | { group: 'edges'; data: EdgeData; classes: string };

/** Cytoscape elements: nodes with their shape and saved position, edges a→b ("owns" points from a to b). */
export function toElements({ entities, links }: GraphData, positions: readonly NodePosition[]): GraphElement[] {
  const at = new Map(positions.map(p => [p.entityId, p]));
  return [
    ...entities.map(e => {
      const p = at.get(e.id);
      return {
        group: 'nodes' as const,
        data: {
          id: e.id,
          label: e.name,
          type: e.type,
          shape: TYPE_SHAPES[e.type],
          hidden: !e.visibleToPlayers,
          pinned: p?.pinned ?? false,
        },
        ...(p ? { position: { x: p.x, y: p.y } } : {}),
        classes: [!e.visibleToPlayers ? 'hidden' : '', p?.pinned ? 'pinned' : ''].filter(Boolean).join(' '),
      };
    }),
    ...links.map(l => ({
      group: 'edges' as const,
      data: { id: l.id, source: l.aId, target: l.bId, label: edgeLabel(l), hidden: l.hidden },
      classes: l.hidden ? 'hidden' : '',
    })),
  ];
}

/** The pinned nodes among those shown, for fcose's fixed-node constraint. */
export function fixedNodes(
  shown: readonly Entity[],
  positions: readonly NodePosition[],
): { nodeId: string; position: { x: number; y: number } }[] {
  const ids = new Set(shown.map(e => e.id));
  return positions
    .filter(p => p.pinned && ids.has(p.entityId))
    .map(p => ({ nodeId: p.entityId, position: { x: p.x, y: p.y } }));
}

/** One line for screen readers on what the canvas shows. */
export function describeGraph({ entities, links }: GraphData, total: number): string {
  const what = `${entities.length} ${entities.length === 1 ? 'entity' : 'entities'} and ${links.length} ${
    links.length === 1 ? 'relationship' : 'relationships'
  }`;
  return `${what} shown${entities.length < total ? ` (of ${total} entities)` : ''}. The table view lists every relationship.`;
}

/** Rows for the table view: one per relationship, read from its first side, sorted by name. */
export function relationshipRows({ entities, links }: GraphData) {
  const name = new Map(entities.map(e => [e.id, e.name]));
  return links
    .map(l => ({
      link: l,
      from: name.get(l.aId) ?? '',
      relationship: l.labelAb,
      reverse: l.labelBa,
      to: name.get(l.bId) ?? '',
    }))
    .sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
}
