import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { MAIN_SET, PRODUCT_IMAGES, skuKey, skuSources } from './listing-images';
import { PARENT_GROUP, imageFolderIndex, parentsQuery } from './listing-images.server';
import { ALL_SKUS, BULK_PAGE, COMMON_CATALOG, COMMON_FIRM, batches, compareImages, matchFolders, type BulkFinish, type BulkPage, type BulkStart, type BulkTotals, type RegisteredImage, type ScannedImage, type SyncFailure, type SyncItem, type SyncResult, type SyncStatus } from './listing-image-sync';

const BASE = 'https://connector-gateway.lovable.dev/google_drive/drive/v3';
const FOLDER = 'application/vnd.google-apps.folder';
const MAX_ATTEMPTS = 3;
const STALE_MS = 5 * 60_000;
// A "Sync all" run is many short requests from the browser; a closed tab frees the lock after this long.
const BULK_STALE_MS = 15 * 60_000;
const REGISTERED = 'drive_file_id,firm,catalog,folder_id,name,modified_time,status';
type Client = SupabaseClient<Database>;
type DriveFile = { id: string; name: string; mimeType: string; modifiedTime?: string; parents?: string[] };
type Meter = { requests: number; wait: (ms: number) => Promise<void> };
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const message = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

// Metadata only: originals are never downloaded to detect changes. Temporary Drive errors retry up to 3 times.
async function drive(path: string, meter: Meter) {
  const key = process.env['LOVABLE_API_KEY'], connection = process.env['GOOGLE_DRIVE_API_KEY'];
  if (!key || !connection) throw new Error('Google Drive is not connected');
  for (let attempt = 1; ; attempt += 1) {
    meter.requests += 1;
    const response = await fetch(`${BASE}${path}`, { headers: { Authorization: `Bearer ${key}`, 'X-Connection-Api-Key': connection } });
    if (response.ok) return response;
    const body = await response.text();
    const temporary = response.status === 429 || response.status >= 500;
    if (!temporary || attempt >= MAX_ATTEMPTS) {
      console.error(`Drive image sync failed [${response.status}]: ${body}`);
      throw new Error(`Google Drive request failed [${response.status}]`);
    }
    await meter.wait(500 * 2 ** (attempt - 1));
  }
}
/** Photos (and optionally folders) directly inside the given folders, one Drive query per group of folders. */
async function list(folderIds: string[], withFolders: boolean, meter: Meter) {
  const files: DriveFile[] = [];
  const kinds = withFolders ? `(mimeType contains 'image/' or mimeType='${FOLDER}')` : `mimeType contains 'image/'`;
  for (let start = 0; start < folderIds.length; start += PARENT_GROUP) {
    let token: string | undefined;
    do {
      const query = new URLSearchParams({ q: `${parentsQuery(folderIds.slice(start, start + PARENT_GROUP))} and trashed=false and ${kinds}`, fields: 'nextPageToken,files(id,name,mimeType,modifiedTime,parents)', pageSize: '1000', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' });
      if (token) query.set('pageToken', token);
      const result = await (await drive(`/files?${query}`, meter)).json() as { files?: DriveFile[]; nextPageToken?: string };
      files.push(...(result.files ?? []));
      token = result.nextPageToken;
    } while (token);
  }
  return files;
}
type SkuFolder = { id: string; sku: string };
/** One firm's SKU folders (plus their one-level catalog subfolders), or COMMON SKU folders (photos only). */
async function scanFolders(firm: string, skuFolders: SkuFolder[], meter: Meter): Promise<ScannedImage[]> {
  const skuOf = new Map(skuFolders.map(item => [item.id, item.sku]));
  const parentOf = (file: DriveFile, known: Map<string, unknown>) => file.parents?.find(id => known.has(id));
  const images: ScannedImage[] = [];
  const add = (file: DriveFile, sku: string, catalog: string, folderId: string) => images.push({ id: file.id, name: file.name, mimeType: file.mimeType, modifiedTime: file.modifiedTime ?? null, sku, firm, catalog, folderId });
  const common = firm === COMMON_FIRM;
  const subs = new Map<string, { sku: string; catalog: string }>();
  for (const file of await list([...skuOf.keys()], !common, meter)) {
    const folderId = parentOf(file, skuOf), sku = folderId ? skuOf.get(folderId) : undefined;
    if (!folderId || !sku) continue;
    if (file.mimeType === FOLDER) subs.set(file.id, { sku, catalog: file.name.trim() || 'Catalog' });
    else add(file, sku, common ? COMMON_CATALOG : MAIN_SET, folderId);
  }
  // One level only: a subfolder is a separate catalog's own photos.
  for (const file of subs.size ? await list([...subs.keys()], false, meter) : []) {
    const folderId = parentOf(file, subs), sub = folderId ? subs.get(folderId) : undefined;
    if (folderId && sub) add(file, sub.sku, sub.catalog, folderId);
  }
  return images;
}
async function readAll<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if ((data ?? []).length < 1000) return rows;
  }
}
type Diff = ReturnType<typeof compareImages>;
/** Saves a comparison. Nothing is ever deleted: a missing photo is only flagged. */
async function applyDiff(supabase: Client, diff: Diff, failures: SyncFailure[]) {
  const now = new Date().toISOString();
  const row = (file: ScannedImage) => ({ drive_file_id: file.id, sku: file.sku, firm: file.firm, catalog: file.catalog, folder_id: file.folderId, name: file.name, mime_type: file.mimeType, modified_time: file.modifiedTime, status: 'active', last_seen_at: now });
  let failedRows = 0;
  // New photos: an already registered file ID is skipped by the database, so a repeat can never duplicate.
  for (const batch of batches(diff.insert)) {
    const saved = await supabase.from('listing_images').upsert(batch.map(row), { onConflict: 'drive_file_id', ignoreDuplicates: true });
    if (saved.error) { failedRows += batch.length; failures.push({ scope: `${batch.length} new photos`, message: saved.error.message }); }
  }
  for (const batch of batches(diff.update)) {
    const saved = await supabase.from('listing_images').upsert(batch.map(row), { onConflict: 'drive_file_id' });
    if (saved.error) { failedRows += batch.length; failures.push({ scope: `${batch.length} changed photos`, message: saved.error.message }); }
  }
  // Missing photos are only flagged; the record stays until staff decide.
  for (const batch of batches(diff.missing)) {
    const saved = await supabase.from('listing_images').update({ status: 'missing' }).in('drive_file_id', batch.map(item => item.drive_file_id));
    if (saved.error) { failedRows += batch.length; failures.push({ scope: `${batch.length} missing photos`, message: saved.error.message }); }
  }
  return failedRows;
}
const empty = { added: 0, updated: 0, unchanged: 0, missing: 0 };

