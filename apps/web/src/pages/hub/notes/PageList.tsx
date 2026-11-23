// P4-7: the left page of the notes spread. The DM files pages in folders; everyone filters by tag and searches. Each
// entry says whether players may read it (in words, not colour alone).
import type { CalendarDefinition } from '@dnd-manager/rules-engine';
import { Folder, FolderOpen } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { Input } from '../../../components/ui';
import type { Page, PageFolder } from '../../../data/pages';
import { PAGE_KIND_LABELS } from '../../../data/pages';
import { dayLabel } from '../../../lib/gameClock';
import { filterPages, NO_FOLDER, pageLabel } from './pageLogic';
import styles from './notes.module.css';

interface Props {
  pages: readonly Page[];
  view: 'pages' | 'sessions';
  dmMode: boolean;
  folders: readonly PageFolder[];
  calendar: CalendarDefinition | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

function FolderTree({
  folders,
  parentId,
  value,
  onChange,
}: {
  folders: readonly PageFolder[];
  parentId: string | null;
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  const children = folders.filter(f => f.parentId === parentId);
  if (children.length === 0) return null;
  return (
    <ul>
      {children.map(f => (
        <li key={f.id}>
          <button
            type="button"
            className={styles.folderButton}
            aria-pressed={value === f.id}
            onClick={() => onChange(value === f.id ? null : f.id)}
          >
            {value === f.id ? <FolderOpen aria-hidden="true" size={16} /> : <Folder aria-hidden="true" size={16} />}
            {f.name}
          </button>
          <FolderTree folders={folders} parentId={f.id} value={value} onChange={onChange} />
        </li>
      ))}
    </ul>
  );
}

export function PageList({ pages, view, dmMode, folders, calendar, selectedId, onSelect }: Props) {
  const id = useId();
  const [search, setSearch] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [folder, setFolder] = useState<string | null>(null);
  const allTags = useMemo(() => [...new Set(pages.flatMap(p => p.tags))].sort(), [pages]);
  const shown = filterPages(pages, { search, tags, folder: dmMode && view === 'pages' ? folder : null });
  const toggleTag = (t: string) => setTags(now => (now.includes(t) ? now.filter(x => x !== t) : [...now, t]));

  return (
    <>
      <div className={styles.field}>
        <label htmlFor={`${id}-search`}>Search</label>
        <Input
          id={`${id}-search`}
          type="search"
          placeholder="Search or filter by tag"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
      </div>
      {allTags.length > 0 && (
        <fieldset className={styles.tagFilter}>
          <legend>Tags</legend>
          {allTags.map(t => (
            <button
              key={t}
              type="button"
              className={styles.tagChip}
              aria-pressed={tags.includes(t)}
              onClick={() => toggleTag(t)}
            >
              {t}
            </button>
          ))}
        </fieldset>
      )}
      {dmMode && view === 'pages' && folders.length > 0 && (
        <nav aria-label="Folders">
          <ul className={styles.folders}>
            <li>
              <button
                type="button"
                className={styles.folderButton}
                aria-pressed={folder === null}
                onClick={() => setFolder(null)}
              >
                <FolderOpen aria-hidden="true" size={16} />
                All pages
              </button>
              <FolderTree folders={folders} parentId={null} value={folder} onChange={setFolder} />
            </li>
            <li>
              <button
                type="button"
                className={styles.folderButton}
                aria-pressed={folder === NO_FOLDER}
                onClick={() => setFolder(folder === NO_FOLDER ? null : NO_FOLDER)}
              >
                <Folder aria-hidden="true" size={16} />
                <em>Not in a folder</em>
              </button>
            </li>
          </ul>
        </nav>
      )}
      {shown.length === 0 ? (
        <p className={styles.hint} role="status">
          {pages.length === 0
            ? view === 'sessions'
              ? 'No session logs yet.'
              : 'No pages yet.'
            : 'Nothing matches the search.'}
        </p>
      ) : (
        <ul className={styles.list} aria-label={view === 'sessions' ? 'Session logs' : 'Pages'}>
          {shown.map(p => (
            <li key={p.id}>
              <button
                type="button"
                className={styles.item}
                aria-current={p.id === selectedId ? 'page' : undefined}
                onClick={() => onSelect(p.id)}
              >
                <span className={styles.itemTitle}>{pageLabel(p)}</span>
                <span className={styles.itemMeta}>
                  {[
                    dmMode ? (
                      p.visibleToPlayers ? (
                        'Shared'
                      ) : (
                        <span key="dm" className={styles.dmOnly}>
                          DM only
                        </span>
                      )
                    ) : null,
                    view === 'pages' ? PAGE_KIND_LABELS[p.kind] : null,
                    p.ingameDay !== null ? dayLabel(calendar, p.ingameDay) : null,
                    p.tags.length ? p.tags.join(', ') : null,
                  ]
                    .filter(Boolean)
                    .flatMap((part, i) => (i === 0 ? [part] : [' · ', part]))}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
