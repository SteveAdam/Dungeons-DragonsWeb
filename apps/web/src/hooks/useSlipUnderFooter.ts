import { useEffect } from 'react';

/** How much of a box, from its bottom, lies over the footer's top edge: that part is cut off, as if behind it. */
export function hiddenByFooter(box: { bottom: number }, footerTop: number) {
  return Math.max(0, Math.ceil(box.bottom - footerTop));
}

/**
 * While `active`, the element `selector` names slips behind the page's footer as the page scrolls down to it: the part
 * below the footer's top edge is clipped away (and so cannot be pressed). It stays above the page, so the footer
 * needs no layer of its own over what pages fix to the bottom of the screen.
 */
export function useSlipUnderFooter(selector: string, active: boolean) {
  useEffect(() => {
    const element = document.querySelector<HTMLElement>(selector);
    if (!element) return;
    if (!active) {
      element.style.clipPath = '';
      return;
    }
    // measured straight away, not on an animation frame: two boxes are cheap, and asking for frames would wake the
    // page's frame loop (the 3D dice decide what a device can do by timing frames)
    const update = () => {
      const footer = document.querySelector('footer');
      const hidden = footer ? hiddenByFooter(element.getBoundingClientRect(), footer.getBoundingClientRect().top) : 0;
      element.style.clipPath = hidden > 0 ? `inset(0 0 ${hidden}px 0)` : '';
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    // the footer also moves when the page grows or shrinks under it (a page that finishes loading, say)
    const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    resized?.observe(document.body);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      resized?.disconnect();
      element.style.clipPath = '';
    };
  }, [selector, active]);
}
