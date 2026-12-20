// P4-11: a bar fixed to the bottom of the screen says so on <html>, and tokens.css sets --bottom-bar to its height.
// Everything else that sits at the bottom (sheets, toasts, the mini player, the page's own end) keeps clear of it.
import { useLayoutEffect } from 'react';

export function useBottomBar(bar: 'nav' | 'actions', shown = true) {
  useLayoutEffect(() => {
    if (!shown) return;
    const root = document.documentElement;
    root.dataset.bottomBar = bar;
    return () => {
      if (root.dataset.bottomBar === bar) delete root.dataset.bottomBar;
    };
  }, [bar, shown]);
}
