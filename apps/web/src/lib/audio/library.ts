// P4-9: where the DM's music comes from. Files are read from the DM's own disk and played there; only an index (names,
// durations, scenes) and, where the browser has them, the folder handles are kept, in this browser's IndexedDB. Nothing
// in this file uses the network.
import { isAudioFile, type Playlist } from './playlist';

/** The parts of the File System Access API used here; TypeScript's own types leave out the permission calls. */
export interface FolderHandle {
  readonly kind: 'directory';
  readonly name: string;
  values(): AsyncIterable<FolderHandle | { readonly kind: 'file'; readonly name: string }>;
  getDirectoryHandle(name: string): Promise<FolderHandle>;
  getFileHandle(name: string): Promise<{ getFile(): Promise<File> }>;
  isSameEntry(other: FolderHandle): Promise<boolean>;
  queryPermission?(options: { mode: 'read' }): Promise<PermissionState>;
  requestPermission?(options: { mode: 'read' }): Promise<PermissionState>;
}

/** A playlist as it is stored: with its folder's handle, when the browser gives one. */
export interface StoredPlaylist extends Playlist {
  root: FolderHandle | null;
}

/**
 * Whether a playlist can be played now. ask: the browser wants the DM to allow the folder again. missing: this browser
 * cannot remember folders, so it has to be picked again.
 */
export type Access = 'ready' | 'ask' | 'missing';

export interface FoundFolder {
  rootName: string;
  path: string[];
  files: string[];
}

type Picker = (options: { mode: 'read'; id: string }) => Promise<FolderHandle>;
const picker = () => (window as unknown as { showDirectoryPicker?: Picker }).showDirectoryPicker;

export const canPickFolders = () => typeof picker() === 'function';

/** Asks for a folder; null when the DM closes the dialog. */
export async function pickFolder(): Promise<FolderHandle | null> {
  try {
    return await picker()!.call(window, { mode: 'read', id: 'dm-manager-music' });
  } catch (error) {
    if ((error as Error).name === 'AbortError') return null;
    throw error;
  }
}

const MAX_DEPTH = 6;

/** Every folder with audio files in it, starting at the one picked. */
export async function readFolder(root: FolderHandle): Promise<FoundFolder[]> {
  const found: FoundFolder[] = [];
  async function walk(folder: FolderHandle, path: string[]) {
    const files: string[] = [];
    const inside: FolderHandle[] = [];
    for await (const entry of folder.values()) {
      if (entry.kind === 'directory') inside.push(entry);
      else if (isAudioFile(entry.name)) files.push(entry.name);
    }
    if (files.length > 0) found.push({ rootName: root.name, path, files });
    if (path.length < MAX_DEPTH) for (const next of inside) await walk(next, [...path, next.name]);
  }
  await walk(root, []);
  return found;
}

export const LOOSE_FILES = 'My tracks';

/** The same from a file input: files picked as a folder carry their path, files picked one by one go together. */
export function groupFiles(files: readonly File[]): { folder: FoundFolder; files: Map<string, File> }[] {
  const groups = new Map<string, { folder: FoundFolder; files: Map<string, File> }>();
  for (const file of files) {
    if (!isAudioFile(file.name)) continue;
    const folders = file.webkitRelativePath ? file.webkitRelativePath.split('/').slice(0, -1) : [LOOSE_FILES];
    const key = folders.join('/');
    const group = groups.get(key) ?? {
      folder: { rootName: folders[0], path: folders.slice(1), files: [] },
      files: new Map<string, File>(),
    };
    groups.set(key, group);
    group.folder.files.push(file.name);
    group.files.set(file.name, file);
  }
  return [...groups.values()];
}

export async function accessTo(root: FolderHandle | null): Promise<Access> {
  if (!root) return 'missing';
  if (!root.queryPermission) return 'ready';
  return (await root.queryPermission({ mode: 'read' })) === 'granted' ? 'ready' : 'ask';
}

/** Must be called from a click: the browser shows its own question. */
export async function askAccess(root: FolderHandle): Promise<boolean> {
  return !root.requestPermission || (await root.requestPermission({ mode: 'read' })) === 'granted';
}

export async function fileFrom(root: FolderHandle, path: readonly string[], file: string): Promise<File> {
  let folder = root;
  for (const name of path) folder = await folder.getDirectoryHandle(name);
  return (await folder.getFileHandle(file)).getFile();
}

/** A track's length in seconds, or null if the browser cannot tell. */
export function measure(file: Blob): Promise<number | null> {
  return new Promise(resolve => {
    const url = URL.createObjectURL(file);
    const element = document.createElement('audio');
    const timer = setTimeout(() => done(null), 5000);
    function done(seconds: number | null) {
      clearTimeout(timer);
      element.onloadedmetadata = element.onerror = null;
      element.removeAttribute('src');
      URL.revokeObjectURL(url);
      resolve(seconds);
    }
    element.preload = 'metadata';
    element.onloadedmetadata = () => done(Number.isFinite(element.duration) ? element.duration : null);
    element.onerror = () => done(null);
    element.src = url;
  });
}

// THE INDEX -----------------------------------------------------------------------------------------------------------

export interface LibraryStore {
  list(userId: string): Promise<StoredPlaylist[]>;
  put(playlist: StoredPlaylist): Promise<void>;
  remove(id: string): Promise<void>;
}

const DATABASE = 'dm-manager-audio';
const PLAYLISTS = 'playlists';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(PLAYLISTS, { keyPath: 'id' }).createIndex('userId', 'userId');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(PLAYLISTS, mode);
      const request = work(transaction.objectStore(PLAYLISTS));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

/** The index in this browser, one person's playlists apart from another's. */
export const browserStore: LibraryStore = {
  list: userId => run('readonly', store => store.index('userId').getAll(userId) as IDBRequest<StoredPlaylist[]>),
  put: async playlist => void (await run('readwrite', store => store.put(playlist))),
  remove: async id => void (await run('readwrite', store => store.delete(id))),
};
