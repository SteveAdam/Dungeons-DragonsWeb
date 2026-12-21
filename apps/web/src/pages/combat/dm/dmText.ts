// P5-7: what the DM's screen works out from the DM's view, without React: timers in words, the prompts due at the
// start of a turn, and the Opportunity Attacks waiting for the DM to confirm or let go.
import type { CombatDmView, CombatMark, DmCombatant } from '../../../data/combat';
import type { CombatActionRequest } from '../../../hooks/useCombat';

/** One request to the combat function: its result, or null when it failed (the screen shows why). */
export type DmAction = (request: CombatActionRequest) => Promise<Record<string, unknown> | null>;

/** The list with one item moved from one place to another (initiative reordering). */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  if (from < 0 || from >= out.length || to < 0 || to >= out.length) return out;
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item);
  return out;
}

/** How a timer reads to the DM. */
export function timerText(m: CombatMark, names: Record<string, string>): string {
  const parts: string[] = [];
  if (!m.endless) {
    parts.push(
      m.at === 'end_of_turn'
        ? `until the end of ${names[m.combatantId] ?? 'someone'}’s turn`
        : `for ${m.turnsFromNow + 1} more round${m.turnsFromNow ? 's' : ''}`,
    );
  }
  if (m.save) parts.push(`save DC ${m.save.dc} ${m.save.ability.toUpperCase()} at the end of each turn`);
  return parts.join(', ');
}

export type DmPrompt =
  | { kind: 'save'; key: string; markId: string; name: string; condition: string; ability: string; dc: number }
  | { kind: 'concentration'; key: string; combatantId: string; name: string; dc: number }
  | { kind: 'ended'; key: string; text: string }
  | {
      kind: 'opportunity';
      key: string;
      attackerId: string;
      attacker: string;
      moverId: string;
      mover: string;
    };

const str = (v: unknown) => (typeof v === 'string' ? v : '');

/**
 * What the DM should see now: the repeated saves due from the turn that just ended (while their timer still exists),
 * the conditions and marks that ended, Concentration saves waiting, and Opportunity Attacks offered since the turn
 * began (while the attacker still has its reaction).
 */
export function dmPrompts(view: Pick<CombatDmView, 'log' | 'combat' | 'combatants'>): DmPrompt[] {
  const lastTurn = view.log.reduce((n, l) => (l.kind === 'turn' && l.seq > n ? l.seq : n), 0);
  const recent = view.log.filter(l => l.seq > lastTurn);
  const marks = new Set(view.combat.marks.map(m => m.id));
  const byId = new Map<string, DmCombatant>(view.combatants.map(c => [c.id, c]));
  const out: DmPrompt[] = [];
  for (const l of view.log) {
    // logged with the turn that follows the one that ended: only this turn's count
    if (l.kind !== 'save_due' || l.seq < lastTurn || !marks.has(str(l.payload.markId))) continue;
    // a save is due once, from the end of the turn that set it up: the latest one per timer counts
    if (view.log.some(x => x.kind === 'condition_save' && x.seq > l.seq && x.payload.markId === l.payload.markId))
      continue;
    if (out.some(p => p.kind === 'save' && p.markId === l.payload.markId)) continue;
    out.push({
      kind: 'save',
      key: `save-${l.seq}`,
      markId: str(l.payload.markId),
      name: str(l.payload.name),
      condition: str(l.payload.condition),
      ability: str(l.payload.ability),
      dc: Number(l.payload.dc),
    });
  }
  for (const c of view.combatants) {
    if (c.concentration?.spellId && c.concentration.pendingDc) {
      out.push({
        kind: 'concentration',
        key: `conc-${c.id}`,
        combatantId: c.id,
        name: c.name,
        dc: c.concentration.pendingDc,
      });
    }
  }
  for (const l of recent) {
    if (l.kind === 'condition_ended') {
      out.push({
        kind: 'ended',
        key: `end-${l.seq}`,
        text: `${str(l.payload.name)} is no longer ${str(l.payload.condition)}.`,
      });
    } else if (l.kind === 'marks_ended') {
      out.push({ kind: 'ended', key: `marks-${l.seq}`, text: 'Weapon Mastery effects ended.' });
    } else if (l.kind === 'opportunity') {
      for (const a of (l.payload.attackers ?? []) as { combatantId: string; name: string }[]) {
        const attacker = byId.get(a.combatantId);
        const reactions = attacker?.resources?.reactions;
        if (!attacker || attacker.defeated || (typeof reactions === 'number' && reactions < 1)) continue;
        out.push({
          kind: 'opportunity',
          key: `oa-${l.seq}-${a.combatantId}`,
          attackerId: a.combatantId,
          attacker: a.name,
          moverId: str(l.payload.moverId),
          mover: str(l.payload.mover),
        });
      }
    }
  }
  return out;
}
