// P6-11: the DM's traps on a map. What waits for a decision comes first ("Trap triggered: apply?" and failed
// disarms); then the trap to place, from one of the app's own templates (starting points to edit, not traps from a
// book); then the traps on this map, each of which can be changed, copied, set off, reset or removed; then the log.
// While this panel is open a click on the map places the trap (or moves the one being changed, or adds a corner).
import {
  TRAP_TEMPLATE_KEYS,
  trapFromTemplate,
  trapProblems,
  type TrapTemplateKey,
} from '@dnd-manager/rules-engine/traps';
import { Copy, Pencil, RotateCcw, ShieldAlert, Trash2, X, Zap } from 'lucide-react';
import { useState } from 'react';
import { Button, ICON_PROPS, iconClasses } from '../../../components/ui';
import { effectText, logText, STATE_WORDS, TEMPLATE_WORDS } from '../../../components/traps/trapText';
import traps from '../../../components/traps/traps.module.css';
import { friendlyMessage } from '../../../data/errors';
import type { MapTrap, TrapLogEntry, TrapPrompt, TrapResolution } from '../../../data/traps';
import type { TrapAction } from '../../../hooks/useTraps';
import styles from '../travel/travel.module.css';
import { TrapForm } from './TrapForm';
import type { TrapEdit } from './trapEdit';

interface Props {
  traps: readonly MapTrap[];
  prompts: readonly TrapPrompt[];
  log: readonly TrapLogEntry[];
  /** Every character of the campaign, by id: who a prompt names, and who else might be in the area. */
  characters: readonly { id: string; name: string }[];
  edit: TrapEdit;
  onEdit: (edit: TrapEdit) => void;
  ftPerPx: number | null;
  onAction: (action: TrapAction) => void;
  onApply: (promptId: string, characterIds: string[]) => void;
  /** The last trap applied, to read back what the server rolled. */
  resolution: TrapResolution | null;
  busy: boolean;
  error: unknown;
}

