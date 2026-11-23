// P4-7: the note markup, parsed into a small tree that the renderer turns into React elements. There is no HTML in
// it at all: "<script>" is text like any other, and the only links are [[wiki links]] and [text](url) with an http or
// https address. Supported: # headings (1 to 3), **bold**, *italic* or _italic_, "- " and "1. " lists, "> " quotes,
// "---" rules, paragraphs (a single line break stays a line break).
import { WIKI_LINK } from './wikiLinks';

export type Inline =
  | { type: 'text'; text: string }
  | { type: 'break' }
  | { type: 'strong'; children: Inline[] }
  | { type: 'em'; children: Inline[] }
  | { type: 'wiki'; name: string; label: string | null }
  | { type: 'link'; href: string; children: Inline[] };

export type Block =
  | { type: 'heading'; level: 1 | 2 | 3; children: Inline[] }
  | { type: 'paragraph'; children: Inline[] }
  | { type: 'list'; ordered: boolean; items: Inline[][] }
  | { type: 'quote'; children: Block[] }
  | { type: 'rule' };

const EXTERNAL = /^\[([^[\]\n]+)\]\(([^()\s]+)\)/;

/** Only http and https addresses are links; anything else (javascript:, data:, relative paths) is not. */
export function safeHref(url: string): string | null {
  if (!/^https?:\/\/[^\s/?#]+/i.test(url)) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

function pushText(out: Inline[], text: string) {
  if (!text) return;
  const last = out[out.length - 1];
  if (last?.type === 'text') last.text += text;
  else out.push({ type: 'text', text });
}

/** Inline markup within one block. `depth` stops emphasis nesting too deep. */
export function parseInline(src: string, depth = 0): Inline[] {
  const out: Inline[] = [];
  let i = 0;
  while (i < src.length) {
    const rest = src.slice(i);
    const ch = src[i];
    if (ch === '\n') {
      out.push({ type: 'break' });
      i++;
      continue;
    }
    if (rest.startsWith('[[')) {
      const m = WIKI_LINK.exec(rest);
      if (m) {
        const label = m[2]?.trim();
        out.push({ type: 'wiki', name: m[1].trim(), label: label ? label : null });
        i += m[0].length;
        continue;
      }
      pushText(out, '[');
      i++;
      continue;
    }
    if (ch === '[') {
      const m = EXTERNAL.exec(rest);
      if (m) {
        const href = safeHref(m[2]);
        if (href) out.push({ type: 'link', href, children: parseInline(m[1], depth + 1) });
        else pushText(out, m[0]);
        i += m[0].length;
        continue;
      }
    }
    if (depth < 3 && rest.startsWith('**')) {
      const end = src.indexOf('**', i + 2);
      if (end > i + 2) {
        out.push({ type: 'strong', children: parseInline(src.slice(i + 2, end), depth + 1) });
        i = end + 2;
        continue;
      }
    }
    if (depth < 3 && (ch === '*' || ch === '_') && src[i + 1] !== ch && src[i + 1] !== ' ') {
      const end = src.indexOf(ch, i + 1);
      if (end > i + 1 && src[end - 1] !== ' ') {
        out.push({ type: 'em', children: parseInline(src.slice(i + 1, end), depth + 1) });
        i = end + 1;
        continue;
      }
    }
    // plain text up to the next character that could start markup
    const next = rest.slice(1).search(/[[*_\n]/);
    const len = next < 0 ? rest.length : next + 1;
    pushText(out, rest.slice(0, len));
    i += len;
  }
  return out;
}

const HEADING = /^(#{1,3})\s+(.*)$/;
const RULE = /^ {0,3}([-*_])( *\1){2,} *$/;
const BULLET = /^ {0,3}[-*+]\s+(.*)$/;
const NUMBERED = /^ {0,3}\d{1,3}[.)]\s+(.*)$/;
const QUOTE = /^ {0,3}> ?(.*)$/;

/** A whole body, as blocks. Quotes hold blocks of their own, one level deep. */
export function parseMarkup(src: string, depth = 0): Block[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ type: 'paragraph', children: parseInline(para.join('\n')) });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) {
      flush();
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      blocks.push({
        type: 'heading',
        level: heading[1].length as 1 | 2 | 3,
        children: parseInline(heading[2].trim()),
      });
      continue;
    }
    if (RULE.test(line)) {
      flush();
      blocks.push({ type: 'rule' });
      continue;
    }
    if (depth < 1 && QUOTE.test(line)) {
      flush();
      const inner: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i])) inner.push(QUOTE.exec(lines[i++])![1]);
      i--;
      blocks.push({ type: 'quote', children: parseMarkup(inner.join('\n'), depth + 1) });
      continue;
    }
    const bullet = BULLET.exec(line);
    const numbered = bullet ? null : NUMBERED.exec(line);
    if (bullet || numbered) {
      flush();
      const ordered = !!numbered;
      const pattern = ordered ? NUMBERED : BULLET;
      const items: Inline[][] = [];
      while (i < lines.length && pattern.test(lines[i])) items.push(parseInline(pattern.exec(lines[i++])![1]));
      i--;
      blocks.push({ type: 'list', ordered, items });
      continue;
    }
    para.push(line);
  }
  flush();
  return blocks;
}

/** The plain text of a body, for search and previews: markup marks dropped, links shown by their text. */
export function plainText(src: string): string {
  const walk = (inl: Inline[]): string =>
    inl
      .map(n =>
        n.type === 'text'
          ? n.text
          : n.type === 'break'
            ? ' '
            : n.type === 'wiki'
              ? (n.label ?? n.name)
              : walk(n.children),
      )
      .join('');
  const block = (b: Block): string =>
    b.type === 'rule'
      ? ''
      : b.type === 'list'
        ? b.items.map(walk).join(' ')
        : b.type === 'quote'
          ? b.children.map(block).join(' ')
          : walk(b.children);
  return parseMarkup(src).map(block).filter(Boolean).join(' ');
}
