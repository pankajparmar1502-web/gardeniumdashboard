import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAIN_SET, PRODUCT_IMAGES, type ImageFirm } from '@/lib/listing-images';
import { imageDownload, imageFolderIndex, imageSets } from '@/lib/listing-images.server';

const SKU = '(S) TRBCH', COMMON_SKU = 'common-sku';
const trialImageSets = (firm: ImageFirm | null, common: string | null = COMMON_SKU) => imageSets(SKU, firm, common);
const trialImageDownload = (firm: ImageFirm | null, id: string) => imageDownload(SKU, firm, COMMON_SKU, id);

const fetchMock = vi.fn<typeof fetch>();
const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
const vrikshaa: ImageFirm = { firm: 'VRIKSHAA', firmFolderId: 'firm-v', skuFolderId: 'sku-v' };
const krishivanta: ImageFirm = { firm: 'KRISHIVANTA', firmFolderId: 'firm-k', skuFolderId: 'sku-k' };
const FOLDER = 'application/vnd.google-apps.folder';
const ROOT = PRODUCT_IMAGES.rootFolderId;
const query = (call: number) => new URL(String(fetchMock.mock.calls[call]?.[0])).searchParams;
// Drive's answer for a firm's two folders: its SKU folder, then the firm folder itself.
const verified = (firm: ImageFirm) => fetchMock.mockResolvedValueOnce(json({ id: firm.skuFolderId, name: '(S) TRBCH', parents: [firm.firmFolderId] })).mockResolvedValueOnce(json({ id: firm.firmFolderId, name: firm.firm, parents: [ROOT] }));
const commonOk = (files: unknown[]) => fetchMock.mockResolvedValueOnce(json({ id: COMMON_SKU, name: '(S) TRBCH', parents: [PRODUCT_IMAGES.commonFolderId] })).mockResolvedValueOnce(json({ files }));
beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('LOVABLE_API_KEY', 'test-key');
  vi.stubEnv('GOOGLE_DRIVE_API_KEY', 'test-connection');
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); fetchMock.mockReset(); });
describe('Product image folders', () => {
  it('lists every firm folder and the SKU folders inside the firms and COMMON with one query for all of them', async () => {
    fetchMock.mockResolvedValueOnce(json({ files: [{ id: 'firm-v', name: 'VRIKSHAA' }, { id: 'firm-b', name: 'BAGHBAN ' }, { id: PRODUCT_IMAGES.commonFolderId, name: 'COMMON' }] }))
      .mockResolvedValueOnce(json({ files: [{ id: 'sku-v', name: '(S) TRBCH', parents: ['firm-v'] }, { id: 'c1', name: '(S) DDHI', parents: [PRODUCT_IMAGES.commonFolderId] }, { id: 'stray', name: '(S) TRBCH', parents: ['somewhere-else'] }] }));
    expect(await imageFolderIndex()).toEqual({
      firms: [{ firm: 'BAGHBAN', folderId: 'firm-b' }, { firm: 'VRIKSHAA', folderId: 'firm-v' }],
      folders: [{ id: 'sku-v', name: '(S) TRBCH', parentId: 'firm-v' }, { id: 'c1', name: '(S) DDHI', parentId: PRODUCT_IMAGES.commonFolderId }],
    });
    expect(query(0).get('q')).toContain(`'${ROOT}' in parents`);
    expect(query(1).get('q')).toContain(`('firm-b' in parents or 'firm-v' in parents or '${PRODUCT_IMAGES.commonFolderId}' in parents)`);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
describe('Product images Drive boundaries', () => {
  it('rejects a firm folder that is not inside PRODUCT IMAGE', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: 'sku-x', name: '(S) TRBCH', parents: ['firm-x'] })).mockResolvedValueOnce(json({ id: 'firm-x', name: 'Private', parents: ['elsewhere'] }));
    await expect(trialImageSets({ firm: 'Private', firmFolderId: 'firm-x', skuFolderId: 'sku-x' })).rejects.toThrow('not set up for this firm');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it('rejects the COMMON folder passed off as a firm', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: 'sku-x', name: '(S) TRBCH', parents: [PRODUCT_IMAGES.commonFolderId] })).mockResolvedValueOnce(json({ id: PRODUCT_IMAGES.commonFolderId, name: 'COMMON', parents: [ROOT] }));
    await expect(trialImageSets({ firm: 'COMMON', firmFolderId: PRODUCT_IMAGES.commonFolderId, skuFolderId: 'sku-x' })).rejects.toThrow('not set up for this firm');
  });
  it('rejects a folder of another SKU', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: 'sku-v', name: '(S) BT', parents: ['firm-v'] })).mockResolvedValueOnce(json({ id: 'firm-v', name: 'VRIKSHAA', parents: [ROOT] }));
    await expect(trialImageSets(vrikshaa)).rejects.toThrow('moved or removed');
  });
  it('rejects a SKU folder moved outside the firm folder', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: 'sku-v', name: '(S) TRBCH', parents: ['another-folder'] })).mockResolvedValueOnce(json({ id: 'firm-v', name: 'VRIKSHAA', parents: [ROOT] }));
    await expect(trialImageSets(vrikshaa)).rejects.toThrow('moved or removed');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it('keeps main photos and each subfolder catalog as separate sets', async () => {
    verified(vrikshaa)
      .mockResolvedValueOnce(json({ files: [{ id: 'one', name: '1.png', mimeType: 'image/png' }, { id: 'sub', name: '2 ND CATELOG ', mimeType: FOLDER }], nextPageToken: 'next' }))
      .mockResolvedValueOnce(json({ files: [{ id: 'two', name: '2.png', mimeType: 'image/png' }] }))
      .mockResolvedValueOnce(json({ files: [{ id: 'three', name: '3.png', mimeType: 'image/png' }] }));
    commonOk([{ id: 'c1', name: 'c.png', mimeType: 'image/png' }]);
    const { sets, common } = await trialImageSets(vrikshaa);
    expect(sets.map(set => [set.name, set.folderId, set.images.map(image => image.id)])).toEqual([
      [MAIN_SET, 'sku-v', ['one', 'two']],
      ['2 ND CATELOG', 'sub', ['three']],
    ]);
    expect(query(2).get('q')).toContain(`'sku-v' in parents`);
    expect(query(3).get('pageToken')).toBe('next');
    expect(query(4).get('q')).toContain(`'sub' in parents`);
    expect(query(4).get('q')).not.toContain(FOLDER);
    expect(String(fetchMock.mock.calls[5]?.[0])).toContain(`/files/${COMMON_SKU}?`);
    expect(query(6).get('q')).toContain(`'${COMMON_SKU}' in parents`);
    expect(common.map(image => [image.id, image.common])).toEqual([['c1', true]]);
  });
  it('reads a firm only from its own SKU folder and skips a moved COMMON folder', async () => {
    verified(krishivanta).mockResolvedValueOnce(json({ files: [{ id: 'k1', name: 'k.png', mimeType: 'image/png' }] })).mockResolvedValueOnce(json({ id: COMMON_SKU, name: '(S) TRBCH', parents: ['elsewhere'] }));
    const gallery = await trialImageSets(krishivanta);
    expect(gallery.sets.flatMap(set => set.images.map(image => image.id))).toEqual(['k1']);
    expect(gallery.common).toEqual([]);
    expect(query(2).get('q')).toContain(`'sku-k' in parents`);
  });
  it('never downloads arbitrary Drive files outside the SKU folder', async () => {
    verified(vrikshaa).mockResolvedValueOnce(json({ files: [] }));
    commonOk([]);
    await expect(trialImageDownload(vrikshaa, 'unrelated-file')).rejects.toThrow('not in this SKU folder');
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });
  it('downloads a common photo for a firm', async () => {
    verified(krishivanta).mockResolvedValueOnce(json({ files: [] }));
    commonOk([{ id: 'c1', name: 'c.png', mimeType: 'image/png' }]).mockResolvedValueOnce(new Response(new Uint8Array([4])));
    expect(await trialImageDownload(krishivanta, 'c1')).toEqual({ name: 'c.png', mimeType: 'image/png', base64: 'BA==' });
  });
  it('downloads unchanged original image bytes from a catalog subfolder', async () => {
    verified(vrikshaa).mockResolvedValueOnce(json({ files: [{ id: 'sub', name: '2 ND CATELOG ', mimeType: FOLDER }] }))
      .mockResolvedValueOnce(json({ files: [{ id: 'one', name: 'photo.png', mimeType: 'image/png' }] }));
    commonOk([]).mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3])));
    expect(await trialImageDownload(vrikshaa, 'one')).toEqual({ name: 'photo.png', mimeType: 'image/png', base64: 'AQID' });
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain('/files/one?alt=media');
  });
  it('shows the common photos of a SKU that has no firm folder yet', async () => {
    commonOk([{ id: 'c1', name: 'c.png', mimeType: 'image/png' }]);
    expect(await trialImageSets(null)).toMatchObject({ sets: [], common: [{ id: 'c1', common: true }] });
  });
  it('ignores a common folder that belongs to another SKU', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: COMMON_SKU, name: '(S) DDHI', parents: [PRODUCT_IMAGES.commonFolderId] }));
    expect(await trialImageSets(null)).toEqual({ sets: [], common: [] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
