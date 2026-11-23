// P4-7: a plain text area for note markup. Typing [[ opens a list of the names a link can find (pages, entities,
// pins); arrow keys move through it, Enter or Tab completes the link, Escape closes the list.
import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { completeLink, matchTargets, openLinkAt, type LinkTarget } from '../../lib/wikiLinks';
import styles from './LinkTextarea.module.css';

const KIND_WORDS: Record<LinkTarget['kind'], string> = { page: 'page', entity: 'entity', pin: 'map pin' };

interface Props {
  id?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  targets: readonly LinkTarget[];
  rows?: number;
  maxLength?: number;
  /** Extra description (id of a hint element). */
  describedBy?: string;
}

export function LinkTextarea({ id, label, value, onChange, targets, rows = 12, maxLength, describedBy }: Props) {
  const own = useId();
  const fieldId = id ?? `${own}-field`;
  const listId = `${own}-links`;
  const area = useRef<HTMLTextAreaElement>(null);
  const pendingCaret = useRef<number | null>(null);
  const [open, setOpen] = useState<{ start: number; query: string } | null>(null);
  const [active, setActive] = useState(0);
  const matches = useMemo(() => (open ? matchTargets(targets, open.query) : []), [open, targets]);
  const showing = open !== null && matches.length > 0;

  function look(text: string, caret: number) {
    const next = openLinkAt(text, caret);
    setOpen(next);
    if (next?.query !== open?.query) setActive(0);
  }

  function pick(target: LinkTarget) {
    const el = area.current;
    if (!el || !open) return;
    const done = completeLink(value, el.selectionStart, open.start, target.name);
    pendingCaret.current = done.caret;
    onChange(done.text);
    setOpen(null);
  }

  // After a link is completed, the caret goes just after it as soon as React has put the new text in place: in a
  // layout effect, so no keystroke typed meanwhile can land elsewhere.
  useLayoutEffect(() => {
    const el = area.current;
    if (pendingCaret.current === null || !el) return;
    el.focus();
    el.setSelectionRange(pendingCaret.current, pendingCaret.current);
    pendingCaret.current = null;
  }, [value]);

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (!showing) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive(i => (i + 1) % matches.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(i => (i - 1 + matches.length) % matches.length);
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      pick(matches[Math.min(active, matches.length - 1)]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(null);
    }
  }

  return (
    <div className={styles.field}>
      <label htmlFor={fieldId} className={styles.label}>
        {label}
      </label>
      <textarea
        ref={area}
        id={fieldId}
        className={styles.area}
        rows={rows}
        maxLength={maxLength}
        value={value}
        spellCheck
        aria-describedby={describedBy}
        aria-autocomplete="list"
        aria-controls={showing ? listId : undefined}
        aria-expanded={showing}
        aria-activedescendant={showing ? `${listId}-${active}` : undefined}
        onChange={e => {
          onChange(e.target.value);
          look(e.target.value, e.target.selectionStart);
        }}
        onKeyDown={onKeyDown}
        onClick={e => look(e.currentTarget.value, e.currentTarget.selectionStart)}
        onKeyUp={e => {
          if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key))
            look(e.currentTarget.value, e.currentTarget.selectionStart);
        }}
        onBlur={() => setOpen(null)}
      />
      {showing && (
        <ul id={listId} role="listbox" aria-label="Link to" className={styles.list}>
          {matches.map((t, i) => (
            <li
              key={`${t.kind}:${t.id}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={styles.option}
              // mousedown, not click: picking must happen before the text area loses focus and closes the list
              onMouseDown={e => {
                e.preventDefault();
                pick(t);
              }}
            >
              <span className={styles.name}>{t.name}</span>
              <span className={styles.kind}>{t.kind === 'entity' ? t.subtype : KIND_WORDS[t.kind]}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
