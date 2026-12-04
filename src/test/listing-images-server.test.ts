import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IMAGE_TRIAL, MAIN_SET } from '@/lib/listing-images';
import { trialImageDownload, trialImageSets } from '@/lib/listing-images.server';

const fetchMock = vi.fn<typeof fetch>();
const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
const [vrikshaa, krishivanta] = IMAGE_TRIAL.firms;
const FOLDER = 'application/vnd.google-apps.folder';
const query = (call: number) => new URL(String(fetchMock.mock.calls[call]?.[0])).searchParams;
beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('LOVABLE_API_KEY', 'test-key');
  vi.stubEnv('GOOGLE_DRIVE_API_KEY', 'test-connection');
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); fetchMock.mockReset(); });
describe('Product images Drive boundaries', () => {
  it('rejects a firm that is not part of the trial without calling Drive', async () => {
    await expect(trialImageSets('Baghban Mart')).rejects.toThrow('not set up for this firm');
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('rejects a SKU folder moved outside the confirmed firm folder', async () => {
    fetchMock.mockResolvedValueOnce(json({ parents: ['another-folder'] }));
    await expect(trialImageSets('VRIKSHAA')).rejects.toThrow('moved or removed');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('keeps main photos and each subfolder catalog as separate sets', async () => {
    fetchMock.mockResolvedValueOnce(json({ parents: [vrikshaa.firmFolderId] }))
      .mockResolvedValueOnce(json({ files: [{ id: 'one', name: '1.png', mimeType: 'image/png' }, { id: 'sub', name: '2 ND CATELOG ', mimeType: FOLDER }], nextPageToken: 'next' }))
      .mockResolvedValueOnce(json({ files: [{ id: 'two', name: '2.png', mimeType: 'image/png' }] }))
      .mockResolvedValueOnce(json({ files: [{ id: 'three', name: '3.png', mimeType: 'image/png' }] }))
      .mockResolvedValueOnce(json({ parents: [IMAGE_TRIAL.common.folderId] })).mockResolvedValueOnce(json({ files: [{ id: 'c1', name: 'c.png', mimeType: 'image/png' }] }));
    const { sets, common } = await trialImageSets('VRIKSHAA');
    expect(sets.map(set => [set.name, set.folderId, set.images.map(image => image.id)])).toEqual([
      [MAIN_SET, vrikshaa.skuFolderId, ['one', 'two']],
      ['2 ND CATELOG', 'sub', ['three']],
    ]);
    expect(query(1).get('q')).toContain(`'${vrikshaa.skuFolderId}' in parents`);
    expect(query(2).get('pageToken')).toBe('next');
    expect(query(3).get('q')).toContain(`'sub' in parents`);
    expect(query(3).get('q')).not.toContain(FOLDER);
    expect(String(fetchMock.mock.calls[4]?.[0])).toContain(`/files/${IMAGE_TRIAL.common.skuFolderId}?`);
    expect(query(5).get('q')).toContain(`'${IMAGE_TRIAL.common.skuFolderId}' in parents`);
    expect(common.map(image => [image.id, image.common])).toEqual([['c1', true]]);
  });
  it('reads KRISHIVANTA only from its own SKU folder and skips a moved COMMON folder', async () => {
    fetchMock.mockResolvedValueOnce(json({ parents: [krishivanta.firmFolderId] }))
      .mockResolvedValueOnce(json({ files: [{ id: 'k1', name: 'k.png', mimeType: 'image/png' }] }))
      .mockResolvedValueOnce(json({ parents: ['elsewhere'] }));
    const gallery = await trialImageSets('KRISHIVANTA');
    expect(gallery.sets.flatMap(set => set.images.map(image => image.id))).toEqual(['k1']);
    expect(gallery.common).toEqual([]);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain(`/files/${krishivanta.skuFolderId}?`);
    expect(query(1).get('q')).toContain(`'${krishivanta.skuFolderId}' in parents`);
  });
  it('never downloads arbitrary Drive files outside the SKU folder', async () => {
    fetchMock.mockResolvedValueOnce(json({ parents: [vrikshaa.firmFolderId] })).mockResolvedValueOnce(json({ files: [] }))
      .mockResolvedValueOnce(json({ parents: [IMAGE_TRIAL.common.folderId] })).mockResolvedValueOnce(json({ files: [] }));
    await expect(trialImageDownload('VRIKSHAA', 'unrelated-file')).rejects.toThrow('not in the trial SKU folder');
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
  it('downloads a common photo for a trial firm', async () => {
    fetchMock.mockResolvedValueOnce(json({ parents: [krishivanta.firmFolderId] })).mockResolvedValueOnce(json({ files: [] }))
      .mockResolvedValueOnce(json({ parents: [IMAGE_TRIAL.common.folderId] })).mockResolvedValueOnce(json({ files: [{ id: 'c1', name: 'c.png', mimeType: 'image/png' }] }))
      .mockResolvedValueOnce(new Response(new Uint8Array([4])));
    expect(await trialImageDownload('KRISHIVANTA', 'c1')).toEqual({ name: 'c.png', mimeType: 'image/png', base64: 'BA==' });
  });
  it('downloads unchanged original image bytes from a catalog subfolder', async () => {
    fetchMock.mockResolvedValueOnce(json({ parents: [vrikshaa.firmFolderId] }))
      .mockResolvedValueOnce(json({ files: [{ id: 'sub', name: '2 ND CATELOG ', mimeType: FOLDER }] }))
      .mockResolvedValueOnce(json({ files: [{ id: 'one', name: 'photo.png', mimeType: 'image/png' }] }))
      .mockResolvedValueOnce(json({ parents: [IMAGE_TRIAL.common.folderId] })).mockResolvedValueOnce(json({ files: [] }))
      .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3])));
    expect(await trialImageDownload('VRIKSHAA', 'one')).toEqual({ name: 'photo.png', mimeType: 'image/png', base64: 'AQID' });
    expect(String(fetchMock.mock.calls[5]?.[0])).toContain('/files/one?alt=media');
  });
});
