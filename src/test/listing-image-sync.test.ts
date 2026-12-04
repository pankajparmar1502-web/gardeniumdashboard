import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { batches, compareImages, type RegisteredImage, type ScannedImage } from '@/lib/listing-image-sync';
import { IMAGE_TRIAL } from '@/lib/listing-images';
import { syncTrialImages } from '@/lib/listing-image-sync.server';

const file = (id: string, extra: Partial<ScannedImage> = {}): ScannedImage => ({ id, name: `${id}.png`, mimeType: 'image/png', modifiedTime: '2026-12-01T10:00:00.000Z', firm: 'VRIKSHAA', catalog: 'Main catalog', folderId: 'f1', ...extra });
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
function fakeDb(registered: RegisteredImage[], options: { busy?: boolean; cancel?: boolean } = {}) {
  const writes: { table: string; kind: string; rows: unknown }[] = [];
  const chain = (table: string, kind: string, rows?: unknown) => {
    const answer = () => {
      if (kind !== 'select') writes.push({ table, kind, rows });
      if (table === 'listing_image_syncs' && kind === 'insert') return options.busy ? { data: null, error: { code: '23505', message: 'duplicate' } } : { data: { id: 'run-1' }, error: null };
      if (table === 'listing_image_syncs' && kind === 'select') return { data: { cancel_requested: Boolean(options.cancel) }, error: null };
      if (table === 'listing_images' && kind === 'select') return { data: registered, error: null };
      return { data: [], error: null };
    };
    const self: Record<string, unknown> = { then: (resolve: (value: unknown) => unknown) => Promise.resolve(answer()).then(resolve) };
    for (const name of ['eq', 'lt', 'in', 'select', 'single', 'maybeSingle']) self[name] = () => self;
    return self;
  };
  const client = { from: (table: string) => ({ select: () => chain(table, 'select'), insert: (rows: unknown) => chain(table, 'insert', rows), update: (rows: unknown) => chain(table, 'update', rows), upsert: (rows: unknown) => chain(table, 'upsert', rows) }) };
  return { client: client as never, writes };
}
const fetchMock = vi.fn<typeof fetch>();
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const vrikshaa = { firm: 'VRIKSHAA', firmFolderId: 'firm-v', skuFolderId: 'sku-v' }, krishivanta = { firm: 'KRISHIVANTA', firmFolderId: 'firm-k', skuFolderId: 'sku-k' };
// Firm discovery: the firm folders under PRODUCT IMAGE, then the folders named after the SKU. Firms are read in name order.
const discovered = () => fetchMock.mockResolvedValueOnce(json({ files: [{ id: 'firm-v', name: 'VRIKSHAA' }, { id: 'firm-k', name: 'KRISHIVANTA ' }, { id: 'firm-b', name: 'BAGHBAN ' }] })).mockResolvedValueOnce(json({ files: [{ id: 'sku-v', name: '(S) TRBCH', parents: ['firm-v'] }, { id: 'sku-k', name: '(S) TRBCH', parents: ['firm-k'] }] }));
const image = (id: string) => ({ id, name: `${id}.png`, mimeType: 'image/png', modifiedTime: '2026-12-01T10:00:00.000Z' });
beforeEach(() => { vi.stubGlobal('fetch', fetchMock); vi.stubEnv('LOVABLE_API_KEY', 'k'); vi.stubEnv('GOOGLE_DRIVE_API_KEY', 'c'); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); fetchMock.mockReset(); });
const driveHappy = () => discovered()
  .mockResolvedValueOnce(json({ parents: [krishivanta.firmFolderId] })).mockResolvedValueOnce(json({ files: [image('k1')] }))
  .mockResolvedValueOnce(json({ parents: [vrikshaa.firmFolderId] })).mockResolvedValueOnce(json({ files: [image('v1')] }))
  .mockResolvedValueOnce(json({ parents: [IMAGE_TRIAL.common.folderId] })).mockResolvedValueOnce(json({ files: [image('c1')] }));

