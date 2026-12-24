import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { MapLight } from '../../data/light';
import { LightPanel } from '../../pages/map/light/LightPanel';
import { axeViolations } from '../../test/axe';
import { LightShade } from './LightShade';
import { LightSummary } from './LightSummary';
import { DEFAULT_LIGHT_FORM, ambientNow, feetPerPixel, lightLine, lightSummary } from './lightText';

const TORCH: MapLight = {
  id: 'l1',
  mapId: 'm1',
  x: 100,
  y: 100,
  brightFt: 20,
  dimFt: 20,
  label: 'Torch',
  color: 'flame',
};

describe('light in words (P6-10)', () => {
  it('names the ambient light, and the part of the day when it follows the clock', () => {
    expect(ambientNow('dark', 0).text).toBe('Darkness');
    expect(ambientNow('auto', 12 * 3600)).toEqual({ level: 'bright', text: 'Bright Light (day, following the clock)' });
    expect(ambientNow('auto', 20 * 3600).level).toBe('dim');
  });

  it('turns the map’s scale into feet per pixel', () => {
    expect(feetPerPixel({ scaleWidth: 1000, scaleUnit: 'ft' }, 2000)).toBe(0.5);
    expect(feetPerPixel({ scaleWidth: 1, scaleUnit: 'mi' }, 5280)).toBe(1);
    expect(feetPerPixel({ scaleWidth: null, scaleUnit: 'mi' }, 5280)).toBeNull();
  });

  it('describes each light and the whole map', () => {
    expect(lightLine(TORCH)).toBe('Torch: Bright Light 20 ft., then Dim Light 20 ft. more');
    expect(lightLine({ label: 'Glow', brightFt: 0, dimFt: 10 })).toBe('Glow: Dim Light 10 ft.');
    expect(lightSummary('Darkness', [TORCH])).toBe(
      'Where no light reaches: Darkness. 1 light source: Torch: Bright Light 20 ft., then Dim Light 20 ft. more.',
    );
  });
});

describe('LightShade (P6-10)', () => {
  it('in Darkness, shades the map and cuts each light out, at 0.5 feet a pixel', () => {
    const { container } = render(
      <svg>
        <LightShade width={1000} height={800} lights={[TORCH]} ambient="dark" ftPerPx={0.5} />
      </svg>,
    );
    const circles = [...container.querySelectorAll('mask circle')].map(c => [
      c.getAttribute('r'),
      c.getAttribute('fill'),
    ]);
    // Dim Light out to 40 feet (80 pixels) keeps half the shade; Bright Light to 20 feet (40 pixels) none
    expect(circles).toEqual([
      ['80', 'gray'],
      ['40', 'black'],
    ]);
    expect(container.querySelector('rect[data-ambient="dark"]')).not.toBeNull();
  });

  it('in Bright Light draws nothing, unless the DM is placing lights', () => {
    const { container, rerender } = render(
      <svg>
        <LightShade width={1000} height={800} lights={[TORCH]} ambient="bright" ftPerPx={0.5} />
      </svg>,
    );
    expect(container.querySelector('circle')).toBeNull();
    rerender(
      <svg>
        <LightShade width={1000} height={800} lights={[TORCH]} ambient="bright" ftPerPx={0.5} showSources />
      </svg>,
    );
    expect(container.querySelector('mask')).toBeNull();
    expect(container.querySelectorAll('circle').length).toBe(3);
  });

  it('LightSummary says it in words', async () => {
    const { container } = render(<LightSummary ambientText="Dim Light" lights={[TORCH]} scaleMissing />);
    await userEvent.click(screen.getByText('Light on this map'));
    expect(screen.getByText(/Where no light reaches: Dim Light/)).toBeInTheDocument();
    expect(screen.getByText(/Set the map’s scale/)).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('LightPanel (P6-10)', () => {
  const panel = (over: Partial<Parameters<typeof LightPanel>[0]> = {}) => {
    const props = {
      ambient: 'dark' as const,
      ambientText: 'Darkness',
      lights: [TORCH],
      form: DEFAULT_LIGHT_FORM,
      onForm: vi.fn(),
      onAmbient: vi.fn(),
      onUpdate: vi.fn(),
      onRemove: vi.fn(),
      busy: false,
      error: null,
      scaleMissing: false,
      ...over,
    };
    return { props, ...render(<LightPanel {...props} />) };
  };

  it('picks an SRD light source: a Lamp is Bright Light 15 feet and Dim Light 30 more', async () => {
    const { props } = panel();
    await userEvent.selectOptions(screen.getByLabelText('Light source'), 'lamp');
    expect(props.onForm).toHaveBeenCalledWith(expect.objectContaining({ label: 'Lamp', brightFt: 15, dimFt: 30 }));
  });

  it('changes a placed light and puts one out', async () => {
    const onForm = vi.fn();
    const { props, rerender } = panel({ onForm });
    await userEvent.click(screen.getByRole('button', { name: 'Put out Torch' }));
    expect(props.onRemove).toHaveBeenCalledWith('l1');
    await userEvent.click(screen.getByRole('button', { name: 'Change Torch' }));
    const form = onForm.mock.calls.at(-1)![0];
    rerender(<LightPanel {...props} form={{ ...form, brightFt: 30 }} />);
    await userEvent.click(screen.getByRole('button', { name: 'Save the light' }));
    expect(props.onUpdate).toHaveBeenCalledWith('l1', { label: 'Torch', brightFt: 30, dimFt: 20, color: 'flame' });
  });

  it('has no accessibility problems', async () => {
    const { container } = panel();
    expect(await axeViolations(container)).toEqual([]);
  });
});
