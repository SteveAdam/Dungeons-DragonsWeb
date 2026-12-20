// jsdom has no layout and no matchMedia. This answers the app's own queries (styles/breakpoints.ts) for a screen size;
// undo it with vi.unstubAllGlobals().
import { vi } from 'vitest';

const holds = (query: string, width: number, height: number) =>
  query.split(' and ').every(part => {
    const [, name, value] = /\(([\w-]+): ([\w-]+)\)/.exec(part) ?? [];
    if (name === 'max-width') return width <= parseInt(value, 10);
    if (name === 'min-width') return width >= parseInt(value, 10);
    if (name === 'orientation') return value === (width >= height ? 'landscape' : 'portrait');
    return false;
  });

export function setViewport(width: number, height: number) {
  const size = { width, height };
  const listeners = new Set<() => void>();
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    get matches() {
      return holds(media, size.width, size.height);
    },
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  }));
  return {
    resize(nextWidth: number, nextHeight: number) {
      Object.assign(size, { width: nextWidth, height: nextHeight });
      listeners.forEach(fn => fn());
    },
  };
}
