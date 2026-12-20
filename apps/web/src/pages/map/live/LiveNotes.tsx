// P4-11: notes at the live table. A line goes to the end of the newest session log, and any page can be read without
// leaving the map. Writing pages properly stays in the Notes tab.
import { useId, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../../components/ui';
import { friendlyMessage } from '../../../data/errors';
import { useAppendToSession, useCreatePage, useSessionLogs } from '../../../hooks/usePages';
import styles from './live.module.css';

const NOTE_MAX = 4000;

export function LiveNotes({ campaignId }: { campaignId: string }) {
  const id = useId();
  const logs = useSessionLogs(campaignId, true);
  const append = useAppendToSession(campaignId);
  const create = useCreatePage(campaignId);
  const [text, setText] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const latest = logs.sessions[0];
  const pages = logs.data ?? [];
  const reading = pages.find(p => p.id === chosen) ?? latest ?? null;
  const error = logs.error ?? append.error ?? create.error;

  if (logs.isPending) return <p role="status">Turning the pages…</p>;

  const add = (e: FormEvent) => {
    e.preventDefault();
    if (latest && text.trim()) append.mutate({ pageId: latest.id, text }, { onSuccess: () => setText('') });
  };

  return (
    <div className={styles.form}>
      {error && (
        <p role="alert" className={styles.alert}>
          {friendlyMessage(error)}
        </p>
      )}
      {latest ? (
        <form className={styles.form} onSubmit={add} aria-label="Quick note">
          <label htmlFor={`${id}-note`} className={styles.field}>
            {`Add to ${latest.sessionNo ? `the session ${latest.sessionNo} log` : latest.title}`}
          </label>
          <textarea
            id={`${id}-note`}
            className={styles.textarea}
            maxLength={NOTE_MAX}
            value={text}
            placeholder="What just happened?"
            onChange={e => setText(e.target.value)}
          />
          <Button type="submit" disabled={!text.trim() || append.isPending}>
            {append.isPending ? 'Writing…' : 'Add note'}
          </Button>
        </form>
      ) : (
        <>
          <p className={styles.muted}>There is no session log yet. Start one to keep notes as you play.</p>
          <Button
            disabled={create.isPending}
            onClick={() =>
              create.mutate({ title: 'Session 1', kind: 'session', sessionNo: 1, visibleToPlayers: false })
            }
          >
            Start the session 1 log
          </Button>
        </>
      )}
      {pages.length > 0 && reading && (
        <>
          <label className={styles.field}>
            Read a page
            <select className={styles.select} value={reading.id} onChange={e => setChosen(e.target.value)}>
              {pages.map(p => (
                <option key={p.id} value={p.id}>
                  {p.kind === 'session' && p.sessionNo ? `Session ${p.sessionNo}: ${p.title}` : p.title}
                </option>
              ))}
            </select>
          </label>
          <article aria-label={reading.title} className={styles.reading}>
            {reading.body.trim() || <span className={styles.muted}>This page is empty.</span>}
          </article>
        </>
      )}
      <p className={styles.muted}>
        <Link to={`/campaigns/${campaignId}/notes`}>Open the notes book</Link>
      </p>
    </div>
  );
}
