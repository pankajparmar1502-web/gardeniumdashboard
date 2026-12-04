import { describe, expect, it } from 'vitest';
import { ecomMasters, listingCount, pendingMasters, resolveListingSku } from '@/lib/catalog-listing';
const masters = [{ code: '(S) Zade', category: 'Seeds' }, { code: '(I) 16 MM HOLD 100', category: 'Irrigation' }, { code: '(T) SAWV', category: 'Tools' }];
describe('catalog naming and pending', () => {
  it('ignores capital/small-letter and cosmetic-spacing differences', () => {
    expect(resolveListingSku('(S) Zade', masters).valid).toBe(true);
    expect(resolveListingSku('(S)  Zade', masters)).toMatchObject({ valid: true, master: masters[0] });
    expect(resolveListingSku('  (S) Zade ', masters)).toMatchObject({ valid: true, master: masters[0] });
    expect(resolveListingSku('(s) zade', masters)).toMatchObject({ valid: true, master: masters[0] });
  });
  it('resolves a second listing with one star', () => {
    expect(resolveListingSku('(S) Zade*', masters).master?.code).toBe('(S) Zade');
    expect(resolveListingSku('(S) Zade**', masters).valid).toBe(false);
  });
  it('counts variation listings once each', () => {
    expect(resolveListingSku('(I) 16 MM HOLD 100V', masters).master?.code).toBe('(I) 16 MM HOLD 100');
    expect(listingCount([{ sku: '(I) 16 MM HOLD 100' }, { sku: '(I) 16 MM HOLD 100V' }])).toBe(2);
  });
  it('resolves V star as a second variation, including lowercase letters', () => {
    expect(resolveListingSku('(I) 16 MM HOLD 100V*', masters).master?.code).toBe('(I) 16 MM HOLD 100');
    expect(resolveListingSku('(i) 16 mm hold 100v*', masters).master?.code).toBe('(I) 16 MM HOLD 100');
    expect(resolveListingSku(' (i) 16  mm hold 100 v* ', masters).master?.code).toBe('(I) 16 MM HOLD 100');
  });
  it('does not strip V that is part of the exact master', () => {
    expect(resolveListingSku('(T) SAWV', masters).suffix).toBe('');
  });
  it('derives missing listings per account and across all accounts', () => {
    const listings = [{ sku: '(S) Zade*', firm_name: 'Krishivanta' }, { sku: '(I) 16 MM HOLD 100V*', firm_name: 'Vanyora' }];
    expect(pendingMasters(masters, listings, 'Krishivanta').map(m => m.code)).toEqual(['(I) 16 MM HOLD 100', '(T) SAWV']);
    expect(pendingMasters(masters, listings, null).map(m => m.code)).toEqual(['(T) SAWV']);
    expect(pendingMasters(masters, [{ sku: ' (s)  zade ', firm_name: 'Krishivanta' }], 'Krishivanta').map(m => m.code)).not.toContain('(S) Zade');
  });
});

describe('Shop/B2B Only master SKUs', () => {
  const masters = [{ code: '(T) SAWV', category: 'Tools', shop_only: true }, { code: '(S) Zade', category: 'Seeds', shop_only: false }];
  it('stay out of Meesho Pending while e-commerce SKUs remain pending', () => {
    expect(pendingMasters(ecomMasters(masters), [], 'Krishivanta').map(m => m.code)).toEqual(['(S) Zade']);
  });
  it('still resolve as valid listings, so they never become a SKU mismatch', () => {
    expect(resolveListingSku('(T) SAWV', masters).valid).toBe(true);
  });
});