/** Sync of one Master SKU, from the Listing Kit. */
export async function syncSkuImages(supabase: Client, email: string | null, requested: string, wait: (ms: number) => Promise<void> = pause): Promise<SyncResult> {
  const started = Date.now(), meter: Meter = { requests: 0, wait };
  const result = (status: SyncResult['status'], extra: Partial<SyncResult> = {}): SyncResult => ({ status, counts: empty, items: [], failures: [], apiRequests: meter.requests, durationMs: Date.now() - started, finishedAt: new Date().toISOString(), ...extra });
  const master = await supabase.from('master_skus').select('code').eq('code', requested).limit(1);
  const sku = master.data?.[0]?.code;
  if (master.error || !sku) throw new Error(`${requested} is not a Master SKU`);
  // A run that never finished (closed tab, server stop) must not block the next one for ever.
  await supabase.from('listing_image_syncs').update({ status: 'failed', error: 'Interrupted before finishing', finished_at: new Date().toISOString() }).eq('sku', sku).eq('status', 'running').lt('started_at', new Date(started - STALE_MS).toISOString());
  // The database allows one running sync per SKU, so a second click cannot start another.
  const run = await supabase.from('listing_image_syncs').insert({ sku, started_by_email: email }).select('id').single();
  if (run.error) {
    if (run.error.code === '23505') return result('busy');
    throw new Error(`Could not start the sync: ${run.error.message}`);
  }
  const runId = run.data.id;
  const finish = async (status: 'success' | 'failed' | 'cancelled', out: SyncResult, error: string | null = null) => {
    await supabase.from('listing_image_syncs').update({ status, error, finished_at: out.finishedAt, new_count: out.counts.added, updated_count: out.counts.updated, unchanged_count: out.counts.unchanged, missing_count: out.counts.missing, failed_count: out.failures.length, api_requests: out.apiRequests, duration_ms: out.durationMs }).eq('id', runId);
    return out;
  };
  const cancelled = async () => Boolean((await supabase.from('listing_image_syncs').select('cancel_requested').eq('id', runId).maybeSingle()).data?.cancel_requested);
  try {
    const found: ScannedImage[] = [], failures: SyncFailure[] = [], unread = new Set<string>();
    if (await cancelled()) return await finish('cancelled', result('cancelled'));
    // Folders are found fresh from Drive on every sync: every firm folder that holds this SKU's folder, then COMMON.
    const { firms, commonSkuFolderId } = skuSources(await imageFolderIndex(path => drive(path, meter)), sku);
    const sources = [...firms.map(item => ({ firm: item.firm, skuFolderId: item.skuFolderId })), ...(commonSkuFolderId ? [{ firm: COMMON_FIRM, skuFolderId: commonSkuFolderId }] : [])];
    // One folder group after another: never a burst of parallel Drive requests.
    for (const source of sources) {
      if (await cancelled()) return await finish('cancelled', result('cancelled'));
      try { found.push(...await scanFolders(source.firm, [{ id: source.skuFolderId, sku }], meter)); }
      catch (error) { unread.add(source.firm); failures.push({ scope: `${source.firm} / ${sku}`, message: message(error, 'Folder could not be read') }); }
    }
    const existing = await supabase.from('listing_images').select(REGISTERED).eq('sku', sku);
    if (existing.error) throw new Error(`Could not read the registered photos: ${existing.error.message}`);
    const diff = compareImages(existing.data as RegisteredImage[], found, unread);
    if (await cancelled()) return await finish('cancelled', result('cancelled'));
    const failedRows = await applyDiff(supabase, diff, failures);
    const out = result(failures.length ? 'failed' : 'success', { counts: diff.counts, items: diff.items, failures });
    return await finish(out.status === 'success' ? 'success' : 'failed', out, failures.length ? `${failures.length} failed item(s), ${failedRows} unsaved photo(s)` : null);
  } catch (error) {
    const text = message(error, 'Sync failed');
    return await finish('failed', result('failed', { failures: [{ scope: 'Sync', message: text }] }), text);
  }
}
export async function cancelSkuSync(supabase: Client, sku: string) {
  const { data, error } = await supabase.from('listing_image_syncs').update({ cancel_requested: true }).eq('sku', sku).eq('status', 'running').select('id');
  if (error) throw new Error(`Could not cancel the sync: ${error.message}`);
  return { cancelled: data.length > 0 };
}
/** `sku` is ALL_SKUS for the "Sync all" status. */
export async function syncStatus(supabase: Client, sku: string): Promise<SyncStatus> {
  const all = sku === ALL_SKUS;
  const images = (status?: string) => {
    let query = supabase.from('listing_images').select('drive_file_id', { count: 'exact', head: true });
    if (!all) query = query.eq('sku', sku);
    return status ? query.eq('status', status) : query;
  };
  const [last, running, registered, missing] = await Promise.all([
    // A successful "Sync all" covers every SKU, so it also counts as that SKU's last sync.
    supabase.from('listing_image_syncs').select('finished_at').in('sku', all ? [ALL_SKUS] : [sku, ALL_SKUS]).eq('status', 'success').order('finished_at', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('listing_image_syncs').select('id').eq('sku', sku).eq('status', 'running').gte('started_at', new Date(Date.now() - (all ? BULK_STALE_MS : STALE_MS)).toISOString()).limit(1),
    images(), images('missing'),
  ]);
  const failed = last.error ?? running.error ?? registered.error ?? missing.error;
  if (failed) throw new Error(`Could not read the sync status: ${failed.message}`);
  return { running: (running.data ?? []).length > 0, lastSuccessAt: last.data?.finished_at ?? null, registered: registered.count ?? 0, missing: missing.count ?? 0 };
}

/** Step 1 of "Sync all": takes the lock and names the firm folders (COMMON last) the browser then walks page by page. */
export async function startBulkSync(supabase: Client, email: string | null, wait: (ms: number) => Promise<void> = pause): Promise<BulkStart> {
  const meter: Meter = { requests: 0, wait };
  await supabase.from('listing_image_syncs').update({ status: 'failed', error: 'Interrupted before finishing', finished_at: new Date().toISOString() }).eq('sku', ALL_SKUS).eq('status', 'running').lt('started_at', new Date(Date.now() - BULK_STALE_MS).toISOString());
  const run = await supabase.from('listing_image_syncs').insert({ sku: ALL_SKUS, started_by_email: email }).select('id').single();
  if (run.error) {
    if (run.error.code === '23505') return { status: 'busy' };
    throw new Error(`Could not start the sync: ${run.error.message}`);
  }
  try {
    const query = new URLSearchParams({ q: `'${PRODUCT_IMAGES.rootFolderId}' in parents and mimeType='${FOLDER}' and trashed=false`, fields: 'files(id,name)', pageSize: '1000', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' });
    const top = ((await (await drive(`/files?${query}`, meter)).json()) as { files?: { id: string; name: string }[] }).files ?? [];
    const firms = top.filter(item => item.id !== PRODUCT_IMAGES.commonFolderId).map(item => ({ firm: item.name.trim(), folderId: item.id })).sort((a, b) => a.firm.localeCompare(b.firm));
    if (top.some(item => item.id === PRODUCT_IMAGES.commonFolderId)) firms.push({ firm: COMMON_FIRM, folderId: PRODUCT_IMAGES.commonFolderId });
    return { status: 'started', runId: run.data.id, firms, apiRequests: meter.requests };
  } catch (error) {
    const text = message(error, 'Sync failed');
    await supabase.from('listing_image_syncs').update({ status: 'failed', error: text, finished_at: new Date().toISOString(), api_requests: meter.requests }).eq('id', run.data.id);
    throw new Error(text);
  }
}
const runningRun = async (supabase: Client, runId: string) => {
  const { data } = await supabase.from('listing_image_syncs').select('status,cancel_requested,started_at').eq('id', runId).eq('sku', ALL_SKUS).maybeSingle();
  return data && data.status === 'running' && !data.cancel_requested ? data : null;
};
/** Step 2: one page of a firm's SKU folders. Drive itself names the folders, so nothing the browser sends is trusted beyond the firm folder, which is rechecked. */
export async function syncBulkPage(supabase: Client, input: { runId: string; firmFolderId: string; pageToken: string | null }, wait: (ms: number) => Promise<void> = pause): Promise<BulkPage> {
  const meter: Meter = { requests: 0, wait };
  const page = (status: BulkPage['status'], extra: Partial<BulkPage> = {}): BulkPage => ({ status, nextPageToken: null, skuFolders: 0, unmatched: [], counts: empty, items: [], failures: [], apiRequests: meter.requests, ...extra });
  if (!await runningRun(supabase, input.runId)) return page('stopped');
  const folder = await (await drive(`/files/${encodeURIComponent(input.firmFolderId)}?fields=id,name,parents,trashed&supportsAllDrives=true`, meter)).json() as { id: string; name: string; parents?: string[]; trashed?: boolean };
  if (folder.trashed || !folder.parents?.includes(PRODUCT_IMAGES.rootFolderId)) throw new Error('This folder is not a firm folder inside PRODUCT IMAGE');
  const firm = folder.id === PRODUCT_IMAGES.commonFolderId ? COMMON_FIRM : folder.name.trim();
  const query = new URLSearchParams({ q: `'${folder.id}' in parents and mimeType='${FOLDER}' and trashed=false`, fields: 'nextPageToken,files(id,name)', pageSize: String(BULK_PAGE), supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' });
  if (input.pageToken) query.set('pageToken', input.pageToken);
  const listed = await (await drive(`/files?${query}`, meter)).json() as { files?: { id: string; name: string }[]; nextPageToken?: string };
  const masters = await readAll<{ code: string }>((from, to) => supabase.from('master_skus').select('code').order('code').range(from, to));
  const { matched, unmatched } = matchFolders(listed.files ?? [], masters.map(item => item.code));
  const failures: SyncFailure[] = [], unread = new Set<string>();
  let found: ScannedImage[] = [];
  try { found = await scanFolders(firm, matched.map(item => ({ id: item.folder.id, sku: item.sku })), meter); }
  catch (error) { unread.add(firm); failures.push({ scope: `${firm} · ${matched.length} SKU folders`, message: message(error, 'Folders could not be read') }); }
  const skus = [...new Set(matched.map(item => item.sku))];
  // This firm's registered photos of the SKUs on this page, plus any scanned photo registered elsewhere (moved from another firm or SKU).
  const registered = skus.length ? await readAll<RegisteredImage>((from, to) => supabase.from('listing_images').select(REGISTERED).eq('firm', firm).in('sku', skus).order('drive_file_id').range(from, to)) : [];
  const known = new Set(registered.map(row => row.drive_file_id));
  for (const batch of batches(found.map(file => file.id).filter(id => !known.has(id)))) {
    const { data, error } = await supabase.from('listing_images').select(REGISTERED).in('drive_file_id', batch);
    if (error) throw new Error(`Could not read the registered photos: ${error.message}`);
    registered.push(...(data as RegisteredImage[]));
  }
  const diff = compareImages(registered, found, unread);
  await applyDiff(supabase, diff, failures);
  return page('ok', { nextPageToken: listed.nextPageToken ?? null, skuFolders: matched.length, unmatched: unmatched.map(item => ({ firm, name: item.name.trim() })), counts: diff.counts, items: diff.items, failures });
}
/** Step 3: after every page was read, photos whose whole SKU folder is gone are flagged missing, then the run is closed. */
export async function finishBulkSync(supabase: Client, input: { runId: string; outcome: 'complete' | 'cancelled' | 'failed'; totals: BulkTotals; durationMs: number }, wait: (ms: number) => Promise<void> = pause): Promise<BulkFinish> {
  const meter: Meter = { requests: 0, wait };
  const failures: SyncFailure[] = [], items: SyncItem[] = [];
  let missing = 0;
  const running = await runningRun(supabase, input.runId);
  if (running && input.outcome === 'complete') {
    try {
      const index = await imageFolderIndex(path => drive(path, meter));
      const firmOf = new Map([...index.firms.map(item => [item.folderId, item.firm] as const), [PRODUCT_IMAGES.commonFolderId as string, COMMON_FIRM] as const]);
      const present = new Set(index.folders.map(item => `${firmOf.get(item.parentId)}\n${skuKey(item.name)}`));
      const active = await readAll<{ drive_file_id: string; sku: string; firm: string; catalog: string; name: string }>((from, to) => supabase.from('listing_images').select('drive_file_id,sku,firm,catalog,name').eq('status', 'active').order('drive_file_id').range(from, to));
      const orphans = active.filter(row => !present.has(`${row.firm}\n${skuKey(row.sku)}`));
      for (const batch of batches(orphans)) {
        const saved = await supabase.from('listing_images').update({ status: 'missing' }).in('drive_file_id', batch.map(item => item.drive_file_id));
        if (saved.error) { failures.push({ scope: `${batch.length} missing photos`, message: saved.error.message }); continue; }
        missing += batch.length;
        items.push(...batch.map(row => ({ id: row.drive_file_id, name: row.name, firm: row.firm, catalog: row.catalog, change: 'missing' as const, detail: `${row.sku} folder not found` })));
      }
    } catch (error) { failures.push({ scope: 'Removed SKU folders', message: message(error, 'Could not be checked') }); }
  }
  const failed = input.totals.failed + failures.length;
  const status: BulkFinish['status'] = input.outcome === 'cancelled' || !running ? 'cancelled' : input.outcome === 'failed' || failed > 0 ? 'failed' : 'success';
  const finishedAt = new Date().toISOString();
  await supabase.from('listing_image_syncs').update({ status, error: failed ? `${failed} failed item(s)` : null, finished_at: finishedAt, new_count: input.totals.added, updated_count: input.totals.updated, unchanged_count: input.totals.unchanged, missing_count: input.totals.missing + missing, failed_count: failed, api_requests: input.totals.apiRequests + meter.requests, duration_ms: input.durationMs }).eq('id', input.runId).eq('sku', ALL_SKUS).eq('status', 'running');
  return { status, missing, items, failures, apiRequests: meter.requests, finishedAt };
}
