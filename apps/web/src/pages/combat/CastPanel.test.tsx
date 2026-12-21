import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { SpellPreview, ViewCombatant } from '../../data/combat';
import type { CasterSpells, CombatSpellOption } from '../../hooks/useCombatSpells';
import { axeViolations } from '../../test/axe';
import { CastPanel, ConcentrationBanner, type SpellChoice } from './CastPanel';

const who = (over: Partial<ViewCombatant>): ViewCombatant => ({
  id: 'me',
  kind: 'character',
  name: 'Ilse',
  side: 'party',
  size: 'medium',
  x: 2,
  y: 2,
  initiative: 10,
  conditions: [],
  defeated: false,
  characterId: 'ch',
  mine: true,
  ...over,
});
const ILSE = who({});
const WOLF = who({ id: 'w', name: 'Wolf 1', side: 'enemy', kind: 'monster', x: 6, y: 2, mine: false });
// made-up spells
const BURST: CombatSpellOption = {
  name: 'Emberburst',
  level: 3,
  castingKind: 'action',
  concentration: false,
  range: { kind: 'feet', feet: 120 },
  rangeText: '120 feet',
  template: { shape: 'sphere', sizeFt: 10 },
  attack: false,
  healing: false,
  manual: false,
};
const LANCE: CombatSpellOption = { ...BURST, name: 'Frostlance', level: 0, template: null, attack: true };
const GOUT: CombatSpellOption = {
  ...BURST,
  name: 'Gout',
  level: 1,
  range: { kind: 'self' },
  template: { shape: 'cone', sizeFt: 15 },
};
const SPELLS: CasterSpells = { ready: true, spells: [LANCE, GOUT, BURST], slotsLeft: [2, 0, 1, 0, 0, 0, 0, 0, 0] };

function Harness(props: {
  isDm?: boolean;
  preview?: SpellPreview;
  onCast?: () => void;
  onTurn?: (by: number) => void;
  results?: Parameters<typeof CastPanel>[0]['results'];
}) {
  const [choice, setChoice] = useState<SpellChoice | null>(null);
  return (
    <>
      <CastPanel
        caster={ILSE}
        combatants={[ILSE, WOLF]}
        isDm={!!props.isDm}
        spells={SPELLS}
        choice={choice}
        onChoice={setChoice}
        areaTargets={[]}
        preview={{ data: choice ? props.preview : undefined, isFetching: false, error: null }}
        onCast={props.onCast ?? (() => {})}
        busy={false}
        results={props.results ?? null}
        onTurn={props.onTurn ?? (() => {})}
      />
      <pre data-testid="choice">{JSON.stringify(choice)}</pre>
    </>
  );
}
const choiceNow = () => JSON.parse(screen.getByTestId('choice').textContent || 'null') as SpellChoice | null;

