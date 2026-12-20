// P4-10: a section whose feature arrives in Phase 7, saying what it will do.
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { ICON_PROPS, Paper, Tag } from '../../components/ui';
import styles from './settings.module.css';

export function ComingSoon({
  id,
  title,
  icon: Icon,
  children,
}: {
  id: string;
  title: string;
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <Paper as="section" texture="full" id={id} aria-labelledby={`${id}-title`} className={styles.card}>
      <div className={styles.cardHead}>
        <h2 id={`${id}-title`} className={styles.title}>
          <Icon {...ICON_PROPS} /> {title}
        </h2>
        <Tag>Coming soon</Tag>
      </div>
      <p className={styles.hint}>{children}</p>
    </Paper>
  );
}