export function TrapPanel(props: Props) {
  const { edit, onEdit } = props;
  const [template, setTemplate] = useState<TrapTemplateKey>('darts');
  const problems = trapProblems(edit.draft);
  const placingShape = edit.draft.shape === 'polygon';
  const changing = edit.id ? props.traps.find(t => t.id === edit.id) : null;

  const startFrom = (key: TrapTemplateKey) => {
    setTemplate(key);
    onEdit({ id: null, draft: trapFromTemplate(key, { x: 0, y: 0 }) });
  };

  return (
    <section className={styles.panel} aria-label="Traps">
      <h3 className={styles.title}>Traps</h3>

      {props.prompts.length > 0 && (
        <ul className={traps.list} aria-label="Waiting for you">
          {props.prompts.map(p => (
            <PromptCard key={p.id} prompt={p} {...props} />
          ))}
        </ul>
      )}

      {props.resolution && (
        <div className={traps.prompt} role="status" aria-label="What the trap did">
          <h4>{props.resolution.trap}</h4>
          <p className={traps.note}>
            Rolled{' '}
            {props.resolution.rolled.length
              ? props.resolution.rolled
                  .map(r => `${r.expression}: ${r.rolls.join(' + ')} = ${r.total} ${r.type}`)
                  .join('; ')
              : 'no damage'}
            .
          </p>
          <ul className={traps.log}>
            {props.resolution.results.map(r => (
              <li key={r.characterId}>
                {r.name}
                {r.save
                  ? `: save ${r.save.total} against DC ${r.save.dc}, ${r.save.success ? 'made it' : 'failed'}`
                  : ''}
                {`: ${r.damage} damage (${r.hpBefore} → ${r.hpAfter} hit points)`}
                {r.conditionsAdded.length ? `, now ${r.conditionsAdded.join(', ')}` : ''}
                {r.dead ? '. Dead.' : '.'}
              </li>
            ))}
          </ul>
        </div>
      )}

      <form
        aria-label={changing ? `Change ${changing.name}` : 'A trap to place'}
        onSubmit={e => {
          e.preventDefault();
          if (problems.length) return;
          if (edit.id) props.onAction({ kind: 'update', trapId: edit.id, draft: edit.draft });
          else props.onAction({ kind: 'add', draft: edit.draft });
          onEdit({ id: null, draft: trapFromTemplate(template, { x: 0, y: 0 }) });
        }}
      >
        {!changing && (
          <div className={styles.row}>
            <label className={styles.field}>
              Start from (app default templates: edit them to fit)
              <select
                className={styles.select}
                value={template}
                onChange={e => startFrom(e.target.value as TrapTemplateKey)}
              >
                {TRAP_TEMPLATE_KEYS.map(k => (
                  <option key={k} value={k}>
                    {TEMPLATE_WORDS[k]}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        <TrapForm draft={edit.draft} onDraft={draft => onEdit({ ...edit, draft })} ftPerPx={props.ftPerPx} />
        <p className={styles.muted} role="status">
          {placingShape
            ? `Click the map for each corner of the area (${edit.draft.points.length} so far).`
            : changing
              ? 'Click the map to move it, change what you need, then save.'
              : 'Click the map to place it.'}
          {problems.length > 0 && (placingShape || changing) ? ` ${problems[0]}` : ''}
          {!props.ftPerPx ? ' This map has no scale: a passive check only notices a trap a group is standing in.' : ''}
        </p>
        <div className={styles.row}>
          {(changing || placingShape) && (
            <Button type="submit" className={iconClasses.host} disabled={problems.length > 0 || props.busy}>
              <ShieldAlert {...ICON_PROPS} className={iconClasses.icon} />
              {changing ? 'Save the trap' : 'Place the area'}
            </Button>
          )}
          {placingShape && edit.draft.points.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              className={iconClasses.host}
              onClick={() => onEdit({ ...edit, draft: { ...edit.draft, points: [] } })}
            >
              <RotateCcw {...ICON_PROPS} className={iconClasses.icon} />
              Clear the corners
            </Button>
          )}
          {changing && (
            <Button type="button" variant="ghost" className={iconClasses.host} onClick={() => startFrom(template)}>
              <X {...ICON_PROPS} className={iconClasses.icon} />
              Cancel
            </Button>
          )}
        </div>
      </form>

      {props.error != null && (
        <p className={styles.muted} role="alert">
          {friendlyMessage(props.error)}
        </p>
      )}

      {props.traps.length > 0 ? (
        <ul className={traps.list} aria-label="Traps on this map">
          {props.traps.map(t => (
            <li key={t.id} className={traps.item}>
              <span className={traps.itemHead}>
                <span className={traps.itemName}>{t.name}</span>
                <span className={traps.badge} data-state={t.state}>
                  {STATE_WORDS[t.state]}
                </span>
              </span>
              <span className={traps.note}>
                Found with DC {t.detect.dc} {t.detect.skill === 'perception' ? 'Perception' : 'Investigation'}
                {t.detect.passive ? '' : ' (searching only)'}. {effectText(t.effect)}.
              </span>
              <span className={traps.actions}>
                <Button
                  variant="ghost"
                  className={iconClasses.host}
                  aria-label={`Change ${t.name}`}
                  onClick={() =>
                    onEdit({
                      id: t.id,
                      draft: {
                        name: t.name,
                        shape: t.shape,
                        x: t.x,
                        y: t.y,
                        radius: t.radius,
                        points: t.points,
                        detect: t.detect,
                        trigger: t.trigger,
                        disarm: t.disarm,
                        effect: t.effect,
                        notes: t.notes,
                      },
                    })
                  }
                >
                  <Pencil {...ICON_PROPS} className={iconClasses.icon} />
                  Change
                </Button>
                <Button
                  variant="ghost"
                  className={iconClasses.host}
                  aria-label={`Copy ${t.name}`}
                  disabled={props.busy}
                  onClick={() => props.onAction({ kind: 'duplicate', trapId: t.id })}
                >
                  <Copy {...ICON_PROPS} className={iconClasses.icon} />
                  Copy
                </Button>
                {(t.state === 'armed' || t.state === 'detected') && (
                  <Button
                    variant="ghost"
                    className={iconClasses.host}
                    aria-label={`Set off ${t.name}`}
                    disabled={props.busy}
                    onClick={() => props.onAction({ kind: 'trigger', trapId: t.id })}
                  >
                    <Zap {...ICON_PROPS} className={iconClasses.icon} />
                    Set off
                  </Button>
                )}
                {t.state !== 'armed' && (
                  <Button
                    variant="ghost"
                    className={iconClasses.host}
                    aria-label={`Reset ${t.name} to armed`}
                    disabled={props.busy}
                    onClick={() => props.onAction({ kind: 'reset', trapId: t.id })}
                  >
                    <RotateCcw {...ICON_PROPS} className={iconClasses.icon} />
                    Reset
                  </Button>
                )}
                <Button
                  variant="ghost"
                  className={iconClasses.host}
                  aria-label={`Remove ${t.name}`}
                  disabled={props.busy}
                  onClick={() => props.onAction({ kind: 'remove', trapId: t.id })}
                >
                  <Trash2 {...ICON_PROPS} className={iconClasses.icon} />
                  Remove
                </Button>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.muted}>No traps on this map yet.</p>
      )}

      {props.log.length > 0 && (
        <details>
          <summary>Trap log</summary>
          <ol className={traps.log} aria-label="Trap log">
            {props.log.map(e => (
              <li key={e.id}>{logText(e)}</li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}

function PromptCard({ prompt, characters, onApply, onAction, busy }: { prompt: TrapPrompt } & Props) {
  // who is in the area: the prompt's characters to start with; the DM can tick or untick anyone
  const [chosen, setChosen] = useState<string[]>(prompt.characterIds);
  const named = new Set(prompt.characterIds);
  const options = [...characters].sort((a, b) => Number(named.has(b.id)) - Number(named.has(a.id)));
  if (prompt.kind === 'disarm_failed') {
    return (
      <li className={traps.prompt}>
        <h4>Disarm failed: {prompt.trapName}</h4>
        <p className={traps.note}>{prompt.reason}. Does it go off?</p>
        <span className={traps.actions}>
          <Button
            className={iconClasses.host}
            disabled={busy}
            onClick={() => onAction({ kind: 'disarm-failed', promptId: prompt.id, setOff: true })}
          >
            <Zap {...ICON_PROPS} className={iconClasses.icon} />
            Set it off
          </Button>
          <Button
            variant="ghost"
            className={iconClasses.host}
            disabled={busy}
            onClick={() => onAction({ kind: 'disarm-failed', promptId: prompt.id, setOff: false })}
          >
            <ShieldAlert {...ICON_PROPS} className={iconClasses.icon} />
            Leave it armed
          </Button>
        </span>
      </li>
    );
  }
  return (
    <li className={traps.prompt}>
      <h4>Trap triggered: apply? {prompt.trapName}</h4>
      <p className={traps.note}>{prompt.reason}. The saves and damage are rolled for you.</p>
      <fieldset className={traps.fieldset}>
        <legend>Who is in the area</legend>
        <div className={traps.conditions}>
          {options.map(c => (
            <label key={c.id} className={traps.check}>
              <input
                type="checkbox"
                checked={chosen.includes(c.id)}
                onChange={e => setChosen(e.target.checked ? [...chosen, c.id] : chosen.filter(x => x !== c.id))}
              />
              {c.name}
            </label>
          ))}
        </div>
      </fieldset>
      <span className={traps.actions}>
        <Button className={iconClasses.host} disabled={busy} onClick={() => onApply(prompt.id, chosen)}>
          <Zap {...ICON_PROPS} className={iconClasses.icon} />
          Apply to {chosen.length === 1 ? '1 character' : `${chosen.length} characters`}
        </Button>
        <Button
          variant="ghost"
          className={iconClasses.host}
          disabled={busy}
          onClick={() => onAction({ kind: 'dismiss', promptId: prompt.id })}
        >
          <X {...ICON_PROPS} className={iconClasses.icon} />
          Let it go
        </Button>
      </span>
    </li>
  );
}
