import { describe, expect, it } from 'vitest';
import { IMAGE_TRIAL, imageCount, isImageTrialSku, safeImageName, catalogPhotos, trialFirm } from '@/lib/listing-images';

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
  it('counts only a firm\'s own photos and builds a catalog ZIP as own photo then common photos', () => {
    const photo = (id: string, common = false) => ({ id, name: `${id}.png`, mimeType: 'image/png', thumbnail: null, viewUrl: '', common });
    const common = [photo('c1', true), photo('c2', true)];
    const sets = [{ name: 'Main catalog', folderId: 'x', images: [photo('first')] }, { name: '2 ND CATELOG', folderId: 'y', images: [photo('second')] }];
    expect(imageCount({ sets, common })).toBe(2);
    expect(imageCount(undefined)).toBeUndefined();
    expect(sets.map(set => catalogPhotos(set, common).map(item => item.id))).toEqual([['first', 'c1', 'c2'], ['second', 'c1', 'c2']]);
  });
  it('keeps image names but removes directory traversal from download names', () => {
    expect(safeImageName('watermelon.png')).toBe('watermelon.png');
    expect(safeImageName('../../photo.png')).toBe('__.._photo.png');
  });
});
