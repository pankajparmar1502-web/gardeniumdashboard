import { describe, expect, it } from 'vitest';
import { emptyCell, mappingSkuKeys, settlementVsPrice } from '@/lib/sku-settlement';

describe('Flipkart Mapping on merged SKUs', () => {
  it('marks only the merged SKUs switched on, ignoring case and spacing', () => {
    const keys = mappingSkuKeys([{ raw_sku: 'End Cap 100 ', flipkart_mapping: true }, { raw_sku: '(I) END 100*', flipkart_mapping: false }]);
    expect(keys.has('ENDCAP100')).toBe(true);
    expect(keys.has('(I)END100*')).toBe(false);
    expect(keys.has('(I)END100')).toBe(false);
  });
  it('shows a merged SKU that settles above its price as plus, with the total extra amount', () => {
    expect(settlementVsPrice({ n: 4, total: 589.44 }, emptyCell(), 127.72, null)).toEqual({ perUnit: 19.64, total: 78.56, price: 127.72, ok: true });
  });
  it('shows a mapping merged SKU below the 10% margin mapping price as minus', () => {
    expect(settlementVsPrice(emptyCell(), { n: 8, total: 701.52 }, null, 95.98)).toEqual({ perUnit: -8.29, total: -66.32, price: 95.98, ok: false });
  });
  it('compares a Master SKU with own and mapping units against each one\'s own price', () => {
    expect(settlementVsPrice({ n: 2, total: 260 }, { n: 2, total: 180 }, 120, 100)).toEqual({ perUnit: 0, total: 0, price: 110, ok: true });
  });
  it('gives no result without units or without the needed price', () => {
    expect(settlementVsPrice(emptyCell(), emptyCell(), 100, 80)).toBeNull();
    expect(settlementVsPrice({ n: 1, total: 90 }, emptyCell(), null, 80)).toBeNull();
    expect(settlementVsPrice(emptyCell(), { n: 1, total: 90 }, 100, null)).toBeNull();
  });
});
