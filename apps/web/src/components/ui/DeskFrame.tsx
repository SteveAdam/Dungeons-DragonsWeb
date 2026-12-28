import { useRef, type CSSProperties, type ReactNode } from 'react';
import { usePageLean } from '../../hooks/usePointerLean';
import styles from './DeskFrame.module.css';

interface DeskFrameProps {
  /** Left side of the iron header bar (usually the app name). */
  brand: ReactNode;
  /** Right side of the bar (navigation, settings, sign out). */
  actions?: ReactNode;
  /** Under every page (the SRD attribution). */
  footer?: ReactNode;
  children: ReactNode;
}

// where each ember rises from, how long it takes and how far into its rise it starts, so they never move together
const EMBERS: { x: string; t: string; d: string }[] = [
  { x: '8%', t: '9s', d: '-1s' },
  { x: '17%', t: '11s', d: '-6s' },
  { x: '29%', t: '8s', d: '-3s' },
  { x: '46%', t: '12s', d: '-8s' },
  { x: '63%', t: '10s', d: '-2s' },
  { x: '78%', t: '9.5s', d: '-5s' },
  { x: '91%', t: '13s', d: '-9s' },
];

/**
 * The world the parchment sits in: a painted landscape behind every page (it drifts a little against the pointer, with
 * mist and embers moving over it), an iron header bar with a gold double rule, then the page.
 */
export function DeskFrame({ brand, actions, footer, children }: DeskFrameProps) {
  const backdrop = useRef<HTMLDivElement>(null);
  usePageLean(backdrop);
  return (
    <div className={styles.desk}>
      {/* decoration only, behind the page; "Reduce texture" leaves the plain desk colour */}
      <div ref={backdrop} className={styles.backdrop} aria-hidden="true">
        <div className={styles.landscape} />
        <span className={`${styles.mist} ${styles.mistHigh}`} />
        <span className={`${styles.mist} ${styles.mistLow}`} />
        {EMBERS.map(e => (
          <span key={e.x} className={styles.ember} style={{ '--x': e.x, '--t': e.t, '--d': e.d } as CSSProperties} />
        ))}
      </div>
      <header className={styles.bar}>
        <div className={styles.brand}>{brand}</div>
        {actions && <div className={styles.actions}>{actions}</div>}
      </header>
      <div className={styles.content}>{children}</div>
      {footer && <footer className={styles.footer}>{footer}</footer>}
    </div>
  );
}
