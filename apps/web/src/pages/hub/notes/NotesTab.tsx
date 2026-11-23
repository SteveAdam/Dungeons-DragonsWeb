// P4-7: the notes spread (NOT-1 to NOT-5). An open book with three ribbons: Pages (notes, quests, handouts), Sessions
// (the session logs) and Timeline (world events and sessions by in-game day; only with a calendar). The open page and
// view are in the address (?view=sessions&page=…), so [[links]] and backlinks land on the right page.
import { BookOpen, CalendarRange, Feather } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { EmptyState } from '../../../components/EmptyState';
import { ErrorNotice } from '../../../components/ErrorNotice';
import { Button, Input, RibbonTabs } from '../../../components/ui';
import { friendlyMessage } from '../../../data/errors';
import { savePage, type Page } from '../../../data/pages';
import { useCalendar, useWorldEvents } from '../../../hooks/useCalendar';
import { useCharacters } from '../../../hooks/useCharacters';
import {
  invalidateNotes,
  useCreatePage,
  useDeletePage,
  useLinkTargets,
  usePageFolders,
  usePages,
} from '../../../hooks/usePages';
import { useQueryClient } from '@tanstack/react-query';
import { PrivateNotes } from '../calendar/PrivateNotes';
import { PageEditor } from './PageEditor';
import { PageList } from './PageList';
import { PageReader } from './PageReader';
import { Timeline } from './Timeline';
import styles from './notes.module.css';

type View = 'pages' | 'sessions' | 'timeline';

const inView = (p: Page, view: View) => (view === 'sessions' ? p.kind === 'session' : p.kind !== 'session');

/** Sessions newest first by number; other pages most recently changed first (as listed). */
function ordered(pages: readonly Page[], view: View): Page[] {
  const mine = pages.filter(p => inView(p, view));
  return view === 'sessions' ? [...mine].sort((a, b) => (b.sessionNo ?? 0) - (a.sessionNo ?? 0)) : mine;
}

