import { describe, expect, it } from 'vitest';
import { provokesOpportunityAttacks, squaresBetween, type MoveContext } from './opportunity';
import type { Combatant } from './types';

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

const hero = fighter('hero', 10, 10, { position: { x: 5, y: 5 } });
const orc = fighter('orc', 10, 10, { side: 'enemy', kind: 'monster', position: { x: 6, y: 5 } });
const walk: MoveContext = { how: 'move', disengaged: false };
const who = (list: Combatant[]) => list.map(c => c.id);
const provoked = (from: { x: number; y: number }, to: { x: number; y: number }, all: Combatant[], ctx = walk) =>
  who(provokesOpportunityAttacks('hero', from, to, all, undefined, ctx));

describe('squaresBetween', () => {
  it('counts a diagonal step as one square', () => {
    expect(squaresBetween({ x: 0, y: 0 }, 'medium', { x: 1, y: 1 }, 'medium')).toBe(1);
    expect(squaresBetween({ x: 0, y: 0 }, 'medium', { x: 3, y: 2 }, 'medium')).toBe(3);
  });

  it('measures from the nearest square of a large creature’s space', () => {
    // a Large ogre at (0,0) fills (0,0) to (1,1)
    expect(squaresBetween({ x: 0, y: 0 }, 'large', { x: 2, y: 1 }, 'medium')).toBe(1);
    expect(squaresBetween({ x: 0, y: 0 }, 'large', { x: 3, y: 1 }, 'medium')).toBe(2);
  });
});

describe('provokesOpportunityAttacks', () => {
  it('lists an enemy whose reach the mover leaves', () => {
    expect(provoked({ x: 5, y: 5 }, { x: 4, y: 5 }, [hero, orc])).toEqual(['orc']);
  });

  it('does not provoke while moving within the reach, or moving towards the enemy', () => {
    expect(provoked({ x: 5, y: 5 }, { x: 5, y: 6 }, [hero, orc])).toEqual([]);
    expect(provoked({ x: 3, y: 5 }, { x: 5, y: 5 }, [hero, orc])).toEqual([]);
  });

  it('respects a longer reach', () => {
    const pike = { ...orc, reachFt: 10 };
    expect(provoked({ x: 5, y: 5 }, { x: 4, y: 5 }, [hero, pike])).toEqual([]);
    expect(provoked({ x: 4, y: 5 }, { x: 3, y: 5 }, [hero, pike])).toEqual(['orc']);
  });

  it('never provokes after Disengage', () => {
    expect(provoked({ x: 5, y: 5 }, { x: 4, y: 5 }, [hero, orc], { ...walk, disengaged: true })).toEqual([]);
  });

  it('never provokes when the mover teleports or is moved without using its movement', () => {
    expect(provoked({ x: 5, y: 5 }, { x: 0, y: 0 }, [hero, orc], { ...walk, how: 'teleport' })).toEqual([]);
    expect(provoked({ x: 5, y: 5 }, { x: 3, y: 5 }, [hero, orc], { ...walk, how: 'forced' })).toEqual([]);
  });

  it('leaves out an enemy with no Reaction left', () => {
    expect(provoked({ x: 5, y: 5 }, { x: 4, y: 5 }, [hero, orc], { ...walk, reactionsLeft: { orc: 0 } })).toEqual([]);
  });

  it('leaves out an enemy who cannot take Reactions (Incapacitated, Stunned) or is dying', () => {
    const stunned = { ...orc, conditions: ['stunned' as const] };
    expect(provoked({ x: 5, y: 5 }, { x: 4, y: 5 }, [hero, stunned])).toEqual([]);
    expect(provoked({ x: 5, y: 5 }, { x: 4, y: 5 }, [hero, { ...orc, dying: true }])).toEqual([]);
  });

  it('leaves out an enemy who cannot see the mover', () => {
    const ctx = { ...walk, canSee: (observer: string) => observer !== 'orc' };
    expect(provoked({ x: 5, y: 5 }, { x: 4, y: 5 }, [hero, orc], ctx)).toEqual([]);
  });

  it('leaves out allies, the defeated and the removed', () => {
    const friend = fighter('friend', 10, 10, { position: { x: 6, y: 5 } });
    const dead = { ...orc, id: 'dead', defeated: true };
    const gone = { ...orc, id: 'gone', removed: true };
    expect(provoked({ x: 5, y: 5 }, { x: 4, y: 5 }, [hero, friend, dead, gone])).toEqual([]);
  });

  it('lists every enemy whose reach is left at once', () => {
    const goblin = fighter('goblin', 10, 10, { side: 'enemy', kind: 'monster', position: { x: 6, y: 6 } });
    expect(provoked({ x: 5, y: 5 }, { x: 4, y: 4 }, [hero, orc, goblin])).toEqual(['orc', 'goblin']);
  });
});