describe('Drive photo sync run', () => {
  it('registers new photos from metadata only and records the run', async () => {
    driveHappy();
    const db = fakeDb([row('v1', { folder_id: vrikshaa.skuFolderId })]);
    const result = await syncTrialImages(db.client, 'staff@example.com', async () => {});
    expect(result.status).toBe('success');
    expect(result.counts).toEqual({ added: 2, updated: 0, unchanged: 1, missing: 0 });
    expect(result.apiRequests).toBe(8);
    expect(fetchMock.mock.calls.every(call => !String(call[0]).includes('alt=media'))).toBe(true);
    const upserts = db.writes.filter(write => write.table === 'listing_images' && write.kind === 'upsert');
    expect(upserts).toHaveLength(1);
    expect((upserts[0]?.rows as { drive_file_id: string }[]).map(item => item.drive_file_id)).toEqual(['k1', 'c1']);
    expect(JSON.stringify(upserts[0]?.rows)).toContain('"firm":"KRISHIVANTA"');
    expect(db.writes.at(-1)).toMatchObject({ table: 'listing_image_syncs', kind: 'update', rows: { status: 'success', new_count: 2, api_requests: 8 } });
  });
  it('refuses a second sync while one is running, without touching Drive', async () => {
    const db = fakeDb([], { busy: true });
    expect((await syncTrialImages(db.client, null, async () => {})).status).toBe('busy');
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('stops on cancel before any photo record is written', async () => {
    const db = fakeDb([], { cancel: true });
    expect((await syncTrialImages(db.client, null, async () => {})).status).toBe('cancelled');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.writes.filter(write => write.table === 'listing_images')).toEqual([]);
  });
  it('retries a temporary Drive error at most 3 times, then reports the folder as failed and keeps its photos', async () => {
    discovered().mockResolvedValueOnce(json({}, 503)).mockResolvedValueOnce(json({}, 503)).mockResolvedValueOnce(json({}, 503))
      .mockResolvedValueOnce(json({ parents: [vrikshaa.firmFolderId] })).mockResolvedValueOnce(json({ files: [image('v1')] }))
      .mockResolvedValueOnce(json({ parents: [IMAGE_TRIAL.common.folderId] })).mockResolvedValueOnce(json({ files: [] }));
    const waits: number[] = [];
    const db = fakeDb([row('v1', { folder_id: vrikshaa.skuFolderId }), row('k1', { firm: 'KRISHIVANTA', folder_id: krishivanta.skuFolderId })]);
    const result = await syncTrialImages(db.client, null, async (ms) => { waits.push(ms); });
    expect(waits).toEqual([500, 1000]);
    expect(result.status).toBe('failed');
    expect(result.failures.map(item => item.scope)).toEqual(['KRISHIVANTA / (S) TRBCH']);
    expect(result.counts.missing).toBe(0);
    // The unread firm's photo (k1) is neither flagged missing nor rewritten.
    expect(db.writes.filter(write => write.table === 'listing_images')).toEqual([]);
  });
  it('recovers when a retry succeeds', async () => {
    discovered().mockResolvedValueOnce(json({}, 429))
      .mockResolvedValueOnce(json({ parents: [krishivanta.firmFolderId] })).mockResolvedValueOnce(json({ files: [image('k1')] }))
      .mockResolvedValueOnce(json({ parents: [vrikshaa.firmFolderId] })).mockResolvedValueOnce(json({ files: [image('v1')] }))
      .mockResolvedValueOnce(json({ parents: [IMAGE_TRIAL.common.folderId] })).mockResolvedValueOnce(json({ files: [] }));
    const result = await syncTrialImages(fakeDb([]).client, null, async () => {});
    expect(result.status).toBe('success');
    expect(result.apiRequests).toBe(9);
  });
});
