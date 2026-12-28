import type { ReactNode } from 'react';
import { ICON_PROPS, iconClasses, type LucideIcon } from '../../components/ui';
import styles from './RailTool.module.css';

interface RailToolProps {
  icon: LucideIcon;
  /** The short word under the icon. */
  label: string;
  /** The full name, for screen readers and the tooltip, when it says more than the label. It contains the label. */
  name?: string;
  /** A tool that stays on: lit wax red while it is. Leave it out for a button that only does something once. */
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
  /** A count on the tile's corner, such as traps waiting. */
  badge?: ReactNode;
}

/** One tile on the DM's candlelit prep rail: an icon over a short word. A tool that is on is lit, and says so. */
export function RailTool({ icon: Icon, label, name, pressed, disabled, onClick, badge }: RailToolProps) {
  return (
    <button
      type="button"
      className={`${styles.tool} ${iconClasses.host}`}
      aria-pressed={pressed}
      aria-label={name && name !== label ? name : undefined}
      title={name ?? label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon {...ICON_PROPS} className={iconClasses.icon} />
      <span>{label}</span>
      {badge !== undefined && badge !== null && <span className={styles.badge}>{badge}</span>}
    </button>
  );
}

/** A group heading on the rail (PLACE, DRAW, MEASURE). */
export function RailGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={title} className={styles.group}>
      <span aria-hidden="true" className={styles.groupTitle}>
        {title}
      </span>
      <div className={styles.tiles}>{children}</div>
    </div>
  );
}
