// P5-8: the DM's draw tools for the combat map. Difficult Terrain is a polygon; an obstacle a polygon or a line, with
// the cover it gives. Click the map to add corners (or add them by square from the keyboard), then finish. Each feature
// can be relabelled, given another cover level, or deleted. Everyone sees them; the function uses them.
import { useState } from 'react';
import type { BattleFeatureRow, FeatureCover, FeatureKind } from '../../data/battleFeatures';
import styles from './Combat.module.css';
import { describeFeature } from './combatGrid';

export interface FeatureDraft {
  kind: FeatureKind;
  /** An obstacle drawn as a line: two points. */
  line: boolean;
  cover: FeatureCover;
  label: string;
  points: { x: number; y: number }[];
}

const COVERS: [FeatureCover, string][] = [
  ['half', 'Half cover (+2)'],
  ['three_quarters', 'Three-quarters cover (+5)'],
  ['total', 'Total cover'],
];

export function FeatureTools({
  features,
  draft,
  onDraft,
  pxPerSquare,
  busy,
  error,
  onCreate,
  onUpdate,
  onDelete,
}: {
  features: readonly BattleFeatureRow[];
  draft: FeatureDraft | null;
  onDraft: (draft: FeatureDraft | null) => void;
  pxPerSquare: number;
  busy: boolean;
  error: string | null;
  onCreate: (draft: FeatureDraft) => Promise<unknown>;
  onUpdate: (id: string, changes: { label?: string; cover?: FeatureCover }) => Promise<unknown>;
  onDelete: (id: string) => Promise<unknown>;
}) {
  const [column, setColumn] = useState('');
  const [row, setRow] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editCover, setEditCover] = useState<FeatureCover>('half');

  const start = (kind: FeatureKind, line = false) =>
    onDraft({ kind, line, cover: draft?.cover ?? 'half', label: '', points: [] });
  const need = draft ? (draft.kind === 'obstacle' && draft.line ? 2 : 3) : 0;
  const full = !!draft && draft.line && draft.points.length >= 2;
  const addCorner = () => {
    const c = Math.round(Number(column));
    const r = Math.round(Number(row));
    if (!draft || full || !Number.isFinite(c) || !Number.isFinite(r) || c < 1 || r < 1) return;
    // the top left corner of that square
    onDraft({ ...draft, points: [...draft.points, { x: (c - 1) * pxPerSquare, y: (r - 1) * pxPerSquare }] });
  };

  return (
    <section className={styles.dmBlock} aria-labelledby="feature-tools">
      <h3 id="feature-tools" className={styles.dmHeading}>
        Draw on the map
      </h3>
      {!draft ? (
        <div className={styles.buttonWrap}>
          <button type="button" className={styles.smallButton} onClick={() => start('difficult_terrain')}>
            Draw difficult terrain
          </button>
          <button type="button" className={styles.smallButton} onClick={() => start('obstacle')}>
            Draw an obstacle (shape)
          </button>
          <button type="button" className={styles.smallButton} onClick={() => start('obstacle', true)}>
            Draw a wall (line)
          </button>
        </div>
      ) : (
        <form
          className={styles.dialogForm}
          aria-label="The feature being drawn"
          onSubmit={e => {
            e.preventDefault();
            if (draft.points.length >= need) void onCreate(draft).then(r => r !== null && onDraft(null));
          }}
        >
          <p role="status" className={styles.muted}>
            {draft.kind === 'difficult_terrain' ? 'Difficult terrain' : draft.line ? 'A wall' : 'An obstacle'}:{' '}
            {draft.points.length} of {draft.line ? 2 : `at least ${need}`} points. Click the map to add{' '}
            {draft.line ? 'its ends' : 'corners'}.
          </p>
          <div className={styles.damageRow}>
            <label>
              <span>Column</span>
              <input inputMode="numeric" value={column} onChange={e => setColumn(e.target.value)} />
            </label>
            <label>
              <span>Row</span>
              <input inputMode="numeric" value={row} onChange={e => setRow(e.target.value)} />
            </label>
            <button type="button" className={styles.smallButton} disabled={full} onClick={addCorner}>
              Add a point at that square’s corner
            </button>
          </div>
          {draft.kind === 'obstacle' && (
            <label>
              <span>Cover</span>
              <select value={draft.cover} onChange={e => onDraft({ ...draft, cover: e.target.value as FeatureCover })}>
                {COVERS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            <span>Label (optional)</span>
            <input value={draft.label} maxLength={80} onChange={e => onDraft({ ...draft, label: e.target.value })} />
          </label>
          {error && (
            <p role="alert" className={styles.error}>
              {error}
            </p>
          )}
          <div className={styles.dialogButtons}>
            <button type="submit" className={styles.actionOn} disabled={busy || draft.points.length < need}>
              Finish
            </button>
            <button
              type="button"
              className={styles.action}
              disabled={draft.points.length === 0}
              onClick={() => onDraft({ ...draft, points: draft.points.slice(0, -1) })}
            >
              Undo the last point
            </button>
            <button type="button" className={styles.action} onClick={() => onDraft(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {features.length > 0 && (
        <ul className={styles.conditionList} aria-label="Features on this map">
          {features.map(f =>
            editing === f.id ? (
              <li key={f.id}>
                <form
                  className={styles.damageRow}
                  onSubmit={e => {
                    e.preventDefault();
                    void onUpdate(f.id, {
                      label: editLabel,
                      ...(f.kind === 'obstacle' ? { cover: editCover } : {}),
                    }).then(() => setEditing(null));
                  }}
                >
                  <label>
                    <span>Label</span>
                    <input value={editLabel} maxLength={80} onChange={e => setEditLabel(e.target.value)} />
                  </label>
                  {f.kind === 'obstacle' && (
                    <label>
                      <span>Cover</span>
                      <select value={editCover} onChange={e => setEditCover(e.target.value as FeatureCover)}>
                        {COVERS.map(([v, l]) => (
                          <option key={v} value={v}>
                            {l}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <button type="submit" className={styles.smallButton} disabled={busy}>
                    Save
                  </button>
                  <button type="button" className={styles.smallButton} onClick={() => setEditing(null)}>
                    Cancel
                  </button>
                </form>
              </li>
            ) : (
              <li key={f.id}>
                <span>{describeFeature(f, pxPerSquare)}</span>
                <button
                  type="button"
                  className={styles.smallButton}
                  onClick={() => {
                    setEditing(f.id);
                    setEditLabel(f.label);
                    setEditCover(f.cover ?? 'half');
                  }}
                >
                  Edit {f.label || (f.kind === 'obstacle' ? 'obstacle' : 'terrain')}
                </button>
                <button
                  type="button"
                  className={styles.smallButton}
                  disabled={busy}
                  onClick={() => void onDelete(f.id)}
                >
                  Delete {f.label || (f.kind === 'obstacle' ? 'obstacle' : 'terrain')}
                </button>
              </li>
            ),
          )}
        </ul>
      )}
    </section>
  );
}
