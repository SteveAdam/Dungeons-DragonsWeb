// P5-5: the map with its combat grid. The DM sets the squares' size (typed, or by dragging across a number of
// squares on the image) and places combatants: drag one from the list or the board onto a cell, or choose one and
// click a cell. A chosen token moves with the arrow keys. Positions are kept in grid cells.
import { footprint, type Square } from '@dnd-manager/rules-engine';
import { useRef, useState, type DragEvent, type KeyboardEvent, type PointerEvent } from 'react';
import { Input } from '../../components/ui';
import styles from './EncounterBuilder.module.css';
import { initials, type DraftCombatant } from './encounterDraft';

export interface BoardImage {
  url: string | null;
  /** The image's size in pixels; a combat without a map uses a plain board of this size. */
  width: number;
  height: number;
}

interface Props {
  image: BoardImage;
  pxPerSquare: number;
  board: { cols: number; rows: number };
  list: readonly DraftCombatant[];
  chosen: string | null;
  onChoose: (key: string | null) => void;
  onPlace: (key: string, cell: Square | null) => void;
  calibrating: boolean;
  onCalibrated: (dragPx: number) => void;
}

const percent = (n: number) => `${n * 100}%`;

export function EncounterBoard({
  image,
  pxPerSquare,
  board,
  list,
  chosen,
  onChoose,
  onPlace,
  calibrating,
  onCalibrated,
}: Props) {
  const surface = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ from: { x: number; y: number }; to: { x: number; y: number } } | null>(null);

  /** A point on the screen in image pixels. */
  const imagePoint = (clientX: number, clientY: number) => {
    const r = surface.current!.getBoundingClientRect();
    return {
      x: ((clientX - r.left) * image.width) / Math.max(1, r.width),
      y: ((clientY - r.top) * image.height) / Math.max(1, r.height),
    };
  };
  const cellAt = (clientX: number, clientY: number): Square => {
    const p = imagePoint(clientX, clientY);
    return { x: Math.floor(p.x / pxPerSquare), y: Math.floor(p.y / pxPerSquare) };
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    const key = e.dataTransfer.getData('text/plain');
    if (key) onPlace(key, cellAt(e.clientX, e.clientY));
  };

  const onPointerDown = (e: PointerEvent) => {
    if (!calibrating) return;
    const p = imagePoint(e.clientX, e.clientY);
    setDrag({ from: p, to: p });
    surface.current?.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent) => {
    if (calibrating && drag) setDrag({ ...drag, to: imagePoint(e.clientX, e.clientY) });
  };
  const onPointerUp = () => {
    if (!calibrating || !drag) return;
    onCalibrated(Math.hypot(drag.to.x - drag.from.x, drag.to.y - drag.from.y));
    setDrag(null);
  };

  const onTokenKey = (e: KeyboardEvent, c: DraftCombatant) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (step && c.cell) {
      e.preventDefault();
      onPlace(c.key, { x: c.cell.x + step[0], y: c.cell.y + step[1] });
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      onPlace(c.key, null);
    }
  };

  const cellW = pxPerSquare / image.width;
  const cellH = pxPerSquare / image.height;
  return (
    <div className={styles.boardWrap}>
      <div
        ref={surface}
        className={`${styles.board} ${calibrating ? styles.calibrating : ''}`}
        style={{ aspectRatio: `${image.width} / ${image.height}` }}
        role="application"
        aria-label={`Combat grid, ${board.cols} by ${board.rows} squares`}
        onDragOver={e => e.preventDefault()}
        onDrop={onDrop}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onClick={e => {
          if (calibrating || !chosen || e.target !== e.currentTarget) return;
          onPlace(chosen, cellAt(e.clientX, e.clientY));
        }}
      >
        {image.url && <img src={image.url} alt="" className={styles.mapImage} draggable={false} />}
        <div
          aria-hidden="true"
          className={styles.gridLines}
          style={{
            backgroundSize: `${percent(cellW)} ${percent(cellH)}`,
            width: percent(board.cols * cellW),
            height: percent(board.rows * cellH),
          }}
        />
        {list
          .filter(c => c.cell)
          .map(c => {
            const span = Math.sqrt(footprint({ x: 0, y: 0 }, c.size).length);
            return (
              <button
                key={c.key}
                type="button"
                draggable
                onDragStart={e => e.dataTransfer.setData('text/plain', c.key)}
                onClick={() => onChoose(chosen === c.key ? null : c.key)}
                onKeyDown={e => onTokenKey(e, c)}
                aria-pressed={chosen === c.key}
                aria-label={`${c.name}, at column ${c.cell!.x + 1}, row ${c.cell!.y + 1}`}
                className={`${styles.token} ${styles[c.side]} ${c.hidden ? styles.hiddenToken : ''}`}
                style={{
                  left: percent(c.cell!.x * cellW),
                  top: percent(c.cell!.y * cellH),
                  width: percent(span * cellW),
                  height: percent(span * cellH),
                }}
              >
                <span aria-hidden="true">{initials(c.name)}</span>
              </button>
            );
          })}
        {drag && (
          <svg className={styles.measure} viewBox={`0 0 ${image.width} ${image.height}`} aria-hidden="true">
            <line x1={drag.from.x} y1={drag.from.y} x2={drag.to.x} y2={drag.to.y} />
          </svg>
        )}
      </div>
    </div>
  );
}

/** The grid's controls: square size in feet, pixels per square, and calibration by dragging. */
export function GridControls({
  squareFt,
  pxPerSquare,
  calibrateSquares,
  calibrating,
  onChange,
}: {
  squareFt: number;
  pxPerSquare: number;
  calibrateSquares: number;
  calibrating: boolean;
  onChange: (
    next: Partial<{ squareFt: number; pxPerSquare: number; calibrateSquares: number; calibrating: boolean }>,
  ) => void;
}) {
  const number = (v: string, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number(v) || lo)));
  return (
    <div className={styles.controls}>
      <label className={styles.field}>
        Feet per square
        <Input
          type="number"
          min={1}
          max={100}
          value={squareFt}
          onChange={e => onChange({ squareFt: number(e.target.value, 1, 100) })}
        />
      </label>
      <label className={styles.field}>
        Pixels per square
        <Input
          type="number"
          min={8}
          max={1000}
          value={pxPerSquare}
          onChange={e => onChange({ pxPerSquare: number(e.target.value, 8, 1000) })}
        />
      </label>
      <label className={styles.field}>
        Squares to drag across
        <Input
          type="number"
          min={1}
          max={50}
          value={calibrateSquares}
          onChange={e => onChange({ calibrateSquares: number(e.target.value, 1, 50) })}
        />
      </label>
      <button
        type="button"
        className={styles.textButton}
        aria-pressed={calibrating}
        onClick={() => onChange({ calibrating: !calibrating })}
      >
        {calibrating ? 'Stop calibrating' : 'Calibrate by dragging'}
      </button>
      {calibrating && (
        <p className={styles.hint}>
          Drag across {calibrateSquares} square{calibrateSquares === 1 ? '' : 's'} of the map&apos;s own grid.
        </p>
      )}
    </div>
  );
}
