import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { batches, compareImages, matchFolders, type BulkTotals, type RegisteredImage, type ScannedImage } from '@/lib/listing-image-sync';
import { PRODUCT_IMAGES } from '@/lib/listing-images';
import { finishBulkSync, startBulkSync, syncBulkPage, syncSkuImages } from '@/lib/listing-image-sync.server';

const file = (id: string, extra: Partial<ScannedImage> = {}): ScannedImage => ({ id, name: `${id}.png`, mimeType: 'image/png', modifiedTime: '2026-12-01T10:00:00.000Z', sku: '(S) TRBCH', firm: 'VRIKSHAA', catalog: 'Main catalog', folderId: 'f1', ...extra });
const row = (id: string, extra: Partial<RegisteredImage> = {}): RegisteredImage => ({ drive_file_id: id, firm: 'VRIKSHAA', catalog: 'Main catalog', folder_id: 'f1', name: `${id}.png`, modified_time: '2026-12-01T10:00:00+00:00', status: 'active', ...extra });
const none = new Set<string>();

describe('Drive photo sync comparison', () => {
  it('registers only photos that are not registered yet', () => {
    const diff = compareImages([row('a')], [file('a'), file('b')], none);
    expect(diff.insert.map(item => item.id)).toEqual(['b']);
    expect(diff.counts).toEqual({ added: 1, updated: 0, unchanged: 1, missing: 0 });
  });
  it('a repeated sync finds nothing new and writes nothing', () => {
    const diff = compareImages([row('a'), row('b')], [file('a'), file('b'), file('b')], none);
    expect([diff.insert, diff.update, diff.missing]).toEqual([[], [], []]);
    expect(diff.counts).toEqual({ added: 0, updated: 0, unchanged: 2, missing: 0 });
  });
  it('reports renamed, moved and changed photos as updates of the same record', () => {
    const diff = compareImages([row('a'), row('b'), row('c')], [file('a', { name: 'new.png' }), file('b', { firm: 'KRISHIVANTA', folderId: 'f2' }), file('c', { modifiedTime: '2026-12-02T10:00:00.000Z' })], none);
    expect(diff.items.map(item => [item.id, item.change])).toEqual([['a', 'renamed'], ['b', 'moved'], ['c', 'changed']]);
    expect(diff.insert).toEqual([]);
    expect(diff.counts.updated).toBe(3);
  });
  it('flags a deleted photo as missing without removing it, and counts it again on the next sync without rewriting', () => {
    const first = compareImages([row('a'), row('gone')], [file('a')], none);
    expect(first.missing.map(item => item.drive_file_id)).toEqual(['gone']);
    const second = compareImages([row('a'), row('gone', { status: 'missing' })], [file('a')], none);
    expect(second.missing).toEqual([]);
    expect(second.counts.missing).toBe(1);
  });
  it('never marks photos missing when their firm folder could not be read', () => {
    const diff = compareImages([row('a'), row('k', { firm: 'KRISHIVANTA' })], [file('a')], new Set(['KRISHIVANTA']));
    expect(diff.missing).toEqual([]);
    expect(diff.counts.missing).toBe(0);
  });
  it('brings a missing photo back when it is found again', () => {
    const diff = compareImages([row('a', { status: 'missing' })], [file('a')], none);
    expect(diff.items.map(item => item.change)).toEqual(['restored']);
    expect(diff.update.map(item => item.id)).toEqual(['a']);
  });
  it('writes in batches of at most 100 records', () => {
    expect(batches(Array.from({ length: 250 }, (_, index) => index)).map(batch => batch.length)).toEqual([100, 100, 50]);
  });
});

