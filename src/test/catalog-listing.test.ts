import { describe, expect, it } from 'vitest';
import { listingCount, pendingMasters, resolveListingSku } from '@/lib/catalog-listing';
const masters = [{ code: '(S) Zade', category: 'Seeds' }, { code: '(I) 16 MM HOLD 100', category: 'Irrigation' }, { code: '(T) SAWV', category: 'Tools' }];
describe('catalog naming and pending', () => {
  it('requires an exact base SKU and flags incorrect case or spaces', () => {
    expect(resolveListingSku('(S) Zade', masters).valid).toBe(true);
    expect(resolveListingSku('(S)  Zade', masters).valid).toBe(false);
    expect(resolveListingSku('(S) ZADE', masters).valid).toBe(false);
  });
  it('resolves a second listing with one star', () => {
    expect(resolveListingSku('(S) Zade*', masters).master?.code).toBe('(S) Zade');
    expect(resolveListingSku('(S) Zade**', masters).valid).toBe(false);
  });
  it('counts variation listings once each', () => {
    expect(resolveListingSku('(I) 16 MM HOLD 100V', masters).master?.code).toBe('(I) 16 MM HOLD 100');
    expect(listingCount([{ sku: '(I) 16 MM HOLD 100' }, { sku: '(I) 16 MM HOLD 100V' }])).toBe(2);
  });
  it('resolves V star as a second variation', () => {
    expect(resolveListingSku('(I) 16 MM HOLD 100V*', masters).master?.code).toBe('(I) 16 MM HOLD 100');
  });
  it('does not strip V that is part of the exact master', () => {
    expect(resolveListingSku('(T) SAWV', masters).suffix).toBe('');
  });
  it('derives missing listings per account and across all accounts', () => {
    const listings = [{ sku: '(S) Zade*', firm_name: 'Krishivanta' }, { sku: '(I) 16 MM HOLD 100V*', firm_name: 'Vanyora' }];
    expect(pendingMasters(masters, listings, 'Krishivanta').map(m => m.code)).toEqual(['(I) 16 MM HOLD 100', '(T) SAWV']);
    expect(pendingMasters(masters, listings, null).map(m => m.code)).toEqual(['(T) SAWV']);
  });
});