// P4-11: the app's breakpoints, in one place. CSS asks for them by name, `@media (--phone)`, and vite.config.ts writes
// in the real query; components ask with useMedia('phone'). `pnpm check:tokens` fails on a width typed into a CSS file.
//
// A CSS custom property (var(--x)) cannot be used inside @media, which is why these are not in tokens.css.

/** Where one layout ends and the next begins, in CSS pixels. */
export const BREAKPOINTS = {
  /** Phones are narrower than this: the player's bottom navigation, sheets instead of side panels. */
  phone: 600,
  /** From here there is room for side panels. */
  tablet: 768,
  /** From here the page grid has its 12 columns. */
  desk: 1100,
  /** From here the whole header fits on one row; below it, Campaigns, Display and the account fold into a menu. */
  wide: 1480,
} as const;

export const MEDIA = {
  phone: `(max-width: ${BREAKPOINTS.phone - 1}px)`,
  'below-tablet': `(max-width: ${BREAKPOINTS.tablet - 1}px)`,
  'below-desk': `(max-width: ${BREAKPOINTS.desk - 1}px)`,
  desk: `(min-width: ${BREAKPOINTS.desk}px)`,
  'below-wide': `(max-width: ${BREAKPOINTS.wide - 1}px)`,
  /** The DM's three columns: a tablet held sideways, or anything bigger that is wider than it is tall. */
  panes: `(min-width: ${BREAKPOINTS.tablet}px) and (orientation: landscape)`,
} as const;

export type MediaName = keyof typeof MEDIA;

/** "(--phone) and (hover)" becomes "(max-width: 599px) and (hover)". A name that is not in MEDIA is a mistake. */
export function resolveMedia(params: string): string {
  return params.replace(/\(--([\w-]+)\)/g, (_, name: string) => {
    if (!(name in MEDIA)) throw new Error(`Unknown breakpoint (--${name}): see src/styles/breakpoints.ts`);
    return MEDIA[name as MediaName];
  });
}
