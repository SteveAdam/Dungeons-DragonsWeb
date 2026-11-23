// P4-7: the notes spread's data. Pages (notes, quests, session logs, handouts) with their DM-only boxes, page folders,
// entity description pages with theirs, [[link]] targets and backlinks. DMs write; members read what is visible, and
// never a DM box (those are separate tables players cannot read).
import { supabase } from '../lib/supabase';
import type { LinkTarget, LinkTargetKind } from '../lib/wikiLinks';
import { DataError, toDataError } from './errors';

export const PAGE_KINDS = ['note', 'quest', 'session', 'handout'] as const;
export type PageKind = (typeof PAGE_KINDS)[number];

export const PAGE_KIND_LABELS: Record<PageKind, string> = {
  note: 'Note',
  quest: 'Quest',
  session: 'Session log',
  handout: 'Handout',
};

export interface Page {
  id: string;
  campaignId: string;
  kind: PageKind;
  title: string;
  body: string;
  tags: string[];
  visibleToPlayers: boolean;
  folderId: string | null;
  sessionNo: number | null;
  /** The real-world date it was played (YYYY-MM-DD). */
  realDate: string | null;
  /** The absolute in-game day. */
  ingameDay: number | null;
  /** Character ids of who was there (sessions). */
  attendees: string[];
  /** The old free-text in-game date (read-only, from before the calendar). */
  legacyDate: string | null;
  /** The saved version; an edit made elsewhere changes it. */
  updatedAt: string;
}

export type PageFields = Pick<
  Page,
  | 'kind'
  | 'title'
  | 'body'
  | 'tags'
  | 'visibleToPlayers'
  | 'folderId'
  | 'sessionNo'
  | 'realDate'
  | 'ingameDay'
  | 'attendees'
>;

export interface PageFolder {
  id: string;
  name: string;
  parentId: string | null;
}

/** A page or entity page was changed elsewhere since it was opened: here is the saved one. */
export class PageConflict extends DataError {
  readonly current: { body: string; updatedAt: string; title?: string };
  constructor(current: { body: string; updatedAt: string; title?: string }) {
    super('validation', 'This page was changed somewhere else since you opened it.');
    this.name = 'PageConflict';
    this.current = current;
  }
}

const COLUMNS =
  'id, campaign_id, kind, title, body, tags, visible_to_players, folder_id, session_no, real_date, ingame_day, ingame_date, attendees, updated_at';

interface Row {
  id: string;
  campaign_id: string;
  kind: string;
  title: string;
  body: string;
  tags: string[];
  visible_to_players: boolean;
  folder_id: string | null;
  session_no: number | null;
  real_date: string | null;
  ingame_day: number | null;
  ingame_date: string | null;
  attendees: string[];
  updated_at: string;
}

const toPage = (r: Row): Page => ({
  id: r.id,
  campaignId: r.campaign_id,
  kind: (PAGE_KINDS as readonly string[]).includes(r.kind) ? (r.kind as PageKind) : 'note',
  title: r.title,
  body: r.body,
  tags: r.tags ?? [],
  visibleToPlayers: r.visible_to_players,
  folderId: r.folder_id,
  sessionNo: r.session_no,
  realDate: r.real_date,
  ingameDay: r.ingame_day,
  attendees: r.attendees ?? [],
  legacyDate: r.ingame_date,
  updatedAt: r.updated_at,
});

function toRow(f: Partial<PageFields>) {
  const row: Record<string, unknown> = {};
  if (f.kind !== undefined) row.kind = f.kind;
  if (f.title !== undefined) row.title = f.title.trim();
  if (f.body !== undefined) row.body = f.body;
  if (f.tags !== undefined) row.tags = cleanTags(f.tags);
  if (f.visibleToPlayers !== undefined) row.visible_to_players = f.visibleToPlayers;
  if (f.folderId !== undefined) row.folder_id = f.folderId;
  if (f.sessionNo !== undefined) row.session_no = f.sessionNo;
  if (f.realDate !== undefined) row.real_date = f.realDate || null;
  if (f.ingameDay !== undefined) row.ingame_day = f.ingameDay;
  if (f.attendees !== undefined) row.attendees = f.attendees;
  return row;
}

/** Tags are trimmed, lower-cased and unique. */
export const cleanTags = (tags: readonly string[]) => [
  ...new Set(tags.map(t => t.trim().toLowerCase()).filter(t => t.length > 0 && t.length <= 40)),
];

function checkTitle(title: string | undefined) {
  if (title === undefined) return;
  const t = title.trim();
  if (t.length < 1 || t.length > 200) throw new DataError('validation', 'Give it a title of 1 to 200 characters.');
}

