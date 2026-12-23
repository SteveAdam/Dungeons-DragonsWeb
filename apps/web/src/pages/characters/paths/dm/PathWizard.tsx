// P6-6, DM only: write a path, from a player's request, from scratch, or by editing one. Five stages: the start
// (a template, the name, the goal, the mode), requirements, steps (type pickers, shown or hidden, waiting on the
// step before), the reward, and reveal and save (a draft, DM notes, saving the shape as a template).
import {
  ABILITY_LABELS,
  PATH_REWARD_KINDS,
  PATH_STEP_KINDS,
  SKILLS,
  type Ability,
  type PathGoal,
  type PathRequirement,
  type PathReward,
  type PathStepKind,
  type SkillKey,
} from '@dnd-manager/rules-engine';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { HandoutDialog } from '../../../../components/handouts/HandoutDialog';
import { Button, Input } from '../../../../components/ui';
import { friendlyMessage } from '../../../../data/errors';
import type { DmPath, PathRequest, PathTemplate } from '../../../../data/paths';
import { useCustomContent } from '../../../../hooks/useCustomContent';
import { useCharacterItems } from '../../../../hooks/useItems';
import { usePathAction, usePathTemplates } from '../../../../hooks/usePaths';
import { GOAL_KIND_NAMES, goalText, MODE_NAMES, REWARD_KIND_NAMES, STEP_AUTO, STEP_KIND_NAMES } from '../pathText';
import restStyles from '../../rest/rest.module.css';
import styles from '../paths.module.css';
import {
  applyTemplate,
  blankStep,
  defaultReward,
  draftForServer,
  formForGoal,
  formForPath,
  formForRequest,
  formProblems,
  templateFromForm,
  type FormStep,
  type PathForm,
} from './pathDraft';

const WIZARD_STAGES = ['Start', 'Requirements', 'Steps', 'Reward', 'Reveal and save'] as const;

const CHECK_OPTIONS: [string, string][] = [
  ...(Object.keys(SKILLS) as SkillKey[]).map(k => [k, SKILLS[k].label] as [string, string]),
  ...(Object.keys(ABILITY_LABELS) as Ability[]).map(k => [k, ABILITY_LABELS[k].label] as [string, string]),
];
const ABILITIES = Object.keys(ABILITY_LABELS) as Ability[];
const STATS: [string, string][] = [
  ...ABILITIES.map(a => [a, ABILITY_LABELS[a].label] as [string, string]),
  ['ac', 'Armour class'],
  ['speed', 'Speed'],
];
const REQUIREMENT_NAMES: Record<PathRequirement['kind'], string> = {
  level_at_least: 'Character level at least',
  knows_spell: 'Knows a spell',
  ability_min: 'Ability score at least',
  has_item: 'Carries an item',
  class_is: 'Is of a class',
};

function blankRequirement(kind: PathRequirement['kind']): PathRequirement {
  switch (kind) {
    case 'level_at_least':
      return { kind, level: 5 };
    case 'knows_spell':
      return { kind, spell: '' };
    case 'ability_min':
      return { kind, ability: 'wis', min: 13 };
    case 'has_item':
      return { kind, item: '' };
    case 'class_is':
      return { kind, className: '' };
  }
}

const num = (v: string) => (v.trim() === '' ? undefined : Number(v));

type Source = { request: PathRequest } | { path: DmPath } | { goal: PathGoal };

function initialForm(source: Source): PathForm {
  if ('request' in source) return formForRequest(source.request);
  if ('path' in source) return formForPath(source.path);
  return formForGoal(source.goal);
}

