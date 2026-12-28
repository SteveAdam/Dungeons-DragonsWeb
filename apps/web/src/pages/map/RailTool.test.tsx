import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MapPinPlus } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import { RailGroup, RailTool } from './RailTool';

describe('RailTool', () => {
  it('shows a short word, is named in full, and says when it is on', async () => {
    const onClick = vi.fn();
    render(
      <RailGroup title="Place">
        <RailTool icon={MapPinPlus} label="Pin" name="Add pin" pressed onClick={onClick} badge={2} />
      </RailGroup>,
    );
    const tool = screen.getByRole('button', { name: 'Add pin' });
    expect(tool).toHaveTextContent('Pin');
    expect(tool).toHaveAttribute('aria-pressed', 'true');
    expect(tool).toHaveTextContent('2');
    expect(screen.getByRole('group', { name: 'Place' })).toContainElement(tool);
    await userEvent.setup().click(tool);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('a one-off button has no pressed state', () => {
    render(<RailTool icon={MapPinPlus} label="Map" onClick={() => {}} />);
    expect(screen.getByRole('button', { name: 'Map' })).not.toHaveAttribute('aria-pressed');
  });
});
