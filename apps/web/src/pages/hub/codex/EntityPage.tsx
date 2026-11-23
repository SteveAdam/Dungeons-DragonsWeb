// P4-7 (ENT-6): an entity's own page in the codex: its description, with [[links]], the DM's box underneath, and
// what links to it. Players read the description of a visible entity and the backlinks whose sources they can read;
// the DM box lives in its own table and never reaches them.
import { useQueryClient } from '@tanstack/react-query';
import { Pencil } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { LinkTextarea } from '../../../components/markup/LinkTextarea';
import { Markup } from '../../../components/markup/Markup';
import { Button, ICON_PROPS, iconClasses } from '../../../components/ui';
import type { Entity } from '../../../data/entities';
import { saveEntityPage, saveEntityPageSecret } from '../../../data/pages';
import { AUTOSAVE_WORDS, useAutosave } from '../../../hooks/useAutosave';
import {
  invalidateNotes,
  pageKeys,
  useBacklinks,
  useEntityPage,
  useEntityPageSecret,
  useLinkTargets,
} from '../../../hooks/usePages';
import { targetPath, type LinkTarget } from '../../../lib/wikiLinks';
import notes from '../notes/notes.module.css';
import styles from './codex.module.css';

function SecretEditor({ entityId, initial }: { entityId: string; initial: string }) {
  const id = useId();
  const client = useQueryClient();
  const [text, setText] = useState(initial);
  const autosave = useAutosave(text, async v => {
    await saveEntityPageSecret(entityId, v);
    client.setQueryData(pageKeys.entitySecret(entityId), v);
  });
  return (
    <div className={notes.dmBox}>
      <span className={notes.dmBadge} aria-hidden="true">
        DM only
      </span>
      <div className={notes.field}>
        <label htmlFor={`${id}-dm`}>DM-only box (never shown to players)</label>
        <textarea
          id={`${id}-dm`}
          className={notes.select}
          rows={3}
          maxLength={20000}
          value={text}
          onChange={e => setText(e.target.value)}
        />
      </div>
      <p className={notes.status} aria-live="polite">
        {autosave.status === 'error' ? `Not saved: ${autosave.error}` : AUTOSAVE_WORDS[autosave.status]}
      </p>
    </div>
  );
}

function Editor({
  campaignId,
  entity,
  body,
  updatedAt,
  secret,
  targets,
  targetIndex,
  onDone,
  onReload,
}: {
  campaignId: string;
  entity: Entity;
  body: string;
  updatedAt: string | null;
  secret: string;
  targets: readonly LinkTarget[];
  targetIndex: ReadonlyMap<string, LinkTarget>;
  onDone: () => void;
  onReload: () => void;
}) {
  const id = useId();
  const client = useQueryClient();
  const [text, setText] = useState(body);
  const version = useRef(updatedAt);
  const autosave = useAutosave(text, async v => {
    const saved = await saveEntityPage(entity.id, campaignId, v, version.current);
    version.current = saved.updatedAt;
    client.setQueryData(pageKeys.entityPage(entity.id), saved);
    invalidateNotes(client, campaignId);
  });
  return (
    <div className={notes.editor}>
      <p className={notes.status} role="status" aria-live="polite">
        {autosave.status === 'error' ? `Not saved: ${autosave.error}` : AUTOSAVE_WORDS[autosave.status]}
      </p>
      {autosave.status === 'conflict' && autosave.conflict && (
        <div role="alert" className={notes.conflict}>
          <p className={notes.hint}>
            {`${entity.name}’s page was saved somewhere else since you opened it. Your changes here are not saved yet.`}
          </p>
          <div className={notes.actions}>
            <Button variant="ghost" onClick={onReload}>
              Load their version
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                version.current = autosave.conflict!.updatedAt;
                autosave.resolve('overwrite');
              }}
            >
              Keep mine over it
            </Button>
          </div>
        </div>
      )}
      <div className={notes.writeAndPreview}>
        <div>
          <LinkTextarea
            label={`About ${entity.name}`}
            value={text}
            onChange={setText}
            targets={targets}
            rows={10}
            maxLength={100000}
            describedBy={`${id}-help`}
          />
          <p id={`${id}-help`} className={notes.hint}>
            Type [[ to link a page, entity or pin.
          </p>
        </div>
        <section aria-label="Preview" className={notes.preview}>
          <Markup text={text} campaignId={campaignId} targets={targetIndex} showBroken />
        </section>
      </div>
      <SecretEditor entityId={entity.id} initial={secret} />
      <div className={notes.actions}>
        <Button
          disabled={autosave.status === 'conflict'}
          onClick={async () => {
            if (await autosave.flush()) onDone();
          }}
        >
          Done
        </Button>
      </div>
    </div>
  );
}

export function EntityPage({ campaignId, entity, canEdit }: { campaignId: string; entity: Entity; canEdit: boolean }) {
  const id = useId();
  const page = useEntityPage(entity.id);
  const secret = useEntityPageSecret(entity.id, canEdit);
  const targets = useLinkTargets(campaignId);
  const backlinks = useBacklinks(entity.id);
  const [editing, setEditing] = useState(false);
  const [reloads, setReloads] = useState(0);

  if (page.isPending || (canEdit && secret.isPending)) return <p role="status">Reading the page…</p>;
  const byId = new Map((targets.data ?? []).map(t => [t.id, t]));
  const from = [...new Set((backlinks.data ?? []).map(l => byId.get(l.sourceId)).filter((t): t is LinkTarget => !!t))];
  const body = page.data?.body ?? '';

  return (
    <section aria-labelledby={`${id}-about`} className={styles.relationships}>
      <h4 id={`${id}-about`} className={styles.subTitle}>
        {`About ${entity.name}`}
      </h4>
      {canEdit && editing ? (
        <Editor
          key={reloads}
          campaignId={campaignId}
          entity={entity}
          body={body}
          updatedAt={page.data?.updatedAt ?? null}
          secret={secret.data ?? ''}
          targets={targets.data ?? []}
          targetIndex={targets.index}
          onDone={() => setEditing(false)}
          onReload={async () => {
            await Promise.all([page.refetch(), secret.refetch()]);
            setReloads(n => n + 1);
          }}
        />
      ) : (
        <>
          {body.trim() ? (
            <Markup text={body} campaignId={campaignId} targets={targets.index} showBroken={canEdit} />
          ) : (
            <p className={styles.muted}>{canEdit ? 'No description yet.' : 'Nothing more is known.'}</p>
          )}
          {canEdit && secret.data && (
            <aside className={notes.dmBox} aria-label="DM only">
              <span className={notes.dmBadge} aria-hidden="true">
                DM only
              </span>
              <p className={notes.dmText}>{secret.data}</p>
            </aside>
          )}
          {canEdit && (
            <div className={styles.tools}>
              <Button variant="ghost" className={iconClasses.host} onClick={() => setEditing(true)}>
                <Pencil {...ICON_PROPS} />
                {`Write about ${entity.name}`}
              </Button>
            </div>
          )}
        </>
      )}
      {from.length > 0 && (
        <div>
          <h5 id={`${id}-from`} className={notes.subTitle}>
            Linked from
          </h5>
          <ul className={notes.inline} aria-labelledby={`${id}-from`}>
            {from.map(t => (
              <li key={t.id}>
                <Link to={targetPath(campaignId, t)}>{t.name}</Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
