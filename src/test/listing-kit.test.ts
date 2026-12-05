import { describe, expect, it } from 'vitest';
import { listingPackage, matchListingRows, packagingSize, skuNameWeightGrams, volumetricWeightGrams } from '@/lib/listing-kit';
import type { Material } from '@/lib/packaging';

const materials: Material[] = [
  { id: 'box', kind: 'box', size: '5*3*3', rate: 2 },
  { id: 'm1', kind: 'meesho', size: 'M1', rate: 1.05, bag_size: '6.5 × 8' },
  { id: 'f0', kind: 'flipkart', size: 'F0', rate: 1, bag_size: '6 × 7' },
];
describe('Listing Kit', () => {
  it('reads Media weight from the SKU name: 0.9 is 900 g, 250/400 are grams', () => {
    expect(skuNameWeightGrams('(M) BON 0.9', 'Media')).toBe(900);
    expect(skuNameWeightGrams('(M) VRMI 1.8', 'Media')).toBe(1800);
    expect(skuNameWeightGrams('(M) KOKO 4.5', 'Media')).toBe(4500);
    expect(skuNameWeightGrams('(M) LEKA 250', 'Media')).toBe(250);
    expect(skuNameWeightGrams('(M) COCHIP 400', 'Media')).toBe(400);
    expect(skuNameWeightGrams('(M) NIM+BONE 0.9 EACH', 'Media')).toBe(1800);
    expect(skuNameWeightGrams('(S) TVR', 'Seeds')).toBeNull();
  });
  it('volumetric weight is L × W × H cm ÷ 5000 kg and needs all three sides', () => {
    expect(volumetricWeightGrams(20, 15, 5)).toBe(300);
    expect(volumetricWeightGrams(20, 15, null)).toBeNull();
  });
  it('takes parcel size from the box, else from the marketplace bag with a 5 cm starting height', () => {
    expect(packagingSize([{ material_id: 'box', quantity: 1 }, { material_id: 'm1', quantity: 1 }], materials, 'meesho')).toMatchObject({ length_cm: 12.7, width_cm: 7.6, height_cm: 7.6 });
    expect(packagingSize([{ material_id: 'm1', quantity: 1 }, { material_id: 'f0', quantity: 1 }], materials, 'meesho')).toMatchObject({ length_cm: 20.3, width_cm: 16.5, height_cm: 5 });
    expect(packagingSize([{ material_id: 'm1', quantity: 1 }, { material_id: 'f0', quantity: 1 }], materials, 'flipkart')).toMatchObject({ length_cm: 17.8, width_cm: 15.2, height_cm: 5 });
  });
  it('lists the higher of actual and volumetric weight; seeds use volumetric, and a height entered for the SKU replaces the 5 cm default', () => {
    const items = [{ material_id: 'm1', quantity: 1 }];
    const base = { sku: '(S) TVR', product_title: '', description: '', keywords: '', listing_category: '', length_cm: null, width_cm: null, weight_g: null };
    expect(listingPackage({ code: '(S) TVR', category: 'Seeds' }, { ...base, height_cm: null }, items, materials, 'meesho').listing_g).toBe(335);
    expect(listingPackage({ code: '(S) TVR', category: 'Seeds' }, { ...base, height_cm: 8 }, items, materials, 'meesho').listing_g).toBe(536);
    expect(listingPackage({ code: '(S) TVR', category: 'Seeds' }, { ...base, height_cm: 1 }, items, materials, 'meesho').listing_g).toBe(67);
    expect(listingPackage({ code: '(M) BON 0.9', category: 'Media' }, { ...base, height_cm: 1 }, items, materials, 'meesho').listing_g).toBe(900);
    expect(listingPackage({ code: '(M) BON 0.9', category: 'Media' }, { ...base, height_cm: 30 }, items, materials, 'meesho').listing_g).toBe(2010);
  });
  it('matches sheet rows to Master SKUs ignoring only case and spacing', () => {
    const rows = [
      { 'Product SKU': '(m)bon 0.9', 'SEO Optimized Product Title': 'Bone Meal', 'Product Description': 'Desc', Keywords: 'bone', 'Product Category': 'Fertilizers' },
      { 'Product SKU': '(M) BON 0.9*', 'SEO Optimized Product Title': 'Other', 'Product Description': 'D', Keywords: 'k', 'Product Category': 'c' },
    ];
    const r = matchListingRows(rows, [{ code: '(M) BON 0.9' }]);
    expect(r.matched).toEqual([{ sku: '(M) BON 0.9', product_title: 'Bone Meal', description: 'Desc', keywords: 'bone', listing_category: 'Fertilizers' }]);
    expect(r.unmatched).toEqual(['(M) BON 0.9*']);
    expect(matchListingRows([{ SKU: 'x' }], []).missing).toEqual(['title', 'description', 'keywords']);
  });
});

