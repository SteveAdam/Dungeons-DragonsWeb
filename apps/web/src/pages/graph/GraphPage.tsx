// P4-8: the relationship web at /campaigns/:id/graph (REL-1 to REL-4). Everyone sees the entities and relationships
// they may read (row level security decides; a player's data holds no hidden name); the DM sees everything, hidden
// things dashed, and can drag and pin nodes, reveal, and tie or cut threads. A canvas and a table show the same web.
import { ArrowLeft, LayoutGrid, Table2 } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { ErrorNotice } from '../../components/ErrorNotice';
import { LoadingRunes } from '../../components/LoadingRunes';
import { Button, Cell, ICON_PROPS, iconClasses, IconLink, PageGrid, Paper } from '../../components/ui';
import { ENTITY_TYPE_LABELS, ENTITY_TYPES, type EntityType } from '../../data/entities';
import { friendlyMessage } from '../../data/errors';
import type { NodePosition } from '../../data/graph';
import { useDmMode } from '../../hooks/useDmMode';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import { usePinAll, useRelationshipWeb, useSavePosition } from '../../hooks/useRelationshipWeb';
import {
  describeGraph,
  filterGraph,
  fixedNodes,
  NO_FILTER,
  toElements,
  type GraphFilter,
} from '../../lib/relationshipGraph';
import { useShowDmIndicator } from '../../state/dmIndicator';
import { GraphCanvas, type GraphCanvasHandle } from './GraphCanvas';
import { GraphFilters, ShapeIcon } from './GraphFilters';
import { GraphPanel } from './GraphPanel';
import { RelationshipTable } from './RelationshipTable';
import styles from './graph.module.css';

const NO_POSITIONS: NodePosition[] = [];

export default function GraphPage() {
  const { campaignId = '' } = useParams();
  const { dmMode, roleLoading } = useDmMode(campaignId);
  useShowDmIndicator(dmMode);
  if (roleLoading) return <LoadingRunes>Unrolling the web…</LoadingRunes>;
  return <RelationshipWeb key={String(dmMode)} campaignId={campaignId} dmMode={dmMode} />;
}

