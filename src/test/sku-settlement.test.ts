import { describe, expect, it } from 'vitest';
import { emptyCell, mappingSkuKeys, settlementVsPrice, topSettlementGaps, type SettlementGapEntry } from '@/lib/sku-settlement';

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

describe('Top plus and minus cards', () => {
  const entry = (sku: string, units: number, total: number, perUnit: number): SettlementGapEntry => ({ master: 'MASTER', sku, platform: 'Flipkart', mapping: true, units, gap: { total, perUnit, price: 100, ok: total >= 0 } });
  it('selects the greatest total plus, not the greatest per-unit gap', () => {
    const top = topSettlementGaps([entry('Small pack', 1, 50, 50), entry('Many units', 100, 200, 2)]);
    expect(top.plus?.sku).toBe('Many units');
    expect(top.plus?.gap).toEqual({ total: 200, perUnit: 2, price: 100, ok: true });
  });
  it('selects the greatest total shortage independently of the plus', () => {
    const top = topSettlementGaps([entry('Plus', 10, 100, 10), entry('Small loss', 1, -50, -50), entry('Largest loss', 100, -300, -3)]);
    expect(top.minus?.sku).toBe('Largest loss');
    expect(top.minus?.gap.total).toBe(-300);
    expect(top.plus?.sku).toBe('Plus');
  });
  it('does not report zero gaps or unpriced/empty filtered data as plus or minus', () => {
    expect(topSettlementGaps([])).toEqual({ plus: null, minus: null });
    expect(topSettlementGaps([entry('Equal', 1, 0, 0), entry('No units', 0, 50, 50)])).toEqual({ plus: null, minus: null });
  });
  it('uses only the supplied filtered rows and resolves ties consistently', () => {
    expect(topSettlementGaps([entry('B', 2, 20, 10), entry('A', 2, 20, 10)]).plus?.sku).toBe('A');
    expect(topSettlementGaps([entry('B', 2, 20, 10)]).plus?.sku).toBe('B');
  });
});
