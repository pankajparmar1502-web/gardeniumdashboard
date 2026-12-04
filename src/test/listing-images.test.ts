import { describe, expect, it } from 'vitest';
import { PRODUCT_IMAGES, imageCount, safeImageName, catalogPhotos, skuSources, type ImageFolderIndex } from '@/lib/listing-images';

describe('Drive product images', () => {
  const index: ImageFolderIndex = {
    firms: [{ firm: 'KRISHIVANTA', folderId: 'firm-k' }, { firm: 'VANYORA', folderId: 'firm-n' }, { firm: 'VRIKSHAA', folderId: 'firm-v' }],
    folders: [
      { id: 'sku-v', name: '(S) TRBCH', parentId: 'firm-v' }, { id: 'sku-k', name: ' (s)  trbch ', parentId: 'firm-k' },
      { id: 'other', name: '(S) TRBCH 2', parentId: 'firm-n' }, { id: 'c-trbch', name: '(S) TRBCH', parentId: PRODUCT_IMAGES.commonFolderId },
      { id: 'c-ddhi', name: '(S) DDHI', parentId: PRODUCT_IMAGES.commonFolderId },
    ],
  };
  it('finds a SKU\'s folder in every firm by name, ignoring case and spacing, and names the firms without one', () => {
    expect(skuSources(index, '(S) TRBCH')).toEqual({
      firms: [{ firm: 'KRISHIVANTA', firmFolderId: 'firm-k', skuFolderId: 'sku-k' }, { firm: 'VRIKSHAA', firmFolderId: 'firm-v', skuFolderId: 'sku-v' }],
      withoutFolder: ['VANYORA'], commonSkuFolderId: 'c-trbch',
    });
  });
  it('works for any SKU: common photos only, or no folder at all', () => {
    expect(skuSources(index, '(S) DDHI')).toEqual({ firms: [], withoutFolder: ['KRISHIVANTA', 'VANYORA', 'VRIKSHAA'], commonSkuFolderId: 'c-ddhi' });
    expect(skuSources(index, '(S) BHAJI G')).toMatchObject({ firms: [], commonSkuFolderId: null });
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