function NewPage({
  campaignId,
  view,
  nextSession,
  onCreated,
  onCancel,
}: {
  campaignId: string;
  view: View;
  nextSession: number;
  onCreated: (page: Page) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const create = useCreatePage(campaignId);
  const [title, setTitle] = useState('');
  function submit(e: FormEvent) {
    e.preventDefault();
    create.mutate(
      view === 'sessions'
        ? { title, kind: 'session', sessionNo: nextSession, visibleToPlayers: false }
        : { title, kind: 'note', visibleToPlayers: false },
      { onSuccess: onCreated },
    );
  }
  return (
    <form
      className={styles.newForm}
      aria-label={view === 'sessions' ? 'New session log' : 'New page'}
      onSubmit={submit}
    >
      <div className={styles.field}>
        <label htmlFor={`${id}-title`}>{view === 'sessions' ? `Title of session ${nextSession}` : 'Title'}</label>
        <Input id={`${id}-title`} maxLength={200} value={title} onChange={e => setTitle(e.target.value)} autoFocus />
      </div>
      <div className={styles.actions}>
        <Button type="submit" disabled={create.isPending || !title.trim()}>
          Create
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      {create.isError && (
        <p role="alert" className={styles.problem}>
          {friendlyMessage(create.error)}
        </p>
      )}
    </form>
  );
}

export function NotesTab({ campaignId, dmMode }: { campaignId: string; dmMode: boolean }) {
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const pages = usePages(campaignId, dmMode);
  const folders = usePageFolders(campaignId, dmMode);
  const calendar = useCalendar(campaignId);
  const events = useWorldEvents(campaignId, dmMode);
  const characters = useCharacters(campaignId);
  const targets = useLinkTargets(campaignId);
  const remove = useDeletePage(campaignId);
  const [editing, setEditing] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [reloads, setReloads] = useState(0);

  if (pages.isPending) return <p role="status">Turning the pages…</p>;
  if (pages.isError) return <ErrorNotice error={pages.error} onRetry={() => void pages.refetch()} />;

  const cal = calendar.data ?? null;
  const all = pages.data;
  const selectedId = params.get('page');
  const selected = all.find(p => p.id === selectedId) ?? null;
  const asked = params.get('view');
  const view: View =
    asked === 'timeline' && cal
      ? 'timeline'
      : asked === 'sessions' || (asked === null && selected?.kind === 'session')
        ? 'sessions'
        : 'pages';
  const listed = view === 'timeline' ? [] : ordered(all, view);
  const nextSession = Math.max(0, ...all.filter(p => p.kind === 'session').map(p => p.sessionNo ?? 0)) + 1;

  const go = (next: { view?: View; page?: string | null }) => {
    const p = new URLSearchParams(params);
    if (next.view) p.set('view', next.view);
    if (next.page === null) p.delete('page');
    else if (next.page) p.set('page', next.page);
    setParams(p, { replace: false });
    setEditing(null);
    setCreating(false);
  };

  const tabs = [
    { id: 'pages', label: 'Pages', icon: BookOpen },
    { id: 'sessions', label: 'Sessions', icon: Feather },
    ...(cal ? [{ id: 'timeline', label: 'Timeline', icon: CalendarRange }] : []),
  ];

  const share = async (page: Page, visible: boolean) => {
    await savePage(page.id, { visibleToPlayers: visible }, page.updatedAt);
    invalidateNotes(client, campaignId);
  };

  return (
    <div className={styles.notes}>
      <PrivateNotes campaignId={campaignId} />
      <RibbonTabs aria-label="Notes" tabs={tabs} value={view} onChange={v => go({ view: v as View })} />
      {view === 'timeline' && cal ? (
        <div className={styles.book}>
          <div className={styles.left}>
            <h3 className={styles.leftTitle}>Timeline</h3>
            <p className={styles.hint}>World events and session logs, in the order they happened in the world.</p>
          </div>
          <div className={styles.right}>
            <Timeline
              calendar={cal}
              events={events.data ?? []}
              sessions={all}
              dmMode={dmMode}
              onOpen={page => go({ view: 'sessions', page })}
            />
          </div>
        </div>
      ) : (
        <div className={styles.book}>
          <div className={styles.left}>
            <div className={styles.leftHead}>
              <h3 className={styles.leftTitle}>{view === 'sessions' ? 'Chronicles' : 'Pages'}</h3>
              {dmMode && !creating && (
                <Button variant="ghost" onClick={() => setCreating(true)}>
                  {view === 'sessions' ? '+ New session' : '+ New page'}
                </Button>
              )}
            </div>
            {creating && (
              <NewPage
                campaignId={campaignId}
                view={view}
                nextSession={nextSession}
                onCancel={() => setCreating(false)}
                onCreated={page => {
                  go({ page: page.id });
                  setEditing(page.id);
                }}
              />
            )}
            <PageList
              pages={listed}
              view={view === 'sessions' ? 'sessions' : 'pages'}
              dmMode={dmMode}
              folders={folders.data ?? []}
              calendar={cal}
              selectedId={selected?.id ?? null}
              onSelect={page => go({ page })}
            />
          </div>
          {selected && inView(selected, view) ? (
            dmMode && editing === selected.id ? (
              <PageEditor
                key={`${selected.id}:${reloads}`}
                campaignId={campaignId}
                page={selected}
                calendar={cal}
                folders={folders.data ?? []}
                characters={characters.data ?? []}
                targets={targets.data ?? []}
                targetIndex={targets.index}
                onDone={() => setEditing(null)}
                onReload={async () => {
                  await pages.refetch();
                  setReloads(n => n + 1);
                }}
              />
            ) : (
              <PageReader
                key={selected.id}
                campaignId={campaignId}
                page={selected}
                dmMode={dmMode}
                calendar={cal}
                targets={targets.data ?? []}
                targetIndex={targets.index}
                characters={characters.data ?? []}
                onEdit={() => setEditing(selected.id)}
                onShare={visible => share(selected, visible)}
                onDelete={() => remove.mutate(selected.id, { onSuccess: () => go({ page: null }) })}
              />
            )
          ) : (
            <div className={styles.right}>
              {listed.length === 0 && !dmMode ? (
                <EmptyState title="No pages yet" icon="scroll">
                  Your DM has not shared any {view === 'sessions' ? 'session logs' : 'pages'}.
                </EmptyState>
              ) : (
                <p className={styles.hint}>
                  {listed.length === 0
                    ? `Start with “${view === 'sessions' ? '+ New session' : '+ New page'}”.`
                    : 'Choose a page from the list.'}
                </p>
              )}
            </div>
          )}
        </div>
      )}
      {remove.isError && (
        <p role="alert" className={styles.problem}>
          {friendlyMessage(remove.error)}
        </p>
      )}
    </div>
  );
}
