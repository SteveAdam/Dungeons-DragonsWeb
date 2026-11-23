// P4-8: the web as a table (from, relationship, to): the same relationships as the canvas, under the same filters,
// for keyboards and screen readers. Each name selects that entity, as clicking its node does.
import type { EntityLink } from '../../data/entities';
import { relationshipRows, type GraphData } from '../../lib/relationshipGraph';
import styles from './graph.module.css';

export function RelationshipTable({
  data,
  dmMode,
  selectedId,
  onSelect,
}: {
  data: GraphData;
  dmMode: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const rows = relationshipRows(data);
  const name = (id: string, label: string) => (
    <button type="button" className={styles.linkButton} aria-pressed={selectedId === id} onClick={() => onSelect(id)}>
      {label}
    </button>
  );
  const unlinked = data.entities.filter(e => !data.links.some((l: EntityLink) => l.aId === e.id || l.bId === e.id));
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <caption>{`Relationships (${rows.length})`}</caption>
        <thead>
          <tr>
            <th scope="col">From</th>
            <th scope="col">Relationship</th>
            <th scope="col">To</th>
            {dmMode && <th scope="col">Players</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.link.id} className={r.link.hidden ? styles.hiddenRelation : undefined}>
              <td>{name(r.link.aId, r.from)}</td>
              <td>
                {r.relationship}
                <span className={styles.reverse}>{` (${r.reverse})`}</span>
              </td>
              <td>{name(r.link.bId, r.to)}</td>
              {dmMode && <td>{r.link.hidden ? 'Hidden' : 'Shown'}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {unlinked.length > 0 && (
        <p className={styles.muted}>
          {'With no relationship shown: '}
          {unlinked.map((e, i) => (
            <span key={e.id}>
              {i > 0 && ', '}
              {name(e.id, e.name)}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
