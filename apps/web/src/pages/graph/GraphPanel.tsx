// P4-8: the side panel: the selected entity's summary and "Open page", its relationships read from its own side and,
// for the DM, pinning it, revealing it or a relationship, and adding or removing relationships.
import { Eye, Pin, PinOff, ScrollText, Trash2 } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Button, ICON_PROPS, iconClasses, IconLink, Input, Paper } from '../../components/ui';
import { ENTITY_TYPE_LABELS, type Entity, type EntityLink } from '../../data/entities';
import { friendlyMessage } from '../../data/errors';
import { useAddLink, useRemoveLink } from '../../hooks/useEntities';
import { useEntityPage } from '../../hooks/usePages';
import { useReveal } from '../../hooks/useRelationshipWeb';
import { linksOf } from '../../lib/entityTree';
import { plainText } from '../../lib/markup';
import styles from './graph.module.css';

interface Props {
  campaignId: string;
  entity: Entity;
  entities: readonly Entity[];
  links: readonly EntityLink[];
  dmMode: boolean;
  pinned: boolean;
  onPin: (pinned: boolean) => void;
  onSelect: (id: string) => void;
}

const summaryOf = (body: string) => {
  const text = plainText(body);
  return text.length > 220 ? `${text.slice(0, 220).trimEnd()}…` : text;
};

function AddRelationship({
  campaignId,
  entity,
  entities,
}: {
  campaignId: string;
  entity: Entity;
  entities: readonly Entity[];
}) {
  const id = useId();
  const add = useAddLink(campaignId);
  const [toId, setToId] = useState('');
  const [label, setLabel] = useState('');
  const [reverse, setReverse] = useState('');
  const [hidden, setHidden] = useState(false);
  const others = entities.filter(e => e.id !== entity.id);

  function submit(e: FormEvent) {
    e.preventDefault();
    add.mutate(
      { fromId: entity.id, toId, label, reverseLabel: reverse, hidden },
      {
        onSuccess: () => {
          setLabel('');
          setReverse('');
          setToId('');
        },
      },
    );
  }

  return (
    <form className={styles.form} aria-label={`Add a relationship from ${entity.name}`} onSubmit={submit}>
      <h3 className={styles.panelTitle}>Tie a thread</h3>
      <div className={styles.field}>
        <label htmlFor={`${id}-label`}>{`${entity.name}…`}</label>
        <Input
          id={`${id}-label`}
          maxLength={80}
          placeholder="owns"
          value={label}
          onChange={e => setLabel(e.target.value)}
        />
      </div>
      <div className={styles.field}>
        <label htmlFor={`${id}-to`}>To</label>
        <select id={`${id}-to`} className={styles.select} value={toId} onChange={e => setToId(e.target.value)}>
          <option value="">Choose…</option>
          {others.map(o => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </div>
      <div className={styles.field}>
        <label htmlFor={`${id}-reverse`}>Read from their side</label>
        <Input
          id={`${id}-reverse`}
          maxLength={80}
          placeholder="is owned by"
          value={reverse}
          onChange={e => setReverse(e.target.value)}
        />
      </div>
      <label className={styles.check}>
        <input type="checkbox" checked={hidden} onChange={e => setHidden(e.target.checked)} /> Hidden from players
      </label>
      <Button type="submit" disabled={add.isPending || !toId || !label.trim() || !reverse.trim()}>
        Tie the thread
      </Button>
      {add.isError && (
        <p role="alert" className={styles.problem}>
          {friendlyMessage(add.error)}
        </p>
      )}
    </form>
  );
}

export function GraphPanel({ campaignId, entity, entities, links, dmMode, pinned, onPin, onSelect }: Props) {
  const id = useId();
  const page = useEntityPage(entity.id);
  const reveal = useReveal(campaignId);
  const remove = useRemoveLink(campaignId);
  const nameOf = (eid: string) => entities.find(e => e.id === eid)?.name ?? 'Unknown';
  const mine = linksOf(entity.id, links).filter(l => entities.some(e => e.id === l.otherId));
  const summary = summaryOf(page.data?.body ?? '');
  const problem = reveal.error ?? remove.error;

  return (
    <>
      <Paper as="section" texture="flat" className={styles.panel} aria-labelledby={`${id}-name`}>
        <h2 id={`${id}-name`} className={styles.panelTitle}>
          {entity.name}
        </h2>
        <p className={styles.kind}>
          {ENTITY_TYPE_LABELS[entity.type]}
          {dmMode && !entity.visibleToPlayers && ' · hidden from players'}
          {entity.tags.length > 0 && ` · ${entity.tags.join(', ')}`}
        </p>
        {summary && <p className={styles.summary}>{summary}</p>}
        <IconLink to={`/campaigns/${campaignId}/entities?entity=${entity.id}`} icon={ScrollText}>
          Open page
        </IconLink>
        {dmMode && (
          <div className={styles.actions}>
            <Button variant="ghost" className={iconClasses.host} aria-pressed={pinned} onClick={() => onPin(!pinned)}>
              {pinned ? <PinOff {...ICON_PROPS} /> : <Pin {...ICON_PROPS} />}
              {pinned ? 'Unpin' : 'Pin here'}
            </Button>
            {!entity.visibleToPlayers && (
              <Button
                variant="ghost"
                className={iconClasses.host}
                disabled={reveal.isPending}
                onClick={() => reveal.mutate({ kind: 'entity', id: entity.id })}
              >
                <Eye {...ICON_PROPS} />
                {`Reveal ${entity.name}`}
              </Button>
            )}
          </div>
        )}

        <h3 id={`${id}-rel`} className={styles.subTitle}>
          Relationships
        </h3>
        {mine.length === 0 ? (
          <p className={styles.muted}>None shown.</p>
        ) : (
          <ul className={styles.relations} aria-labelledby={`${id}-rel`}>
            {mine.map(({ link, otherId, label }) => (
              <li key={link.id} className={link.hidden ? styles.hiddenRelation : undefined}>
                <span>
                  {`${label} `}
                  <button type="button" className={styles.linkButton} onClick={() => onSelect(otherId)}>
                    {nameOf(otherId)}
                  </button>
                  {dmMode && link.hidden && <em> · hidden</em>}
                </span>
                {dmMode && (
                  <span className={styles.rowActions}>
                    {link.hidden && (
                      <Button
                        variant="ghost"
                        aria-label={`Reveal: ${entity.name} ${label} ${nameOf(otherId)}`}
                        disabled={reveal.isPending}
                        onClick={() => reveal.mutate({ kind: 'link', id: link.id })}
                      >
                        <Eye {...ICON_PROPS} />
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      aria-label={`Remove: ${entity.name} ${label} ${nameOf(otherId)}`}
                      disabled={remove.isPending}
                      onClick={() => remove.mutate(link.id)}
                    >
                      <Trash2 {...ICON_PROPS} />
                    </Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {dmMode && mine.some(m => m.link.hidden) && (
          <p className={styles.muted}>Players see a relationship only once it and both its ends are revealed.</p>
        )}
        {problem && (
          <p role="alert" className={styles.problem}>
            {friendlyMessage(problem)}
          </p>
        )}
      </Paper>
      {dmMode && (
        <Paper as="div" texture="flat" className={styles.panel}>
          <AddRelationship campaignId={campaignId} entity={entity} entities={entities} />
        </Paper>
      )}
    </>
  );
}