describe('CastPanel', () => {
  it('lists cantrips and prepared spells, with slots left; places an area by square from the keyboard', async () => {
    const user = userEvent.setup();
    const onCast = vi.fn();
    const preview: SpellPreview = {
      allowed: true,
      save: { ability: 'dex', dc: 13 },
      damageDice: '6d6',
      targets: [{ id: 'w', name: 'Wolf 1', side: 'enemy' }],
    };
    const { container } = render(<Harness preview={preview} onCast={onCast} />);
    const spell = screen.getByRole('combobox', { name: 'Spell' });
    expect(within(spell).getByRole('option', { name: /Gout \(level 1/ })).not.toBeDisabled();
    await user.selectOptions(spell, 'Emberburst');
    expect(choiceNow()).toMatchObject({ name: 'Emberburst', slotLevel: 3, aim: null });
    expect(screen.getByRole('combobox', { name: 'Spell slot' })).toHaveTextContent('Level 3 (1 left)');
    expect(screen.getByRole('status')).toHaveTextContent('A 10-foot sphere. Not placed yet. Click or drag on the map');
    expect(screen.getByRole('button', { name: 'Cast Emberburst' })).toBeDisabled();
    await user.type(screen.getByRole('textbox', { name: 'Column' }), '7');
    await user.type(screen.getByRole('textbox', { name: 'Row' }), '3');
    await user.click(screen.getByRole('button', { name: /Place at that square/ }));
    expect(choiceNow()?.aim).toEqual({ origin: { x: 6, y: 2 }, direction: 0 });
    expect(screen.getByRole('status')).toHaveTextContent('Centred on the corner at column 7, row 3.');
    expect(screen.getByText('In the area: Wolf 1.')).toBeInTheDocument();
    expect(screen.getByText('DC 13 Dexterity save, 6d6 damage.')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Cast Emberburst' }));
    expect(onCast).toHaveBeenCalled();
  });

  it('a Cone from the caster turns with the buttons', async () => {
    const user = userEvent.setup();
    const onTurn = vi.fn();
    render(<Harness onTurn={onTurn} preview={{ allowed: true, targets: [] }} />);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Spell' }), 'Gout');
    expect(screen.getByRole('status')).toHaveTextContent('Click the map to point it.');
    expect(screen.queryByRole('textbox', { name: 'Column' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Turn right 15°' }));
    expect(onTurn).toHaveBeenCalledWith(15);
  });

  it('a single-target spell takes a target, shows the odds, or why it cannot be cast', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <Harness
        preview={{
          allowed: true,
          damageDice: '1d8',
          attack: {
            bonus: 5,
            allowed: true,
            refusal: null,
            mode: { mode: 'normal', reasons: [] },
            band: 'normal',
            cover: 'none',
            distanceFt: 20,
            notes: [],
            chance: 0.6,
            critChance: 0.05,
          },
        }}
      />,
    );
    await user.selectOptions(screen.getByRole('combobox', { name: 'Spell' }), 'Frostlance');
    expect(screen.queryByRole('combobox', { name: 'Spell slot' })).not.toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Target' }), 'Wolf 1');
    expect(choiceNow()?.targetId).toBe('w');
    expect(screen.getByText('Spell attack +5: 60% to hit, 1d8 damage.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cast Frostlance' })).toBeEnabled();
    rerender(<Harness preview={{ allowed: false, refusal: 'Wolf 1 is 150 ft away; Frostlance reaches 60 ft' }} />);
  });

  it('shows a refusal and keeps Cast off', async () => {
    const user = userEvent.setup();
    render(<Harness preview={{ allowed: false, refusal: 'That point is 150 ft away; Emberburst reaches 120 ft' }} />);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Spell' }), 'Emberburst');
    expect(screen.getByText('That point is 150 ft away; Emberburst reaches 120 ft')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cast Emberburst' })).toBeDisabled();
  });

  it('the DM may add and remove targets', async () => {
    const user = userEvent.setup();
    render(<Harness isDm preview={{ allowed: true, targets: [{ id: 'w', name: 'Wolf 1', side: 'enemy' }] }} />);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Spell' }), 'Emberburst');
    const group = screen.getByRole('group', { name: 'Targets (the DM may change them)' });
    expect(within(group).getByRole('checkbox', { name: 'Wolf 1' })).toBeChecked();
    await user.click(within(group).getByRole('checkbox', { name: 'Ilse' }));
    expect(choiceNow()?.targetIds).toEqual(['w', 'me']);
    await user.click(within(group).getByRole('checkbox', { name: 'Wolf 1' }));
    expect(choiceNow()?.targetIds).toEqual(['me']);
  });

  it('lists each target’s result after a cast', () => {
    render(
      <Harness
        results={{
          spell: 'Emberburst',
          outcomes: [
            { combatantId: 'w', name: 'Wolf 1', saved: false, damage: 21 },
            { combatantId: 'me', name: 'Ilse', saved: true, damage: 10, total: 15 },
          ],
        }}
      />,
    );
    const list = screen.getByRole('list', { name: 'Results of Emberburst' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map(li => li.textContent),
    ).toEqual(['Wolf 1 failed the save, took 21 damage.', 'Ilse saved, took 10 damage, (rolled 15).']);
  });
});

describe('ConcentrationBanner', () => {
  it('shows the spell, the save due with its odds, and the buttons', async () => {
    const user = userEvent.setup();
    const onRoll = vi.fn();
    const onEnd = vi.fn();
    render(
      <ConcentrationBanner
        combatant={who({ concentration: { spellId: 'Stilling Gaze', pendingDc: 12 } })}
        odds={{ dc: 12, chance: 0.55 }}
        busy={false}
        onRoll={onRoll}
        onEnd={onEnd}
      />,
    );
    expect(screen.getByRole('region', { name: 'Ilse’s Concentration' })).toHaveTextContent(
      'Ilse is concentrating on Stilling Gaze.',
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'A DC 12 Constitution save is due to keep it (55% chance to succeed).',
    );
    await user.click(screen.getByRole('button', { name: 'Roll Ilse’s Concentration save' }));
    await user.click(screen.getByRole('button', { name: 'End Concentration on Stilling Gaze' }));
    expect(onRoll).toHaveBeenCalled();
    expect(onEnd).toHaveBeenCalled();
  });

  it('shows nothing without a spell', () => {
    const { container } = render(
      <ConcentrationBanner combatant={ILSE} odds={null} busy={false} onRoll={() => {}} onEnd={() => {}} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
