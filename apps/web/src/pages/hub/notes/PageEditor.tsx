// P4-7: the right page, writing (DM only). A plain text area with a live preview; [[ opens the link picker. Changes
// save 1.5 seconds after the last keystroke. If the page was saved somewhere else meanwhile, saving stops and the DM
// chooses: load the other version, or keep this one over it.
import type { CalendarDefinition } from '@dnd-manager/rules-engine';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { GameDatePicker } from '../../../components/GameDatePicker';
import { LinkTextarea } from '../../../components/markup/LinkTextarea';
import { Markup } from '../../../components/markup/Markup';
import { Button, Input } from '../../../components/ui';
import type { CharacterSummary } from '../../../data/characters';
import {
  cleanTags,
  PAGE_KIND_LABELS,
  PAGE_KINDS,
  savePage,
  savePageSecret,
  type Page,
  type PageFields,
  type PageFolder,
  type PageKind,
} from '../../../data/pages';
import { AUTOSAVE_WORDS, useAutosave } from '../../../hooks/useAutosave';
import { invalidateNotes, pageKeys, usePageSecret } from '../../../hooks/usePages';
import type { LinkTarget } from '../../../lib/wikiLinks';
import styles from './notes.module.css';

interface Props {
  campaignId: string;
  page: Page;
  calendar: CalendarDefinition | null;
  folders: readonly PageFolder[];
  characters: readonly CharacterSummary[];
  targets: readonly LinkTarget[];
  targetIndex: ReadonlyMap<string, LinkTarget>;
  onDone: () => void;
  /** After a conflict: reload this page from the server and start again. */
  onReload: () => void;
}

interface Draft {
  title: string;
  kind: PageKind;
  tagText: string;
  folderId: string | null;
  sessionNo: string;
  realDate: string;
  ingameDay: number | null;
  attendees: string[];
  body: string;
}

const draftOf = (p: Page): Draft => ({
  title: p.title,
  kind: p.kind,
  tagText: p.tags.join(', '),
  folderId: p.folderId,
  sessionNo: p.sessionNo ? String(p.sessionNo) : '',
  realDate: p.realDate ?? '',
  ingameDay: p.ingameDay,
  attendees: p.attendees,
  body: p.body,
});

function fieldsOf(d: Draft): Partial<PageFields> {
  const n = Number(d.sessionNo);
  return {
    title: d.title,
    kind: d.kind,
    tags: cleanTags(d.tagText.split(',')),
    folderId: d.folderId,
    sessionNo: d.kind === 'session' && Number.isInteger(n) && n > 0 ? n : null,
    realDate: d.kind === 'session' && d.realDate ? d.realDate : null,
    ingameDay: d.ingameDay,
    attendees: d.kind === 'session' ? d.attendees : [],
    body: d.body,
  };
}

const sameDraft = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b);

function DmBoxEditor({ pageId }: { pageId: string }) {
  const id = useId();
  const secret = usePageSecret(pageId, true);
  if (secret.isPending) return <p role="status">Opening the DM box…</p>;
  return <DmBoxField key={pageId} id={id} pageId={pageId} initial={secret.data ?? ''} />;
}

function DmBoxField({ id, pageId, initial }: { id: string; pageId: string; initial: string }) {
  const client = useQueryClient();
  const [text, setText] = useState(initial);
  const autosave = useAutosave(text, async v => {
    await savePageSecret(pageId, v);
    client.setQueryData(pageKeys.secret(pageId), v);
  });
  return (
    <div className={styles.dmBox}>
      <span className={styles.dmBadge} aria-hidden="true">
        DM only
      </span>
      <div className={styles.field}>
        <label htmlFor={`${id}-dm`}>DM-only box (never shown to players)</label>
        <textarea
          id={`${id}-dm`}
          className={styles.select}
          rows={3}
          maxLength={20000}
          value={text}
          onChange={e => setText(e.target.value)}
        />
      </div>
      <p className={styles.status} aria-live="polite">
        {autosave.status === 'error' ? `Not saved: ${autosave.error}` : AUTOSAVE_WORDS[autosave.status]}
      </p>
    </div>
  );
}