/** The server's message for a name clash ("An entity in this campaign is already called …"), or a general one. */
function nameClash(error: unknown): never {
  const e = error as { code?: string; message?: string };
  if (e?.code === '23505') {
    throw new DataError(
      'validation',
      e.message && /already called/.test(e.message)
        ? `${e.message}. Page titles and entity names must differ, so a [[link]] finds one.`
        : 'Another page or entity already has that name.',
    );
  }
  throw toDataError(error);
}

// PAGES ------------------------------------------------------------------------------------------------------

/** Pages, newest first. With includeHidden false the request asks only for shared ones. */
export async function listPages(campaignId: string, options: { includeHidden: boolean }): Promise<Page[]> {
  let query = supabase.from('pages').select(COLUMNS).eq('campaign_id', campaignId);
  if (!options.includeHidden) query = query.eq('visible_to_players', true);
  const { data, error } = await query.order('updated_at', { ascending: false });
  if (error) throw toDataError(error);
  return ((data ?? []) as Row[]).map(toPage);
}

/** DM only. */
export async function createPage(campaignId: string, fields: Partial<PageFields> & { title: string }): Promise<Page> {
  checkTitle(fields.title);
  const { data, error } = await supabase
    .from('pages')
    .insert({ campaign_id: campaignId, ...toRow(fields) } as never)
    .select(COLUMNS)
    .single();
  if (error) nameClash(error);
  return toPage(data as Row);
}

/**
 * DM only: saves changes to a page, but only if nobody saved it since `expectedUpdatedAt`. Otherwise throws a
 * PageConflict carrying the saved version.
 */
export async function savePage(id: string, fields: Partial<PageFields>, expectedUpdatedAt: string): Promise<Page> {
  checkTitle(fields.title);
  const { data, error } = await supabase
    .from('pages')
    .update(toRow(fields) as never)
    .eq('id', id)
    .eq('updated_at', expectedUpdatedAt)
    .select(COLUMNS);
  if (error) nameClash(error);
  const rows = (data ?? []) as Row[];
  if (rows.length === 1) return toPage(rows[0]);
  const now = await supabase.from('pages').select('title, body, updated_at').eq('id', id).maybeSingle();
  if (now.error) throw toDataError(now.error);
  if (!now.data) throw new DataError('not-found', 'That page is gone: it may have been deleted.');
  const current = now.data as { title: string; body: string; updated_at: string };
  throw new PageConflict({ body: current.body, updatedAt: current.updated_at, title: current.title });
}

/** DM only. */
export async function deletePage(id: string): Promise<void> {
  const { error } = await supabase.from('pages').delete().eq('id', id);
  if (error) throw toDataError(error);
}

/** DM only: appends a quoted block to a session log, at the end, in one step on the server. */
export async function appendToSession(pageId: string, text: string): Promise<void> {
  const t = text.trim();
  if (!t || t.length > 4000) throw new DataError('validation', 'Add 1 to 4000 characters.');
  const { error } = await supabase.rpc('append_to_session', { p_page: pageId, p_text: t });
  if (error) throw toDataError(error);
}

// DM BOXES ---------------------------------------------------------------------------------------------------

/** DM only: the DM box of a page (empty when there is none). */
export async function getPageSecret(pageId: string): Promise<string> {
  const { data, error } = await supabase.from('page_secrets').select('body').eq('page_id', pageId).maybeSingle();
  if (error) throw toDataError(error);
  return (data as { body: string } | null)?.body ?? '';
}

/** DM only: sets a page's DM box; an empty one is removed. */
export async function savePageSecret(pageId: string, body: string): Promise<void> {
  const { error } = body.trim()
    ? await supabase.from('page_secrets').upsert({ page_id: pageId, body })
    : await supabase.from('page_secrets').delete().eq('page_id', pageId);
  if (error) throw toDataError(error);
}

// ENTITY PAGES -----------------------------------------------------------------------------------------------

export interface EntityPage {
  body: string;
  /** Null when the entity has no page yet. */
  updatedAt: string | null;
}

/** An entity's description (empty when it has none, or the reader cannot see the entity). */
export async function getEntityPage(entityId: string): Promise<EntityPage> {
  const { data, error } = await supabase
    .from('entity_pages')
    .select('body, updated_at')
    .eq('entity_id', entityId)
    .maybeSingle();
  if (error) throw toDataError(error);
  const row = data as { body: string; updated_at: string } | null;
  return { body: row?.body ?? '', updatedAt: row?.updated_at ?? null };
}