// Minimal stand-in for the database client: records every write the sync makes.
type FakeOptions = { busy?: boolean; cancel?: boolean; ended?: boolean; masters?: string[]; active?: { drive_file_id: string; sku: string; firm: string; catalog: string; name: string }[] };
function fakeDb(registered: RegisteredImage[], options: FakeOptions = {}) {
  const writes: { table: string; kind: string; rows: unknown }[] = [];
  const chain = (table: string, kind: string, rows?: unknown, columns = '') => {
    const filters: { column: string; values: unknown[] }[] = [];
    const answer = () => {
      if (kind !== 'select') writes.push({ table, kind, rows });
      if (table === 'listing_image_syncs' && kind === 'insert') return options.busy ? { data: null, error: { code: '23505', message: 'duplicate' } } : { data: { id: 'run-1' }, error: null };
      if (table === 'listing_image_syncs' && kind === 'select') return { data: { status: options.ended ? 'failed' : 'running', cancel_requested: Boolean(options.cancel), started_at: '2026-12-04T10:00:00Z' }, error: null };
      if (table === 'master_skus') return { data: (options.masters ?? ['(S) TRBCH']).map(code => ({ code })), error: null };
      if (table === 'listing_images' && kind === 'select') {
        if (columns.includes('sku')) return { data: options.active ?? [], error: null };
        const keep = (item: RegisteredImage) => filters.every(filter => filter.column === 'drive_file_id' ? filter.values.includes(item.drive_file_id) : filter.column === 'firm' ? filter.values.includes(item.firm) : true);
        return { data: registered.filter(keep), error: null };
      }
      return { data: [], error: null };
    };
    const self: Record<string, unknown> = { then: (resolve: (value: unknown) => unknown) => Promise.resolve(answer()).then(resolve) };
    for (const name of ['lt', 'gte', 'select', 'single', 'maybeSingle', 'limit', 'order', 'range']) self[name] = () => self;
    self['eq'] = (column: string, value: unknown) => { filters.push({ column, values: [value] }); return self; };
    self['in'] = (column: string, values: unknown[]) => { filters.push({ column, values }); return self; };
    return self;
  };
  const client = { from: (table: string) => ({ select: (columns: string) => chain(table, 'select', undefined, columns), insert: (rows: unknown) => chain(table, 'insert', rows), update: (rows: unknown) => chain(table, 'update', rows), upsert: (rows: unknown) => chain(table, 'upsert', rows) }) };
  return { client: client as never, writes };
}
const fetchMock = vi.fn<typeof fetch>();
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const ROOT = PRODUCT_IMAGES.rootFolderId, COMMON = PRODUCT_IMAGES.commonFolderId;
const query = (call: number) => new URL(String(fetchMock.mock.calls[call]?.[0])).searchParams;
// Folder discovery: the firm folders under PRODUCT IMAGE, then every SKU folder inside them and COMMON. Firms are read in name order.
const discovered = () => fetchMock.mockResolvedValueOnce(json({ files: [{ id: 'firm-v', name: 'VRIKSHAA' }, { id: 'firm-k', name: 'KRISHIVANTA ' }, { id: 'firm-b', name: 'BAGHBAN ' }, { id: COMMON, name: 'COMMON' }] }))
  .mockResolvedValueOnce(json({ files: [{ id: 'sku-v', name: '(S) TRBCH', parents: ['firm-v'] }, { id: 'sku-k', name: '(s) trbch ', parents: ['firm-k'] }, { id: 'sku-c', name: '(S) TRBCH', parents: [COMMON] }, { id: 'bt-v', name: '(S) BT', parents: ['firm-v'] }] }));
const image = (id: string, parent: string) => ({ id, name: `${id}.png`, mimeType: 'image/png', modifiedTime: '2026-12-01T10:00:00.000Z', parents: [parent] });
beforeEach(() => { vi.stubGlobal('fetch', fetchMock); vi.stubEnv('LOVABLE_API_KEY', 'k'); vi.stubEnv('GOOGLE_DRIVE_API_KEY', 'c'); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); fetchMock.mockReset(); });
const driveHappy = () => discovered()
  .mockResolvedValueOnce(json({ files: [image('k1', 'sku-k')] }))
  .mockResolvedValueOnce(json({ files: [image('v1', 'sku-v')] }))
  .mockResolvedValueOnce(json({ files: [image('c1', 'sku-c')] }));

