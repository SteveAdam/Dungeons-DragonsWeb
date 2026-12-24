import { trapFromTemplate } from '@dnd-manager/rules-engine/traps';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { FoundTrap, MapTrap, TrapPrompt } from '../../data/traps';
import { TrapPanel } from '../../pages/map/traps/TrapPanel';
import { clickTrap, newTrapEdit, type TrapEdit } from '../../pages/map/traps/trapEdit';
import { axeViolations } from '../../test/axe';
import { FoundTraps } from './FoundTraps';
import { TrapShapes } from './TrapShapes';
import { disarmWords, effectText, logText } from './trapText';

// made-up fixtures
const DARTS: MapTrap = {
  ...trapFromTemplate('darts', { x: 500, y: 500 }),
  id: 't1',
  mapId: 'm1',
  state: 'armed',
  notes: 'SECRET NOTES',
};
const FOUND: FoundTrap = {
  id: 't1',
  name: 'Dart trap',
  shape: 'cell',
  x: 500,
  y: 500,
  radius: 35,
  points: [],
  disarmCheck: 'sleightOfHand',
  disarmTool: "Thieves' Tools",
};
const CHARACTERS = [
  { id: 'c1', name: 'Keen Eye' },
  { id: 'c2', name: 'Dull Eye' },
];
const TRIGGERED: TrapPrompt = {
  id: 'p1',
  trapId: 't1',
  trapName: 'Dart trap',
  kind: 'trigger',
  groupId: 'g1',
  characterIds: ['c1'],
  reason: 'Scouts entered it',
  createdAt: 'now',
};

function Panel(props: Partial<Parameters<typeof TrapPanel>[0]>) {
  const [edit, setEdit] = useState<TrapEdit>(newTrapEdit);
  return (
    <TrapPanel
      traps={[DARTS]}
      prompts={[]}
      log={[]}
      characters={CHARACTERS}
      edit={edit}
      onEdit={setEdit}
      ftPerPx={0.5}
      onAction={vi.fn()}
      onApply={vi.fn()}
      resolution={null}
      busy={false}
      error={null}
      {...props}
    />
  );
}

describe('traps in words (P6-11)', () => {
  it('sums up an effect, a disarm and the log', () => {
    expect(effectText(DARTS.effect)).toBe('DC 13 Dexterity save: 2d4 Piercing, half damage on a success');
    expect(disarmWords('sleightOfHand', "Thieves' Tools")).toBe("Sleight of Hand with Thieves' Tools");
    expect(disarmWords(null, null)).toMatch(/tell the DM/);
    expect(
      logText({
        trapName: 'Dart trap',
        event: 'applied',
        details: { name: 'Sera', damage: 7, save: { success: false } },
      }),
    ).toBe('Dart trap: applied to Sera, 7 damage (failed the save)');
    expect(logText({ trapName: 'Dart trap', event: 'detected', details: { how: 'passive', score: 17 } })).toBe(
      'Dart trap: found by passive score 17',
    );
  });

  it('a click places a new trap, moves one being changed, or adds a corner to an area', () => {
    const fresh = clickTrap(newTrapEdit(), { x: 10.4, y: 20.6 });
    expect(fresh.place).toBe(true);
    expect(fresh.edit.draft).toMatchObject({ x: 10, y: 21 });
    expect(clickTrap({ id: 't1', draft: DARTS }, { x: 1, y: 2 }).place).toBe(false);
    let area: TrapEdit = { id: null, draft: { ...DARTS, shape: 'polygon', points: [] } };
    for (const p of [
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 30, y: 30 },
    ]) {
      const r = clickTrap(area, p);
      expect(r.place).toBe(false);
      area = r.edit;
    }
    expect(area.draft.points).toHaveLength(3);
    expect(area.draft).toMatchObject({ x: 20, y: 10 });
  });
});

