// P4-7: the notes spread's list logic: labels, search and tag filtering, folders, and the timeline's order.
import type { WorldEvent } from '../../../data/calendar';
import type { Page } from '../../../data/pages';
import { plainText } from '../../../lib/markup';

/** "No folder" in the folder filter. */
export const NO_FOLDER = 'none';

export const pageLabel = (p: Page) => (p.kind === 'session' && p.sessionNo ? `#${p.sessionNo} ${p.title}` : p.title);

/** The pages a search and tag filter leave: every word must be in the title, the text or the tags. */
export function filterPages(
  pages: readonly Page[],
  { search, tags, folder }: { search: string; tags: readonly string[]; folder: string | null },
): Page[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return pages.filter(p => {
    if (folder === NO_FOLDER ? p.folderId !== null : folder !== null && p.folderId !== folder) return false;
    if (!tags.every(t => p.tags.includes(t))) return false;
    if (words.length === 0) return true;
    const hay = `${p.title} ${plainText(p.body)} ${p.tags.join(' ')}`.toLowerCase();
    return words.every(w => hay.includes(w.replace(/^#/, '')));
  });
}

type Entry = { day: number; key: string } & ({ kind: 'event'; event: WorldEvent } | { kind: 'session'; page: Page });

export function timelineEntries(events: readonly WorldEvent[], sessions: readonly Page[]): Entry[] {
  return [
    ...events.map(e => ({ day: e.day, key: `e:${e.id}`, kind: 'event' as const, event: e })),
    ...sessions
      .filter(p => p.kind === 'session' && p.ingameDay !== null)
      .map(p => ({ day: p.ingameDay!, key: `s:${p.id}`, kind: 'session' as const, page: p })),
  ].sort((a, b) => a.day - b.day || (a.kind === b.kind ? 0 : a.kind === 'event' ? -1 : 1));
}
