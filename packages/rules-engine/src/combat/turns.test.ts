import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Effect } from '../effects';
import { currentCombatantId, nextTurn, startCombat } from './turns';
import type { CombatState, Combatant } from './types';

const fighter = (id: string, initiative: number, dexScore = 10, extra: Partial<Combatant> = {}): Combatant => ({
  id,
  name: id,
  side: 'party',
  kind: 'character',
  initiative,
  dexScore,
  speed: 30,
  size: 'medium',
  defeated: false,
  removed: false,
  ...extra,
});

const effect = (id: string, extra: Partial<Effect>): Effect => ({
  id,
  name: id,
  source: 'test',
  stat: 'ac',
  mode: 'add',
  value: 0,
  duration: { kind: 'permanent' },
  ...extra,
});

/** Advances n turns and returns every turn_start's combatant and the final state. */
function run(state: CombatState, n: number, effects: Effect[] = []) {
  const started: { round: number; id: string }[] = [];
  for (let i = 0; i < n; i++) {
    const r = nextTurn(state, effects);
    state = r.state;
    const start = r.events.find(e => e.type === 'turn_start')!;
    started.push({ round: start.round, id: start.combatantId! });
  }
  return { state, started };
}

describe('startCombat', () => {
  it('starts round 1 with the highest Initiative, and says so', () => {
    const { state, events } = startCombat([fighter('a', 5), fighter('b', 17)]);
    expect(state.order).toEqual(['b', 'a']);
    expect(currentCombatantId(state)).toBe('b');
    expect(events.map(e => [e.type, e.round, e.combatantId])).toEqual([
      ['round_start', 1, null],
      ['turn_start', 1, 'b'],
    ]);
  });

  it('skips a removed combatant at the top of the order', () => {
    const { state } = startCombat([fighter('gone', 20, 10, { removed: true }), fighter('a', 5)]);
    expect(currentCombatantId(state)).toBe('a');
  });

  it('refuses to start with nobody able to take a turn', () => {
    expect(() => startCombat([fighter('a', 5, 10, { defeated: true })])).toThrow(/at least one combatant/);
  });
});

describe('nextTurn', () => {
  it('ends this turn, starts the next, and starts round 2 when the order wraps', () => {
    let { state } = startCombat([fighter('a', 20), fighter('b', 10)]);
    const first = nextTurn(state);
    expect(first.events.map(e => [e.type, e.combatantId])).toEqual([
      ['turn_end', 'a'],
      ['turn_start', 'b'],
    ]);
    state = first.state;
    const second = nextTurn(state);
    expect(second.events.map(e => [e.type, e.round, e.combatantId])).toEqual([
      ['turn_end', 1, 'b'],
      ['round_start', 2, null],
      ['turn_start', 2, 'a'],
    ]);
    expect(second.state.round).toBe(2);
  });

  it('skips the dead and the removed, but a dying character still takes its turn and owes a death save', () => {
    const { state } = startCombat([
      fighter('a', 20),
      fighter('dead', 15, 10, { defeated: true }),
      fighter('fled', 12, 10, { removed: true }),
      fighter('down', 10, 10, { dying: true, conditions: ['unconscious'] }),
    ]);
    const r = nextTurn(state);
    const start = r.events.find(e => e.type === 'turn_start')!;
    expect(start.combatantId).toBe('down');
    expect(start.deathSave).toBe(true);
  });

  it('owes no death save at the start of a healthy combatant’s turn', () => {
    const { events } = startCombat([fighter('a', 20)]);
    expect(events.find(e => e.type === 'turn_start')!.deathSave).toBe(false);
  });

  it('notices a combatant defeated in the middle of the round', () => {
    let { state } = startCombat([fighter('a', 20), fighter('b', 15), fighter('c', 10)]);
    state = { ...state, combatants: { ...state.combatants, b: { ...state.combatants.b, defeated: true } } };
    expect(nextTurn(state).events.find(e => e.type === 'turn_start')!.combatantId).toBe('c');
  });

  it('gives a lone combatant a new round every turn', () => {
    const { state } = startCombat([fighter('solo', 10)]);
    const { state: after, started } = run(state, 3);
    expect(started).toEqual([
      { round: 2, id: 'solo' },
      { round: 3, id: 'solo' },
      { round: 4, id: 'solo' },
    ]);
    expect(after.round).toBe(4);
  });

  it('throws when nobody is left to take a turn', () => {
    const { state } = startCombat([fighter('a', 10)]);
    const allGone = { ...state, combatants: { a: { ...state.combatants.a, removed: true } } };
    expect(() => nextTurn(allGone)).toThrow(/end the combat/);
  });

  it('does not change the state it is given', () => {
    const { state } = startCombat([fighter('a', 20), fighter('b', 10)]);
    const copy = JSON.parse(JSON.stringify(state));
    nextTurn(state);
    expect(state).toEqual(copy);
  });

  it('visits every active combatant exactly once per round, whatever the order (property)', () => {
    const someone = fc.record({
      initiative: fc.integer({ min: -5, max: 30 }),
      dexScore: fc.integer({ min: 1, max: 30 }),
      gone: fc.constantFrom('no', 'no', 'no', 'defeated', 'removed', 'dying'),
    });
    fc.assert(
      fc.property(
        fc.array(someone, { minLength: 1, maxLength: 12 }),
        fc.integer({ min: 1, max: 4 }),
        (people, rounds) => {
          const list = people.map((p, i) =>
            fighter(`c${i}`, p.initiative, p.dexScore, {
              defeated: p.gone === 'defeated',
              removed: p.gone === 'removed',
              dying: p.gone === 'dying',
            }),
          );
          const active = list.filter(c => !c.defeated && !c.removed).map(c => c.id);
          fc.pre(active.length > 0);
          const { state } = startCombat(list);
          const { started } = run(state, active.length * rounds);
          const all = [{ round: 1, id: currentCombatantId(state) }, ...started];
          for (let round = 1; round <= rounds; round++) {
            const ofRound = all.filter(s => s.round === round).map(s => s.id);
            expect([...ofRound].sort()).toEqual([...active].sort());
            // and in Initiative order, the same every round
            expect(ofRound).toEqual(state.order.filter(id => active.includes(id)));
          }
        },
      ),
    );
  });
});

