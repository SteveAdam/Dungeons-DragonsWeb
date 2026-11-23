import { describe, expect, it } from 'vitest';
import type { Entity, EntityFolder, EntityLink } from '../data/entities';
import {
  describeGraph,
  filterGraph,
  fixedNodes,
  neighbourIds,
  NO_FILTER,
  relationshipRows,
  toElements,
  TYPE_SHAPES,
} from './relationshipGraph';

const entity = (id: string, name: string, type: Entity['type'], over: Partial<Entity> = {}): Entity => ({
  id,
  campaignId: 'c1',
  type,
  name,
  folderId: null,
  visibleToPlayers: true,
  sortOrder: 0,
  tags: [],
  ...over,
});
const link = (id: string, aId: string, bId: string, labelAb: string, labelBa: string, hidden = false): EntityLink => ({
  id,
  aId,
  bId,
  labelAb,
  labelBa,
  hidden,
});

const maren = entity('maren', 'Captain Maren', 'npc', { tags: ['harbour'], folderId: 'port' });
const port = entity('port', 'Port Vellum', 'location', { tags: ['harbour', 'act 2'], folderId: 'coast' });
const choir = entity('choir', 'Drowned Choir', 'faction', { visibleToPlayers: false });
const wood = entity('wood', 'Mourning Wood', 'location');
const orsa = entity('orsa', 'Orsa', 'npc');
const pack = entity('pack', 'Thornwolf Pack', 'faction');
const all = [maren, port, choir, wood, orsa, pack];
const links = [
  link('l1', 'maren', 'port', 'owns', 'is owned by'),
  link('l2', 'port', 'choir', 'serves', 'is served by', true),
  link('l3', 'port', 'wood', 'holds', 'is held by'),
  link('l4', 'orsa', 'wood', 'lives in', 'is home to'),
  link('l5', 'pack', 'wood', 'hunts in', 'is hunted by'),
];
const folders: EntityFolder[] = [
  { id: 'coast', campaignId: 'c1', parentId: null, name: 'Sword Coast', sortOrder: 0 },
  { id: 'port', campaignId: 'c1', parentId: 'coast', name: 'Port Vellum', sortOrder: 0 },
];
const ids = (d: { entities: Entity[] }) => d.entities.map(e => e.id).sort();

describe('filters (REL-3)', () => {
  it('no filter keeps everything', () => {
    expect(filterGraph({ entities: all, links }, NO_FILTER)).toEqual({ entities: all, links });
  });

  it('by type, keeping only relationships between what is left', () => {
    const out = filterGraph({ entities: all, links }, { ...NO_FILTER, types: ['location', 'faction'] });
    expect(ids(out)).toEqual(['choir', 'pack', 'port', 'wood']);
    expect(out.links.map(l => l.id)).toEqual(['l2', 'l3', 'l5']);
  });

  it('by folder, including the folders under it', () => {
    expect(ids(filterGraph({ entities: all, links }, { ...NO_FILTER, folderId: 'coast' }, folders))).toEqual([
      'maren',
      'port',
    ]);
    expect(ids(filterGraph({ entities: all, links }, { ...NO_FILTER, folderId: 'port' }, folders))).toEqual(['maren']);
  });

  it('by tags (all of them) and by part of a name', () => {
    expect(ids(filterGraph({ entities: all, links }, { ...NO_FILTER, tags: ['harbour', 'act 2'] }))).toEqual(['port']);
    expect(ids(filterGraph({ entities: all, links }, { ...NO_FILTER, search: 'WOOD' }))).toEqual(['wood']);
  });

  it('neighbours of the selected node, to depth 1 or 2', () => {
    expect([...neighbourIds('port', links, 1)].sort()).toEqual(['choir', 'maren', 'port', 'wood']);
    expect([...neighbourIds('port', links, 2)].sort()).toEqual(['choir', 'maren', 'orsa', 'pack', 'port', 'wood']);
    const out = filterGraph({ entities: all, links }, { ...NO_FILTER, around: { id: 'maren', depth: 1 } });
    expect(ids(out)).toEqual(['maren', 'port']);
    expect(out.links.map(l => l.id)).toEqual(['l1']);
  });
});

describe('what a player gets (REL-1)', () => {
  it('a relationship whose other end is not there is dropped, and never reaches a neighbour search', () => {
    // a player's data: the hidden faction and the hidden link are not in it
    const theirs = { entities: all.filter(e => e.visibleToPlayers), links: links.filter(l => !l.hidden) };
    // and even if a link to a missing entity slipped in, it would not be drawn
    const out = filterGraph({ entities: theirs.entities, links: [...theirs.links, links[1]] }, NO_FILTER);
    expect(out.links.map(l => l.id)).not.toContain('l2');
    expect(ids(out)).not.toContain('choir');
  });
});

describe('elements', () => {
  it('a shape per type, hidden ones marked, saved positions used, edges from a to b with both labels', () => {
    const els = toElements({ entities: [maren, choir], links: [links[1]] }, [
      { entityId: 'maren', x: 10, y: 20, pinned: true },
    ]);
    expect(els[0]).toEqual({
      group: 'nodes',
      data: { id: 'maren', label: 'Captain Maren', type: 'npc', shape: 'ellipse', hidden: false, pinned: true },
      position: { x: 10, y: 20 },
      classes: 'pinned',
    });
    expect(els[1]).toMatchObject({ data: { shape: 'hexagon', hidden: true }, classes: 'hidden' });
    expect(els[1]).not.toHaveProperty('position');
    expect(els[2]).toEqual({
      group: 'edges',
      data: { id: 'l2', source: 'port', target: 'choir', label: 'serves / is served by', hidden: true },
      classes: 'hidden',
    });
  });

  it('every type has its own shape', () => {
    expect(new Set(Object.values(TYPE_SHAPES)).size).toBe(Object.keys(TYPE_SHAPES).length);
  });

  it('only pinned positions of shown nodes are fixed for the layout', () => {
    expect(
      fixedNodes(
        [maren, port],
        [
          { entityId: 'maren', x: 1, y: 2, pinned: true },
          { entityId: 'port', x: 3, y: 4, pinned: false },
          { entityId: 'wood', x: 5, y: 6, pinned: true },
        ],
      ),
    ).toEqual([{ nodeId: 'maren', position: { x: 1, y: 2 } }]);
  });
});

describe('words', () => {
  it('describes the canvas, and lists relationships for the table', () => {
    expect(describeGraph({ entities: [maren, port], links: [links[0]] }, 6)).toBe(
      '2 entities and 1 relationship shown (of 6 entities). The table view lists every relationship.',
    );
    expect(
      relationshipRows({ entities: all, links: [links[3], links[0]] }).map(r => [r.from, r.relationship, r.to]),
    ).toEqual([
      ['Captain Maren', 'owns', 'Port Vellum'],
      ['Orsa', 'lives in', 'Mourning Wood'],
    ]);
  });
});
