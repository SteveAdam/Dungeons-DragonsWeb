// P6-8, DM only: "Apply an injury". The DM names it, picks its consequences from the engine's vocabulary (each shown
// in the words the player will read) and the cures players may pursue, each visible, a hint, or hidden. The server
// checks everything again, keeps hidden cures and notes apart, and logs it; the log can undo it.
import {
  ABILITY_LABELS,
  ITEM_TAGS,
  SKILLS,
  SKILL_KEYS,
  consequenceText,
  type Ability,
  type Consequence,
  type CureVisibility,
  type ItemTag,
  type SkillKey,
} from '@dnd-manager/rules-engine';
import { useId, useState } from 'react';
import { HandoutDialog } from '../../../components/handouts/HandoutDialog';
import { Button, Input } from '../../../components/ui';
import { friendlyMessage } from '../../../data/errors';
import type { InjuryDraft } from '../../../data/injuries';
import { useInjuryAction } from '../../../hooks/useInjuries';
import { usePathsDm } from '../../../hooks/usePaths';
import restStyles from '../rest/rest.module.css';
import styles from '../paths/paths.module.css';
import { CONSEQUENCE_KINDS, VISIBILITY_LABELS } from './injuryText';

const TAG_LABELS: Record<ItemTag, string> = {
  two_handed: 'Two-handed weapons',
  shield: 'Shields',
  heavy_armour: 'Heavy armour',
};
const ABILITIES = Object.keys(ABILITY_LABELS) as Ability[];
type Other = Exclude<Consequence, { kind: 'lock_items' }>;
type CureKind = 'spell' | 'path' | 'item' | 'custom';
interface CureRow {
  key: number;
  kind: CureKind;
  value: string;
  visibility: CureVisibility;
  hintText: string;
}
const CURE_LABELS: Record<CureKind, string> = {
  spell: 'A spell',
  path: 'An ability path',
  item: 'An item',
  custom: 'Something else',
};
const CURE_FIELD: Record<CureKind, string> = {
  spell: 'Spell (an SRD spell or your variant)',
  path: 'Path',
  item: 'Item',
  custom: 'What it takes',
};

