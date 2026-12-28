import { useEffect } from 'react';

/** The fold-out menus that close themselves: a `<details data-menu>` anywhere on the page. */
const MENUS = 'details[data-menu][open]';

/**
 * Closes the open fold-out menus when you press or tap outside them, and the innermost one on Escape (focus goes back to
 * its button). A plain `<details>` without `data-menu` (a disclosure in the page, such as the hub's hazards) is left
 * alone. Mounted once, by the app shell.
 */
export function useMenuDismiss() {
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const target = e.target instanceof Node ? e.target : null;
      for (const menu of document.querySelectorAll<HTMLDetailsElement>(MENUS))
        if (!target || !menu.contains(target)) menu.open = false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const open = [...document.querySelectorAll<HTMLDetailsElement>(MENUS)];
      const inner = open.find(menu => !open.some(other => other !== menu && menu.contains(other)));
      if (!inner) return;
      inner.open = false;
      inner.querySelector('summary')?.focus();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);
}
