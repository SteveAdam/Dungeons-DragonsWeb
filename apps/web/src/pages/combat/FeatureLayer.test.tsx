import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { BattleFeatureRow } from '../../data/battleFeatures';
import { FeatureList } from './FeatureList';
import { FeatureLayer } from './FeatureLayer';

const BOG: BattleFeatureRow = {
  id: 'b',
  mapId: 'm',
  kind: 'difficult_terrain',
  cover: null,
  label: 'Bog',
  points: [
    { x: 140, y: 70 },
    { x: 350, y: 70 },
    { x: 350, y: 210 },
  ],
};
const WALL: BattleFeatureRow = {
  ...BOG,
  id: 'w',
  kind: 'obstacle',
  cover: 'half',
  label: 'Wall',
  points: [
    { x: 0, y: 0 },
    { x: 0, y: 70 },
  ],
};

describe('FeatureLayer and FeatureList', () => {
  it('draws terrain hatched and obstacles outlined with a cover badge, scaled to the board', () => {
    const { container } = render(
      <div>
        <FeatureLayer features={[BOG, WALL]} draft={null} width={640} height={320} scale={64 / 70} />
      </div>,
    );
    const svg = screen.getByTestId('feature-layer');
    expect(svg.getAttribute('viewBox')).toBe('0 0 700 350');
    expect(container.querySelector('polygon[data-kind="difficult_terrain"]')).toBeTruthy();
    expect(container.querySelector('polyline[data-cover="half"]')).toBeTruthy();
    expect(container).toHaveTextContent('½');
  });

  it('lists the features in words for everyone', () => {
    render(<FeatureList features={[BOG, WALL]} pxPerSquare={70} />);
    const list = screen.getByRole('region', { name: 'Terrain and obstacles' });
    expect(list).toHaveTextContent('Difficult terrain “Bog”');
    expect(list).toHaveTextContent('Obstacle “Wall”, half cover');
  });

  it('says when a map has none', () => {
    render(<FeatureList features={[]} pxPerSquare={70} />);
    expect(screen.getByText('None on this map.')).toBeInTheDocument();
  });
});
