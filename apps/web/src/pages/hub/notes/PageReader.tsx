// P4-7: the right page, reading. The body through the safe renderer; for the DM, the DM-only box and the visibility
// seal; for everyone, the tags, what links here ("Linked from") and the entities this page links to.
import type { CalendarDefinition } from '@dnd-manager/rules-engine';
import { Eye, EyeOff, Pencil, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { Markup } from '../../../components/markup/Markup';
import { Button, ICON_PROPS, iconClasses, OrnateDivider, Tag } from '../../../components/ui';
import type { CharacterSummary } from '../../../data/characters';
import { friendlyMessage } from '../../../data/errors';
import { PAGE_KIND_LABELS, type Page } from '../../../data/pages';
import { useBacklinks, useLinksFrom, usePageSecret } from '../../../hooks/usePages';
import { dayLabel } from '../../../lib/gameClock';
import { targetPath, type LinkTarget } from '../../../lib/wikiLinks';
import styles from './notes.module.css';

interface Props {
  campaignId: string;
  page: Page;
  dmMode: boolean;
  calendar: CalendarDefinition | null;
  targets: readonly LinkTarget[];
  targetIndex: ReadonlyMap<string, LinkTarget>;
  characters: readonly CharacterSummary[];
  onEdit: () => void;
  onDelete: () => void;
  onShare: (visible: boolean) => Promise<void>;
}

const realDate = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** The visibility seal: players may read this page, or it is the DM's alone. */
function Seal({ visible, onChange }: { visible: boolean; onChange: (visible: boolean) => Promise<void> }) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className={styles.seal}>
      <button
        type="button"
        className={styles.sealButton}
        aria-pressed={visible}
        aria-label="Players may read this page"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setProblem(null);
          try {
            await onChange(!visible);
          } catch (e) {
            setProblem(friendlyMessage(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {visible ? <Eye {...ICON_PROPS} /> : <EyeOff {...ICON_PROPS} />}
      </button>
      <span className={styles.sealWords} aria-hidden="true">
        {visible ? 'Players may read' : 'DM only'}
      </span>
      {problem && <span role="alert">{problem}</span>}
    </div>
  );
}

export function PageReader({
  campaignId,
  page,
  dmMode,
  calendar,
  targets,
  targetIndex,
  characters,
  onEdit,
  onDelete,
  onShare,
}: Props) {
  const id = useId();
  const secret = usePageSecret(page.id, dmMode);
  const backlinks = useBacklinks(page.id);
  const out = useLinksFrom('page', page.id);
  const byId = new Map(targets.map(t => [t.id, t]));
  const [confirmDelete, setConfirmDelete] = useState(false);

  const from = [
    ...new Set(
      (backlinks.data ?? []).map(l => byId.get(l.sourceId)).filter((t): t is LinkTarget => !!t && t.id !== page.id),
    ),
  ];
  const linkedEntities = [
    ...new Set(
      (out.data ?? [])
        .filter(l => l.targetKind === 'entity' && l.targetId)
        .map(l => byId.get(l.targetId!))
        .filter((t): t is LinkTarget => !!t),
    ),
  ];
  const meta = [
    page.realDate ? `Played ${realDate(page.realDate)}` : null,
    page.ingameDay !== null ? `In-world ${dayLabel(calendar, page.ingameDay)}` : null,
    page.ingameDay === null && page.legacyDate ? `In-world ${page.legacyDate}` : null,
  ].filter(Boolean);
  const present = page.attendees.map(a => characters.find(c => c.id === a)?.name).filter((n): n is string => !!n);

  return (
    <article aria-labelledby={`${id}-title`} className={styles.right}>
      <div className={styles.readerHead}>
        <div>
          <p className={styles.kicker}>
            {page.kind === 'session' && page.sessionNo ? `Session ${page.sessionNo}` : PAGE_KIND_LABELS[page.kind]}
          </p>
          <h3 id={`${id}-title`} className={styles.pageTitle}>
            {page.title}
          </h3>
          {meta.length > 0 && <p className={styles.meta}>{meta.join(' · ')}</p>}
        </div>
        {dmMode && <Seal visible={page.visibleToPlayers} onChange={onShare} />}
      </div>
      <OrnateDivider />

      {page.body.trim() ? (
        <Markup text={page.body} campaignId={campaignId} targets={targetIndex} showBroken={dmMode} />
      ) : (
        <p className={styles.hint}>{dmMode ? 'Nothing written yet.' : 'This page is blank.'}</p>
      )}

      {dmMode && secret.data && (
        <aside className={styles.dmBox} aria-label="DM only">
          <span className={styles.dmBadge} aria-hidden="true">
            DM only
          </span>
          <p className={styles.dmText}>{secret.data}</p>
        </aside>
      )}

      <div className={styles.footer}>
        {present.length > 0 && (
          <section aria-labelledby={`${id}-present`}>
            <h4 id={`${id}-present`}>Present</h4>
            <p className={styles.inline}>{present.join(', ')}</p>
          </section>
        )}
        {page.tags.length > 0 && (
          <section aria-labelledby={`${id}-tags`}>
            <h4 id={`${id}-tags`}>Tags</h4>
            <ul className={styles.inline}>
              {page.tags.map(t => (
                <li key={t}>
                  <Tag>{t}</Tag>
                </li>
              ))}
            </ul>
          </section>
        )}
        {from.length > 0 && (
          <section aria-labelledby={`${id}-from`}>
            <h4 id={`${id}-from`}>Linked from</h4>
            <ul className={styles.inline} aria-labelledby={`${id}-from`}>
              {from.map(t => (
                <li key={t.id}>
                  <Link to={targetPath(campaignId, t)}>{t.name}</Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {linkedEntities.length > 0 && (
          <section aria-labelledby={`${id}-entities`}>
            <h4 id={`${id}-entities`}>Linked entities</h4>
            <ul className={styles.inline} aria-labelledby={`${id}-entities`}>
              {linkedEntities.map(t => (
                <li key={t.id}>
                  <Link to={targetPath(campaignId, t)}>{t.name}</Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {dmMode && (
        <div className={styles.actions}>
          <Button variant="ghost" className={iconClasses.host} onClick={onEdit}>
            <Pencil {...ICON_PROPS} />
            Edit page
          </Button>
          {confirmDelete ? (
            <>
              <Button variant="danger" onClick={onDelete}>
                {`Delete ${page.title} for good`}
              </Button>
              <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                Keep it
              </Button>
            </>
          ) : (
            <Button variant="ghost" className={iconClasses.host} onClick={() => setConfirmDelete(true)}>
              <Trash2 {...ICON_PROPS} />
              Delete
            </Button>
          )}
        </div>
      )}
    </article>
  );
}
