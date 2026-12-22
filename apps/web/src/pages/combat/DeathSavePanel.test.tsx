import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ViewCombatant } from '../../data/combat';
import { axeViolations } from '../../test/axe';
import { DeathSavePanel } from './DeathSavePanel';

const who = (over: Partial<ViewCombatant>): ViewCombatant => ({
  id: 'a',
  kind: 'character',
  name: 'Aldric',
  side: 'party',
  size: 'medium',
  x: 2,
  y: 2,
  initiative: 10,
  conditions: [],
  defeated: false,
  characterId: 'ch1',
  mine: true,
  ...over,
});
const DYING = who({ hp: 0, deathSaves: { status: 'dying', successes: 1, failures: 2 }, resources: { actions: 1 } });

describe('DeathSavePanel', () => {
  it('shows the owner the pips and the odds, and rolls through the function', async () => {
    const onRun = vi.fn();
    const user = userEvent.setup();
    const { container } = render(
      <DeathSavePanel combatants={[DYING]} current={DYING} canAct isDm={false} busy={false} onRun={onRun} />,
    );
    expect(screen.getByLabelText('1 successes and 2 failures')).toHaveTextContent('Successes ●○○, failures ●●○');
    expect(screen.getByRole('status')).toHaveTextContent(
      'Death Saving Throw: 10 or higher on a d20 succeeds (55%). A 20 (5%) brings Aldric back with 1 hit point; a 1 (5%) counts as two failures.',
    );
    await user.click(screen.getByRole('button', { name: 'Roll Aldric’s death save' }));
    expect(onRun).toHaveBeenCalledWith({ action: 'death_save', args: { combatantId: 'a' } });
    expect(await axeViolations(container)).toEqual([]);
  });

  it('once a turn', () => {
    const done = { ...DYING, resources: { actions: 1, deathSaveDone: true } };
    render(<DeathSavePanel combatants={[done]} current={done} canAct isDm={false} busy={false} onRun={() => {}} />);
    expect(screen.getByRole('button', { name: 'Death save made this turn' })).toBeDisabled();
  });

  it('others see no pips; the combatant beside a dying ally can give first aid', async () => {
    const onRun = vi.fn();
    const user = userEvent.setup();
    const brin = who({ id: 'b', name: 'Brin', x: 3, y: 2, resources: { actions: 1 } });
    const notMine = { ...DYING, mine: false };
    render(
      <DeathSavePanel combatants={[notMine, brin]} current={brin} canAct isDm={false} busy={false} onRun={onRun} />,
    );
    expect(screen.queryByText(/Successes/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'First aid for Aldric (DC 10 Wisdom (Medicine))' }));
    expect(onRun).toHaveBeenCalledWith({ action: 'stabilise', args: { targetId: 'a', method: 'medicine' } });
  });

  it('no first aid from too far away; nothing at all for a bystander', () => {
    const far = who({ id: 'b', name: 'Brin', x: 9, y: 9, resources: { actions: 1 } });
    const { container } = render(
      <DeathSavePanel
        combatants={[{ ...DYING, mine: false }, far]}
        current={far}
        canAct
        isDm={false}
        busy={false}
        onRun={() => {}}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('the DM sees the pips and can make a creature stable', async () => {
    const onRun = vi.fn();
    const user = userEvent.setup();
    render(
      <DeathSavePanel
        combatants={[{ ...DYING, mine: false }]}
        current={null}
        canAct={false}
        isDm
        busy={false}
        onRun={onRun}
      />,
    );
    expect(screen.getByText(/Successes ●○○/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Make Aldric Stable (a spell or feature)' }));
    expect(onRun).toHaveBeenCalledWith({ action: 'stabilise', args: { targetId: 'a', method: 'effect' } });
  });
});
