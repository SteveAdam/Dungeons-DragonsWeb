// P4-8: the web itself, drawn by Cytoscape and laid out by fcose. React owns the data; this component hands it to
// Cytoscape as a diff (added, removed, changed), so a filter or a reveal does not throw the layout away. Pinned nodes
// are held where the DM put them (fcose's fixed-node constraint); the rest are laid out around them. Colours and fonts
// come from the design tokens. The canvas carries a text description; the table view is its keyboard alternative.
import cytoscape, { type Core, type ElementDefinition, type StylesheetJson } from 'cytoscape';
import fcose from 'cytoscape-fcose';
import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import type { GraphElement } from '../../lib/relationshipGraph';
import styles from './graph.module.css';

let registered = false;
function register() {
  if (registered) return;
  cytoscape.use(fcose);
  registered = true;
}

export interface GraphCanvasHandle {
  /** Where a node is drawn now (to pin it there). */
  positionOf: (id: string) => { x: number; y: number } | null;
  /** Lays everything out again (pinned nodes stay). */
  relayout: () => void;
  /** Where every node is drawn now. */
  allPositions: () => { id: string; x: number; y: number }[];
  /** Fits the web in view. */
  fit: () => void;
}

interface Props {
  elements: readonly GraphElement[];
  fixed: readonly { nodeId: string; position: { x: number; y: number } }[];
  selectedId: string | null;
  /** The DM drags nodes; players only look. */
  editable: boolean;
  reducedMotion: boolean;
  /** Ids just revealed: they fade in (unless motion is reduced). */
  arriving: ReadonlySet<string>;
  onArrived: (ids: string[]) => void;
  onSelect: (id: string | null) => void;
  onMoved: (id: string, x: number, y: number) => void;
  description: string;
  /** Told when a layout has finished (for the performance bench). */
  onLayoutDone?: () => void;
  ref?: Ref<GraphCanvasHandle>;
}

const token = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

function stylesheet(): StylesheetJson {
  const paper = token('--paper', 'white');
  const desk = token('--desk', 'black');
  const gold = token('--gold', 'goldenrod');
  const goldLight = token('--gold-light', 'gold');
  const waxLight = token('--wax-red-light', 'firebrick');
  const heading = token('--font-heading', 'serif');
  const body = token('--font-body', 'serif');
  const byType: Record<string, string> = {
    npc: token('--verdigris', 'seagreen'),
    player: token('--verdigris-light', 'mediumseagreen'),
    party: token('--verdigris-dark', 'darkgreen'),
    location: token('--wax-red', 'brown'),
    item: token('--gold-dark', 'darkgoldenrod'),
    faction: token('--stone-dark', 'dimgray'),
    lore: token('--stone-light', 'gray'),
    session: token('--iron-light', 'black'),
  };
  return [
    {
      selector: 'node',
      style: {
        shape: 'data(shape)' as never,
        width: 46,
        height: 46,
        'background-color': (n: cytoscape.NodeSingular) => byType[n.data('type')] ?? byType.lore,
        'border-width': 2,
        'border-color': paper,
        label: 'data(label)',
        color: paper,
        'font-family': heading,
        'font-size': 14,
        'text-valign': 'bottom',
        'text-margin-y': 8,
        'text-outline-color': desk,
        'text-outline-width': 2,
        'min-zoomed-font-size': 7,
      },
    },
    { selector: 'node.pinned', style: { 'border-color': gold, 'border-width': 4 } },
    { selector: 'node.hidden', style: { 'border-style': 'dashed', 'background-opacity': 0.55 } },
    {
      selector: 'node:selected',
      style: {
        'border-color': goldLight,
        'border-width': 5,
        'underlay-color': gold,
        'underlay-opacity': 0.25,
        'underlay-padding': 8,
      },
    },
    {
      selector: 'edge',
      style: {
        width: 2.5,
        'line-color': waxLight,
        'curve-style': 'bezier',
        'target-arrow-shape': 'triangle',
        'target-arrow-color': waxLight,
        'arrow-scale': 1.1,
        label: 'data(label)',
        color: paper,
        'font-family': body,
        'font-size': 12,
        'text-rotation': 'autorotate',
        'text-background-color': desk,
        'text-background-opacity': 0.85,
        'text-background-padding': '2px',
        'min-zoomed-font-size': 9,
      },
    },
    { selector: 'edge.hidden', style: { 'line-style': 'dashed', 'line-dash-pattern': [6, 4] } },
    { selector: 'edge:selected', style: { 'line-color': gold, 'target-arrow-color': gold, width: 4 } },
  ];
}

