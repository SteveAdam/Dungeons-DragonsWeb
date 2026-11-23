// /dev/web?nodes=500&edges=1000[&pinned=1] (development builds only): the relationship web's canvas on a generated web, to
// measure it (P4-8 asks for 500 nodes and 1,000 edges). Timings go to window.__webBench: the first layout, and a
// re-filter (hiding one type and laying out again). The first is measured from page load, so it includes loading.
import { useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '../../components/ui';
import { ENTITY_TYPES, type Entity, type EntityLink } from '../../data/entities';
import { filterGraph, fixedNodes, NO_FILTER, toElements } from '../../lib/relationshipGraph';
import { GraphCanvas } from '../graph/GraphCanvas';

/** A small seeded random generator, so every run draws the same web. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function generate(nodes: number, edges: number) {
  const rand = seeded(42);
  const entities: Entity[] = Array.from({ length: nodes }, (_, i) => ({
    id: `n${i}`,
    campaignId: 'bench',
    type: ENTITY_TYPES[i % 6],
    name: `Entity ${i}`,
    folderId: null,
    visibleToPlayers: i % 9 !== 0,
    sortOrder: i,
    tags: [],
  }));
  const seen = new Set<string>();
  const links: EntityLink[] = [];
  while (links.length < edges && links.length < (nodes * (nodes - 1)) / 2) {
    // mostly near neighbours, some long threads: clusters like a real campaign
    const a = Math.floor(rand() * nodes);
    const b = rand() < 0.8 ? (a + 1 + Math.floor(rand() * 12)) % nodes : Math.floor(rand() * nodes);
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    if (a === b || seen.has(key)) continue;
    seen.add(key);
    links.push({
      id: `e${links.length}`,
      aId: `n${a}`,
      bId: `n${b}`,
      labelAb: 'knows',
      labelBa: 'is known by',
      hidden: links.length % 11 === 0,
    });
  }
  return { entities, links };
}

declare global {
  interface Window {
    __webBench?: { nodes: number; edges: number; firstLayoutMs?: number; refilterMs?: number };
  }
}

export default function WebBenchPage() {
  const [params] = useSearchParams();
  const nodes = Number(params.get('nodes') ?? 500);
  const edges = Number(params.get('edges') ?? 1000);
  const all = useMemo(() => generate(nodes, edges), [nodes, edges]);
  const [hideNpcs, setHideNpcs] = useState(false);
  // the first layout is timed from page load (performance.now() counts from navigation start); a re-filter from the click
  const started = useRef(0);
  const phase = useRef<'first' | 'refilter' | 'idle'>('first');
  const [result, setResult] = useState('Laying out…');

  const shown = useMemo(
    () => filterGraph(all, hideNpcs ? { ...NO_FILTER, types: ENTITY_TYPES.filter(t => t !== 'npc') } : NO_FILTER),
    [all, hideNpcs],
  );
  // ?pinned=1: every node already has a pinned position (a web the DM pinned), so it opens without a layout
  const pinned = params.get('pinned') === '1';
  const positions = useMemo(
    () =>
      pinned
        ? all.entities.map((e, i) => ({ entityId: e.id, x: (i % 25) * 90, y: Math.floor(i / 25) * 90, pinned: true }))
        : [],
    [all, pinned],
  );
  const elements = useMemo(() => toElements(shown, positions), [shown, positions]);
  const fixed = useMemo(() => fixedNodes(shown.entities, positions), [shown, positions]);

  const done = () => {
    const ms = Math.round(performance.now() - started.current);
    window.__webBench = { ...(window.__webBench ?? { nodes, edges }) };
    if (phase.current === 'first') window.__webBench.firstLayoutMs = ms;
    if (phase.current === 'refilter') window.__webBench.refilterMs = ms;
    phase.current = 'idle';
    setResult(
      `${nodes} nodes, ${edges} edges: first layout ${window.__webBench.firstLayoutMs} ms${
        window.__webBench.refilterMs ? `, re-filter ${window.__webBench.refilterMs} ms` : ''
      }`,
    );
  };

  return (
    <main style={{ padding: '1rem' }}>
      <p role="status" style={{ color: 'var(--paper)' }}>
        {result}
      </p>
      <Button
        onClick={() => {
          started.current = performance.now();
          phase.current = 'refilter';
          setHideNpcs(h => !h);
        }}
      >
        Toggle NPCs
      </Button>
      <div style={{ border: '3px double var(--gold-dark)', background: 'var(--desk)', marginTop: '0.75rem' }}>
        <GraphCanvas
          elements={elements}
          fixed={fixed}
          selectedId={null}
          editable
          reducedMotion
          arriving={new Set()}
          onArrived={() => {}}
          onSelect={() => {}}
          onMoved={() => {}}
          description={`${shown.entities.length} entities`}
          onLayoutDone={done}
        />
      </div>
    </main>
  );
}
