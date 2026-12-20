// P4-12: development builds only (AppShell drops it from a production build): the live connection as it is now.
import { useEffect, useState } from 'react';
import { useRealtime } from '../hooks/useRealtime';
import type { Diagnostics as Reading } from '../lib/realtime';
import styles from './LiveHeader.module.css';

const READ_EVERY_MS = 1000;

export default function Diagnostics() {
  const realtime = useRealtime();
  const [open, setOpen] = useState(false);
  const [reading, setReading] = useState<Reading | null>(null);
  useEffect(() => {
    if (!open || !realtime) return;
    const read = () => setReading(realtime.diagnostics());
    const first = setTimeout(read, 0);
    const timer = setInterval(read, READ_EVERY_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [open, realtime]);

  return (
    <details className={styles.diagnostics} onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>Diagnostics</summary>
      {!realtime ? (
        <p>No campaign is live.</p>
      ) : (
        reading && (
          <>
            <dl>
              <dt>Connection</dt>
              <dd>{reading.connection}</dd>
              <dt>Sent</dt>
              <dd>{`${reading.sentPerSecond.toFixed(1)} a second, ${reading.sentTotal} in all`}</dd>
              <dt>Received</dt>
              <dd>{`${reading.receivedPerSecond.toFixed(1)} a second, ${reading.receivedTotal} in all`}</dd>
            </dl>
            <ul aria-label="Channels">
              {reading.channels.map(c => (
                <li key={c.topic}>
                  <code>{c.topic}</code> {c.status}
                </li>
              ))}
            </ul>
          </>
        )
      )}
    </details>
  );
}
