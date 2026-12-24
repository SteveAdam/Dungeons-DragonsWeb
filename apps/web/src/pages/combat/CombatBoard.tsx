// P5-6: the battle grid. The map with its grid, tokens by size and side (each side its own shape, initials, and an
// accessible name), the squares the active combatant can reach shaded, and a pending move drawn as a ghost until it is
// confirmed. Pan by dragging the map (or scrolling), zoom with the buttons, Ctrl and the wheel, or a pinch.
// The active combatant's own token moves with a drag or the arrow keys; Enter confirms and Escape cancels.
// P5-8: the map's terrain and obstacles are drawn over the grid; while the DM draws one, a click adds a point instead.
// P5-9: while an area spell is being placed, a click (or a drag) on the map places its point, the squares it covers
// are shaded and the creatures it reaches are marked.
import { footprint } from '@dnd-manager/rules-engine';
import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import type { BattleFeatureRow } from '../../data/battleFeatures';
import type { ViewCombatant } from '../../data/combat';
import { cellKey, TOKEN_SHAPE, tokenLabel, type Cell } from './combatGrid';
import { initials } from './encounterDraft';
import { FeatureLayer } from './FeatureLayer';
import { LightShade, type LightShadeProps } from '../../components/light/LightShade';
import type { FeatureDraft } from './FeatureTools';
import styles from './Combat.module.css';

export interface CombatBoardProps {
  combatants: readonly ViewCombatant[];
  board: { cols: number; rows: number };
  /** One square, in CSS pixels. */
  cell: number;
  imageUrl: string | null;
  /** The map's own size and squares, once the image has loaded. */
  image: { width: number; height: number } | null;
  pxPerSquare: number;
  onImageSize: (size: { width: number; height: number }) => void;
  currentId: string | null;
  /** The token the viewer may move now: the current combatant's, when it is theirs to move. */
  movableId: string | null;
  reachable: ReadonlySet<string>;
  pendingTo: Cell | null;
  onPendingTo: (cell: Cell | null) => void;
  onConfirmMove: () => void;
  targetId: string | null;
  onTarget: (id: string | null) => void;
  /** The tooltip that describes the chosen target. */
  tooltipId: string | null;
  onZoom: (step: number) => void;
  /** P5-8: the map's terrain and obstacles. */
  features?: readonly BattleFeatureRow[];
  /** P5-8: the shape the DM is drawing: a click on the map adds a point to it (in image pixels). */
  draft?: FeatureDraft | null;
  onDrawPoint?: (point: { x: number; y: number }) => void;
  /** P5-9: placing an area spell: where the pointer is on the grid, in squares (not rounded). */
  onAimPoint?: (point: { x: number; y: number }) => void;
  /** P5-9: the squares the area covers, and the combatants it reaches. */
  aimCells?: ReadonlySet<string>;
  affectedIds?: ReadonlySet<string>;
  /** P6-10: the map's light (feet per image pixel from the grid); none in Bright Light. */
  light?: Omit<LightShadeProps, 'width' | 'height' | 'showSources'> | null;
}

const KEYS: Record<string, Cell> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};

