import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { AttackPreview } from '../../data/combat';
import { axeViolations } from '../../test/axe';
import { AttackTooltip } from './AttackTooltip';

const PREVIEW: AttackPreview = {
  weapon: 'Shortbow',
  bonus: 5,
  allowed: true,
  refusal: null,
  mode: { mode: 'disadvantage', reasons: [{ text: 'Long range', kind: 'disadvantage', cancelled: false }] },
  band: 'long',
  cover: 'half',
  distanceFt: 90,
  notes: [],
  chance: 0.42,
  critChance: 0.0975,
};

describe('AttackTooltip', () => {
  it('shows the weapon, bonus, odds, range, cover and the reasons', async () => {
    const { container } = render(
      <AttackTooltip id="t" targetName="Thornwolf 1" preview={PREVIEW} loading={false} error={null} />,
    );
    const tip = screen.getByRole('tooltip');
    expect(tip).toHaveTextContent('Shortbow · +5 to hit against Thornwolf 1');
    expect(tip).toHaveTextContent('Hit chance42%');
    expect(tip).toHaveTextContent('Critical chance10%');
    expect(tip).toHaveTextContent('long range (Disadvantage), 90 ft');
    expect(tip).toHaveTextContent('half cover (+2 AC)');
    expect(within(tip).getByRole('list', { name: 'Reasons' })).toHaveTextContent('Disadvantage: Long range');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('with monster odds hidden: only the bonus and the reasons', () => {
    render(
      <AttackTooltip
        id="t"
        targetName="Thornwolf 1"
        preview={{ ...PREVIEW, chance: null, critChance: null }}
        loading={false}
        error={null}
      />,
    );
    const tip = screen.getByRole('tooltip');
    expect(tip).toHaveTextContent('+5 to hit');
    expect(tip).toHaveTextContent('Disadvantage: Long range');
    expect(tip).toHaveTextContent('The DM keeps the odds against monsters hidden.');
    expect(tip).not.toHaveTextContent('%');
    expect(tip).not.toHaveTextContent('cover');
    expect(tip).not.toHaveTextContent('90 ft');
  });

  it('says why an attack cannot be made, and when it is still working', () => {
    const { rerender } = render(
      <AttackTooltip
        id="t"
        targetName="Wolf"
        preview={{ ...PREVIEW, allowed: false, refusal: 'Out of range: 400 ft is beyond 320 ft.', band: 'out' }}
        loading={false}
        error={null}
      />,
    );
    expect(screen.getByRole('tooltip')).toHaveTextContent('Out of range: 400 ft is beyond 320 ft.');
    expect(screen.getByRole('tooltip')).not.toHaveTextContent('Hit chance');
    rerender(<AttackTooltip id="t" targetName="Wolf" preview={undefined} loading error={null} />);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Weighing the odds against Wolf');
  });
});
