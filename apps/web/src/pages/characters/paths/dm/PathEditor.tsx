// P6-6, DM only: running a path. Reorder the steps (drag a row, or Move up and Move down from the keyboard), show or
// hide each one, tick it off or undo it, ask for a check step's check, read the DM notes, edit the whole path, open a
// draft, complete it (with a confirmation of the reward) or end it.
import { GripVertical } from 'lucide-react';
import { useId, useState, type DragEvent } from 'react';
import { HandoutDialog } from '../../../../components/handouts/HandoutDialog';
import { Button, ICON_PROPS } from '../../../../components/ui';
import { friendlyMessage } from '../../../../data/errors';
import type { DmPath, DmPathStep } from '../../../../data/paths';
import { usePathAction } from '../../../../hooks/usePaths';
import { stepDetail, stepTitle, STEP_STATE_NAMES } from '../pathText';
import restStyles from '../../rest/rest.module.css';
import styles from '../paths.module.css';
import { CompletePathDialog } from './CompletePathDialog';
import { PathWizard } from './PathWizard';

function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  if (from < 0 || from >= out.length || to < 0 || to >= out.length) return out;
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item);
  return out;
}

function CompleteStepDialog({
  campaignId,
  step,
  onClose,
}: {
  campaignId: string;
  step: DmPathStep;
  onClose: () => void;
}) {
  const id = useId();
  const [note, setNote] = useState('');
  const [override, setOverride] = useState(false);
  const action = usePathAction(campaignId);
  const isCheck = step.kind === 'pass_check';
  return (
    <HandoutDialog title={`Tick off: ${stepTitle(step)}`} kicker="Path step" onClose={onClose}>
      <div className={styles.detail}>
        <div className={restStyles.field}>
          <label htmlFor={`${id}-note`}>A short note the player sees (optional)</label>
          <textarea
            id={`${id}-note`}
            className={styles.textarea}
            value={note}
            maxLength={1000}
            onChange={e => setNote(e.target.value)}
          />
        </div>
        {isCheck && (
          <label className={restStyles.check}>
            <input type="checkbox" checked={override} onChange={e => setOverride(e.target.checked)} />
            Pass it without the roll (or despite it)
          </label>
        )}
        {action.isError && (
          <p role="alert" className={restStyles.error}>
            {friendlyMessage(action.error)}
          </p>
        )}
        <div className={restStyles.actions}>
          <Button
            disabled={action.isPending}
            onClick={() =>
              action.mutate(
                { action: 'completeStep', stepId: step.id, note: note.trim(), override },
                { onSuccess: onClose },
              )
            }
          >
            Mark it done
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </div>
    </HandoutDialog>
  );
}

function EndPathDialog({ campaignId, path, onClose }: { campaignId: string; path: DmPath; onClose: () => void }) {
  const id = useId();
  const [note, setNote] = useState('');
  const action = usePathAction(campaignId);
  return (
    <HandoutDialog title={`End ${path.name}?`} kicker="Ability path" onClose={onClose}>
      <div className={styles.detail}>
        <p>The path stops here, without its reward. The log keeps it.</p>
        <div className={restStyles.field}>
          <label htmlFor={`${id}-note`}>Why (optional)</label>
          <Input id={`${id}-note`} value={note} onChange={setNote} />
        </div>
        {action.isError && (
          <p role="alert" className={restStyles.error}>
            {friendlyMessage(action.error)}
          </p>
        )}
        <div className={restStyles.actions}>
          <Button
            disabled={action.isPending}
            onClick={() =>
              action.mutate({ action: 'cancel', pathId: path.id, note: note.trim() }, { onSuccess: onClose })
            }
          >
            End the path
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Keep it
          </Button>
        </div>
      </div>
    </HandoutDialog>
  );
}

