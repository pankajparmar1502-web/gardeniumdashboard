import { skuKey } from './listing-images';

// Pure comparison between the photos registered for a SKU and what Google Drive holds now.
// The Drive file ID is the identity: the same file is never registered twice and nothing is ever deleted.
export const COMMON_FIRM = 'COMMON';
export const COMMON_CATALOG = 'Common photos';
export const SYNC_BATCH = 100;
export type ScannedImage = { id: string; name: string; mimeType: string; modifiedTime: string | null; sku: string; firm: string; catalog: string; folderId: string };
export type RegisteredImage = { drive_file_id: string; firm: string; catalog: string; folder_id: string; name: string; modified_time: string | null; status: string };
export type SyncChange = 'new' | 'renamed' | 'moved' | 'changed' | 'restored' | 'missing';
export type SyncItem = { id: string; name: string; firm: string; catalog: string; change: SyncChange; detail?: string };
export type SyncCounts = { added: number; updated: number; unchanged: number; missing: number };
const sameTime = (a: string | null, b: string | null) => (a ? Date.parse(a) : 0) === (b ? Date.parse(b) : 0);
/**
 * `unreadFirms` are firms whose folders could not be read in this run (a Drive error):
 * their registered photos are left untouched, so a temporary error never marks a photo missing.
 */
export function compareImages(registered: RegisteredImage[], scanned: ScannedImage[], unreadFirms: ReadonlySet<string>) {
  const known = new Map(registered.map(row => [row.drive_file_id, row]));
  const seen = new Map<string, ScannedImage>();
  for (const file of scanned) if (!seen.has(file.id)) seen.set(file.id, file);
  const insert: ScannedImage[] = [], update: ScannedImage[] = [], missing: RegisteredImage[] = [], items: SyncItem[] = [];
  let unchanged = 0;
  for (const file of seen.values()) {
    const row = known.get(file.id);
    const base = { id: file.id, name: file.name, firm: file.firm, catalog: file.catalog };
    if (!row) { insert.push(file); items.push({ ...base, change: 'new' }); continue; }
    const moved = row.folder_id !== file.folderId || row.firm !== file.firm || row.catalog !== file.catalog;
    const renamed = row.name !== file.name;
    const change: SyncChange | null = moved ? 'moved' : renamed ? 'renamed' : row.status !== 'active' ? 'restored' : !sameTime(row.modified_time, file.modifiedTime) ? 'changed' : null;
    if (!change) { unchanged += 1; continue; }
    update.push(file);
    items.push({ ...base, change, ...(moved ? { detail: `from ${row.firm} / ${row.catalog}` } : renamed ? { detail: `was ${row.name}` } : {}) });
  }
  for (const row of registered) {
    if (seen.has(row.drive_file_id) || unreadFirms.has(row.firm)) continue;
    // Already reported as missing in an earlier run: keep counting it, without another write.
    if (row.status === 'active') missing.push(row);
    items.push({ id: row.drive_file_id, name: row.name, firm: row.firm, catalog: row.catalog, change: 'missing' });
  }
  const counts: SyncCounts = { added: insert.length, updated: update.length, unchanged, missing: items.filter(item => item.change === 'missing').length };
  return { insert, update, missing, items, counts };
}
export const batches = <T,>(rows: T[], size = SYNC_BATCH) => Array.from({ length: Math.ceil(rows.length / size) }, (_, index) => rows.slice(index * size, index * size + size));
export type SyncFailure = { scope: string; message: string };
export type SyncResult = {
  status: 'success' | 'failed' | 'cancelled' | 'busy';
  counts: SyncCounts; items: SyncItem[]; failures: SyncFailure[];
  apiRequests: number; durationMs: number; finishedAt: string;
};
export type SyncStatus = { running: boolean; lastSuccessAt: string | null; registered: number; missing: number };
// "Sync all": the browser walks every firm folder page by page so no single request has to read the whole Drive.
export const ALL_SKUS = '* ALL SKUS *';
export const BULK_PAGE = 100;
export type BulkFirm = { firm: string; folderId: string };
export type BulkStart = { status: 'busy' } | { status: 'started'; runId: string; firms: BulkFirm[]; apiRequests: number };
export type UnmatchedFolder = { firm: string; name: string };
export type BulkPage = {
  status: 'ok' | 'stopped';
  nextPageToken: string | null; skuFolders: number; unmatched: UnmatchedFolder[];
  counts: SyncCounts; items: SyncItem[]; failures: SyncFailure[]; apiRequests: number;
};
export type BulkTotals = { skuFolders: number; added: number; updated: number; unchanged: number; missing: number; failed: number; apiRequests: number };
export type BulkFinish = { status: 'success' | 'failed' | 'cancelled'; missing: number; items: SyncItem[]; failures: SyncFailure[]; apiRequests: number; finishedAt: string };
/** Master SKU for a Drive folder name, case and spacing ignored. */
export function matchFolders<T extends { name: string }>(folders: T[], masterCodes: string[]) {
  const codes = new Map(masterCodes.map(code => [skuKey(code), code]));
  const matched: { folder: T; sku: string }[] = [], unmatched: T[] = [];
  for (const folder of folders) {
    const sku = codes.get(skuKey(folder.name));
    if (sku) matched.push({ folder, sku }); else unmatched.push(folder);
  }
  return { matched, unmatched };
}
