import { describe, expect, it } from 'vitest';
import { followsRate, scaleInput, variantDefaults, variantOf, variantSiblings } from '@/lib/sku-variants';
import type { PricingInput } from '@/lib/sku-pricing';

const row = (sku: string, purchase_cost: number, transport_cost: number, extra: Partial<PricingInput> = {}): PricingInput => ({ sku, purchase_cost, transport_cost, hsn_code: '84248200', gst_percent: 5, fixed_cost: 10, advertisement_percent: 10, margin_percent: 30, ...extra });
const masters = ['(I) RED D 25', '(I) RED D 50', '(I) RED D 75', '(I) RED D 100', '(I) RED D 200', '(I) T 25'].map(code => ({ code, category: 'Irrigation' }))
  .concat(['(M) BON 0.9', '(M) BON 400', '(M) VRMI 25 k', '(M) VRMI+COCO 0.9 EACH'].map(code => ({ code, category: 'Media' })))
  .concat(['(C) POWER GROW 20', '(C) POWER GROW 100', '(C) RTZ'].map(code => ({ code, category: 'Chemicals' })));
const member = (code: string) => { const m = masters.find(x => x.code === code)!; return { ...m, variant: variantOf(m.code, m.category)! }; };

describe('product variants', () => {
  it('reads piece packs and weight packs from the SKU code', () => {
    expect(variantOf('(I) RED D 100', 'Irrigation')).toMatchObject({ base: '(I) RED D', size: 100, unit: 'piece' });
    expect(variantOf('(M) BON 0.9', 'Media')).toMatchObject({ size: 0.9, unit: 'kg' });
    expect(variantOf('(M) BON 400', 'Media')).toMatchObject({ size: 0.4, unit: 'kg' });
    expect(variantOf('(M) VRMI 25 k', 'Media')).toMatchObject({ size: 25, unit: 'kg' });
    expect(variantOf('(S) TMT 50', 'Seeds')).toMatchObject({ size: 0.05, unit: 'kg' });
    expect(variantOf('(M) VRMI+COCO 0.9 EACH', 'Media')?.base).toBe('(M) VRMI+COCO EACH');
    expect(variantOf('(C) RTZ', 'Chemicals')).toBeNull();
  });
  it('groups only the packs of one product, ignoring case and spacing', () => {
    expect(variantSiblings(masters, '(I) RED D 100').map(m => m.code)).toEqual(['(I) RED D 25', '(I) RED D 50', '(I) RED D 75', '(I) RED D 200']);
    expect(variantSiblings([...masters, { code: '(i)red d 10', category: 'Irrigation' }], '(I) RED D 100')[0]?.code).toBe('(i)red d 10');
    expect(variantSiblings(masters, '(C) RTZ')).toEqual([]);
  });
  it('prices another pack from the per-piece rate: RED D at ₹0.65 a piece gives ₹48.75 for 75', () => {
    const out = scaleInput(row('(I) RED D 100', 65, 1.2), 100, member('(I) RED D 75'));
    expect(out).toMatchObject({ sku: '(I) RED D 75', purchase_cost: 48.75, transport_cost: 0.9, gst_percent: 5, hsn_code: '84248200', fixed_cost: 10, margin_percent: 30 });
  });
  it('prices a weight pack from the per-kg rate: BON at ₹6 a kg gives ₹2.40 for 400 gm', () => {
    expect(scaleInput(row('(M) BON 0.9', 5.4, 1.8), 0.9, member('(M) BON 400'))).toMatchObject({ purchase_cost: 2.4, transport_cost: 0.8 });
  });
  it('fills packs without pricing only when the saved packs share one rate', () => {
    const same = new Map([row('(I) RED D 25', 16.25, 0.3), row('(I) RED D 50', 32.5, 0.6), row('(I) RED D 100', 65, 1.2)].map(r => [r.sku, r]));
    expect(variantDefaults(masters, same).map(r => [r.sku, r.purchase_cost, r.transport_cost])).toEqual([['(I) RED D 75', 48.75, 0.9], ['(I) RED D 200', 130, 2.4]]);
    const mixed = new Map([row('(I) RED D 25', 16.25, 0.3), row('(I) RED D 100', 50, 1.2)].map(r => [r.sku, r]));
    expect(variantDefaults(masters, mixed)).toEqual([]);
  });
  it('sees packs bought at a different rate as not following', () => {
    expect(followsRate(row('(C) POWER GROW 20', 12, 1), 20, member('(C) POWER GROW 100'), row('(C) POWER GROW 100', 45, 1))).toBe(false);
    expect(followsRate(row('(I) RED D 100', 65, 1.2), 100, member('(I) RED D 25'), row('(I) RED D 25', 16.25, 0.3))).toBe(true);
  });
});
