// P6-2: what a use of a class feature did, in a sentence, for the sheet's status line and its list of recent uses.
import type { FeatureLogEntry, ResourceResult } from '../../../data/features';

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What a use did, in a sentence. */
export function describeUse(feature: string, r: ResourceResult): string {
  if (r.roll !== undefined && r.healed !== undefined) {
    const focus = r.focusPointsBack ? `${plural(r.focusPointsBack, 'Focus Point')} back; ` : '';
    const sum = `rolled ${r.roll} on the ${r.die ?? 'die'} + ${r.bonus ?? 0} = ${plural(r.healed, 'hit point')}`;
    return r.applied === false
      ? `${feature}: ${focus}${sum}. ${r.note ?? 'Apply the healing by hand'}.`
      : `${feature}: ${focus}${sum} regained.`;
  }
  if (r.slots) return `${feature}: recovered ${r.slots.map(l => `a level ${l}`).join(' and ')} spell slot.`;
  if (r.regained !== undefined) {
    return r.regained === 0
      ? `${feature}: no Pact Magic slot was expended.`
      : `${feature}: ${plural(r.regained, 'Pact Magic slot')} back.`;
  }
  return `${feature} used. ${r.note ?? 'Apply the effect by hand'}.`;
}

/** A line of the log. */
export function describeLogEntry(e: FeatureLogEntry): string {
  if (e.kind === 'give_back') return `${e.feature}: the DM gave ${-e.amount} back.`;
  if (e.kind === 'adjust') return `${e.feature}: the DM set ${e.usedAfter} spent.`;
  const what = describeUse(e.feature, e.result);
  return e.amount > 1 ? `${what} (${e.amount} spent)` : what;
}
