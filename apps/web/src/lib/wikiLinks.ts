// P4-7: [[wiki links]]. The same rule as the database's link_names (migration 0033): [[Name]] or [[Name|shown text]],
// on one line, with no brackets (and no | in the name) inside. In "[[a [[b]] c]]" only [[b]] is a link. Names match
// ignoring case and surrounding spaces.

/** A [[link]] at the start of a string: the name as written and the text to show, if one was given. */
export const WIKI_LINK = /^\[\[([^[\]|\n]+)(?:\|([^[\]\n]*))?\]\]/;
const WIKI_LINK_ALL = /\[\[([^[\]|\n]+)(?:\|([^[\]\n]*))?\]\]/g;

/** The key a name is matched by: trimmed of spaces and lower-cased, as the database's name_key does. */
export const nameKey = (name: string) => name.replace(/^ +| +$/g, '').toLowerCase();

/** The distinct names linked from a body, as keys, in the order they first appear. */
export function linkNames(body: string): string[] {
  const seen = new Set<string>();
  for (const m of body.matchAll(WIKI_LINK_ALL)) {
    const key = nameKey(m[1]);
    if (key.length >= 1 && key.length <= 200) seen.add(key);
  }
  return [...seen];
}

export type LinkTargetKind = 'page' | 'entity' | 'pin';

/** Something a [[link]] can find (from link_targets). */
export interface LinkTarget {
  name: string;
  kind: LinkTargetKind;
  id: string;
  /** A page's kind, an entity's type or a pin's type. */
  subtype: string;
  /** For a pin: its map. */
  mapId: string | null;
}

/** Looks targets up by name, ignoring case and surrounding spaces. */
export function targetIndex(targets: readonly LinkTarget[]): Map<string, LinkTarget> {
  return new Map(targets.map(t => [nameKey(t.name), t]));
}

/** Where a link goes in the app. */
export function targetPath(campaignId: string, t: LinkTarget): string {
  if (t.kind === 'page') return `/campaigns/${campaignId}/notes?page=${t.id}`;
  if (t.kind === 'entity') return `/campaigns/${campaignId}/entities?entity=${t.id}`;
  return `/campaigns/${campaignId}/maps/${t.mapId}?pin=${t.id}`;
}

/**
 * The link being typed at the caret: after an unclosed "[[" on the same line. Returns where it starts and what has been
 * typed so far, or null when the caret is not in one.
 */
export function openLinkAt(text: string, caret: number): { start: number; query: string } | null {
  const line = text.slice(0, caret).split('\n').pop() ?? '';
  const open = line.lastIndexOf('[[');
  if (open < 0) return null;
  const query = line.slice(open + 2);
  if (/[[\]|]/.test(query) || query.length > 200) return null;
  return { start: caret - line.length + open, query };
}

/** The text with the link being typed completed to [[name]], and where the caret goes after it. */
export function completeLink(
  text: string,
  caret: number,
  start: number,
  name: string,
): { text: string; caret: number } {
  // drop "]]" already typed after the caret, so completing does not double it
  const after = text.slice(caret).startsWith(']]') ? text.slice(caret + 2) : text.slice(caret);
  const link = `[[${name}]]`;
  return { text: text.slice(0, start) + link + after, caret: start + link.length };
}

/** The targets matching what has been typed after [[, names that start with it first. */
export function matchTargets(targets: readonly LinkTarget[], query: string, max = 8): LinkTarget[] {
  const q = nameKey(query);
  const hits = targets.filter(t => nameKey(t.name).includes(q));
  return hits
    .sort((a, b) => {
      const sa = nameKey(a.name).startsWith(q) ? 0 : 1;
      const sb = nameKey(b.name).startsWith(q) ? 0 : 1;
      return sa - sb || a.name.localeCompare(b.name);
    })
    .slice(0, max);
}