export function CombatBoard(props: CombatBoardProps) {
  const { combatants, board, cell, movableId, reachable, pendingTo } = props;
  const viewport = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const pan = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<number | null>(null);
  const dragging = useRef(false);

  const movable = combatants.find(c => c.id === movableId) ?? null;
  const origin = movable && movable.x !== null && movable.y !== null ? { x: movable.x, y: movable.y } : null;

  const cellAt = (clientX: number, clientY: number): Cell | null => {
    const rect = surface.current?.getBoundingClientRect();
    if (!rect || !rect.width) return null;
    return { x: Math.floor((clientX - rect.left) / cell), y: Math.floor((clientY - rect.top) / cell) };
  };
  const drawing = !!props.draft && !!props.onDrawPoint;
  /** Where a click lands on the map image, in its own pixels. */
  const imagePoint = (clientX: number, clientY: number) => {
    const rect = surface.current?.getBoundingClientRect();
    if (!rect || !rect.width) return null;
    const scale = props.pxPerSquare / cell;
    return { x: Math.round((clientX - rect.left) * scale), y: Math.round((clientY - rect.top) * scale) };
  };
  const aiming = !!props.onAimPoint && !drawing;
  const aimAt = (clientX: number, clientY: number) => {
    const rect = surface.current?.getBoundingClientRect();
    if (!rect || !rect.width) return;
    props.onAimPoint!({ x: (clientX - rect.left) / cell, y: (clientY - rect.top) / cell });
  };
  const aimDrag = useRef(false);
  const click = (clientX: number, clientY: number) => {
    if (aiming) aimAt(clientX, clientY);
    else if (drawing) {
      const p = imagePoint(clientX, clientY);
      if (p) props.onDrawPoint!(p);
    } else choose(cellAt(clientX, clientY));
  };
  const choose = (to: Cell | null) => {
    if (!to || !origin) return;
    if (to.x === origin.x && to.y === origin.y) props.onPendingTo(null);
    else if (reachable.has(cellKey(to))) props.onPendingTo(to);
  };

  // the map: drag to pan with a mouse, pinch to zoom on a touch screen (one finger scrolls as usual)
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') {
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.current.size === 2) {
        const [a, b] = [...touches.current.values()];
        pinch.current = Math.hypot(a.x - b.x, a.y - b.y);
      }
      return;
    }
    if (e.button !== 0 || !viewport.current) return;
    if (aiming) {
      // placing a spell: the drag moves the area instead of the map
      aimDrag.current = true;
      aimAt(e.clientX, e.clientY);
      return;
    }
    pan.current = {
      x: e.clientX,
      y: e.clientY,
      left: viewport.current.scrollLeft,
      top: viewport.current.scrollTop,
      moved: false,
    };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' && touches.current.has(e.pointerId)) {
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.current.size === 2 && pinch.current) {
        const [a, b] = [...touches.current.values()];
        const ratio = Math.hypot(a.x - b.x, a.y - b.y) / pinch.current;
        if (ratio > 1.25 || ratio < 0.8) {
          props.onZoom(ratio > 1 ? 1 : -1);
          pinch.current = Math.hypot(a.x - b.x, a.y - b.y);
        }
      }
      return;
    }
    if (aimDrag.current) {
      aimAt(e.clientX, e.clientY);
      return;
    }
    const p = pan.current;
    if (!p || !viewport.current) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) p.moved = true;
    viewport.current.scrollLeft = p.left - dx;
    viewport.current.scrollTop = p.top - dy;
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') {
      touches.current.delete(e.pointerId);
      if (touches.current.size < 2) pinch.current = null;
      if (!pinch.current) click(e.clientX, e.clientY);
      return;
    }
    if (aimDrag.current) {
      aimDrag.current = false;
      return;
    }
    const p = pan.current;
    pan.current = null;
    // a click on the map, not a drag: a reachable square becomes the move's end
    if (p && !p.moved) click(e.clientX, e.clientY);
  };

  // the active token: drag it, or move it with the arrow keys
  const tokenPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    dragging.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const tokenPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    if (!dragging.current) return;
    const at = cellAt(e.clientX, e.clientY);
    if (at && origin && (at.x !== (pendingTo?.x ?? origin.x) || at.y !== (pendingTo?.y ?? origin.y))) choose(at);
  };
  const tokenPointerUp = (e: PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    dragging.current = false;
  };
  const tokenKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!origin) return;
    const step = KEYS[e.key];
    if (step) {
      e.preventDefault();
      const from = pendingTo ?? origin;
      choose({ x: from.x + step.x, y: from.y + step.y });
    } else if (e.key === 'Enter' && pendingTo) {
      e.preventDefault();
      props.onConfirmMove();
    } else if (e.key === 'Escape') {
      props.onPendingTo(null);
    }
  };

  const width = board.cols * cell;
  const height = board.rows * cell;
  const size = (c: ViewCombatant) => footprint({ x: 0, y: 0 }, c.size).reduce((n, f) => Math.max(n, f.x + 1), 1);
  const at = (x: number, y: number, span = 1) => ({
    left: x * cell,
    top: y * cell,
    width: span * cell,
    height: span * cell,
  });

  return (
    <div
      ref={viewport}
      className={styles.viewport}
      onWheel={e => {
        if (!e.ctrlKey) return;
        e.preventDefault();
        props.onZoom(e.deltaY < 0 ? 1 : -1);
      }}
    >
      <div
        ref={surface}
        className={styles.surface}
        style={{ width, height, backgroundSize: `${cell}px ${cell}px` }}
        data-drawing={drawing || aiming || undefined}
        data-aiming={aiming || undefined}
        data-testid="combat-surface"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          pan.current = null;
          aimDrag.current = false;
          touches.current.clear();
          pinch.current = null;
        }}
      >
        {props.imageUrl && (
          <img
            src={props.imageUrl}
            alt=""
            draggable={false}
            className={styles.mapImage}
            style={
              props.image
                ? {
                    width: (props.image.width / props.pxPerSquare) * cell,
                    height: (props.image.height / props.pxPerSquare) * cell,
                  }
                : undefined
            }
            onLoad={e =>
              props.onImageSize({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })
            }
          />
        )}
        <div className={styles.gridLines} style={{ backgroundSize: `${cell}px ${cell}px` }} aria-hidden="true" />
        {(props.features?.length || props.draft) && (
          <FeatureLayer
            features={props.features ?? []}
            draft={props.draft ?? null}
            width={width}
            height={height}
            scale={cell / props.pxPerSquare}
          />
        )}
        {props.light && (
          <svg
            className={styles.featureLayer}
            width={width}
            height={height}
            viewBox={`0 0 ${(width * props.pxPerSquare) / cell} ${(height * props.pxPerSquare) / cell}`}
            data-testid="light-layer"
            aria-hidden="true"
          >
            <LightShade
              width={(width * props.pxPerSquare) / cell}
              height={(height * props.pxPerSquare) / cell}
              {...props.light}
            />
          </svg>
        )}
        {[...reachable].map(k => {
          const [x, y] = k.split(',').map(Number);
          return <div key={k} className={styles.reach} style={at(x, y)} aria-hidden="true" data-testid="reach" />;
        })}
        {[...(props.aimCells ?? [])].map(k => {
          const [x, y] = k.split(',').map(Number);
          if (x < 0 || y < 0 || x >= board.cols || y >= board.rows) return null;
          return (
            <div key={`aim-${k}`} className={styles.aimCell} style={at(x, y)} aria-hidden="true" data-testid="aim" />
          );
        })}
        {movable && pendingTo && (
          <div className={styles.ghost} style={at(pendingTo.x, pendingTo.y, size(movable))} aria-hidden="true" />
        )}
        {combatants.map(c => {
          if (c.x === null || c.y === null) return null;
          const mine = c.id === movableId;
          const isTarget = c.id === props.targetId;
          return (
            <button
              key={c.id}
              type="button"
              className={styles.boardToken}
              style={at(c.x, c.y, size(c))}
              data-side={c.side}
              data-shape={TOKEN_SHAPE[c.side]}
              data-now={c.id === props.currentId || undefined}
              data-target={isTarget || undefined}
              data-affected={props.affectedIds?.has(c.id) || undefined}
              data-defeated={c.defeated || undefined}
              data-hidden={c.hidden || undefined}
              aria-label={`${
                mine ? `${tokenLabel(c)}. Use the arrow keys to plan a move, Enter to confirm` : tokenLabel(c)
              }${props.affectedIds?.has(c.id) ? '. In the spell’s area' : ''}`}
              aria-pressed={mine ? undefined : isTarget}
              aria-describedby={isTarget && props.tooltipId ? props.tooltipId : undefined}
              onPointerDown={mine ? tokenPointerDown : e => e.stopPropagation()}
              onPointerMove={mine ? tokenPointerMove : undefined}
              onPointerUp={mine ? tokenPointerUp : e => e.stopPropagation()}
              onKeyDown={mine ? tokenKey : undefined}
              onClick={mine ? undefined : () => props.onTarget(isTarget ? null : c.id)}
            >
              <span className={styles.tokenText}>{initials(c.name)}</span>
              {c.defeated && <span className={styles.tokenDown}>down</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