export function PageEditor({
  campaignId,
  page,
  calendar,
  folders,
  characters,
  targets,
  targetIndex,
  onDone,
  onReload,
}: Props) {
  const id = useId();
  const client = useQueryClient();
  const [draft, setDraft] = useState<Draft>(() => draftOf(page));
  const version = useRef(page.updatedAt);
  const set = (patch: Partial<Draft>) => setDraft(d => ({ ...d, ...patch }));

  const autosave = useAutosave(
    draft,
    async d => {
      const saved = await savePage(page.id, fieldsOf(d), version.current);
      version.current = saved.updatedAt;
      invalidateNotes(client, campaignId);
    },
    { equal: sameDraft },
  );

  const statusText = autosave.status === 'error' ? `Not saved: ${autosave.error}` : AUTOSAVE_WORDS[autosave.status];

  return (
    <section aria-labelledby={`${id}-heading`} className={styles.right}>
      <div className={styles.readerHead}>
        <h3 id={`${id}-heading`} className={styles.pageTitle}>
          {`Editing ${page.title}`}
        </h3>
        <p className={styles.status} role="status" aria-live="polite">
          {statusText}
        </p>
      </div>

      {autosave.status === 'conflict' && autosave.conflict && (
        <div role="alert" className={styles.conflict}>
          <p className={styles.hint}>
            This page was saved somewhere else since you opened it (another tab, or a line added to the session log).
            Your changes here are not saved yet.
          </p>
          <div className={styles.actions}>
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

      <div className={styles.editor}>
        <div className={styles.row}>
          <div className={`${styles.field} ${styles.grow}`}>
            <label htmlFor={`${id}-title`}>Title</label>
            <Input
              id={`${id}-title`}
              maxLength={200}
              value={draft.title}
              onChange={e => set({ title: e.target.value })}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor={`${id}-kind`}>Kind</label>
            <select
              id={`${id}-kind`}
              className={styles.select}
              value={draft.kind}
              onChange={e => set({ kind: e.target.value as PageKind })}
            >
              {PAGE_KINDS.map(k => (
                <option key={k} value={k}>
                  {PAGE_KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
          {folders.length > 0 && (
            <div className={styles.field}>
              <label htmlFor={`${id}-folder`}>Folder</label>
              <select
                id={`${id}-folder`}
                className={styles.select}
                value={draft.folderId ?? ''}
                onChange={e => set({ folderId: e.target.value || null })}
              >
                <option value="">Not in a folder</option>
                {folders.map(f => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        <div className={styles.field}>
          <label htmlFor={`${id}-tags`}>Tags (separated by commas)</label>
          <Input id={`${id}-tags`} value={draft.tagText} onChange={e => set({ tagText: e.target.value })} />
        </div>

        {draft.kind === 'session' && (
          <>
            <div className={styles.row}>
              <div className={styles.field}>
                <label htmlFor={`${id}-number`}>Session number</label>
                <Input
                  id={`${id}-number`}
                  type="number"
                  min={1}
                  value={draft.sessionNo}
                  onChange={e => set({ sessionNo: e.target.value })}
                />
              </div>
              <div className={styles.field}>
                <label htmlFor={`${id}-played`}>Played on</label>
                <Input
                  id={`${id}-played`}
                  type="date"
                  value={draft.realDate}
                  onChange={e => set({ realDate: e.target.value })}
                />
              </div>
            </div>
            {characters.length > 0 && (
              <fieldset className={styles.attendees}>
                <legend>Present</legend>
                {characters.map(c => (
                  <label key={c.id}>
                    <input
                      type="checkbox"
                      checked={draft.attendees.includes(c.id)}
                      onChange={e =>
                        set({
                          attendees: e.target.checked
                            ? [...draft.attendees, c.id]
                            : draft.attendees.filter(a => a !== c.id),
                        })
                      }
                    />{' '}
                    {c.name}
                  </label>
                ))}
              </fieldset>
            )}
          </>
        )}
        <GameDatePicker
          legend="In-game date"
          calendar={calendar}
          value={draft.ingameDay}
          onChange={day => set({ ingameDay: day })}
        />
        {page.legacyDate && draft.ingameDay === null && (
          <p className={styles.hint}>{`Old date text: ${page.legacyDate}. Pick the day above to convert it.`}</p>
        )}

        <div className={styles.writeAndPreview}>
          <div>
            <LinkTextarea
              label="Text"
              value={draft.body}
              onChange={body => set({ body })}
              targets={targets}
              rows={16}
              maxLength={100000}
              describedBy={`${id}-help`}
            />
            <p id={`${id}-help`} className={styles.hint}>
              # heading, **bold**, *italic*, - list, &gt; quote, --- rule. Type [[ to link a page, entity or pin.
            </p>
          </div>
          <section aria-label="Preview" className={styles.preview}>
            <Markup text={draft.body} campaignId={campaignId} targets={targetIndex} showBroken />
          </section>
        </div>

        <DmBoxEditor pageId={page.id} />

        <div className={styles.actions}>
          <Button
            onClick={async () => {
              if (await autosave.flush()) onDone();
            }}
            disabled={autosave.status === 'conflict'}
          >
            Done
          </Button>
        </div>
      </div>
    </section>
  );
}
