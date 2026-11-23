// P4-7: queries and mutations for the notes spread, entity pages and links.
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import {
  appendToSession,
  createPage,
  createPageFolder,
  deletePage,
  deletePageFolder,
  getEntityPage,
  getEntityPageSecret,
  getPageSecret,
  listBacklinks,
  listLinksFrom,
  listLinkTargets,
  listPageFolders,
  listPages,
  saveEntityPageSecret,
  savePageSecret,
  type Page,
  type PageFields,
} from '../data/pages';
import { targetIndex } from '../lib/wikiLinks';

export const pageKeys = {
  all: (campaignId: string) => ['campaigns', campaignId, 'notes'] as const,
  pages: (campaignId: string, includeHidden: boolean) =>
    ['campaigns', campaignId, 'notes', 'pages', { includeHidden }] as const,
  folders: (campaignId: string) => ['campaigns', campaignId, 'notes', 'folders'] as const,
  secret: (pageId: string) => ['pages', pageId, 'secret'] as const,
  targets: (campaignId: string) => ['campaigns', campaignId, 'link-targets'] as const,
  links: ['links'] as const,
  backlinks: (targetId: string) => ['links', 'to', targetId] as const,
  linksFrom: (kind: string, id: string) => ['links', 'from', kind, id] as const,
  entityPage: (entityId: string) => ['entity-pages', entityId] as const,
  entitySecret: (entityId: string) => ['entity-pages', entityId, 'secret'] as const,
};

/** After a save: pages, names and links may all have moved. */
export function invalidateNotes(client: QueryClient, campaignId: string) {
  void client.invalidateQueries({ queryKey: pageKeys.all(campaignId) });
  void client.invalidateQueries({ queryKey: pageKeys.targets(campaignId) });
  void client.invalidateQueries({ queryKey: pageKeys.links });
}

export const usePages = (campaignId: string, includeHidden: boolean) =>
  useQuery({
    queryKey: pageKeys.pages(campaignId, includeHidden),
    queryFn: () => listPages(campaignId, { includeHidden }),
    enabled: !!campaignId,
  });

export const usePageFolders = (campaignId: string, enabled: boolean) =>
  useQuery({
    queryKey: pageKeys.folders(campaignId),
    queryFn: () => listPageFolders(campaignId),
    enabled: enabled && !!campaignId,
  });

export const usePageSecret = (pageId: string | null, enabled: boolean) =>
  useQuery({
    queryKey: pageKeys.secret(pageId ?? ''),
    queryFn: () => getPageSecret(pageId!),
    enabled: enabled && !!pageId,
  });

/** The names [[links]] can find, and an index by name key. */
export function useLinkTargets(campaignId: string) {
  const query = useQuery({
    queryKey: pageKeys.targets(campaignId),
    queryFn: () => listLinkTargets(campaignId),
    enabled: !!campaignId,
    staleTime: 30_000,
  });
  const index = useMemo(() => targetIndex(query.data ?? []), [query.data]);
  return { ...query, index };
}

export const useBacklinks = (targetId: string | null) =>
  useQuery({
    queryKey: pageKeys.backlinks(targetId ?? ''),
    queryFn: () => listBacklinks(targetId!),
    enabled: !!targetId,
  });

export const useLinksFrom = (kind: 'page' | 'entity', sourceId: string | null) =>
  useQuery({
    queryKey: pageKeys.linksFrom(kind, sourceId ?? ''),
    queryFn: () => listLinksFrom(kind, sourceId!),
    enabled: !!sourceId,
  });

export function useCreatePage(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (fields: Partial<PageFields> & { title: string }) => createPage(campaignId, fields),
    onSuccess: () => invalidateNotes(client, campaignId),
  });
}

export function useDeletePage(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: deletePage,
    onSuccess: () => invalidateNotes(client, campaignId),
  });
}

export function useSavePageSecret(pageId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: string) => savePageSecret(pageId, body),
    onSuccess: (_, body) => client.setQueryData(pageKeys.secret(pageId), body),
  });
}

export function useAppendToSession(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ pageId, text }: { pageId: string; text: string }) => appendToSession(pageId, text),
    onSuccess: () => invalidateNotes(client, campaignId),
  });
}

/** The session logs, newest session first: where "Add to session log" writes. */
export function useSessionLogs(campaignId: string, enabled: boolean) {
  const pages = useQuery({
    queryKey: pageKeys.pages(campaignId, true),
    queryFn: () => listPages(campaignId, { includeHidden: true }),
    enabled: enabled && !!campaignId,
  });
  const sessions = useMemo(
    () =>
      (pages.data ?? [])
        .filter((p: Page) => p.kind === 'session')
        .sort((a, b) => (b.sessionNo ?? 0) - (a.sessionNo ?? 0) || b.updatedAt.localeCompare(a.updatedAt)),
    [pages.data],
  );
  return { ...pages, sessions };
}

export function useCreatePageFolder(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ name, parentId }: { name: string; parentId: string | null }) =>
      createPageFolder(campaignId, name, parentId),
    onSuccess: () => client.invalidateQueries({ queryKey: pageKeys.folders(campaignId) }),
  });
}

export function useDeletePageFolder(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: deletePageFolder,
    onSuccess: () => invalidateNotes(client, campaignId),
  });
}

export const useEntityPage = (entityId: string) =>
  useQuery({ queryKey: pageKeys.entityPage(entityId), queryFn: () => getEntityPage(entityId) });

export const useEntityPageSecret = (entityId: string, enabled: boolean) =>
  useQuery({
    queryKey: pageKeys.entitySecret(entityId),
    queryFn: () => getEntityPageSecret(entityId),
    enabled,
  });

export function useSaveEntityPageSecret(entityId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: string) => saveEntityPageSecret(entityId, body),
    onSuccess: (_, body) => client.setQueryData(pageKeys.entitySecret(entityId), body),
  });
}