describe('trap components (P6-11)', () => {
  it('draws each trap with its name and state, and a player’s as found', () => {
    const { container } = render(
      <svg>
        <TrapShapes traps={[{ ...DARTS }, { ...DARTS, id: 't2', shape: 'circle', state: null }]} selectedId="t1" />
      </svg>,
    );
    expect(container.querySelector('rect')?.getAttribute('data-state')).toBe('armed');
    expect(container.querySelector('rect')?.getAttribute('data-selected')).toBe('true');
    expect(container.querySelector('circle')?.textContent).toBe('Dart trap (found)');
  });

  it('the DM places from a template labelled as the app’s own, and sees every trap with its effect', async () => {
    const onAction = vi.fn();
    const { container } = render(<Panel onAction={onAction} />);
    expect(screen.getByRole('combobox', { name: /app default templates/i })).toHaveValue('darts');
    expect(screen.getByRole('status')).toHaveTextContent('Click the map to place it.');
    expect(screen.getByRole('list', { name: 'Traps on this map' })).toHaveTextContent('half damage on a success');
    await userEvent.click(screen.getByRole('button', { name: 'Set off Dart trap' }));
    expect(onAction).toHaveBeenCalledWith({ kind: 'trigger', trapId: 't1' });
    await userEvent.click(screen.getByRole('button', { name: 'Copy Dart trap' }));
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'duplicate', trapId: 't1' });
    expect(screen.queryByRole('button', { name: /Reset Dart trap/ })).not.toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('changing a trap saves its fields and effect', async () => {
    const onAction = vi.fn();
    render(<Panel onAction={onAction} />);
    await userEvent.click(screen.getByRole('button', { name: 'Change Dart trap' }));
    const name = screen.getByRole('textbox', { name: 'Name' });
    await userEvent.clear(name);
    await userEvent.type(name, 'Needle corridor');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Poisoned' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save the trap' }));
    expect(onAction).toHaveBeenCalledWith({
      kind: 'update',
      trapId: 't1',
      draft: expect.objectContaining({
        name: 'Needle corridor',
        effect: expect.objectContaining({ conditions: ['poisoned'] }),
      }),
    });
  });

  it('a triggered trap asks “apply?” for those in it; the DM can add others', async () => {
    const onApply = vi.fn();
    const { container } = render(<Panel prompts={[TRIGGERED]} onApply={onApply} />);
    expect(screen.getByText(/Trap triggered: apply\?/)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Keen Eye' })).toBeChecked();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Dull Eye' }));
    await userEvent.click(screen.getByRole('button', { name: 'Apply to 2 characters' }));
    expect(onApply).toHaveBeenCalledWith('p1', ['c1', 'c2']);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('after a failed disarm the DM sets it off or leaves it armed', async () => {
    const onAction = vi.fn();
    render(
      <Panel
        prompts={[{ ...TRIGGERED, kind: 'disarm_failed', reason: 'Keen Eye failed to disarm Dart trap' }]}
        onAction={onAction}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Leave it armed' }));
    expect(onAction).toHaveBeenCalledWith({ kind: 'disarm-failed', promptId: 'p1', setOff: false });
    await userEvent.click(screen.getByRole('button', { name: 'Set it off' }));
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'disarm-failed', promptId: 'p1', setOff: true });
  });

  it('reads back what an applied trap rolled and did', () => {
    render(
      <Panel
        resolution={{
          trap: 'Dart trap',
          rolled: [{ type: 'piercing', expression: '2d4', rolls: [3, 4], total: 7 }],
          results: [
            {
              characterId: 'c1',
              name: 'Keen Eye',
              damage: 3,
              hpBefore: 20,
              hpAfter: 17,
              conditionsAdded: [],
              save: { total: 18, dc: 13, success: true },
              dead: false,
            },
          ],
        }}
      />,
    );
    const status = screen.getByRole('status', { name: 'What the trap did' });
    expect(status).toHaveTextContent('2d4: 3 + 4 = 7 piercing');
    expect(status).toHaveTextContent('Keen Eye: save 18 against DC 13, made it: 3 damage (20 → 17 hit points).');
  });

  it('a player sees the traps they found and how to disarm them, never a DC or effect', async () => {
    const onDisarm = vi.fn();
    const { container } = render(
      <FoundTraps traps={[FOUND]} characters={CHARACTERS} onDisarm={onDisarm} busy={false} error={null} sentFor="t1" />,
    );
    expect(screen.getByText("Disarm: Sleight of Hand with Thieves' Tools")).toBeInTheDocument();
    expect(container).not.toHaveTextContent(/DC|piercing|Dexterity save/);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Who tries' }), 'c2');
    await userEvent.click(screen.getByRole('button', { name: 'Disarm Dart trap' }));
    expect(onDisarm).toHaveBeenCalledWith('t1', 'c2');
    expect(screen.getByRole('status')).toHaveTextContent('Dull Eye is trying');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('shows nothing when no group of theirs has found a trap', () => {
    const { container } = render(
      <FoundTraps traps={[]} characters={CHARACTERS} onDisarm={vi.fn()} busy={false} error={null} sentFor={null} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
