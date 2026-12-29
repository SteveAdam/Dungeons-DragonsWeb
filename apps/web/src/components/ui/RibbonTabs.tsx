import { useRef, type HTMLAttributes, type KeyboardEvent } from 'react';
import { ICON_PROPS, iconClasses, type LucideIcon } from './icons';
import styles from './RibbonTabs.module.css';

type RibbonTabsProps = {
  /** A disabled tab shows but cannot be chosen (e.g. "coming soon"); its title says why. */
  tabs: { id: string; label: string; icon?: LucideIcon; disabled?: boolean; title?: string }[];
  value: string;
  onChange: (id: string) => void;
  /**
   * ribbon (the default): ribbons hanging from a rule. bookmark: cloth banners down the side of a journal, a swallowtail
   * at the free end and an icon in a ring; the chosen one sticks out furthest and glows.
   */
  variant?: 'ribbon' | 'bookmark';
  /** vertical: a column, moved through with the up and down arrows as well. */
  orientation?: 'horizontal' | 'vertical';
} & Omit<HTMLAttributes<HTMLDivElement>, 'onChange'>;

/**
 * Tabs drawn as bookmark ribbons hanging from a rule, each with an optional icon. The selected ribbon hangs
 * lower, so the state never depends on colour alone. Arrow keys, Home and End move between tabs.
 */
export function RibbonTabs({
  tabs,
  value,
  onChange,
  variant = 'ribbon',
  orientation = 'horizontal',
  className,
  ...rest
}: RibbonTabsProps) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = tabs.length - 1;
    const vertical = orientation === 'vertical';
    const forward = e.key === 'ArrowRight' || (vertical && e.key === 'ArrowDown');
    const back = e.key === 'ArrowLeft' || (vertical && e.key === 'ArrowUp');
    let next = forward
      ? index === last
        ? 0
        : index + 1
      : back
        ? index === 0
          ? last
          : index - 1
        : e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? last
            : -1;
    if (next < 0) return;
    e.preventDefault();
    // skip disabled tabs, in the direction of travel
    const step = back || e.key === 'End' ? -1 : 1;
    for (let n = 0; n < tabs.length && tabs[next].disabled; n++) next = (next + step + tabs.length) % tabs.length;
    if (tabs[next].disabled) return;
    refs.current[next]?.focus();
    onChange(tabs[next].id);
  }

  return (
    <div
      role="tablist"
      aria-orientation={orientation}
      className={[variant === 'bookmark' ? styles.marks : styles.tabs, className ?? ''].filter(Boolean).join(' ')}
      {...rest}
    >
      {tabs.map((tab, i) => {
        const selected = tab.id === value;
        return (
          <button
            key={tab.id}
            ref={el => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-disabled={tab.disabled || undefined}
            title={tab.title ?? (variant === 'bookmark' ? tab.label : undefined)}
            tabIndex={selected ? 0 : -1}
            className={[
              variant === 'bookmark' ? styles.mark : styles.tab,
              selected ? styles.selected : '',
              tab.disabled ? styles.disabled : '',
              tab.icon ? iconClasses.host : '',
            ]
              .filter(Boolean)
              .join(' ')}
            onClick={() => !tab.disabled && onChange(tab.id)}
            onKeyDown={e => onKeyDown(e, i)}
          >
            {tab.icon &&
              (variant === 'bookmark' ? (
                <span aria-hidden="true" className={styles.ring}>
                  <tab.icon {...ICON_PROPS} className={iconClasses.icon} />
                </span>
              ) : (
                <tab.icon {...ICON_PROPS} className={iconClasses.icon} />
              ))}
            {variant === 'bookmark' ? <span className={styles.label}>{tab.label}</span> : tab.label}
          </button>
        );
      })}
    </div>
  );
}
