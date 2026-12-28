import type { ElementType, HTMLAttributes, ReactNode, Ref } from 'react';
import styles from './Paper.module.css';

type PaperProps = {
  /** The element to render, for the right semantics (section, header, div…). */
  as?: ElementType;
  /** "torn" gives a deep ragged edge; "framed" adds an illuminated double-rule border with corner bosses. */
  variant?: 'flat' | 'torn' | 'framed';
  /**
   * "full" (default) is worn paper: noise, two stains and an inset shadow, for large surfaces.
   * "flat" is plain parchment for forms and dense panels, where legibility matters more.
   * "painted" is the parchment picture (assets/art/parchment.jpg) with a burnt edge, for the few surfaces that lead a page.
   */
  texture?: 'full' | 'flat' | 'painted';
  children?: ReactNode;
  ref?: Ref<HTMLElement>;
} & HTMLAttributes<HTMLElement>;

/** A parchment surface. "Reduce texture" flattens every Paper, whatever its texture. */
export function Paper({
  as: As = 'div',
  variant = 'flat',
  texture = 'full',
  className,
  children,
  ...rest
}: PaperProps) {
  const classes = [
    styles.paper,
    texture === 'flat' ? styles.plain : texture === 'painted' ? `${styles.worn} ${styles.painted}` : styles.worn,
    variant === 'torn' ? styles.torn : variant === 'framed' ? styles.framed : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <As className={classes} data-variant={variant} data-texture={texture} {...rest}>
      {children}
    </As>
  );
}
