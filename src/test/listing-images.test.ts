import { describe, expect, it } from 'vitest';
import { IMAGE_TRIAL, isImageTrialSku, safeImageName } from '@/lib/listing-images';

describe('Drive product image trial', () => {
  it('uses only VRIKSHAA and the confirmed (S) TRBCH SKU', () => {
    expect(IMAGE_TRIAL.firm).toBe('VRIKSHAA');
    expect(isImageTrialSku('(S) TRBCH')).toBe(true);
    expect(isImageTrialSku(' (s)  trbch ')).toBe(true);
    expect(isImageTrialSku('(S) TRBCH 2')).toBe(false);
    expect(isImageTrialSku('(S) BHAJI G')).toBe(false);
  });
  it('keeps image names but removes directory traversal from download names', () => {
    expect(safeImageName('watermelon.png')).toBe('watermelon.png');
    expect(safeImageName('../../photo.png')).toBe('__.._photo.png');
  });
});