function RelationshipWeb({ campaignId, dmMode }: { campaignId: string; dmMode: boolean }) {
  const web = useRelationshipWeb(campaignId, dmMode);
  const savePosition = useSavePosition(campaignId);
  const pinAll = usePinAll(campaignId);
  const reducedMotion = usePrefersReducedMotion();
  const canvas = useRef<GraphCanvasHandle>(null);
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState<GraphFilter>(NO_FILTER);
  const [depth, setDepth] = useState<0 | 1 | 2>(0);
  const view = params.get('view') === 'table' ? 'table' : 'canvas';
  const selectedId = params.get('entity');

  const setParam = (key: string, value: string | null) =>
    setParams(
      now => {
        const next = new URLSearchParams(now);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  const select = (id: string | null) => setParam('entity', id);

  const entities = web.entities.data;
  const links = web.links.data;
  const all = useMemo(() => ({ entities: entities ?? [], links: links ?? [] }), [entities, links]);
  const selected = all.entities.find(e => e.id === selectedId) ?? null;
  const effective: GraphFilter = { ...filter, around: depth && selected ? { id: selected.id, depth } : null };
  const shown = useMemo(
    () => filterGraph(all, effective, web.folders.data ?? []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, filter, depth, selected?.id, web.folders.data],
  );
  const positions = web.positions.data ?? NO_POSITIONS;
  const elements = useMemo(() => toElements(shown, positions), [shown, positions]);
  const fixed = useMemo(() => fixedNodes(shown.entities, positions), [shown.entities, positions]);
  const tags = useMemo(() => [...new Set(all.entities.flatMap(e => e.tags))].sort(), [all.entities]);
  const types = useMemo(
    () => ENTITY_TYPES.filter(t => all.entities.some(e => e.type === t)) as EntityType[],
    [all.entities],
  );

  if (web.entities.isError) return <ErrorNotice error={web.entities.error} onRetry={() => web.entities.refetch()} />;
  if (web.links.isError) return <ErrorNotice error={web.links.error} onRetry={() => web.links.refetch()} />;
  if (!entities || !links || web.positions.isPending) return <LoadingRunes>Unrolling the web…</LoadingRunes>;

  const description = describeGraph(shown, all.entities.length);
  const pinnedNow = !!positions.find(p => p.entityId === selected?.id)?.pinned;
  const pin = (pinned: boolean) => {
    if (!selected) return;
    const at = canvas.current?.positionOf(selected.id) ?? positions.find(p => p.entityId === selected.id);
    if (at) savePosition.mutate({ entityId: selected.id, x: at.x, y: at.y, pinned });
  };

  return (
    <PageGrid className={styles.page}>
      <Cell>
        <div className={styles.top}>
          <IconLink to={`/campaigns/${campaignId}`} icon={ArrowLeft}>
            Campaign
          </IconLink>
          <h1 className={styles.title}>Relationship web</h1>
        </div>
      </Cell>
      <Cell>
        <Paper as="div" texture="flat" className={styles.filterPaper}>
          <div className={styles.viewSwitch} role="group" aria-label="View">
            <Button
              variant="ghost"
              className={iconClasses.host}
              aria-pressed={view === 'canvas'}
              onClick={() => setParam('view', null)}
            >
              <LayoutGrid {...ICON_PROPS} />
              Web
            </Button>
            <Button
              variant="ghost"
              className={iconClasses.host}
              aria-pressed={view === 'table'}
              onClick={() => setParam('view', 'table')}
            >
              <Table2 {...ICON_PROPS} />
              Table
            </Button>
          </div>
          <GraphFilters
            filter={filter}
            onChange={setFilter}
            dmMode={dmMode}
            folders={web.folders.data ?? []}
            tags={tags}
            types={types}
            selectedName={selected?.name ?? null}
            depth={depth}
            onDepth={setDepth}
          />
        </Paper>
      </Cell>
      <Cell className={styles.main}>
        <div className={styles.stage}>
          {view === 'canvas' ? (
            <div className={styles.frame}>
              <GraphCanvas
                ref={canvas}
                elements={elements}
                fixed={fixed}
                selectedId={selectedId}
                editable={dmMode}
                reducedMotion={reducedMotion}
                arriving={web.arriving}
                onArrived={web.settled}
                onSelect={select}
                onMoved={(id, x, y) => {
                  // a node the DM drags stays where it was dropped, pinned, for everyone's first layout
                  savePosition.mutate({ entityId: id, x, y, pinned: true });
                }}
                description={description}
              />
              <ul className={styles.legend} aria-label="Shapes">
                {types.map(t => (
                  <li key={t}>
                    <ShapeIcon type={t} />
                    {ENTITY_TYPE_LABELS[t]}
                  </li>
                ))}
                <li>Shape shows type, not just colour.</li>
                {dmMode && <li>Dashed: hidden from players. Gold rim: pinned.</li>}
              </ul>
            </div>
          ) : (
            <Paper as="div" texture="flat" className={styles.tablePaper}>
              <RelationshipTable data={shown} dmMode={dmMode} selectedId={selectedId} onSelect={select} />
            </Paper>
          )}
          <p className={styles.description} aria-live="polite">
            {description}
          </p>
          {(savePosition.error ?? pinAll.error) && (
            <p role="alert" className={styles.problem}>
              {friendlyMessage(savePosition.error ?? pinAll.error)}
            </p>
          )}
        </div>
        <aside className={styles.side} aria-label="Selected">
          {selected ? (
            <GraphPanel
              key={selected.id}
              campaignId={campaignId}
              entity={selected}
              entities={all.entities}
              links={all.links}
              dmMode={dmMode}
              pinned={pinnedNow}
              onPin={pin}
              onSelect={select}
            />
          ) : (
            <Paper as="div" texture="flat" className={styles.panel}>
              <h2 className={styles.panelTitle}>The web</h2>
              <p className={styles.summary}>
                {all.entities.length === 0
                  ? 'Nothing in the codex yet.'
                  : `Choose a ${view === 'canvas' ? 'node' : 'name'} to read about it and its relationships.`}
              </p>
              {dmMode && view === 'canvas' && (
                <>
                  <p className={styles.muted}>Drag a node to pin it there for everyone’s layout.</p>
                  <Button variant="ghost" onClick={() => canvas.current?.relayout()}>
                    Lay out again
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={pinAll.isPending}
                    onClick={() =>
                      pinAll.mutate(
                        (canvas.current?.allPositions() ?? []).map(p => ({
                          entityId: p.id,
                          x: p.x,
                          y: p.y,
                          pinned: true,
                        })),
                      )
                    }
                  >
                    Pin every node where it is
                  </Button>
                  <p className={styles.muted}>
                    {pinAll.isSuccess
                      ? 'Pinned: the web now opens like this for everyone, without laying out again.'
                      : 'A big web then opens at once for everyone, without laying out again.'}
                  </p>
                </>
              )}
            </Paper>
          )}
        </aside>
      </Cell>
    </PageGrid>
  );
}
