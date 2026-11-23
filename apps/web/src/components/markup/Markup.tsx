// P4-7: renders note markup as React elements. Nothing here sets HTML: every piece of the body becomes a text node or
// one of a fixed set of elements, so "<script>" or "<img onerror=…>" typed in a note shows as those characters.
// [[Links]] resolve against the link targets the caller can read; one that finds nothing is "broken" (red dotted) for
// the DM, and plain text for a player (who cannot tell hidden from missing).
import { MapPin } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { parseMarkup, type Block, type Inline } from '../../lib/markup';
import { nameKey, targetPath, type LinkTarget } from '../../lib/wikiLinks';
import { ICON_PROPS } from '../ui';
import styles from './Markup.module.css';

export interface MarkupProps {
  text: string;
  campaignId: string;
  /** Link targets by name key (targetIndex). */
  targets: ReadonlyMap<string, LinkTarget>;
  /** Show links that find nothing as broken (the DM); otherwise they read as plain text. */
  showBroken?: boolean;
  className?: string;
}

function inlines(nodes: Inline[], p: MarkupProps): ReactNode[] {
  return nodes.map((n, i) => {
    switch (n.type) {
      case 'text':
        return <Fragment key={i}>{n.text}</Fragment>;
      case 'break':
        return <br key={i} />;
      case 'strong':
        return <strong key={i}>{inlines(n.children, p)}</strong>;
      case 'em':
        return <em key={i}>{inlines(n.children, p)}</em>;
      case 'link':
        return (
          <a key={i} href={n.href} target="_blank" rel="noopener noreferrer nofollow" className={styles.external}>
            {inlines(n.children, p)}
          </a>
        );
      case 'wiki': {
        const shown = n.label ?? n.name;
        const target = p.targets.get(nameKey(n.name));
        if (!target) {
          return p.showBroken ? (
            <span key={i} className={styles.broken} title={`Nothing is called “${n.name}” yet`}>
              {shown}
            </span>
          ) : (
            <Fragment key={i}>{shown}</Fragment>
          );
        }
        return (
          <Link
            key={i}
            to={targetPath(p.campaignId, target)}
            className={target.kind === 'pin' ? styles.pinLink : styles.wiki}
            data-kind={target.kind}
          >
            {target.kind === 'pin' && <MapPin {...ICON_PROPS} className={styles.pinIcon} aria-hidden="true" />}
            {shown}
          </Link>
        );
      }
    }
  });
}

function blocks(nodes: Block[], p: MarkupProps): ReactNode[] {
  return nodes.map((b, i) => {
    switch (b.type) {
      case 'heading': {
        // inside a page the page title is the heading above these, so # starts one level lower
        const Tag = (['h3', 'h4', 'h5'] as const)[b.level - 1];
        return (
          <Tag key={i} className={styles.heading}>
            {inlines(b.children, p)}
          </Tag>
        );
      }
      case 'paragraph':
        return (
          <p key={i} className={styles.paragraph}>
            {inlines(b.children, p)}
          </p>
        );
      case 'list': {
        const List = b.ordered ? 'ol' : 'ul';
        return (
          <List key={i} className={styles.list}>
            {b.items.map((item, j) => (
              <li key={j}>{inlines(item, p)}</li>
            ))}
          </List>
        );
      }
      case 'quote':
        return (
          <blockquote key={i} className={styles.quote}>
            {blocks(b.children, p)}
          </blockquote>
        );
      case 'rule':
        return <hr key={i} className={styles.rule} />;
    }
  });
}

/** A note body, rendered. */
export function Markup(props: MarkupProps) {
  return (
    <div className={[styles.markup, props.className].filter(Boolean).join(' ')}>
      {blocks(parseMarkup(props.text), props)}
    </div>
  );
}
