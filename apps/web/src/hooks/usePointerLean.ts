// Where the pointer is, as two CSS variables from -0.5 to 0.5 (--lean-x, --lean-y), for motion that follows it:
//   useLean()       on one element while the pointer is over it (a card tilts toward it), back to 0 when it leaves;
//   usePageLean(el) across the whole window (the backdrop drifts against it).
// Neither moves anything when the person asks for reduced motion, or on a touch screen, where there is no pointer to
// follow. The variables are written straight to the element's style, so following the pointer re-renders nothing.
import { useEffect, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';

const matches = (query: string) => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches;

/** Whether motion that follows the pointer is off here. */
export const leanIsOff = () => matches('(prefers-reduced-motion: reduce)') || matches('(pointer: coarse)');

/** The pointer's place inside a box, each axis from -0.5 (left, top) to 0.5 (right, bottom). */
export function leanOf(x: number, y: number, box: { left: number; top: number; width: number; height: number }) {
  const clamp = (v: number) => Math.max(-0.5, Math.min(0.5, v));
  return {
    x: box.width > 0 ? clamp((x - box.left) / box.width - 0.5) : 0,
    y: box.height > 0 ? clamp((y - box.top) / box.height - 0.5) : 0,
  };
}

export function setLean(el: HTMLElement, x: number, y: number) {
  el.style.setProperty('--lean-x', x.toFixed(3));
  el.style.setProperty('--lean-y', y.toFixed(3));
}

/** Handlers for one element: spread them on it. */
export function useLean() {
  return {
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
      if (e.pointerType === 'touch' || leanIsOff()) return;
      const lean = leanOf(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect());
      setLean(e.currentTarget, lean.x, lean.y);
    },
    onPointerLeave: (e: ReactPointerEvent<HTMLElement>) => setLean(e.currentTarget, 0, 0),
  };
}

/** Follows the pointer over the whole window, at most once a frame. */
export function usePageLean(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (leanIsOff()) return;
    let frame = 0;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const el = ref.current;
        if (!el) return;
        const lean = leanOf(e.clientX, e.clientY, { left: 0, top: 0, width: innerWidth, height: innerHeight });
        setLean(el, lean.x, lean.y);
      });
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      cancelAnimationFrame(frame);
    };
  }, [ref]);
}
