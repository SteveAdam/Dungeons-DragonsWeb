// P4-11: what an action of the bottom bar opens: a card above the bar (a sheet across the bottom on phones). Focus goes
// in when it opens and back to the button when it closes; Escape closes it. The table behind it stays usable, so the
// DM can still move a token while the card is open.
import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { Button, ICON_PROPS, Paper } from '../../../components/ui';
import styles from './live.module.css';

export function ActionSheet({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const sheet = useRef<HTMLElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    sheet.current?.focus();
    return () => before?.focus?.();
  }, []);
  // on the document, not the card: a switch that is disabled while it saves drops the focus out of the card
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) close.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  return (
    <Paper
      as="section"
      ref={sheet}
      texture="flat"
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      className={styles.sheet}
    >
      <div className={styles.sheetClose}>
        <Button variant="ghost" aria-label={`Close ${label}`} onClick={onClose}>
          <X {...ICON_PROPS} />
        </Button>
      </div>
      {children}
    </Paper>
  );
}
