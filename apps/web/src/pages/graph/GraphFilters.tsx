// P4-8: the web's filters (REL-3): types (each with its shape, so the legend is the filter), folder (DM), tags, a
// name search, and "neighbours of the selected" to depth 1 or 2.
import { useId } from 'react';
import { ENTITY_TYPE_LABELS, ENTITY_TYPES, type EntityFolder, type EntityType } from '../../data/entities';
import { flattenTree, folderTree } from '../../lib/entityTree';
import type { GraphFilter } from '../../lib/relationshipGraph';
import { Input } from '../../components/ui';
import styles from './graph.module.css';

/** A small drawing of each type's node shape, for the legend and the type filter. */
export function ShapeIcon({ type }: { type: EntityType }) {
  const common = { className: styles.shape, viewBox: '0 0 20 20', 'aria-hidden': true } as const;
  switch (type) {
    case 'npc':
      return (
        <svg {...common}>
          <circle cx="10" cy="10" r="8" />
        </svg>
      );
    case 'location':
      return (
        <svg {...common}>
          <rect x="2.5" y="2.5" width="15" height="15" rx="3" />
        </svg>
      );
    case 'item':
      return (
        <svg {...common}>
          <polygon points="10,1.5 18.5,10 10,18.5 1.5,10" />
        </svg>
      );
    case 'faction':
      return (
        <svg {...common}>
          <polygon points="5,2 15,2 19,10 15,18 5,18 1,10" />
        </svg>
      );
    case 'lore':
      return (
        <svg {...common}>
          <polygon points="10,1 12.4,7.2 19,7.4 13.8,11.4 15.6,18 10,14.2 4.4,18 6.2,11.4 1,7.4 7.6,7.2" />
        </svg>
      );
    case 'player':
      return (
        <svg {...common}>
          <polygon points="6.5,1.5 13.5,1.5 18.5,6.5 18.5,13.5 13.5,18.5 6.5,18.5 1.5,13.5 1.5,6.5" />
        </svg>
      );
    case 'party':
      return (
        <svg {...common}>
          <polygon points="10,1.5 18.5,7.7 15.2,18 4.8,18 1.5,7.7" />
        </svg>
      );
    case 'session':
      return (
        <svg {...common}>
          <polygon points="10,2 18.5,18 1.5,18" />
        </svg>
      );
  }
}

interface Props {
  filter: GraphFilter;
  onChange: (f: GraphFilter) => void;
  dmMode: boolean;
  folders: readonly EntityFolder[];
  tags: readonly string[];
  /** Types present at all, so the list stays short. */
  types: readonly EntityType[];
  selectedName: string | null;
  /** Neighbours of the selected node: 0 shows everything. */
  depth: 0 | 1 | 2;
  onDepth: (depth: 0 | 1 | 2) => void;
}

export function GraphFilters({ filter, onChange, dmMode, folders, tags, types, selectedName, depth, onDepth }: Props) {
  const id = useId();
  const set = (patch: Partial<GraphFilter>) => onChange({ ...filter, ...patch });
  const shownTypes = ENTITY_TYPES.filter(t => types.includes(t));
  return (
    <div className={styles.filters} role="group" aria-label="Filter the web">
      <fieldset className={styles.typeFilter}>
        <legend>Types</legend>
        {shownTypes.map(t => (
          <label key={t} className={styles.typeChip}>
            <input
              type="checkbox"
              checked={filter.types.length === 0 || filter.types.includes(t)}
              onChange={e => {
                const now = filter.types.length === 0 ? shownTypes : filter.types;
                const next = e.target.checked ? [...now, t] : now.filter(x => x !== t);
                set({ types: next.length === shownTypes.length ? [] : next });
              }}
            />
            <ShapeIcon type={t} />
            {ENTITY_TYPE_LABELS[t]}
          </label>
        ))}
      </fieldset>
      <div className={styles.filterRow}>
        <div className={styles.field}>
          <label htmlFor={`${id}-search`}>Search</label>
          <Input
            id={`${id}-search`}
            type="search"
            placeholder="A name"
            value={filter.search}
            onChange={e => set({ search: e.target.value })}
          />
        </div>
        {dmMode && folders.length > 0 && (
          <div className={styles.field}>
            <label htmlFor={`${id}-folder`}>Folder</label>
            <select
              id={`${id}-folder`}
              className={styles.select}
              value={filter.folderId ?? ''}
              onChange={e => set({ folderId: e.target.value || null })}
            >
              <option value="">All folders</option>
              {flattenTree(folderTree(folders)).map(n => (
                <option key={n.folder.id} value={n.folder.id}>
                  {`${'— '.repeat(n.depth)}${n.folder.name}`}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className={styles.field}>
          <label htmlFor={`${id}-around`}>Show</label>
          <select
            id={`${id}-around`}
            className={styles.select}
            value={String(depth)}
            disabled={!selectedName && depth === 0}
            onChange={e => onDepth(Number(e.target.value) as 0 | 1 | 2)}
          >
            <option value="0">Everything</option>
            <option value="1">{selectedName ? `${selectedName} and neighbours` : 'Neighbours of the selected'}</option>
            <option value="2">{selectedName ? `${selectedName}, two steps out` : 'Two steps out'}</option>
          </select>
        </div>
      </div>
      {tags.length > 0 && (
        <fieldset className={styles.tagFilter}>
          <legend>Tags</legend>
          {tags.map(t => (
            <button
              key={t}
              type="button"
              className={styles.tagChip}
              aria-pressed={filter.tags.includes(t)}
              onClick={() =>
                set({ tags: filter.tags.includes(t) ? filter.tags.filter(x => x !== t) : [...filter.tags, t] })
              }
            >
              {t}
            </button>
          ))}
        </fieldset>
      )}
    </div>
  );
}
