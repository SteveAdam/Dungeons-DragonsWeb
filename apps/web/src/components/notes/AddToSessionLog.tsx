// P4-7 (NOT-5): "Add to session log" on a dialogue line or an XP ledger entry. It appends a quoted block to the
// newest session log (the highest session number), and says which one, so the DM knows where it went.
import { NotebookPen } from 'lucide-react';
import { useState } from 'react';
import { friendlyMessage } from '../../data/errors';
import { useAppendToSession, useSessionLogs } from '../../hooks/usePages';
import { Button, ICON_PROPS, iconClasses } from '../ui';
import styles from './AddToSessionLog.module.css';

interface Props {
  campaignId: string;
  /** What is added (plain text; each line becomes a quoted line). */
  text: string;
  /** For the button's accessible name: "Orsa’s line", "the 300 XP award". */
  what: string;
}

export function AddToSessionLog({ campaignId, text, what }: Props) {
  const logs = useSessionLogs(campaignId, true);
  const append = useAppendToSession(campaignId);
  const [added, setAdded] = useState<string | null>(null);
  const latest = logs.sessions[0];
  const name = latest ? (latest.sessionNo ? `Session ${latest.sessionNo}` : latest.title) : null;

  return (
    <span className={styles.add}>
      <Button
        variant="ghost"
        className={iconClasses.host}
        disabled={!latest || append.isPending}
        title={latest ? undefined : 'Start a session log in Notes first'}
        aria-label={name ? `Add ${what} to the ${name} log` : `Add ${what} to a session log (none yet)`}
        onClick={() =>
          latest && append.mutate({ pageId: latest.id, text }, { onSuccess: () => setAdded(`Added to ${name}.`) })
        }
      >
        <NotebookPen {...ICON_PROPS} />
        Add to session log
      </Button>
      <span role="status" className={styles.status}>
        {append.isError ? friendlyMessage(append.error) : (added ?? '')}
      </span>
    </span>
  );
}
