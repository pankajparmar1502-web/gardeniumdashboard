import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { IMAGE_TRIAL, MAIN_SET } from './listing-images';
import { trialFirms } from './listing-images.server';
import { COMMON_CATALOG, COMMON_FIRM, batches, compareImages, type RegisteredImage, type ScannedImage, type SyncFailure, type SyncResult, type SyncStatus } from './listing-image-sync';

const BASE = 'https://connector-gateway.lovable.dev/google_drive/drive/v3';
const FOLDER = 'application/vnd.google-apps.folder';
const MAX_ATTEMPTS = 3;
const STALE_MS = 5 * 60_000;
type Client = SupabaseClient<Database>;
type DriveFile = { id: string; name: string; mimeType: string; modifiedTime?: string };
type Meter = { requests: number; wait: (ms: number) => Promise<void> };
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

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
async function list(folderId: string, withFolders: boolean, meter: Meter) {
  const files: DriveFile[] = [];
  const kinds = withFolders ? `(mimeType contains 'image/' or mimeType='${FOLDER}')` : `mimeType contains 'image/'`;
  let token: string | undefined;
  do {
    const query = new URLSearchParams({ q: `'${folderId}' in parents and trashed=false and ${kinds}`, fields: 'nextPageToken,files(id,name,mimeType,modifiedTime)', pageSize: '1000', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' });
    if (token) query.set('pageToken', token);
    const result = await (await drive(`/files?${query}`, meter)).json() as { files?: DriveFile[]; nextPageToken?: string };
    files.push(...(result.files ?? []));
    token = result.nextPageToken;
  } while (token);
  return files;
}
async function inPlace(folderId: string, parentId: string, meter: Meter) {
  const folder = await (await drive(`/files/${folderId}?fields=id,parents,trashed&supportsAllDrives=true`, meter)).json() as { parents?: string[]; trashed?: boolean };
  return !folder.trashed && Boolean(folder.parents?.includes(parentId));
}
const scanned = (firm: string, catalog: string, folderId: string) => (file: DriveFile): ScannedImage => ({ id: file.id, name: file.name, mimeType: file.mimeType, modifiedTime: file.modifiedTime ?? null, firm, catalog, folderId });
/** One firm's SKU folder (plus its one-level catalog subfolders), or the COMMON SKU folder. */
async function scanSource(firm: string, parentId: string, skuFolderId: string, meter: Meter): Promise<ScannedImage[]> {
  // A moved or removed folder holds no photos for this SKU any more; its registered photos are reported missing.
  if (!await inPlace(skuFolderId, parentId, meter)) return [];
  if (firm === COMMON_FIRM) return (await list(skuFolderId, false, meter)).map(scanned(firm, COMMON_CATALOG, skuFolderId));
  const top = await list(skuFolderId, true, meter);
  const images = top.filter(file => file.mimeType !== FOLDER).map(scanned(firm, MAIN_SET, skuFolderId));
  for (const sub of top.filter(file => file.mimeType === FOLDER)) images.push(...(await list(sub.id, false, meter)).map(scanned(firm, sub.name.trim() || 'Catalog', sub.id)));
  return images;
}
// Every firm folder that holds the SKU folder, then the COMMON folder.
async function sources(meter: Meter) {
  const { firms } = await trialFirms(path => drive(path, meter));
  return [...firms.map(item => ({ firm: item.firm, parentId: item.firmFolderId, skuFolderId: item.skuFolderId })), { firm: COMMON_FIRM, parentId: IMAGE_TRIAL.common.folderId as string, skuFolderId: IMAGE_TRIAL.common.skuFolderId as string }];
}
const empty = { added: 0, updated: 0, unchanged: 0, missing: 0 };

export async function syncTrialImages(supabase: Client, email: string | null, wait: (ms: number) => Promise<void> = pause): Promise<SyncResult> {
  const sku = IMAGE_TRIAL.sku, started = Date.now(), meter: Meter = { requests: 0, wait };
  const result = (status: SyncResult['status'], extra: Partial<SyncResult> = {}): SyncResult => ({ status, counts: empty, items: [], failures: [], apiRequests: meter.requests, durationMs: Date.now() - started, finishedAt: new Date().toISOString(), ...extra });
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
    // One folder group after another: never a burst of parallel Drive requests.
    if (await cancelled()) return await finish('cancelled', result('cancelled'));
    for (const source of await sources(meter)) {
      if (await cancelled()) return await finish('cancelled', result('cancelled'));
      try { found.push(...await scanSource(source.firm, source.parentId, source.skuFolderId, meter)); }
      catch (error) { unread.add(source.firm); failures.push({ scope: `${source.firm} / ${sku}`, message: error instanceof Error ? error.message : 'Folder could not be read' }); }
    }
    const existing = await supabase.from('listing_images').select('drive_file_id,firm,catalog,folder_id,name,modified_time,status').eq('sku', sku);
    if (existing.error) throw new Error(`Could not read the registered photos: ${existing.error.message}`);
    const diff = compareImages(existing.data as RegisteredImage[], found, unread);
    if (await cancelled()) return await finish('cancelled', result('cancelled'));
    const now = new Date().toISOString();
    const row = (file: ScannedImage) => ({ drive_file_id: file.id, sku, firm: file.firm, catalog: file.catalog, folder_id: file.folderId, name: file.name, mime_type: file.mimeType, modified_time: file.modifiedTime, status: 'active', last_seen_at: now });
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
    const out = result(failures.length ? 'failed' : 'success', { counts: diff.counts, items: diff.items, failures });
    return await finish(out.status === 'success' ? 'success' : 'failed', out, failures.length ? `${failures.length} failed item(s), ${failedRows} unsaved photo(s)` : null);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Sync failed';
    return await finish('failed', result('failed', { failures: [{ scope: 'Sync', message }] }), message);
  }
}
export async function cancelTrialSync(supabase: Client) {
  const { data, error } = await supabase.from('listing_image_syncs').update({ cancel_requested: true }).eq('sku', IMAGE_TRIAL.sku).eq('status', 'running').select('id');
  if (error) throw new Error(`Could not cancel the sync: ${error.message}`);
  return { cancelled: data.length > 0 };
}
export async function trialSyncStatus(supabase: Client): Promise<SyncStatus> {
  const sku = IMAGE_TRIAL.sku;
  const [last, running, images] = await Promise.all([
    supabase.from('listing_image_syncs').select('finished_at').eq('sku', sku).eq('status', 'success').order('started_at', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('listing_image_syncs').select('id').eq('sku', sku).eq('status', 'running').gte('started_at', new Date(Date.now() - STALE_MS).toISOString()).limit(1),
    supabase.from('listing_images').select('status').eq('sku', sku),
  ]);
  const failed = last.error ?? running.error ?? images.error;
  if (failed) throw new Error(`Could not read the sync status: ${failed.message}`);
  return { running: (running.data ?? []).length > 0, lastSuccessAt: last.data?.finished_at ?? null, registered: (images.data ?? []).length, missing: (images.data ?? []).filter(item => item.status === 'missing').length };
}