export function PathWizard({
  campaignId,
  characterId,
  characterName,
  source,
  onClose,
}: {
  campaignId: string;
  characterId: string;
  characterName: string;
  source: Source;
  onClose: () => void;
}) {
  const id = useId();
  const editing = 'path' in source;
  const [form, setForm] = useState<PathForm>(() => initialForm(source));
  const [stage, setStage] = useState(0);
  const [tried, setTried] = useState(false);
  const action = usePathAction(campaignId);
  const templates = usePathTemplates(campaignId);
  const set = (patch: Partial<PathForm>) => setForm(f => ({ ...f, ...patch }));
  const problems = formProblems(form);
  const last = stage === WIZARD_STAGES.length - 1;

  async function save() {
    setTried(true);
    if (problems.length > 0) return;
    const path = draftForServer(form);
    try {
      if ('request' in source) {
        await action.mutateAsync({ action: 'approve', requestId: source.request.id, path, draft: form.draft });
      } else if ('path' in source) {
        const opening = source.path.status === 'requested' && !form.draft;
        await action.mutateAsync({ action: 'update', pathId: source.path.id, changes: { ...path, open: opening } });
      } else {
        await action.mutateAsync({ action: 'create', characterId, goal: form.goal, path, draft: form.draft });
      }
      if (form.templateName.trim()) {
        await action.mutateAsync({
          action: 'saveTemplate',
          name: form.templateName.trim(),
          definition: templateFromForm(form),
        });
      }
      onClose();
    } catch {
      // shown below from action.error
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (last) void save();
    else setStage(s => s + 1);
  }

  const title = editing
    ? `Edit ${form.name || 'the path'}`
    : 'request' in source
      ? `Path from ${characterName}’s request`
      : `New path for ${characterName}`;
  return (
    <HandoutDialog title={title} kicker="Ability path" onClose={onClose} wide>
      <form className={styles.detail} onSubmit={submit} aria-label={title}>
        <ol className={styles.stepper} aria-label="Stages">
          {WIZARD_STAGES.map((s, i) => (
            <li key={s} aria-current={i === stage ? 'step' : undefined}>
              <button type="button" className={styles.smallButton} onClick={() => setStage(i)}>
                {i + 1}. {s}
              </button>
            </li>
          ))}
        </ol>

        {stage === 0 && (
          <StartStage
            id={id}
            form={form}
            set={set}
            editing={editing}
            fromRequest={'request' in source}
            reason={'request' in source ? source.request.reason : ''}
            templates={templates.data ?? []}
            onTemplate={t => setForm(f => applyTemplate(f, t))}
          />
        )}
        {stage === 1 && (
          <RequirementsStage
            id={id}
            requirements={form.requirements}
            onChange={requirements => set({ requirements })}
          />
        )}
        {stage === 2 && <StepsStage id={id} steps={form.steps} onChange={steps => set({ steps })} />}
        {stage === 3 && (
          <RewardStage
            id={id}
            campaignId={campaignId}
            characterId={characterId}
            mode={form.mode}
            reward={form.reward}
            onChange={reward => set({ reward })}
          />
        )}
        {stage === 4 && <SaveStage id={id} form={form} set={set} editing={editing} />}

        {tried && problems.length > 0 && (
          <div role="alert" className={restStyles.error}>
            <ul>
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
          {stage > 0 && (
            <Button type="button" variant="ghost" onClick={() => setStage(s => s - 1)}>
              Back
            </Button>
          )}
          <Button type="submit" disabled={action.isPending}>
            {!last ? 'Next' : editing ? 'Save changes' : 'request' in source ? 'Approve and save' : 'Save the path'}
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </HandoutDialog>
  );
}

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className={restStyles.field}>
      <label htmlFor={htmlFor}>{label}</label>
      {children}
    </div>
  );
}

function StartStage({
  id,
  form,
  set,
  editing,
  fromRequest,
  reason,
  templates,
  onTemplate,
}: {
  id: string;
  form: PathForm;
  set: (p: Partial<PathForm>) => void;
  editing: boolean;
  fromRequest: boolean;
  reason: string;
  templates: readonly PathTemplate[];
  onTemplate: (t: PathTemplate) => void;
}) {
  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>Start</legend>
      {fromRequest && (
        <p className={styles.meta}>
          Asked for: {goalText(form.goal)}
          {reason ? `. “${reason}”` : ''}
        </p>
      )}
      {!editing && templates.length > 0 && (
        <Field label="Start from a template" htmlFor={`${id}-template`}>
          <select
            id={`${id}-template`}
            className={styles.select}
            defaultValue=""
            onChange={e => {
              const t = templates.find(x => x.id === e.target.value);
              if (t) onTemplate(t);
            }}
          >
            <option value="">None</option>
            {templates.map(t => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label="Name" htmlFor={`${id}-name`}>
        <Input id={`${id}-name`} value={form.name} maxLength={120} onChange={e => set({ name: e.target.value })} />
      </Field>
      {!fromRequest && (
        <div className={styles.row}>
          <Field label="Goal" htmlFor={`${id}-goal-kind`}>
            <select
              id={`${id}-goal-kind`}
              className={styles.select}
              value={form.goal.kind}
              onChange={e => {
                const goal = { ...form.goal, kind: e.target.value as PathGoal['kind'] };
                set({ goal, reward: defaultReward(goal) });
              }}
            >
              {(Object.keys(GOAL_KIND_NAMES) as PathGoal['kind'][]).map(k => (
                <option key={k} value={k}>
                  {GOAL_KIND_NAMES[k]}
                </option>
              ))}
            </select>
          </Field>
          <Field label={form.goal.kind === 'spell' ? 'Spell' : 'What it is'} htmlFor={`${id}-goal`}>
            <Input
              id={`${id}-goal`}
              value={form.goal.kind === 'spell' ? (form.goal.ref ?? '') : (form.goal.text ?? '')}
              maxLength={200}
              onChange={e => {
                const goal: PathGoal =
                  form.goal.kind === 'spell'
                    ? { kind: 'spell', ref: e.target.value }
                    : { kind: form.goal.kind, text: e.target.value };
                set({ goal, reward: editing ? form.reward : defaultReward(goal) });
              }}
            />
          </Field>
        </div>
      )}
      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>Mode</legend>
        {(['standard', 'variant'] as const).map(m => (
          <label key={m} className={restStyles.check}>
            <input type="radio" name={`${id}-mode`} checked={form.mode === m} onChange={() => set({ mode: m })} />
            {MODE_NAMES[m]}
            <span className={styles.meta}>
              {m === 'standard'
                ? ' (the SRD’s class list and level for a spell)'
                : ' (your own road; a spell reward is one of your custom spells)'}
            </span>
          </label>
        ))}
      </fieldset>
    </fieldset>
  );
}

function RequirementsStage({
  id,
  requirements,
  onChange,
}: {
  id: string;
  requirements: PathRequirement[];
  onChange: (r: PathRequirement[]) => void;
}) {
  const [adding, setAdding] = useState<PathRequirement['kind']>('level_at_least');
  const put = (i: number, r: PathRequirement) => onChange(requirements.map((x, j) => (j === i ? r : x)));
  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>Requirements</legend>
      {requirements.length === 0 && <p className={restStyles.muted}>None yet.</p>}
      <ol className={styles.lines}>
        {requirements.map((r, i) => (
          <li key={i} className={styles.row}>
            <span className={styles.lineTitle}>{REQUIREMENT_NAMES[r.kind]}</span>
            {r.kind === 'level_at_least' && (
              <Field label="Level" htmlFor={`${id}-req-${i}`}>
                <Input
                  id={`${id}-req-${i}`}
                  type="number"
                  min={1}
                  max={20}
                  className={restStyles.number}
                  value={r.level}
                  onChange={e => put(i, { ...r, level: Number(e.target.value) })}
                />
              </Field>
            )}
            {r.kind === 'knows_spell' && (
              <Field label="Spell" htmlFor={`${id}-req-${i}`}>
                <Input
                  id={`${id}-req-${i}`}
                  value={r.spell}
                  maxLength={120}
                  onChange={e => put(i, { ...r, spell: e.target.value })}
                />
              </Field>
            )}
            {r.kind === 'ability_min' && (
              <>
                <Field label="Ability" htmlFor={`${id}-req-${i}`}>
                  <select
                    id={`${id}-req-${i}`}
                    className={styles.select}
                    value={r.ability}
                    onChange={e => put(i, { ...r, ability: e.target.value as Ability })}
                  >
                    {ABILITIES.map(a => (
                      <option key={a} value={a}>
                        {ABILITY_LABELS[a].label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="At least" htmlFor={`${id}-req-${i}-min`}>
                  <Input
                    id={`${id}-req-${i}-min`}
                    type="number"
                    min={1}
                    max={30}
                    className={restStyles.number}
                    value={r.min}
                    onChange={e => put(i, { ...r, min: Number(e.target.value) })}
                  />
                </Field>
              </>
            )}
            {r.kind === 'has_item' && (
              <Field label="Item (name or SRD id)" htmlFor={`${id}-req-${i}`}>
                <Input
                  id={`${id}-req-${i}`}
                  value={r.item}
                  maxLength={120}
                  onChange={e => put(i, { ...r, item: e.target.value })}
                />
              </Field>
            )}
            {r.kind === 'class_is' && (
              <Field label="Class" htmlFor={`${id}-req-${i}`}>
                <Input
                  id={`${id}-req-${i}`}
                  value={r.className}
                  maxLength={60}
                  onChange={e => put(i, { ...r, className: e.target.value })}
                />
              </Field>
            )}
            <button
              type="button"
              className={styles.smallButton}
              onClick={() => onChange(requirements.filter((_, j) => j !== i))}
              aria-label={`Remove requirement ${i + 1}`}
            >
              Remove
            </button>
          </li>
        ))}
      </ol>
      <div className={styles.row}>
        <Field label="Add a requirement" htmlFor={`${id}-req-add`}>
          <select
            id={`${id}-req-add`}
            className={styles.select}
            value={adding}
            onChange={e => setAdding(e.target.value as PathRequirement['kind'])}
          >
            {(Object.keys(REQUIREMENT_NAMES) as PathRequirement['kind'][]).map(k => (
              <option key={k} value={k}>
                {REQUIREMENT_NAMES[k]}
              </option>
            ))}
          </select>
        </Field>
        <Button type="button" variant="ghost" onClick={() => onChange([...requirements, blankRequirement(adding)])}>
          Add
        </Button>
      </div>
    </fieldset>
  );
}

/** The params of a step, by its kind. */
function StepParams({ id, step, onChange }: { id: string; step: FormStep; onChange: (p: FormStep['params']) => void }) {
  const p = step.params;
  const text = (key: string, label: string) => (
    <Field label={label} htmlFor={`${id}-${key}`}>
      <Input
        id={`${id}-${key}`}
        value={typeof p[key] === 'string' ? (p[key] as string) : ''}
        maxLength={200}
        onChange={e => onChange({ ...p, [key]: e.target.value })}
      />
    </Field>
  );
  const number = (key: string, label: string, min: number, max: number) => (
    <Field label={label} htmlFor={`${id}-${key}`}>
      <Input
        id={`${id}-${key}`}
        type="number"
        min={min}
        max={max}
        className={restStyles.number}
        value={typeof p[key] === 'number' ? (p[key] as number) : ''}
        onChange={e => onChange({ ...p, [key]: num(e.target.value) })}
      />
    </Field>
  );
  switch (step.kind) {
    case 'reach_level':
      return number('level', 'Level', 1, 20);
    case 'know_spell':
      return text('spell', 'Spell');
    case 'meet_npc':
      return text('npc', 'Who');
    case 'obtain_item':
      return text('item', 'Item');
    case 'visit_place':
      return text('place', 'Where');
    case 'downtime_days':
      return number('days', 'Days', 1, 365);
    case 'complete_quest':
      return text('quest', 'Quest');
    case 'defeat_monster':
      return text('monster', 'Monster');
    case 'pass_check':
      return (
        <>
          <Field label="Check" htmlFor={`${id}-skill`}>
            <select
              id={`${id}-skill`}
              className={styles.select}
              value={typeof p.skill === 'string' ? p.skill : ''}
              onChange={e => onChange({ ...p, skill: e.target.value || undefined })}
            >
              <option value="">Choose…</option>
              {CHECK_OPTIONS.map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          {number('dc', 'DC', 1, 30)}
          <label className={restStyles.check}>
            <input
              type="checkbox"
              checked={p.showOdds !== false}
              onChange={e => onChange({ ...p, showOdds: e.target.checked })}
            />
            Show the player the odds
          </label>
        </>
      );
    case 'dm_approval':
      return null;
  }
}

function StepsStage({ id, steps, onChange }: { id: string; steps: FormStep[]; onChange: (s: FormStep[]) => void }) {
  const [adding, setAdding] = useState<PathStepKind>('visit_place');
  const put = (i: number, patch: Partial<FormStep>) =>
    onChange(steps.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const move = (from: number, to: number) => {
    if (to < 0 || to >= steps.length) return;
    const out = [...steps];
    const [s] = out.splice(from, 1);
    out.splice(to, 0, s);
    onChange(out);
  };
  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>Steps</legend>
      {steps.length === 0 && <p className={restStyles.muted}>No steps: the path is ready as soon as it is saved.</p>}
      <ol className={styles.lines}>
        {steps.map((s, i) => (
          <li key={s.key} className={styles.fieldset} aria-label={`Step ${i + 1}`}>
            <div className={styles.row}>
              <Field label={`Step ${i + 1} type`} htmlFor={`${id}-step-${s.key}-kind`}>
                <select
                  id={`${id}-step-${s.key}-kind`}
                  className={styles.select}
                  value={s.kind}
                  disabled={!!s.locked}
                  onChange={e => put(i, { kind: e.target.value as PathStepKind, params: {} })}
                >
                  {PATH_STEP_KINDS.map(k => (
                    <option key={k} value={k}>
                      {STEP_KIND_NAMES[k]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={`Step ${i + 1} title`} htmlFor={`${id}-step-${s.key}-title`}>
                <Input
                  id={`${id}-step-${s.key}-title`}
                  value={s.title}
                  maxLength={200}
                  onChange={e => put(i, { title: e.target.value })}
                />
              </Field>
            </div>
            <div className={styles.row}>
              <StepParams id={`${id}-step-${s.key}`} step={s} onChange={params => put(i, { params })} />
            </div>
            <p className={styles.meta}>{STEP_AUTO[s.kind]}</p>
            <div className={styles.row}>
              <label className={restStyles.check}>
                <input
                  type="checkbox"
                  checked={s.revealed}
                  disabled={!!s.locked}
                  onChange={e => put(i, { revealed: e.target.checked })}
                />
                Shown to the player
              </label>
              {i > 0 && (
                <label className={restStyles.check}>
                  <input
                    type="checkbox"
                    checked={s.waitsOnPrevious}
                    onChange={e => put(i, { waitsOnPrevious: e.target.checked })}
                  />
                  Waits on the step before
                </label>
              )}
              <label className={restStyles.check}>
                <input type="checkbox" checked={s.optional} onChange={e => put(i, { optional: e.target.checked })} />
                Optional
              </label>
              <button
                type="button"
                className={styles.smallButton}
                disabled={i === 0}
                onClick={() => move(i, i - 1)}
                aria-label={`Move step ${i + 1} up`}
              >
                Move up
              </button>
              <button
                type="button"
                className={styles.smallButton}
                disabled={i === steps.length - 1}
                onClick={() => move(i, i + 1)}
                aria-label={`Move step ${i + 1} down`}
              >
                Move down
              </button>
              <button
                type="button"
                className={styles.smallButton}
                disabled={s.locked === 'done'}
                onClick={() => onChange(steps.filter((_, j) => j !== i))}
                aria-label={`Remove step ${i + 1}`}
              >
                Remove
              </button>
            </div>
          </li>
        ))}
      </ol>
      <div className={styles.row}>
        <Field label="Add a step" htmlFor={`${id}-step-add`}>
          <select
            id={`${id}-step-add`}
            className={styles.select}
            value={adding}
            onChange={e => setAdding(e.target.value as PathStepKind)}
          >
            {PATH_STEP_KINDS.map(k => (
              <option key={k} value={k}>
                {STEP_KIND_NAMES[k]}
              </option>
            ))}
          </select>
        </Field>
        <Button type="button" variant="ghost" onClick={() => onChange([...steps, blankStep(adding)])}>
          Add step
        </Button>
      </div>
    </fieldset>
  );
}

function RewardStage({
  id,
  campaignId,
  characterId,
  mode,
  reward,
  onChange,
}: {
  id: string;
  campaignId: string;
  characterId: string;
  mode: PathForm['mode'];
  reward: PathReward;
  onChange: (r: PathReward) => void;
}) {
  const custom = useCustomContent(campaignId);
  const items = useCharacterItems(reward.kind === 'unlock_item' ? characterId : undefined);
  const p = reward.params;
  const setParam = (key: string, value: unknown) => onChange({ ...reward, params: { ...p, [key]: value } });
  const str = (key: string) => (typeof p[key] === 'string' ? (p[key] as string) : '');
  const customSpells = (custom.data ?? []).filter(c => c.kind === 'spell');
  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>Reward</legend>
      <Field label="What completing it gives" htmlFor={`${id}-reward`}>
        <select
          id={`${id}-reward`}
          className={styles.select}
          value={reward.kind}
          onChange={e => onChange({ kind: e.target.value as PathReward['kind'], params: {} })}
        >
          {PATH_REWARD_KINDS.map(k => (
            <option key={k} value={k}>
              {REWARD_KIND_NAMES[k]}
            </option>
          ))}
        </select>
      </Field>
      {reward.kind === 'add_spell' &&
        (mode === 'variant' ? (
          <Field label="Custom spell" htmlFor={`${id}-reward-spell`}>
            <select
              id={`${id}-reward-spell`}
              className={styles.select}
              value={str('spell')}
              onChange={e => setParam('spell', e.target.value)}
            >
              <option value="">Choose…</option>
              {str('spell') && !customSpells.some(c => c.name === str('spell')) && (
                <option value={str('spell')}>{str('spell')} (not a custom spell yet)</option>
              )}
              {customSpells.map(c => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <Field label="SRD spell" htmlFor={`${id}-reward-spell`}>
            <Input
              id={`${id}-reward-spell`}
              value={str('spell')}
              maxLength={120}
              onChange={e => setParam('spell', e.target.value)}
            />
          </Field>
        ))}
      {reward.kind === 'grant_feature' && (
        <>
          <Field label="Feature" htmlFor={`${id}-reward-name`}>
            <Input
              id={`${id}-reward-name`}
              value={str('name')}
              maxLength={120}
              onChange={e => setParam('name', e.target.value)}
            />
          </Field>
          <Field label="What it does" htmlFor={`${id}-reward-text`}>
            <textarea
              id={`${id}-reward-text`}
              className={styles.textarea}
              value={str('text')}
              maxLength={4000}
              onChange={e => setParam('text', e.target.value)}
            />
          </Field>
        </>
      )}
      {reward.kind === 'apply_effect' && (
        <div className={styles.row}>
          <Field label="Effect" htmlFor={`${id}-reward-name`}>
            <Input
              id={`${id}-reward-name`}
              value={str('name')}
              maxLength={120}
              onChange={e => setParam('name', e.target.value)}
            />
          </Field>
          <Field label="Stat" htmlFor={`${id}-reward-stat`}>
            <select
              id={`${id}-reward-stat`}
              className={styles.select}
              value={str('stat') || 'str'}
              onChange={e => setParam('stat', e.target.value)}
            >
              {STATS.map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="How" htmlFor={`${id}-reward-mode`}>
            <select
              id={`${id}-reward-mode`}
              className={styles.select}
              value={str('mode') || 'add'}
              onChange={e => setParam('mode', e.target.value)}
            >
              <option value="add">Add</option>
              <option value="set">Set to</option>
              <option value="set_at_least">Set to at least</option>
            </select>
          </Field>
          <Field label="Value" htmlFor={`${id}-reward-value`}>
            <Input
              id={`${id}-reward-value`}
              type="number"
              min={-100}
              max={100}
              className={restStyles.number}
              value={typeof p.value === 'number' ? p.value : ''}
              onChange={e => setParam('value', num(e.target.value))}
            />
          </Field>
        </div>
      )}
      {reward.kind === 'unlock_item' && (
        <Field label="Item" htmlFor={`${id}-reward-item`}>
          <select
            id={`${id}-reward-item`}
            className={styles.select}
            value={str('itemId')}
            onChange={e => setParam('itemId', e.target.value)}
          >
            <option value="">Choose…</option>
            {(items.data ?? []).map(it => (
              <option key={it.id} value={it.id}>
                {it.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      {reward.kind === 'cure_injury' && (
        <Field label="Injury" htmlFor={`${id}-reward-injury`}>
          <Input
            id={`${id}-reward-injury`}
            value={str('injury')}
            maxLength={200}
            onChange={e => setParam('injury', e.target.value)}
          />
        </Field>
      )}
      {reward.kind === 'custom' && (
        <Field label="What it gives" htmlFor={`${id}-reward-text`}>
          <Input
            id={`${id}-reward-text`}
            value={str('text')}
            maxLength={400}
            onChange={e => setParam('text', e.target.value)}
          />
        </Field>
      )}
    </fieldset>
  );
}

function SaveStage({
  id,
  form,
  set,
  editing,
}: {
  id: string;
  form: PathForm;
  set: (p: Partial<PathForm>) => void;
  editing: boolean;
}) {
  const shown = form.steps.filter(s => s.revealed).length;
  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>Reveal and save</legend>
      <p className={styles.meta}>
        The player will see {shown} of {form.steps.length} step{form.steps.length === 1 ? '' : 's'}; reveal the others
        as the story gets there.
      </p>
      {(!editing || form.draft) && (
        <label className={restStyles.check}>
          <input type="checkbox" checked={form.draft} onChange={e => set({ draft: e.target.checked })} />
          Keep it as a draft (the player does not see it yet)
        </label>
      )}
      <Field label="DM notes (never shown to the player)" htmlFor={`${id}-notes`}>
        <textarea
          id={`${id}-notes`}
          className={styles.textarea}
          value={form.dmNotes}
          maxLength={4000}
          onChange={e => set({ dmNotes: e.target.value })}
        />
      </Field>
      <Field label="Also save as a template named (optional)" htmlFor={`${id}-template-name`}>
        <Input
          id={`${id}-template-name`}
          value={form.templateName}
          maxLength={120}
          onChange={e => set({ templateName: e.target.value })}
        />
      </Field>
    </fieldset>
  );
}