export function ApplyInjuryDialog({
  campaignId,
  characterId,
  characterName,
  context = '',
  onClose,
}: {
  campaignId: string;
  characterId: string;
  characterName: string;
  /** What happened, e.g. "after a critical bite in round 3". */
  context?: string;
  onClose: () => void;
}) {
  const id = useId();
  const action = useInjuryAction(campaignId);
  const paths = usePathsDm(campaignId, characterId);
  const [name, setName] = useState('');
  const [bodyPart, setBodyPart] = useState('');
  const [what, setWhat] = useState(context);
  const [tags, setTags] = useState<ItemTag[]>([]);
  const [others, setOthers] = useState<Other[]>([]);
  const [cures, setCures] = useState<CureRow[]>([]);
  const [notes, setNotes] = useState('');
  const [shown, setShown] = useState(false);

  const consequences: Consequence[] = [...(tags.length ? [{ kind: 'lock_items' as const, tags }] : []), ...others];
  const problems = [
    ...(name.trim() ? [] : ['Name the injury.']),
    ...(consequences.length ? [] : ['Pick at least one consequence.']),
    ...others.flatMap(o => (o.kind === 'note' && !o.text.trim() ? ['Write the note, or remove it.'] : [])),
    ...cures.flatMap(c => (c.value.trim() ? [] : [`Say which ${CURE_LABELS[c.kind].toLowerCase()} cures it.`])),
  ];

  const setOther = (i: number, c: Other) => setOthers(list => list.map((o, n) => (n === i ? c : o)));
  const setCure = (key: number, patch: Partial<CureRow>) =>
    setCures(list => list.map(c => (c.key === key ? { ...c, ...patch } : c)));

  const draft = (): InjuryDraft => ({
    name: name.trim(),
    bodyPart: bodyPart.trim(),
    context: what.trim(),
    consequences,
    notes: notes.trim(),
    cures: cures.map(c => {
      const base = { visibility: c.visibility, ...(c.hintText.trim() ? { hintText: c.hintText.trim() } : {}) };
      const v = c.value.trim();
      if (c.kind === 'spell') return { ...base, kind: 'spell', ref: v };
      if (c.kind === 'path') {
        const p = paths.data?.find(x => x.id === v);
        return { ...base, kind: 'path', pathId: v, ...(p ? { label: p.name } : {}) };
      }
      if (c.kind === 'item') return { ...base, kind: 'item', itemRef: v };
      return { ...base, kind: 'custom', text: v };
    }),
  });

  return (
    <HandoutDialog
      title="Apply an injury"
      kicker={`${characterName}${what.trim() ? ` · ${what.trim()}` : ''}`}
      onClose={onClose}
      wide
    >
      <form
        className={styles.detail}
        onSubmit={e => {
          e.preventDefault();
          setShown(true);
          if (problems.length) return;
          action.mutate({ action: 'apply', characterId, draft: draft() }, { onSuccess: onClose });
        }}
      >
        <div className={styles.row}>
          <div className={restStyles.field}>
            <label htmlFor={`${id}-name`}>Injury</label>
            <Input
              id={`${id}-name`}
              value={name}
              maxLength={120}
              placeholder="Lost left arm"
              data-autofocus
              onChange={e => setName(e.target.value)}
            />
          </div>
          <div className={restStyles.field}>
            <label htmlFor={`${id}-part`}>Body part</label>
            <Input
              id={`${id}-part`}
              value={bodyPart}
              maxLength={60}
              placeholder="Arm"
              onChange={e => setBodyPart(e.target.value)}
            />
          </div>
          <div className={restStyles.field}>
            <label htmlFor={`${id}-what`}>What happened (optional)</label>
            <Input id={`${id}-what`} value={what} maxLength={200} onChange={e => setWhat(e.target.value)} />
          </div>
        </div>

        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>Consequences (you define)</legend>
          <div role="group" aria-label="Items it locks" className={styles.row}>
            {ITEM_TAGS.map(t => (
              <label key={t} className={restStyles.check}>
                <input
                  type="checkbox"
                  checked={tags.includes(t)}
                  onChange={e => setTags(list => (e.target.checked ? [...list, t] : list.filter(x => x !== t)))}
                />
                {`Cannot use: ${TAG_LABELS[t].toLowerCase()}`}
              </label>
            ))}
          </div>
          {others.map((o, i) => (
            <div key={i} className={styles.editorStep} role="group" aria-label={`Consequence ${i + 1}`}>
              <span className={styles.lineState}>{i + 1}.</span>
              <div className={styles.row}>
                <OtherFields c={o} n={i} id={id} onChange={c => setOther(i, c)} />
                <button
                  type="button"
                  className={styles.smallButton}
                  onClick={() => setOthers(list => list.filter((_, n) => n !== i))}
                >
                  {`Remove consequence ${i + 1}`}
                </button>
              </div>
            </div>
          ))}
          <div className={styles.row}>
            <label htmlFor={`${id}-add`}>Add a consequence</label>
            <select
              id={`${id}-add`}
              className={styles.select}
              value=""
              onChange={e => {
                const k = CONSEQUENCE_KINDS.find(x => x.kind === e.target.value);
                if (k && k.start.kind !== 'lock_items') setOthers(list => [...list, k.start as Other]);
              }}
            >
              <option value="">Pick one…</option>
              {CONSEQUENCE_KINDS.filter(k => k.kind !== 'lock_items').map(k => (
                <option key={k.kind} value={k.kind}>
                  {k.label}
                </option>
              ))}
            </select>
          </div>
          <h3 className={restStyles.subLabel}>The player will read</h3>
          {consequences.length === 0 ? (
            <p className={restStyles.muted}>Nothing yet.</p>
          ) : (
            <ul className={styles.lines} aria-label="What the player will read">
              {consequences.map((c, i) => (
                <li key={i} className={styles.line}>
                  {consequenceText(c) || 'A note (not written yet)'}
                </li>
              ))}
            </ul>
          )}
        </fieldset>

        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>Cures players can pursue</legend>
          {cures.length === 0 && <p className={restStyles.muted}>None yet: only you can mend it.</p>}
          {cures.map((c, i) => (
            <div key={c.key} className={styles.editorStep} role="group" aria-label={`Cure ${i + 1}`}>
              <span className={styles.lineState}>{i + 1}.</span>
              <div className={styles.row}>
                <div className={restStyles.field}>
                  <label htmlFor={`${id}-ck-${c.key}`}>Kind</label>
                  <select
                    id={`${id}-ck-${c.key}`}
                    className={styles.select}
                    value={c.kind}
                    onChange={e => setCure(c.key, { kind: e.target.value as CureKind, value: '' })}
                  >
                    {(Object.keys(CURE_LABELS) as CureKind[]).map(k => (
                      <option key={k} value={k}>
                        {CURE_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className={restStyles.field}>
                  <label htmlFor={`${id}-cv-${c.key}`}>{CURE_FIELD[c.kind]}</label>
                  {c.kind === 'path' ? (
                    <select
                      id={`${id}-cv-${c.key}`}
                      className={styles.select}
                      value={c.value}
                      onChange={e => setCure(c.key, { value: e.target.value })}
                    >
                      <option value="">Pick a path…</option>
                      {(paths.data ?? []).map(p => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <Input
                      id={`${id}-cv-${c.key}`}
                      value={c.value}
                      maxLength={c.kind === 'custom' ? 300 : 120}
                      placeholder={c.kind === 'spell' ? 'Regenerate' : ''}
                      onChange={e => setCure(c.key, { value: e.target.value })}
                    />
                  )}
                </div>
                <div className={restStyles.field}>
                  <label htmlFor={`${id}-cs-${c.key}`}>Who sees it</label>
                  <select
                    id={`${id}-cs-${c.key}`}
                    className={styles.select}
                    value={c.visibility}
                    onChange={e => setCure(c.key, { visibility: e.target.value as CureVisibility })}
                  >
                    {(Object.keys(VISIBILITY_LABELS) as CureVisibility[]).map(v => (
                      <option key={v} value={v}>
                        {VISIBILITY_LABELS[v]}
                      </option>
                    ))}
                  </select>
                </div>
                {c.visibility !== 'hidden' && (
                  <div className={restStyles.field}>
                    <label htmlFor={`${id}-ch-${c.key}`}>
                      {c.visibility === 'hint' ? 'The hint' : 'A line for the player (optional)'}
                    </label>
                    <Input
                      id={`${id}-ch-${c.key}`}
                      value={c.hintText}
                      maxLength={300}
                      onChange={e => setCure(c.key, { hintText: e.target.value })}
                    />
                  </div>
                )}
                <button
                  type="button"
                  className={styles.smallButton}
                  onClick={() => setCures(list => list.filter(x => x.key !== c.key))}
                >
                  {`Remove cure ${i + 1}`}
                </button>
              </div>
            </div>
          ))}
          <div>
            <button
              type="button"
              className={styles.smallButton}
              onClick={() =>
                setCures(list => [
                  ...list,
                  {
                    key: list.reduce((n, c) => Math.max(n, c.key + 1), 0),
                    kind: 'spell',
                    value: '',
                    visibility: 'visible',
                    hintText: '',
                  },
                ])
              }
            >
              Add a cure
            </button>
          </div>
        </fieldset>

        <div className={restStyles.field}>
          <label htmlFor={`${id}-notes`}>Your notes (only you see them)</label>
          <textarea
            id={`${id}-notes`}
            className={styles.textarea}
            value={notes}
            maxLength={4000}
            onChange={e => setNotes(e.target.value)}
          />
        </div>

        {shown && problems.length > 0 && (
          <div role="alert" className={restStyles.error}>
            <ul aria-label="Before applying">
              {problems.map(p => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </div>
        )}
        {action.isError && (
          <p role="alert" className={restStyles.error}>
            {friendlyMessage(action.error)}
          </p>
        )}
        <div className={restStyles.actions}>
          <Button type="submit" disabled={action.isPending}>
            Apply injury
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
        <p className={restStyles.muted}>Applying is logged and can be undone from the audit trail.</p>
      </form>
    </HandoutDialog>
  );
}

/** The fields of one consequence other than a lock. */
function OtherFields({ c, n, id, onChange }: { c: Other; n: number; id: string; onChange: (c: Other) => void }) {
  const f = `${id}-c${n}`;
  switch (c.kind) {
    case 'disadvantage':
      return (
        <>
          <div className={restStyles.field}>
            <label htmlFor={`${f}-on`}>Disadvantage on</label>
            <select
              id={`${f}-on`}
              className={styles.select}
              value={c.on}
              onChange={e => {
                const on = e.target.value as 'check' | 'attack' | 'save';
                onChange({ kind: 'disadvantage', on, ...(c.ability ? { ability: c.ability } : {}) });
              }}
            >
              <option value="check">Checks</option>
              <option value="save">Saving throws</option>
              <option value="attack">Attack rolls</option>
            </select>
          </div>
          <div className={restStyles.field}>
            <label htmlFor={`${f}-which`}>Which</label>
            <select
              id={`${f}-which`}
              className={styles.select}
              value={c.skill ? `skill:${c.skill}` : c.ability ? `ability:${c.ability}` : ''}
              onChange={e => {
                const [k, v] = e.target.value.split(':');
                onChange({
                  kind: 'disadvantage',
                  on: c.on,
                  ...(k === 'skill' ? { skill: v as SkillKey } : k === 'ability' ? { ability: v as Ability } : {}),
                });
              }}
            >
              <option value="">All of them</option>
              {ABILITIES.map(a => (
                <option key={a} value={`ability:${a}`}>
                  {ABILITY_LABELS[a].label}
                </option>
              ))}
              {c.on === 'check' &&
                SKILL_KEYS.map(s => (
                  <option key={s} value={`skill:${s}`}>
                    {SKILLS[s].label}
                  </option>
                ))}
            </select>
          </div>
        </>
      );
    case 'speed_penalty':
      return (
        <div className={restStyles.field}>
          <label htmlFor={`${f}-ft`}>Speed lost (feet)</label>
          <select
            id={`${f}-ft`}
            className={styles.select}
            value={c.ft}
            onChange={e => onChange({ kind: 'speed_penalty', ft: Number(e.target.value) })}
          >
            {[5, 10, 15, 20, 30].map(ft => (
              <option key={ft} value={ft}>
                {ft}
              </option>
            ))}
          </select>
        </div>
      );
    case 'ability_penalty':
      return (
        <>
          <div className={restStyles.field}>
            <label htmlFor={`${f}-stat`}>Ability</label>
            <select
              id={`${f}-stat`}
              className={styles.select}
              value={c.stat}
              onChange={e => onChange({ ...c, stat: e.target.value as Ability })}
            >
              {ABILITIES.map(a => (
                <option key={a} value={a}>
                  {ABILITY_LABELS[a].label}
                </option>
              ))}
            </select>
          </div>
          <div className={restStyles.field}>
            <label htmlFor={`${f}-amount`}>Lower by</label>
            <Input
              id={`${f}-amount`}
              type="number"
              min={1}
              max={10}
              value={c.amount}
              className={restStyles.number}
              onChange={e =>
                onChange({ ...c, amount: Math.max(1, Math.min(10, Math.round(Number(e.target.value) || 1))) })
              }
            />
          </div>
        </>
      );
    case 'note':
      return (
        <div className={restStyles.field}>
          <label htmlFor={`${f}-text`}>The note</label>
          <Input
            id={`${f}-text`}
            value={c.text}
            maxLength={300}
            onChange={e => onChange({ kind: 'note', text: e.target.value })}
          />
        </div>
      );
  }
}
