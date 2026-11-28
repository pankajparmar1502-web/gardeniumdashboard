import { describe, it, expect } from 'vitest';
import { listingMismatchReason } from '@/lib/catalog-listing';
import { formatReturnPercent, returnPercent } from '@/lib/return-receipts';
import { computeStock } from '@/lib/inventory';
const m = [{ code: '(TR) FFT', category: 'Tools' }, { code: '(S) VLR', category: 'Seeds' }];
describe('mismatch reasons', () => {
  it('valid and case-only differences have none', () => {
    expect(listingMismatchReason('(TR) FFT*', m)).toBeNull();
    expect(listingMismatchReason('(tr) fft', m)).toBeNull();
  });
  it('space before suffix', () => expect(listingMismatchReason('(TR) FFT *', m)).toContain('space'));
  it('spelling', () => expect(listingMismatchReason('(S) VLOR', m)).toContain('(S) VLR'));
  it('unknown', () => expect(listingMismatchReason('(P) ROSE', m)).toContain('nahi hai'));
});
describe('return percent', () => {
  it('5 of 40 = 12.5%', () => { expect(returnPercent([40, 5])).toBe(12.5); expect(formatReturnPercent([40, 5])).toBe('12.5% (5/40)'); });
  it('no dispatch', () => expect(returnPercent([0, 2])).toBeNull());
});
describe('multi-product links', () => {
  it('one combo dispatch deducts every linked item, return adds both back', () => {
    const items = [{ id: 'a', name: 'Vermi', unit: 'kg' as const, bag_size: null, low_stock: 0, tracking_from: '2026-11-01' }, { id: 'b', name: 'Coco', unit: 'kg' as const, bag_size: null, low_stock: 0, tracking_from: '2026-11-01' }];
    const links = [{ sku: 'C', item_id: 'a', qty_per_unit: 0.9 }, { sku: 'C', item_id: 'b', qty_per_unit: 0.9 }];
    const moves = [{ item_id: 'a', qty: 10, kind: 'purchase' as const, movement_date: '2026-11-01' }, { item_id: 'b', qty: 10, kind: 'purchase' as const, movement_date: '2026-11-01' }];
    const r = computeStock(items, links, moves, [{ sku: 'C', quantity: 2, date: '2026-11-02', excluded: false, returnCondition: null, returnedOn: null }]);
    expect(r.map(x => x.stock)).toEqual([8.2, 8.2]);
    const r2 = computeStock(items, links, moves, [{ sku: 'C', quantity: 1, date: '2026-11-02', excluded: false, returnCondition: 'None', returnedOn: '2026-11-03' }]);
    expect(r2.map(x => x.stock)).toEqual([10, 10]);
  });
});