/** DM only: saves an entity's description unless it changed elsewhere since `expectedUpdatedAt` (null: new). */
export async function saveEntityPage(
  entityId: string,
  campaignId: string,
  body: string,
  expectedUpdatedAt: string | null,
): Promise<EntityPage> {
  const { data, error } =
    expectedUpdatedAt === null
      ? await supabase
          .from('entity_pages')
          .insert({ entity_id: entityId, campaign_id: campaignId, body })
          .select('body, updated_at')
      : await supabase
          .from('entity_pages')
          .update({ body })
          .eq('entity_id', entityId)
          .eq('updated_at', expectedUpdatedAt)
          .select('body, updated_at');
  if (error && error.code !== '23505') throw toDataError(error);
  const rows = (data ?? []) as { body: string; updated_at: string }[];
  if (!error && rows.length === 1) return { body: rows[0].body, updatedAt: rows[0].updated_at };
  const now = await getEntityPage(entityId);
  throw new PageConflict({ body: now.body, updatedAt: now.updatedAt ?? '' });
}

/** DM only. */
export async function getEntityPageSecret(entityId: string): Promise<string> {
  const { data, error } = await supabase
    .from('entity_page_secrets')
    .select('body')
    .eq('entity_id', entityId)
    .maybeSingle();
  if (error) throw toDataError(error);
  return (data as { body: string } | null)?.body ?? '';
}

/** DM only: an empty box is removed. */
export async function saveEntityPageSecret(entityId: string, body: string): Promise<void> {
  const { error } = body.trim()
    ? await supabase.from('entity_page_secrets').upsert({ entity_id: entityId, body })
    : await supabase.from('entity_page_secrets').delete().eq('entity_id', entityId);
  if (error) throw toDataError(error);
}

// FOLDERS (DM only) ------------------------------------------------------------------------------------------

export async function listPageFolders(campaignId: string): Promise<PageFolder[]> {
  const { data, error } = await supabase
    .from('folders')
    .select('id, name, parent_id')
    .eq('campaign_id', campaignId)
    .order('name');
  if (error) throw toDataError(error);
  return ((data ?? []) as { id: string; name: string; parent_id: string | null }[]).map(f => ({
    id: f.id,
    name: f.name,
    parentId: f.parent_id,
  }));
}

export async function createPageFolder(campaignId: string, name: string, parentId: string | null): Promise<PageFolder> {
  const n = name.trim();
  if (!n || n.length > 120) throw new DataError('validation', 'Give the folder a name of 1 to 120 characters.');
  const { data, error } = await supabase
    .from('folders')
    .insert({ campaign_id: campaignId, name: n, parent_id: parentId })
    .select('id, name, parent_id')
    .single();
  if (error) throw toDataError(error);
  const f = data as { id: string; name: string; parent_id: string | null };
  return { id: f.id, name: f.name, parentId: f.parent_id };
}

export async function deletePageFolder(id: string): Promise<void> {
  const { error } = await supabase.from('folders').delete().eq('id', id);
  if (error) throw toDataError(error);
}

// LINKS ------------------------------------------------------------------------------------------------------

/** Every name a [[link]] can find, among what the caller can read. */
export async function listLinkTargets(campaignId: string): Promise<LinkTarget[]> {
  const { data, error } = await supabase.rpc('link_targets', { p_campaign: campaignId });
  if (error) throw toDataError(error);
  return ((data ?? []) as { name: string; kind: string; id: string; subtype: string; map_id: string | null }[]).map(
    t => ({ name: t.name, kind: t.kind as LinkTargetKind, id: t.id, subtype: t.subtype, mapId: t.map_id }),
  );
}

export interface LinkRow {
  sourceKind: 'page' | 'entity';
  sourceId: string;
  targetName: string;
  targetKind: LinkTargetKind | null;
  targetId: string | null;
}

const LINK_COLUMNS = 'source_kind, source_id, target_name, target_kind, target_id';
const toLink = (r: {
  source_kind: string;
  source_id: string;
  target_name: string;
  target_kind: string | null;
  target_id: string | null;
}): LinkRow => ({
  sourceKind: r.source_kind as LinkRow['sourceKind'],
  sourceId: r.source_id,
  targetName: r.target_name,
  targetKind: r.target_kind as LinkTargetKind | null,
  targetId: r.target_id,
});

/** What links to this page, entity or pin (only links whose both ends the caller can read). */
export async function listBacklinks(targetId: string): Promise<LinkRow[]> {
  const { data, error } = await supabase.from('content_links').select(LINK_COLUMNS).eq('target_id', targetId);
  if (error) throw toDataError(error);
  return (data ?? []).map(toLink);
}

/** The links out of a page or entity page. */
export async function listLinksFrom(sourceKind: 'page' | 'entity', sourceId: string): Promise<LinkRow[]> {
  const { data, error } = await supabase
    .from('content_links')
    .select(LINK_COLUMNS)
    .eq('source_kind', sourceKind)
    .eq('source_id', sourceId);
  if (error) throw toDataError(error);
  return (data ?? []).map(toLink);
}