describe('listingGaps', () => {
  const full = { listing: { product_title: 'T', description: 'D', keywords: 'K' }, tax: { hsn: '1209', gst: 0 }, platforms: [{ card: 'meesho' as const, price: 99, sizeComplete: true, weight_g: 100 }, { card: 'flipkart' as const, price: 120, sizeComplete: true, weight_g: 100 }], hasPhotos: true };
  it('names every field that is still empty, card by card', async () => {
    const { listingGaps } = await import('@/lib/listing-kit');
    const gaps = listingGaps({ listing: { product_title: 'T', description: ' ', keywords: '' }, tax: { hsn: null, gst: null }, platforms: [{ card: 'meesho', price: null, sizeComplete: false, weight_g: null }, { card: 'flipkart', price: 120, sizeComplete: true, weight_g: 100 }], hasPhotos: false });
    expect(gaps).toEqual({ content: ['Description', 'Keywords'], tax: ['HSN code', 'GST %'], meesho: ['Selling price', 'Parcel size', 'Weight'], flipkart: [], photos: ['Product photos'] });
  });
  it('flags all three text fields when no listing is saved', async () => {
    const { listingGaps } = await import('@/lib/listing-kit');
    expect(listingGaps({ ...full, listing: null }).content).toEqual(['Product title', 'Description', 'Keywords']);
  });
  it('goes back to normal once everything is filled', async () => {
    const { listingGaps } = await import('@/lib/listing-kit');
    expect(Object.values(listingGaps(full)).flat()).toEqual([]);
  });
  it('flags nothing that is still loading and nothing for Shop/B2B Only SKUs', async () => {
    const { listingGaps } = await import('@/lib/listing-kit');
    expect(Object.values(listingGaps({ listing: full.listing })).flat()).toEqual([]);
    expect(Object.values(listingGaps({ shopOnly: true, listing: null, tax: { hsn: null, gst: null }, hasPhotos: false })).flat()).toEqual([]);
  });
});

describe('pending data shown outside the Listing Kit', () => {
  const master = { code: '(S) TEST', category: 'Seeds' };
  const pricing = { inputs: new Map(), recipes: new Map(), materials, sources: new Map() };
  const folders = { firms: [{ firm: 'VRIKSHAA', folderId: 'f1' }], folders: [{ id: 's1', name: '(s)test', parentId: 'f1' }] };
  it('names what is pending for a SKU with nothing filled, with marketplace names on marketplace values', async () => {
    const { gapCount, gapLines, masterListingGaps } = await import('@/lib/listing-kit');
    const gaps = masterListingGaps(master, null, pricing, { firms: folders.firms, folders: [] });
    expect(gapLines(gaps)).toEqual(['Product title, Description, Keywords', 'Meesho: Selling price, Parcel size, Weight', 'Flipkart: Selling price, Parcel size, Weight', 'Product photos']);
    expect(gapCount(gaps)).toBe(10);
  });
  it('flags nothing while data is still loading, and nothing for a Shop/B2B Only SKU', async () => {
    const { gapCount, masterListingGaps } = await import('@/lib/listing-kit');
    expect(gapCount(masterListingGaps(master, undefined, undefined, undefined))).toBe(0);
    expect(gapCount(masterListingGaps({ ...master, shop_only: true }, null, pricing, { firms: [], folders: [] }))).toBe(0);
  });
  it('drops an item the moment its data exists: text saved and a Drive folder found', async () => {
    const { gapLines, masterListingGaps } = await import('@/lib/listing-kit');
    const listing = { sku: master.code, product_title: 'T', description: 'D', keywords: 'K', listing_category: '', length_cm: null, width_cm: null, height_cm: null, weight_g: null };
    expect(gapLines(masterListingGaps(master, listing, undefined, folders))).toEqual([]);
  });
});