describe('effects at turn boundaries', () => {
  it('ends “until the start of your next turn” at the start of that combatant’s turn, not before', () => {
    const dodge = effect('dodge', { endsOn: { at: 'start_of_turn', combatantId: 'a' } });
    let { state } = startCombat([fighter('a', 20), fighter('b', 10)], { effects: [dodge] });
    const atB = nextTurn(state, [dodge]);
    expect(atB.events.flatMap(e => e.expire)).toEqual([]);
    state = atB.state;
    const backToA = nextTurn(state, [dodge]);
    expect(backToA.events.find(e => e.type === 'turn_start')!.expire).toEqual(['dodge']);
  });

  it('ends an effect at the end of a named combatant’s turn', () => {
    const shield = effect('shield', { endsOn: { at: 'end_of_turn', combatantId: 'b' } });
    let { state } = startCombat([fighter('a', 20), fighter('b', 10)]);
    expect(nextTurn(state, [shield]).events.find(e => e.type === 'turn_end')!.expire).toEqual([]);
    state = nextTurn(state, [shield]).state;
    const endOfB = nextTurn(state, [shield]).events.find(e => e.type === 'turn_end')!;
    expect(endOfB.combatantId).toBe('b');
    expect(endOfB.expire).toEqual(['shield']);
  });

  it('asks for the repeated save at the end of each of the target’s turns', () => {
    const hold = effect('hold', {
      name: 'Hold Person',
      ongoingSave: { at: 'end_of_turn', combatantId: 'a', ability: 'wis', dc: 14 },
    });
    const { state } = startCombat([fighter('a', 20), fighter('b', 10)]);
    const end = nextTurn(state, [hold]).events.find(e => e.type === 'turn_end')!;
    expect(end.saves).toEqual([
      { effectId: 'hold', effectName: 'Hold Person', combatantId: 'a', ability: 'wis', dc: 14 },
    ]);
  });

  it('asks for no save from an effect that ends at the same moment', () => {
    const both = effect('both', {
      endsOn: { at: 'end_of_turn', combatantId: 'a' },
      ongoingSave: { at: 'end_of_turn', combatantId: 'a', ability: 'con', dc: 12 },
    });
    const { state } = startCombat([fighter('a', 20), fighter('b', 10)]);
    const end = nextTurn(state, [both]).events.find(e => e.type === 'turn_end')!;
    expect(end.expire).toEqual(['both']);
    expect(end.saves).toEqual([]);
  });

  it('ends, at the next round, an effect tied to a combatant who will take no more turns', () => {
    const curse = effect('curse', { endsOn: { at: 'start_of_turn', combatantId: 'b' } });
    let { state } = startCombat([fighter('a', 20), fighter('b', 10)]);
    state = { ...state, combatants: { ...state.combatants, b: { ...state.combatants.b, removed: true } } };
    const r = nextTurn(state, [curse]);
    expect(r.events.find(e => e.type === 'round_start')!.expire).toEqual(['curse']);
  });
});
