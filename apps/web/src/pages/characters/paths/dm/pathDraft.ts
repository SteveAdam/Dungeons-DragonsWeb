// P6-6: the DM's path form as plain data: started from a request, a template or an existing path, and turned into
// what the server takes. A step "waits on the step before it" or on nothing (app rule for the form: one chain).
import type { PathGoal, PathMode, PathRequirement, PathReward, PathStepKind } from '@dnd-manager/rules-engine';
import type { DmPath, PathDraft, PathRequest, PathTemplate, StepDraft } from '../../../../data/paths';

export interface FormStep {
  /** Kept for a step already saved. */
  id?: string;
  /** A stable key for the list while the step has no id. */
  key: string;
  kind: PathStepKind;
  title: string;
  params: Record<string, unknown>;
  /** Shown to the player from the start (or now, for a saved step). */
  revealed: boolean;
  /** A saved step under way or done keeps its state. */
  locked?: 'in_progress' | 'done';
  waitsOnPrevious: boolean;
  optional: boolean;
}

export interface PathForm {
  name: string;
  goal: PathGoal;
  mode: PathMode;
  requirements: PathRequirement[];
  steps: FormStep[];
  reward: PathReward;
  dmNotes: string;
  /** Save as a draft the player does not see yet. */
  draft: boolean;
  /** Also save the shape as a template under this name (empty: no template). */
  templateName: string;
}

let nextKey = 1;
export const newKey = () => `new-${nextKey++}`;

export function defaultReward(goal: PathGoal): PathReward {
  return goal.kind === 'spell'
    ? { kind: 'add_spell', params: { spell: goal.ref ?? goal.text ?? '' } }
    : goal.kind === 'feature'
      ? { kind: 'grant_feature', params: { name: goal.text ?? goal.ref ?? '', text: '' } }
      : { kind: 'custom', params: { text: goal.text ?? '' } };
}

export function blankStep(kind: PathStepKind = 'dm_approval'): FormStep {
  return { key: newKey(), kind, title: '', params: {}, revealed: false, waitsOnPrevious: false, optional: false };
}

/** A new form for a goal (a player's request, or the DM's own). */
export function formForGoal(goal: PathGoal): PathForm {
  return {
    name: goal.text?.trim() || goal.ref?.trim() || '',
    goal,
    mode: 'standard',
    requirements: [],
    steps: [],
    reward: defaultReward(goal),
    dmNotes: '',
    draft: false,
    templateName: '',
  };
}

export const formForRequest = (r: PathRequest) => formForGoal(r.goal);

/** Fills a form from a template, keeping the goal and the name already there. */
export function applyTemplate(form: PathForm, t: PathTemplate): PathForm {
  const d = t.definition;
  return {
    ...form,
    mode: d.mode ?? form.mode,
    requirements: d.requirements ?? [],
    reward: d.reward ?? form.reward,
    steps: (d.steps ?? []).map((s, i) => ({
      key: newKey(),
      kind: s.kind,
      title: s.title ?? '',
      params: s.params ?? {},
      revealed: s.state === 'revealed',
      waitsOnPrevious: i > 0 && (s.dependsOn ?? []).includes(`#${i - 1}`),
      optional: !!s.optional,
    })),
  };
}

/** A form for editing a saved path. */
export function formForPath(p: DmPath): PathForm {
  return {
    name: p.name,
    goal: p.goal,
    mode: p.mode,
    requirements: p.requirements.map(r => r.requirement),
    reward: p.reward,
    dmNotes: p.dmNotes,
    draft: p.status === 'requested',
    templateName: '',
    steps: p.steps.map((s, i) => ({
      id: s.id,
      key: s.id,
      kind: s.kind,
      title: s.title,
      params: s.params,
      revealed: s.state !== 'hidden',
      ...(s.state === 'in_progress' || s.state === 'done' ? { locked: s.state } : {}),
      waitsOnPrevious: i > 0 && s.dependsOn.includes(p.steps[i - 1].id),
      optional: s.optional,
    })),
  };
}

/** The steps as the server takes them: dependencies by id, or by place in the list ("#n") for new steps. */
export function stepsForServer(steps: readonly FormStep[]): StepDraft[] {
  return steps.map((s, i) => {
    const prev = steps[i - 1];
    return {
      ...(s.id ? { id: s.id } : {}),
      kind: s.kind,
      title: s.title.trim(),
      params: s.params,
      state: s.locked ?? (s.revealed ? 'revealed' : 'hidden'),
      dependsOn: s.waitsOnPrevious && prev ? [prev.id ?? `#${i - 1}`] : [],
      optional: s.optional,
    };
  });
}

/** The path as create_path, approve_request and update_path take it. */
export function draftForServer(form: PathForm): PathDraft {
  return {
    name: form.name.trim(),
    goal: form.goal,
    mode: form.mode,
    requirements: form.requirements,
    reward: form.reward,
    steps: stepsForServer(form.steps),
    dmNotes: form.dmNotes,
  };
}

/** The shape kept as a template: no secrets, no ids, steps only shown or hidden, chained by place. */
export function templateFromForm(form: PathForm): PathDraft {
  return {
    mode: form.mode,
    requirements: form.requirements,
    reward: form.reward,
    steps: form.steps.map((s, i) => ({
      kind: s.kind,
      title: s.title.trim(),
      params: s.params,
      state: s.revealed ? 'revealed' : 'hidden',
      dependsOn: s.waitsOnPrevious && i > 0 ? [`#${i - 1}`] : [],
      optional: s.optional,
    })),
  };
}

/** What is missing before the form can be saved, in words; empty when it can. */
export function formProblems(form: PathForm): string[] {
  const out: string[] = [];
  if (!form.name.trim()) out.push('Give the path a name.');
  if (!form.goal.ref?.trim() && !form.goal.text?.trim()) out.push('Say what the path is for.');
  if (form.reward.kind === 'add_spell' && !String(form.reward.params.spell ?? '').trim()) {
    out.push('Name the spell the path gives.');
  }
  if (form.reward.kind === 'grant_feature' && !String(form.reward.params.name ?? '').trim()) {
    out.push('Name the feature the path gives.');
  }
  if (form.reward.kind === 'apply_effect') {
    if (!String(form.reward.params.name ?? '').trim()) out.push('Name the lasting effect.');
    if (!Number.isInteger(form.reward.params.value)) out.push('Give the effect a whole number.');
  }
  if (form.reward.kind === 'unlock_item' && !form.reward.params.itemId) out.push('Pick the item to unlock.');
  if (form.reward.kind === 'cure_injury' && !String(form.reward.params.injury ?? '').trim()) {
    out.push('Name the injury the path cures.');
  }
  form.steps.forEach((s, i) => {
    if (s.kind === 'pass_check' && (!s.params.skill || !Number.isInteger(s.params.dc))) {
      out.push(`Step ${i + 1}: a check needs a skill and a DC.`);
    }
  });
  return out;
}
