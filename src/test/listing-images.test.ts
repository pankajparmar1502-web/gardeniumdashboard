import { describe, expect, it } from 'vitest';
import { IMAGE_TRIAL, imageCount, isImageTrialSku, safeImageName, trialFirm } from '@/lib/listing-images';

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
    const image = { id: 'a', name: 'a.png', mimeType: 'image/png', thumbnail: null, viewUrl: '' };
    expect(imageCount([{ name: 'Main catalog', folderId: 'x', images: [image, image] }, { name: '2 ND CATELOG', folderId: 'y', images: [image] }])).toBe(3);
    expect(imageCount(undefined)).toBeUndefined();
  });
  it('keeps image names but removes directory traversal from download names', () => {
    expect(safeImageName('watermelon.png')).toBe('watermelon.png');
    expect(safeImageName('../../photo.png')).toBe('__.._photo.png');
  });
});
