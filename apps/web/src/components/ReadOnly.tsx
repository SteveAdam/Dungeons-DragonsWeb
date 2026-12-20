import type { ReactNode } from 'react';

/**
 * P4-10: switches off every button and field inside when `when` is true, as the browser does for any disabled
 * fieldset, and leaves the layout alone. Text, links and folded details still work. This is for the person's sake:
 * what they may really do is decided by the database.
 */
export function ReadOnly({ when, children }: { when: boolean; children: ReactNode }) {
  if (!when) return <>{children}</>;
  return (
    <fieldset disabled style={{ display: 'contents' }}>
      {children}
    </fieldset>
  );
}
