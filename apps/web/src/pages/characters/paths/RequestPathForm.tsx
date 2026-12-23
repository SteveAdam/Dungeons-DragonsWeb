// P6-6: a player asks the DM for a path: a goal (a spell from the library, shown with its tier, or anything in their
// own words) and a reason. Below, their requests and what the DM said.
import { spellTier, type PathGoal } from '@dnd-manager/rules-engine';
import { useId, useState, type FormEvent } from 'react';
import { Button, Input } from '../../../components/ui';
import { friendlyMessage } from '../../../data/errors';
import type { PathRequest } from '../../../data/paths';
import { useSrdClasses, useSrdSpells } from '../../../hooks/useLibrary';
import { usePathAction } from '../../../hooks/usePaths';
import { goalText, GOAL_KIND_NAMES, REQUEST_STATUS_NAMES } from './pathText';
import restStyles from '../rest/rest.module.css';
import styles from './paths.module.css';

const MOST_MATCHES = 8;

export function RequestPathForm({
  campaignId,
  characterId,
  requests,
}: {
  campaignId: string;
  characterId: string;
  requests: readonly PathRequest[];
}) {
  const id = useId();
  const [kind, setKind] = useState<PathGoal['kind']>('spell');
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [reason, setReason] = useState('');
  const [sent, setSent] = useState(false);
  const action = usePathAction(campaignId);
  const spells = useSrdSpells(kind === 'spell');
  const classes = useSrdClasses(kind === 'spell');

  const query = search.trim().toLowerCase();
  const matches =
    kind === 'spell' && query.length >= 2 && spells.data
      ? spells.data.filter(s => s.name.toLowerCase().includes(query)).slice(0, MOST_MATCHES)
      : [];
  const goal: PathGoal | null =
    kind === 'spell'
      ? picked
        ? { kind, ref: picked }
        : search.trim()
          ? { kind, text: search.trim() }
          : null
      : text.trim()
        ? { kind, text: text.trim() }
        : null;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!goal) return;
    setSent(false);
    action.mutate(
      { action: 'request', characterId, goal, reason: reason.trim() },
      {
        onSuccess: () => {
          setSent(true);
          setSearch('');
          setPicked(null);
          setText('');
          setReason('');
        },
      },
    );
  }

  const mine = requests.filter(r => r.characterId === characterId);
  return (
    <section className={restStyles.box} aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className={restStyles.label}>
        Ask for a path
      </h3>
      <form className={styles.detail} onSubmit={submit} aria-labelledby={`${id}-title`}>
        <div className={restStyles.field}>
          <label htmlFor={`${id}-kind`}>What it is for</label>
          <select
            id={`${id}-kind`}
            className={styles.select}
            value={kind}
            onChange={e => {
              setKind(e.target.value as PathGoal['kind']);
              setPicked(null);
            }}
          >
            {(Object.keys(GOAL_KIND_NAMES) as PathGoal['kind'][]).map(k => (
              <option key={k} value={k}>
                {GOAL_KIND_NAMES[k]}
              </option>
            ))}
          </select>
        </div>
        {kind === 'spell' ? (
          <div className={restStyles.field}>
            <label htmlFor={`${id}-search`}>Spell (search the library, or write your own)</label>
            <Input
              id={`${id}-search`}
              value={picked ?? search}
              maxLength={200}
              onChange={e => {
                setPicked(null);
                setSearch(e.target.value);
              }}
            />
            {matches.length > 0 && !picked && (
              <ul className={styles.lines} aria-label="Matching spells">
                {matches.map(s => {
                  const tier = classes.data ? spellTier(s, classes.data) : 'unknown';
                  return (
                    <li key={s.id}>
                      <button type="button" className={styles.smallButton} onClick={() => setPicked(s.name)}>
                        {s.name} ({s.level === 0 ? 'cantrip' : `level ${s.level}`}
                        {tier !== 'unknown' ? `, tier ${tier}` : ''})
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : (
          <div className={restStyles.field}>
            <label htmlFor={`${id}-text`}>The goal, in your words</label>
            <Input id={`${id}-text`} value={text} maxLength={200} onChange={e => setText(e.target.value)} />
          </div>
        )}
        <div className={restStyles.field}>
          <label htmlFor={`${id}-reason`}>Why your character wants it (optional)</label>
          <textarea
            id={`${id}-reason`}
            className={styles.textarea}
            value={reason}
            maxLength={1000}
            onChange={e => setReason(e.target.value)}
          />
        </div>
        <div className={restStyles.actions}>
          <Button type="submit" disabled={!goal || action.isPending}>
            Send the request
          </Button>
          {sent && <span role="status">Sent to the DM.</span>}
        </div>
        {action.isError && (
          <p role="alert" className={restStyles.error}>
            {friendlyMessage(action.error)}
          </p>
        )}
      </form>
      {mine.length > 0 && (
        <>
          <h4 className={restStyles.subLabel}>Your requests</h4>
          <ul className={styles.lines} aria-label="Your requests">
            {mine.map(r => (
              <li key={r.id} className={styles.line}>
                <span className={styles.lineMain}>
                  <span className={styles.lineTitle}>{goalText(r.goal)}</span>
                  {r.decisionNote && <span className={styles.lineState}>The DM: {r.decisionNote}</span>}
                </span>
                <span className={styles.lineState}>{REQUEST_STATUS_NAMES[r.status]}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
