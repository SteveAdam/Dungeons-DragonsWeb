import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { BattleFeatureRow } from '../../data/battleFeatures';
import { axeViolations } from '../../test/axe';
import { FeatureTools, type FeatureDraft } from './FeatureTools';

const WALL: BattleFeatureRow = {
  id: 'w1',
  mapId: 'm1',
  kind: 'obstacle',
  cover: 'half',
  label: 'Low wall',
  points: [
    { x: 140, y: 0 },
    { x: 140, y: 280 },
  ],
};

function Harness(props: {
  features?: BattleFeatureRow[];
  onCreate?: (d: FeatureDraft) => Promise<unknown>;
  onUpdate?: (id: string, c: object) => Promise<unknown>;
  onDelete?: (id: string) => Promise<unknown>;
  start?: FeatureDraft | null;
}) {
  const [draft, setDraft] = useState<FeatureDraft | null>(props.start ?? null);
  return (
    <>
      <FeatureTools
        features={props.features ?? []}
        draft={draft}
        onDraft={setDraft}
        pxPerSquare={70}
        busy={false}
        error={null}
        onCreate={props.onCreate ?? (async () => ({}))}
        onUpdate={props.onUpdate ?? (async () => ({}))}
        onDelete={props.onDelete ?? (async () => ({}))}
      />
      {/* stands in for clicks on the board */}
      <button
        type="button"
        onClick={() => setDraft(d => d && { ...d, points: [...d.points, { x: 10 * (d.points.length + 1), y: 20 }] })}
      >
        Click the map
      </button>
    </>
  );
}

describe('FeatureTools', () => {
  it('draws difficult terrain: points from the map or by square, then Finish', async () => {
    const user = userEvent.setup();
    const onCreate = vi.fn(async () => ({}));
    const { container } = render(<Harness onCreate={onCreate} />);
    await user.click(screen.getByRole('button', { name: 'Draw difficult terrain' }));
    const form = screen.getByRole('form', { name: 'The feature being drawn' });
    expect(within(form).getByRole('status')).toHaveTextContent('Difficult terrain: 0 of at least 3 points');
    expect(within(form).getByRole('button', { name: 'Finish' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Click the map' }));
    await user.click(screen.getByRole('button', { name: 'Click the map' }));
    // the third corner from the keyboard: column 4, row 2 is the square whose top left corner is (210, 70)
    await user.type(within(form).getByRole('textbox', { name: 'Column' }), '4');
    await user.type(within(form).getByRole('textbox', { name: 'Row' }), '2');
    await user.click(within(form).getByRole('button', { name: /Add a point/ }));
    await user.type(within(form).getByRole('textbox', { name: 'Label (optional)' }), 'Bog');
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(form).getByRole('button', { name: 'Finish' }));
    expect(onCreate).toHaveBeenCalledWith({
      kind: 'difficult_terrain',
      line: false,
      cover: 'half',
      label: 'Bog',
      points: [
        { x: 10, y: 20 },
        { x: 20, y: 20 },
        { x: 210, y: 70 },
      ],
    });
    expect(screen.queryByRole('form', { name: 'The feature being drawn' })).not.toBeInTheDocument();
  });

  it('draws a wall as a line of two points with its cover; Undo and Cancel', async () => {
    const user = userEvent.setup();
    const onCreate = vi.fn(async () => ({}));
    render(<Harness onCreate={onCreate} />);
    await user.click(screen.getByRole('button', { name: 'Draw a wall (line)' }));
    await user.click(screen.getByRole('button', { name: 'Click the map' }));
    await user.click(screen.getByRole('button', { name: 'Undo the last point' }));
    expect(screen.getByRole('status')).toHaveTextContent('0 of 2 points');
    await user.click(screen.getByRole('button', { name: 'Click the map' }));
    await user.click(screen.getByRole('button', { name: 'Click the map' }));
    expect(screen.getByRole('button', { name: /Add a point/ })).toBeDisabled();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Cover' }), 'Three-quarters cover (+5)');
    await user.click(screen.getByRole('button', { name: 'Finish' }));
    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'obstacle', line: true, cover: 'three_quarters' }),
    );

    await user.click(screen.getByRole('button', { name: 'Draw an obstacle (shape)' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Draw an obstacle (shape)' })).toBeInTheDocument();
  });

  it('keeps the drawing open when saving fails', async () => {
    const user = userEvent.setup();
    render(
      <Harness
        onCreate={async () => null}
        start={{
          kind: 'obstacle',
          line: true,
          cover: 'half',
          label: '',
          points: [
            { x: 1, y: 1 },
            { x: 2, y: 2 },
          ],
        }}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Finish' }));
    expect(screen.getByRole('form', { name: 'The feature being drawn' })).toBeInTheDocument();
  });

  it('lists the features in words, edits the label and cover, and deletes', async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn(async () => ({}));
    const onDelete = vi.fn(async () => ({}));
    render(<Harness features={[WALL]} onUpdate={onUpdate} onDelete={onDelete} />);
    const list = screen.getByRole('list', { name: 'Features on this map' });
    expect(list).toHaveTextContent('Obstacle “Low wall”, half cover: a line from column 3, row 1 to column 3, row 5.');
    await user.click(within(list).getByRole('button', { name: 'Edit Low wall' }));
    const label = within(list).getByRole('textbox', { name: 'Label' });
    await user.clear(label);
    await user.type(label, 'Broken wall');
    await user.selectOptions(within(list).getByRole('combobox', { name: 'Cover' }), 'Total cover');
    await user.click(within(list).getByRole('button', { name: 'Save' }));
    expect(onUpdate).toHaveBeenCalledWith('w1', { label: 'Broken wall', cover: 'total' });
    await user.click(within(list).getByRole('button', { name: 'Delete Low wall' }));
    expect(onDelete).toHaveBeenCalledWith('w1');
  });
});
