import { fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { leanIsOff, leanOf, useLean, usePageLean } from './usePointerLean';

const media = (on: string[]) =>
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: on.includes(query),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));

function Card() {
  return (
    <div data-testid="card" {...useLean()}>
      card
    </div>
  );
}

function Page() {
  const ref = useRef<HTMLDivElement>(null);
  usePageLean(ref);
  return <div data-testid="page" ref={ref} />;
}

const box = { left: 100, top: 50, width: 200, height: 100 };

describe('leaning toward the pointer', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('measures the pointer from the middle of the box, held to its edges', () => {
    expect(leanOf(200, 100, box)).toEqual({ x: 0, y: 0 });
    expect(leanOf(300, 50, box)).toEqual({ x: 0.5, y: -0.5 });
    expect(leanOf(900, -400, box)).toEqual({ x: 0.5, y: -0.5 });
    expect(leanOf(10, 10, { left: 0, top: 0, width: 0, height: 0 })).toEqual({ x: 0, y: 0 });
  });

  it('is off for reduced motion and on touch screens', () => {
    media([]);
    expect(leanIsOff()).toBe(false);
    media(['(prefers-reduced-motion: reduce)']);
    expect(leanIsOff()).toBe(true);
    media(['(pointer: coarse)']);
    expect(leanIsOff()).toBe(true);
  });

  it('a card leans toward the pointer and back when it leaves', () => {
    media([]);
    render(<Card />);
    const card = screen.getByTestId('card');
    card.getBoundingClientRect = () => ({ ...box, right: 300, bottom: 150, x: 100, y: 50, toJSON: () => ({}) });
    fireEvent.pointerMove(card, { clientX: 300, clientY: 150 });
    expect(card.style.getPropertyValue('--lean-x')).toBe('0.500');
    expect(card.style.getPropertyValue('--lean-y')).toBe('0.500');
    fireEvent.pointerLeave(card);
    expect(card.style.getPropertyValue('--lean-x')).toBe('0.000');
  });

  it('a card stays still when motion is reduced', () => {
    media(['(prefers-reduced-motion: reduce)']);
    render(<Card />);
    const card = screen.getByTestId('card');
    fireEvent.pointerMove(card, { clientX: 300, clientY: 150 });
    expect(card.style.getPropertyValue('--lean-x')).toBe('');
  });

  it('the page follows the pointer across the window, once a frame', () => {
    media([]);
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
      run(0);
      return 0;
    });
    vi.stubGlobal('innerWidth', 1000);
    vi.stubGlobal('innerHeight', 800);
    render(<Page />);
    fireEvent.pointerMove(window, { clientX: 1000, clientY: 0 });
    const page = screen.getByTestId('page');
    expect(page.style.getPropertyValue('--lean-x')).toBe('0.500');
    expect(page.style.getPropertyValue('--lean-y')).toBe('-0.500');
  });
});
