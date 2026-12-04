import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IMAGE_TRIAL } from '@/lib/listing-images';
import { trialImageDownload, trialImages } from '@/lib/listing-images.server';

const fetchMock = vi.fn<typeof fetch>();
const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('LOVABLE_API_KEY', 'test-key');
  vi.stubEnv('GOOGLE_DRIVE_API_KEY', 'test-connection');
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); fetchMock.mockReset(); });
describe('Product images Drive boundaries', () => {
  it('rejects a SKU folder moved outside the confirmed firm folder', async () => {
    fetchMock.mockResolvedValueOnce(json({ parents: ['another-folder'] }));
    await expect(trialImages()).rejects.toThrow('moved or removed');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('reads all pages only from the confirmed SKU folder', async () => {
    fetchMock.mockResolvedValueOnce(json({ parents: [IMAGE_TRIAL.firmFolderId] }))
      .mockResolvedValueOnce(json({ files: [{ id: 'one', name: '1.png', mimeType: 'image/png' }], nextPageToken: 'next' }))
      .mockResolvedValueOnce(json({ files: [{ id: 'two', name: '2.png', mimeType: 'image/png' }] }));
    expect((await trialImages()).map(image => image.id)).toEqual(['one', 'two']);
    for (const call of fetchMock.mock.calls.slice(1)) {
      const url = new URL(String(call[0]));
      expect(url.searchParams.get('q')).toContain(`'${IMAGE_TRIAL.skuFolderId}' in parents`);
    }
    expect(new URL(String(fetchMock.mock.calls[2]?.[0])).searchParams.get('pageToken')).toBe('next');
  });
  it('never downloads arbitrary Drive files outside the SKU folder', async () => {
    fetchMock.mockResolvedValueOnce(json({ parents: [IMAGE_TRIAL.firmFolderId] })).mockResolvedValueOnce(json({ files: [] }));
    await expect(trialImageDownload('unrelated-file')).rejects.toThrow('not in the trial SKU folder');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it('downloads unchanged original image bytes from the connector', async () => {
    fetchMock.mockResolvedValueOnce(json({ parents: [IMAGE_TRIAL.firmFolderId] }))
      .mockResolvedValueOnce(json({ files: [{ id: 'one', name: 'photo.png', mimeType: 'image/png' }] }))
      .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3])));
    expect(await trialImageDownload('one')).toEqual({ name: 'photo.png', mimeType: 'image/png', base64: 'AQID' });
    expect(String(fetchMock.mock.calls[2]?.[0])).toContain('/files/one?alt=media');
  });
});