export function GraphCanvas({
  elements,
  fixed,
  selectedId,
  editable,
  reducedMotion,
  arriving,
  onArrived,
  onSelect,
  onMoved,
  description,
  onLayoutDone,
  ref,
}: Props) {
  const box = useRef<HTMLDivElement>(null);
  const cy = useRef<Core | null>(null);
  const handlers = useRef({ onSelect, onMoved, onArrived, onLayoutDone });
  const fixedRef = useRef(fixed);
  const motionRef = useRef(reducedMotion);
  const laidOut = useRef(false);
  // where nodes a filter took away were, so they come back to the same place (and nothing reshuffles)
  const lastSeen = useRef(new Map<string, { x: number; y: number }>());

  useEffect(() => {
    handlers.current = { onSelect, onMoved, onArrived, onLayoutDone };
    fixedRef.current = fixed;
    motionRef.current = reducedMotion;
  });

  // A fresh layout starts from scratch (and packs separate clusters side by side); an incremental one, after a filter
  // or a reveal, starts from where nodes are. fcose cannot pack clusters incrementally (it fails inside
  // relocateComponent). "draft" quality (spectral only) leaves big webs in a clump, so it is not used. If a layout
  // fails anyway, one fresh
  // attempt is made; the page never breaks on it.
  const runLayout = (fresh: boolean) => {
    const c = cy.current;
    if (!c || c.nodes().length === 0) return;
    const present = new Set(c.nodes().map(n => n.id()));
    const big = c.elements().length > 300;
    const fixedHere = fixedRef.current.filter(f => present.has(f.nodeId));
    // every node pinned: nothing to lay out, so a big web opens at once where the DM left it
    if (fresh && fixedHere.length === present.size) {
      c.layout({ name: 'preset', fit: true, padding: 40 }).run();
      return;
    }
    const options = (scratch: boolean) =>
      ({
        name: 'fcose',
        quality: 'default',
        randomize: scratch,
        packComponents: scratch,
        animate: !motionRef.current && !big,
        animationDuration: 500,
        fit: true,
        padding: 40,
        // big webs: fewer iterations, and labels left out of the sums (it is a hairball at that size anyway)
        nodeDimensionsIncludeLabels: !big,
        numIter: big ? 1000 : 2500,
        nodeRepulsion: () => 9000,
        idealEdgeLength: () => 140,
        fixedNodeConstraint: fixedHere,
      }) as cytoscape.LayoutOptions;
    try {
      c.layout(options(fresh)).run();
    } catch (first) {
      try {
        if (fresh) throw first;
        c.layout(options(true)).run();
      } catch (e) {
        console.warn('The relationship web could not be laid out', e);
        handlers.current.onLayoutDone?.();
      }
    }
  };

  // create once
  useEffect(() => {
    register();
    if (!box.current) return;
    const c = cytoscape({
      container: box.current,
      style: stylesheet(),
      minZoom: 0.15,
      maxZoom: 3,
      boxSelectionEnabled: false,
      autoungrabify: !editable,
      // big webs: skip edges and labels while panning or zooming
      hideEdgesOnViewport: true,
      textureOnViewport: true,
    });
    c.on('tap', 'node', e => handlers.current.onSelect(e.target.id()));
    c.on('tap', e => {
      if (e.target === c) handlers.current.onSelect(null);
    });
    c.on('layoutstop', () => handlers.current.onLayoutDone?.());
    c.on('dragfree', 'node', e => {
      const p = e.target.position();
      handlers.current.onMoved(e.target.id(), p.x, p.y);
    });
    cy.current = c;
    return () => {
      c.destroy();
      cy.current = null;
      laidOut.current = false;
    };
  }, [editable]);

  // elements, as a diff
  useEffect(() => {
    const c = cy.current;
    if (!c) return;
    const wanted = new Map(elements.map(e => [e.data.id, e]));
    let removed = false;
    let addedNodes: string[] = [];
    let addedEdges = false;
    c.batch(() => {
      c.elements().forEach(el => {
        if (!wanted.has(el.id())) {
          if (el.isNode()) lastSeen.current.set(el.id(), { ...el.position() });
          el.remove();
          removed = true;
        }
      });
      const added: ElementDefinition[] = [];
      for (const e of elements) {
        const now = c.getElementById(e.data.id);
        if (now.empty()) {
          added.push({
            group: e.group,
            data: { ...e.data },
            classes: e.classes,
            ...(e.group === 'nodes' && (e.position ?? lastSeen.current.get(e.data.id))
              ? { position: e.position ?? lastSeen.current.get(e.data.id) }
              : {}),
          });
        } else {
          now.data({ ...e.data });
          now.classes(e.classes);
        }
      }
      // nodes before the edges that join them
      if (added.length) {
        c.add([...added.filter(a => a.group === 'nodes'), ...added.filter(a => a.group === 'edges')]);
        addedNodes = added.filter(a => a.group === 'nodes' && !a.position).map(a => String(a.data.id));
        addedEdges = added.some(a => a.group === 'edges');
      }
    });
    if (!laidOut.current) {
      runLayout(true);
      laidOut.current = true;
    } else if (addedNodes.length) {
      // a new node starts beside something it is tied to (not on top of everything at 0,0), then the web settles
      for (const id of addedNodes) {
        const node = c.getElementById(id) as cytoscape.NodeSingular;
        const anchor = node
          .neighborhood('node')
          .filter(n => !addedNodes.includes(n.id()))
          .first() as cytoscape.NodeSingular;
        const at = anchor.nonempty()
          ? anchor.position()
          : { x: c.extent().x1 + c.extent().w / 2, y: c.extent().y1 + c.extent().h / 2 };
        node.position({
          x: at.x + 60 * Math.cos(addedNodes.indexOf(id)),
          y: at.y + 60 * Math.sin(addedNodes.indexOf(id)),
        });
      }
      runLayout(false);
    } else if (removed || addedEdges) {
      // hiding things, or bringing back what was already placed, needs no new layout
      handlers.current.onLayoutDone?.();
    }
  }, [elements]);

  // what was just revealed fades in
  useEffect(() => {
    const c = cy.current;
    if (!c || arriving.size === 0) return;
    const here = [...arriving].filter(id => c.getElementById(id).nonempty());
    if (here.length === 0) return;
    if (!motionRef.current) {
      for (const id of here) {
        const el = c.getElementById(id);
        el.style('opacity', 0);
        el.animate({ style: { opacity: 1 } }, { duration: 900, complete: () => el.removeStyle('opacity') });
      }
    }
    handlers.current.onArrived(here);
  }, [arriving, elements]);

  // the selection follows the page's state
  useEffect(() => {
    const c = cy.current;
    if (!c) return;
    c.$(':selected').unselect();
    if (selectedId) c.getElementById(selectedId).select();
  }, [selectedId, elements]);

  useImperativeHandle(ref, () => ({
    positionOf: id => {
      const n = cy.current?.getElementById(id);
      return n && n.nonempty() ? { ...n.position() } : null;
    },
    relayout: () => runLayout(true),
    allPositions: () => cy.current?.nodes().map(n => ({ id: n.id(), ...n.position() })) ?? [],
    fit: () => cy.current?.fit(undefined, 40),
  }));

  return <div ref={box} className={styles.canvas} role="img" aria-label={`Relationship web: ${description}`} />;
}
