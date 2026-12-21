import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ViewCombatant } from '../../data/combat';
import { axeViolations } from '../../test/axe';
import { InitiativeStrip } from './InitiativeStrip';

const c = (over: Partial<ViewCombatant>): ViewCombatant => ({
  id: 'x',
  kind: 'monster',
  name: 'X',
  side: 'enemy',
  size: 'medium',
  x: 0,
  y: 0,
  initiative: 10,
  conditions: [],
  defeated: false,
  characterId: null,
  mine: false,
  ...over,
});

const ORDER = [
  c({ id: 's', name: 'Sera', side: 'party', kind: 'character', initiative: 19 }),
  c({ id: 'w1', name: 'Thornwolf 1', initiative: 17, defeated: true }),
  c({ id: 'm', name: 'Mira', side: 'neutral', kind: 'npc', initiative: 11 }),
];

describe('InitiativeStrip', () => {
  it('shows the order with Initiative, says "now" and "down" in words, and marks the current turn', async () => {
    const { container } = render(<InitiativeStrip combatants={ORDER} currentId="s" round={3} status="active" />);
    expect(screen.getByRole('heading', { name: 'Round 3' })).toBeInTheDocument();
    const items = within(screen.getByRole('list', { name: 'Initiative order' })).getAllByRole('listitem');
    expect(items.map(i => i.textContent)).toEqual(['SeSera19 · now', 'T1Thornwolf 117 · down', 'MiMira11']);
    expect(items[0]).toHaveAttribute('aria-current', 'true');
    expect(items[1]).not.toHaveAttribute('aria-current');
    // the sides differ by shape, not only colour
    const shapes = container.querySelectorAll('[data-shape]');
    expect([...shapes].map(s => s.getAttribute('data-shape'))).toEqual(['circle', 'diamond', 'square']);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('before the start and after the end, no round', () => {
    const { rerender } = render(<InitiativeStrip combatants={ORDER} currentId={null} round={0} status="setup" />);
    expect(screen.getByRole('heading', { name: 'Not started' })).toBeInTheDocument();
    rerender(<InitiativeStrip combatants={ORDER} currentId={null} round={4} status="ended" />);
    expect(screen.getByRole('heading', { name: 'The combat is over' })).toBeInTheDocument();
  });
});
