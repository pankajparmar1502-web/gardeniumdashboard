import { describe, expect, it } from 'vitest';
import { IMAGE_TRIAL, imageCount, isImageTrialSku, safeImageName, trialFirm, withCommon } from '@/lib/listing-images';

describe('Drive product image trial', () => {
  it('uses only VRIKSHAA and KRISHIVANTA for the confirmed (S) TRBCH SKU', () => {
    expect(IMAGE_TRIAL.firms.map(item => item.firm)).toEqual(['VRIKSHAA', 'KRISHIVANTA']);
    expect(trialFirm('KRISHIVANTA')?.skuFolderId).toBe('1VnrdcDKyDF8quqAhBFw627vgqaPzncdR');
    expect(trialFirm('Baghban Mart')).toBeUndefined();
    expect(isImageTrialSku('(S) TRBCH')).toBe(true);
    expect(isImageTrialSku(' (s)  trbch ')).toBe(true);
    expect(isImageTrialSku('(S) TRBCH 2')).toBe(false);
    expect(isImageTrialSku('(S) BHAJI G')).toBe(false);
  });
  it('counts photos across every catalog set of a firm', () => {
    const image = { id: 'a', name: 'a.png', mimeType: 'image/png', thumbnail: null, viewUrl: '', common: false };
    expect(imageCount([{ name: 'Main catalog', folderId: 'x', images: [image, image] }, { name: '2 ND CATELOG', folderId: 'y', images: [image] }])).toBe(3);
    expect(imageCount(undefined)).toBeUndefined();
  });
  it('puts each catalog\'s own first photo before the shared common photos', () => {
    const photo = (id: string, common = false) => ({ id, name: `${id}.png`, mimeType: 'image/png', thumbnail: null, viewUrl: '', common });
    const common = [photo('c1', true), photo('c2', true)];
    const sets = withCommon([{ name: 'Main catalog', folderId: 'x', images: [photo('first')] }, { name: '2 ND CATELOG', folderId: 'y', images: [photo('second')] }, { name: 'Empty', folderId: 'z', images: [] }], common);
    expect(sets.map(set => [set.name, set.images.map(item => item.id)])).toEqual([['Main catalog', ['first', 'c1', 'c2']], ['2 ND CATELOG', ['second', 'c1', 'c2']]]);
    expect(withCommon([{ name: 'Main catalog', folderId: 'x', images: [] }], common).map(set => set.images.map(item => item.id))).toEqual([['c1', 'c2']]);
    expect(withCommon([{ name: 'Main catalog', folderId: 'x', images: [] }], [])).toEqual([]);
  });
  it('keeps image names but removes directory traversal from download names', () => {
    expect(safeImageName('watermelon.png')).toBe('watermelon.png');
    expect(safeImageName('../../photo.png')).toBe('__.._photo.png');
  });
});