function Input({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  return (
    <input id={id} className={styles.select} value={value} maxLength={1000} onChange={e => onChange(e.target.value)} />
  );
}

export function PathEditor({
  campaignId,
  characterName,
  path,
}: {
  campaignId: string;
  characterName: string;
  path: DmPath;
}) {
  const action = usePathAction(campaignId);
  const [order, setOrder] = useState<string[] | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [said, setSaid] = useState('');
  const [dialog, setDialog] = useState<
    { kind: 'edit' } | { kind: 'complete' } | { kind: 'end' } | { kind: 'step'; step: DmPathStep } | null
  >(null);
  const finished = path.status === 'completed' || path.status === 'cancelled';
  const ids = order ?? path.steps.map(s => s.id);
  const byId = new Map(path.steps.map(s => [s.id, s]));
  const steps = ids.map(i => byId.get(i)).filter((s): s is DmPathStep => !!s);
  const changed = order !== null && order.join() !== path.steps.map(s => s.id).join();

  const move = (from: number, to: number) => {
    if (to < 0 || to >= ids.length) return;
    setOrder(moveItem(ids, from, to));
    setSaid(`${stepTitle(steps[from])} is now step ${to + 1} of ${ids.length}.`);
  };
  const onDrop = (e: DragEvent, to: number) => {
    e.preventDefault();
    if (dragging !== null) move(dragging, to);
    setDragging(null);
  };
  function saveOrder() {
    // the steps keep everything but their place; what each waits on stays as it was
    const kept = steps.map(st => ({
      id: st.id,
      kind: st.kind,
      title: st.title,
      params: st.params,
      state: st.state,
      dependsOn: st.dependsOn,
      optional: st.optional,
    }));
    action.mutate({ action: 'update', pathId: path.id, changes: { steps: kept } }, { onSuccess: () => setOrder(null) });
  }

  return (
    <section className={restStyles.box} aria-label="Run the path">
      <h4 className={restStyles.label}>Run the path</h4>
      {path.dmNotes && (
        <p className={styles.meta}>
          <strong>DM notes:</strong> {path.dmNotes}
        </p>
      )}
      <div className={restStyles.actions}>
        {!finished && (
          <Button variant="ghost" onClick={() => setDialog({ kind: 'edit' })}>
            Edit path…
          </Button>
        )}
        {path.status === 'requested' && (
          <Button
            variant="ghost"
            disabled={action.isPending}
            onClick={() => action.mutate({ action: 'update', pathId: path.id, changes: { open: true } })}
          >
            Open the draft to the player
          </Button>
        )}
        {(path.status === 'active' || path.status === 'ready') && (
          <Button onClick={() => setDialog({ kind: 'complete' })}>Complete path…</Button>
        )}
        {!finished && (
          <Button variant="ghost" onClick={() => setDialog({ kind: 'end' })}>
            End path…
          </Button>
        )}
      </div>

      {steps.length > 0 && (
        <>
          <p className={styles.meta}>Drag a step, or use its Move up and Move down buttons, then save the order.</p>
          <ol className={styles.lines} aria-label="Steps, in order">
            {steps.map((s, i) => {
              const canToggle = !finished && (s.state === 'hidden' || s.state === 'revealed');
              const detail = stepDetail(s);
              return (
                <li
                  key={s.id}
                  className={styles.editorStep}
                  draggable={!finished}
                  data-dragging={dragging === i || undefined}
                  onDragStart={() => setDragging(i)}
                  onDragOver={e => e.preventDefault()}
                  onDrop={e => onDrop(e, i)}
                  onDragEnd={() => setDragging(null)}
                >
                  <GripVertical {...ICON_PROPS} aria-hidden="true" className={styles.dragHandle} />
                  <div className={styles.detail}>
                    <span className={styles.lineTitle}>
                      {i + 1}. {stepTitle(s)} <span className={styles.lineState}>({STEP_STATE_NAMES[s.state]})</span>
                    </span>
                    {detail && <span className={styles.lineState}>{detail}</span>}
                    {s.result?.auto && s.result.event?.text && (
                      <span className={styles.lineState}>Done automatically: {s.result.event.text}</span>
                    )}
                    {s.result?.check && (
                      <span className={styles.lineState}>
                        Rolled {s.result.check.total} against DC {s.result.check.dc}
                      </span>
                    )}
                    <div className={styles.row}>
                      <label className={restStyles.check}>
                        <input
                          type="checkbox"
                          checked={s.state !== 'hidden'}
                          disabled={!canToggle || action.isPending}
                          onChange={e => action.mutate({ action: e.target.checked ? 'reveal' : 'hide', stepId: s.id })}
                        />
                        Shown to the player
                      </label>
                      {!finished && s.kind === 'pass_check' && !s.checkRequestId && s.state !== 'done' && (
                        <button
                          type="button"
                          className={styles.smallButton}
                          disabled={action.isPending}
                          onClick={() => action.mutate({ action: 'check', stepId: s.id })}
                        >
                          Ask for the check
                        </button>
                      )}
                      {!finished && s.state !== 'done' && (
                        <button
                          type="button"
                          className={styles.smallButton}
                          onClick={() => setDialog({ kind: 'step', step: s })}
                        >
                          Mark done…
                        </button>
                      )}
                      {!finished && s.state === 'done' && (
                        <button
                          type="button"
                          className={styles.smallButton}
                          disabled={action.isPending}
                          onClick={() => action.mutate({ action: 'undo', stepId: s.id })}
                        >
                          Undo
                        </button>
                      )}
                      {!finished && (
                        <>
                          <button
                            type="button"
                            className={styles.smallButton}
                            disabled={i === 0}
                            onClick={() => move(i, i - 1)}
                            aria-label={`Move ${stepTitle(s)} up`}
                          >
                            Move up
                          </button>
                          <button
                            type="button"
                            className={styles.smallButton}
                            disabled={i === steps.length - 1}
                            onClick={() => move(i, i + 1)}
                            aria-label={`Move ${stepTitle(s)} down`}
                          >
                            Move down
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
          <p role="status" className={styles.srOnly}>
            {said}
          </p>
          {changed && (
            <div className={restStyles.actions}>
              <Button disabled={action.isPending} onClick={saveOrder}>
                Save the order
              </Button>
              <Button variant="ghost" onClick={() => setOrder(null)}>
                Put it back
              </Button>
            </div>
          )}
        </>
      )}
      {action.isError && (
        <p role="alert" className={restStyles.error}>
          {friendlyMessage(action.error)}
        </p>
      )}

      {dialog?.kind === 'edit' && (
        <PathWizard
          campaignId={campaignId}
          characterId={path.characterId}
          characterName={characterName}
          source={{ path }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'complete' && (
        <CompletePathDialog campaignId={campaignId} path={path} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'end' && <EndPathDialog campaignId={campaignId} path={path} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'step' && (
        <CompleteStepDialog campaignId={campaignId} step={dialog.step} onClose={() => setDialog(null)} />
      )}
    </section>
  );
}