describe('Drive photo sync of one SKU', () => {
  it('registers new photos of that SKU only, from metadata only, and records the run', async () => {
    driveHappy();
    const db = fakeDb([row('v1', { folder_id: 'sku-v' })]);
    const result = await syncSkuImages(db.client, 'staff@example.com', '(S) TRBCH', async () => {});
    expect(result.status).toBe('success');
    expect(result.counts).toEqual({ added: 2, updated: 0, unchanged: 1, missing: 0 });
    expect(result.apiRequests).toBe(5);
    expect(fetchMock.mock.calls.every(call => !String(call[0]).includes('alt=media'))).toBe(true);
    expect(fetchMock.mock.calls.some(call => String(call[0]).includes('bt-v'))).toBe(false);
    const upserts = db.writes.filter(write => write.table === 'listing_images' && write.kind === 'upsert');
    expect(upserts).toHaveLength(1);
    expect((upserts[0]?.rows as { drive_file_id: string; sku: string; firm: string; catalog: string }[]).map(item => [item.drive_file_id, item.sku, item.firm, item.catalog])).toEqual([['k1', '(S) TRBCH', 'KRISHIVANTA', 'Main catalog'], ['c1', '(S) TRBCH', 'COMMON', 'Common photos']]);
    expect(db.writes.at(-1)).toMatchObject({ table: 'listing_image_syncs', kind: 'update', rows: { status: 'success', new_count: 2, api_requests: 5 } });
  });
  it('refuses a SKU that is not a Master SKU', async () => {
    await expect(syncSkuImages(fakeDb([], { masters: [] }).client, null, '(S) GLK', async () => {})).rejects.toThrow('not a Master SKU');
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('refuses a second sync while one is running, without touching Drive', async () => {
    const db = fakeDb([], { busy: true });
    expect((await syncSkuImages(db.client, null, '(S) TRBCH', async () => {})).status).toBe('busy');
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('stops on cancel before any photo record is written', async () => {
    const db = fakeDb([], { cancel: true });
    expect((await syncSkuImages(db.client, null, '(S) TRBCH', async () => {})).status).toBe('cancelled');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.writes.filter(write => write.table === 'listing_images')).toEqual([]);
  });
  it('retries a temporary Drive error at most 3 times, then reports the folder as failed and keeps its photos', async () => {
    discovered().mockResolvedValueOnce(json({}, 503)).mockResolvedValueOnce(json({}, 503)).mockResolvedValueOnce(json({}, 503))
      .mockResolvedValueOnce(json({ files: [image('v1', 'sku-v')] })).mockResolvedValueOnce(json({ files: [] }));
    const waits: number[] = [];
    const db = fakeDb([row('v1', { folder_id: 'sku-v' }), row('k1', { firm: 'KRISHIVANTA', folder_id: 'sku-k' })]);
    const result = await syncSkuImages(db.client, null, '(S) TRBCH', async (ms) => { waits.push(ms); });
    expect(waits).toEqual([500, 1000]);
    expect(result.status).toBe('failed');
    expect(result.failures.map(item => item.scope)).toEqual(['KRISHIVANTA / (S) TRBCH']);
    expect(result.counts.missing).toBe(0);
    // The unread firm's photo (k1) is neither flagged missing nor rewritten.
    expect(db.writes.filter(write => write.table === 'listing_images')).toEqual([]);
  });
  it('reads a catalog subfolder as that catalog\'s own photos', async () => {
    discovered().mockResolvedValueOnce(json({ files: [] }))
      .mockResolvedValueOnce(json({ files: [image('v1', 'sku-v'), { id: 'sub', name: '2 ND CATELOG ', mimeType: 'application/vnd.google-apps.folder', parents: ['sku-v'] }] }))
      .mockResolvedValueOnce(json({ files: [image('v2', 'sub')] })).mockResolvedValueOnce(json({ files: [] }));
    const db = fakeDb([]);
    const result = await syncSkuImages(db.client, null, '(S) TRBCH', async () => {});
    expect(result.items.map(item => [item.id, item.catalog])).toEqual([['v1', 'Main catalog'], ['v2', '2 ND CATELOG']]);
  });
});

describe('Drive photo sync of all SKUs', () => {
  const totals: BulkTotals = { skuFolders: 2, added: 1, updated: 0, unchanged: 0, missing: 0, failed: 0, apiRequests: 4 };
  it('matches Drive folder names to Master SKUs ignoring case and spacing and sets the rest aside', () => {
    const result = matchFolders([{ name: '(s)  trbch ' }, { name: '2 ND CATELOG' }, { name: '(S) BT' }], ['(S) BT', '(S) TRBCH']);
    expect(result.matched.map(item => item.sku)).toEqual(['(S) TRBCH', '(S) BT']);
    expect(result.unmatched).toEqual([{ name: '2 ND CATELOG' }]);
  });
  it('starts with the firm folders and COMMON last, and only one run at a time', async () => {
    fetchMock.mockResolvedValueOnce(json({ files: [{ id: 'firm-v', name: 'VRIKSHAA' }, { id: COMMON, name: 'COMMON' }, { id: 'firm-b', name: 'BAGHBAN ' }] }));
    expect(await startBulkSync(fakeDb([]).client, null, async () => {})).toEqual({ status: 'started', runId: 'run-1', firms: [{ firm: 'BAGHBAN', folderId: 'firm-b' }, { firm: 'VRIKSHAA', folderId: 'firm-v' }, { firm: 'COMMON', folderId: COMMON }], apiRequests: 1 });
    expect(await startBulkSync(fakeDb([], { busy: true }).client, null, async () => {})).toEqual({ status: 'busy' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('registers a page of one firm\'s SKU folders with one photo query, skips folders that are not a Master SKU and never duplicates a moved photo', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: 'firm-v', name: 'VRIKSHAA ', parents: [ROOT] }))
      .mockResolvedValueOnce(json({ files: [{ id: 'sku-v', name: '(S) TRBCH' }, { id: 'bt-v', name: '(s) bt' }, { id: 'loose', name: '2 ND CATELOG' }], nextPageToken: 'more' }))
      .mockResolvedValueOnce(json({ files: [image('v1', 'sku-v'), image('b1', 'bt-v'), image('moved', 'bt-v')] }));
    // "moved" was registered under KRISHIVANTA / (S) TRBCH and now lies in VRIKSHAA / (S) BT.
    const db = fakeDb([row('v1', { folder_id: 'sku-v' }), row('moved', { firm: 'KRISHIVANTA', folder_id: 'sku-k' })], { masters: ['(S) BT', '(S) TRBCH'] });
    const result = await syncBulkPage(db.client, { runId: 'run-1', firmFolderId: 'firm-v', pageToken: null }, async () => {});
    expect(result).toMatchObject({ status: 'ok', nextPageToken: 'more', skuFolders: 2, unmatched: [{ firm: 'VRIKSHAA', name: '2 ND CATELOG' }], counts: { added: 1, updated: 1, unchanged: 1, missing: 0 }, apiRequests: 3 });
    expect(query(2).get('q')).toContain(`('sku-v' in parents or 'bt-v' in parents)`);
    const upserts = db.writes.filter(write => write.table === 'listing_images' && write.kind === 'upsert').map(write => (write.rows as { drive_file_id: string; sku: string; firm: string }[]).map(item => [item.drive_file_id, item.sku, item.firm]));
    expect(upserts).toEqual([[['b1', '(S) BT', 'VRIKSHAA']], [['moved', '(S) BT', 'VRIKSHAA']]]);
  });
  it('refuses a folder that is not a firm folder inside PRODUCT IMAGE', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: 'private', name: 'Private', parents: ['elsewhere'] }));
    await expect(syncBulkPage(fakeDb([]).client, { runId: 'run-1', firmFolderId: 'private', pageToken: null }, async () => {})).rejects.toThrow('not a firm folder');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('reads nothing once the run was cancelled or closed', async () => {
    for (const options of [{ cancel: true }, { ended: true }]) expect((await syncBulkPage(fakeDb([], options).client, { runId: 'run-1', firmFolderId: 'firm-v', pageToken: null }, async () => {})).status).toBe('stopped');
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('keeps a firm\'s registered photos when its folders could not be read', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: 'firm-v', name: 'VRIKSHAA', parents: [ROOT] })).mockResolvedValueOnce(json({ files: [{ id: 'sku-v', name: '(S) TRBCH' }] })).mockResolvedValueOnce(json({}, 403));
    const db = fakeDb([row('v1', { folder_id: 'sku-v' })]);
    const result = await syncBulkPage(db.client, { runId: 'run-1', firmFolderId: 'firm-v', pageToken: null }, async () => {});
    expect(result.failures).toHaveLength(1);
    expect(result.counts.missing).toBe(0);
    expect(db.writes.filter(write => write.table === 'listing_images')).toEqual([]);
  });
  it('after a complete run flags photos whose whole SKU folder is gone, without deleting them', async () => {
    discovered();
    const active = [{ drive_file_id: 'v1', sku: '(S) TRBCH', firm: 'VRIKSHAA', catalog: 'Main catalog', name: 'v1.png' }, { drive_file_id: 'gone', sku: '(S) BT', firm: 'KRISHIVANTA', catalog: 'Main catalog', name: 'gone.png' }, { drive_file_id: 'c1', sku: '(S) TRBCH', firm: 'COMMON', catalog: 'Common photos', name: 'c1.png' }];
    const db = fakeDb([], { active });
    const result = await finishBulkSync(db.client, { runId: 'run-1', outcome: 'complete', totals, durationMs: 1000 }, async () => {});
    expect(result).toMatchObject({ status: 'success', missing: 1, items: [{ id: 'gone', change: 'missing' }] });
    expect(db.writes.map(write => [write.table, write.kind])).toEqual([['listing_images', 'update'], ['listing_image_syncs', 'update']]);
    expect(db.writes[0]?.rows).toEqual({ status: 'missing' });
    expect(db.writes[1]?.rows).toMatchObject({ status: 'success', new_count: 1, missing_count: 1, api_requests: 6 });
  });
  it('flags nothing when the run was cancelled or failed half way', async () => {
    for (const outcome of ['cancelled', 'failed'] as const) {
      const db = fakeDb([], { active: [{ drive_file_id: 'gone', sku: '(S) BT', firm: 'KRISHIVANTA', catalog: 'Main catalog', name: 'gone.png' }] });
      expect((await finishBulkSync(db.client, { runId: 'run-1', outcome, totals, durationMs: 1000 }, async () => {})).status).toBe(outcome);
      expect(db.writes.filter(write => write.table === 'listing_images')).toEqual([]);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
