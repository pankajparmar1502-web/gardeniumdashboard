import { describe, expect, it } from 'vitest';
import { ADVERTISEMENT_PERCENT, MARGIN_PERCENT, MAPPING_MARGIN_PERCENT, mappingInput, targetInput, settlementGap, calculatePricing, emptySources, pricingInputSchema, pricingSourceKey, pricingSources, type PricingOrder, type PricingSettlement } from '@/lib/sku-pricing';
import { packagingCost, type Material } from '@/lib/packaging';

const input = { sku: '(S) TVR', purchase_cost: 100, gst_percent: 18, hsn_code: '1234', fixed_cost: 5, transport_cost: 7 };
const sources = { ...emptySources(), dispatches: 10, customerReturns: 2, returnPercent: 20, averageReturnCost: 50 };
const order = (id: string, awb: string, platform = 'Meesho'): PricingOrder => ({ id, order_number: id, awb, marketplace: platform, firm: 'Vanyora', sku: '(s)tvr', drive_path: 'ORDER DATA / 2026 / November / Meesho / 28 / label.pdf', drive_year: '2026', drive_month: 'November', drive_platform: platform });
const line = (id: string, platform: string, charge: number, settlement = -50): PricingSettlement => ({ id, ref: id, platform, firm: 'Vanyora', sku: '(s)tvr', return_charges: charge, settlement, status: charge < 0 ? 'Return' : 'Delivered' });
const masters = [{ code: '(S) TVR', category: 'Seeds' }];
describe('SKU pricing rules', () => {
  it('includes advertising equal to 10% of final selling price by default', () => {
    const result = calculatePricing(input, 10, sources);
    expect(ADVERTISEMENT_PERCENT).toBe(10);
    expect(result.sellingPrice).toBe(250);
    expect(result.advertising).toBe(25);
  });
  it('includes margin equal to 30% of final selling price by default, not a cost markup', () => {
    const result = calculatePricing(input, 10, sources);
    expect(MARGIN_PERCENT).toBe(30);
    expect(result.margin).toBe(75);
    expect(result.subtotal).toBe(150);
  });
  it('calculates GST on purchase cost and weights return charge by customer return percentage', () => {
    const result = calculatePricing(input, 10, sources);
    expect(result.gst).toBe(18);
    expect(result.returnBurden).toBe(10);
  });
  it('uses the correct platform packaging cost in each selling price', () => {
    const materials: Material[] = [{ id: 'm', kind: 'meesho', size: 'M1', rate: 1.05 }, { id: 'f', kind: 'flipkart', size: 'F0', rate: 1 }];
    const recipe = [{ material_id: 'm', quantity: 1 }, { material_id: 'f', quantity: 1 }];
    expect(calculatePricing(input, packagingCost(recipe, materials, 'meesho'), sources).sellingPrice).toBe(235.08);
    expect(calculatePricing(input, packagingCost(recipe, materials, 'flipkart'), sources).sellingPrice).toBe(235);
  });
  it('never invents missing packaging or return data', () => {
    expect(calculatePricing(input, null, sources).sellingPrice).toBeNull();
    expect(calculatePricing(input, 10, emptySources()).sellingPrice).toBeNull();
    expect(calculatePricing(input, 10, { ...sources, averageReturnCost: null }).sellingPrice).toBeNull();
    expect(calculatePricing(input, 10, { ...sources, returnPercent: 0, averageReturnCost: null }).returnBurden).toBe(0);
  });
  it('validates non-negative costs and GST bounds', () => {
    expect(pricingInputSchema.safeParse({ ...input, purchase_cost: -1 }).success).toBe(false);
    expect(pricingInputSchema.safeParse({ ...input, gst_percent: 101 }).success).toBe(false);
    expect(pricingInputSchema.safeParse(input).success).toBe(true);
  });
  it('counts a returned AWB only once and ignores restored returns, cancellations and undated dispatches', () => {
    const orders = [order('one', 'A'), order('two', 'B'), { ...order('cancel', 'C') }, { ...order('undated', 'D'), drive_path: null }];
    const returns = [{ order_id: 'one', awb: 'A', return_type: 'CUSTOMER_RETURN', restored_at: null }, { order_id: 'one', awb: 'A', return_type: 'CUSTOMER_RETURN', restored_at: null }, { order_id: 'two', awb: 'B', return_type: 'CUSTOMER_RETURN', restored_at: '2026-11-29' }];
    const stats = pricingSources(masters, [], orders, [], returns, new Set(['cancel']), []);
    expect(stats.get(pricingSourceKey('(S) TVR', 'Meesho'))).toMatchObject({ dispatches: 2, customerReturns: 1, returnPercent: 50 });
  });
  it('keeps Meesho and Flipkart return rates and charges separate; normalizes case/spacing', () => {
    const stats = pricingSources(masters, [], [order('m', 'M'), order('m2', 'M2'), order('f', 'F', 'Flipkart')], [], [{ order_id: 'm', awb: 'M', return_type: 'CUSTOMER_RETURN', restored_at: null }], new Set(), [line('mr', 'Meesho', -80), line('fr', 'Flipkart', -120)]);
    expect(stats.get(pricingSourceKey('(S) TVR', 'Meesho'))).toMatchObject({ returnPercent: 50, averageReturnCost: 80 });
    expect(stats.get(pricingSourceKey('(s)tvr', 'Flipkart'))).toMatchObject({ returnPercent: 0, averageReturnCost: 120 });
  });
  it('keeps seller references separate and offsets refunded charges without changing positive delivered average', () => {
    const stats = pricingSources(masters, [], [], [], [], new Set(), [line('ref', 'Meesho', -80), { ...line('refund', 'Meesho', 20, 20), ref: 'ref' }, { ...line('ref', 'Meesho', -100), firm: 'Krishivanta' }, line('d1', 'Meesho', 0, 200), line('d2', 'Meesho', 0, 100)]);
    expect(stats.get(pricingSourceKey('(S) TVR', 'Meesho'))).toMatchObject({ chargedReturns: 2, averageReturnCost: 80, positiveSettlementAverage: 320 / 3 });
  });
  it('does not auto-merge suffixes but honors explicit staff mapping', () => {
    const row = { ...order('v', 'V'), sku: '(S) TVR*' };
    expect(pricingSources(masters, [], [row], [], [], new Set(), []).size).toBe(0);
    const stats = pricingSources(masters, [{ raw_sku: '(S) TVR*', master_code: '(S) TVR' }], [row], [], [], new Set(), []);
    expect(stats.get(pricingSourceKey('(S) TVR', 'Meesho'))?.dispatches).toBe(1);
  });
  it('does not pull a same-number parcel from another seller account', () => {
    const stats = pricingSources(masters, [], [order('one', 'A')], [{ order_number: 'one', awb: 'B', platform: 'Meesho', firm: 'Krishivanta', sku: '(S) TVR' }], [], new Set(), []);
    expect(stats.get(pricingSourceKey('(S) TVR', 'Meesho'))?.dispatches).toBe(1);
  });
});
import { effectiveInput, effectiveSources, defaultGstPercent, defaultPurchaseCost, defaultTransportCost, defaultPricingInput, isSeeds, pricingPending } from '@/lib/sku-pricing';
describe('pending pricing', () => {
  it('marks unsaved inputs as pending even when default calculations exist', () => expect(pricingPending(false, 47.33, 47.2)).toBe(true));
  it('marks saved but incomplete marketplace pricing as pending', () => {
    expect(pricingPending(true, null, 47.2)).toBe(true);
    expect(pricingPending(true, 47.33, null)).toBe(true);
  });
  it('clears pending only when saved and both marketplace calculations are complete', () => expect(pricingPending(true, 47.33, 47.2)).toBe(false));
});
describe('pricing business rules', () => {
  const base = { sku: 'X', purchase_cost: 50, hsn_code: '', gst_percent: 0, fixed_cost: 0, transport_cost: 0 };
  it('fixed cost is always ₹10', () => expect(effectiveInput(base, 'Tools').fixed_cost).toBe(10));
  it('defaults every Plants SKU with blank HSN to 0602, retaining the leading zero', () => {
    expect(effectiveInput(base, 'Plants').hsn_code).toBe('0602');
    expect(effectiveInput({ ...base, hsn_code: '  ' }, ' plants ').hsn_code).toBe('0602');
  });
  it('defaults vegetable seed SKUs to 1209, including the current Seeds category', () => {
    expect(effectiveInput(base, 'Seeds').hsn_code).toBe('1209');
    expect(effectiveInput(base, 'Vegetable Seeds').hsn_code).toBe('1209');
  });
  it('preserves manually entered HSN and does not default unrelated categories', () => {
    expect(effectiveInput({ ...base, hsn_code: '060290' }, 'Plants').hsn_code).toBe('060290');
    expect(effectiveInput(base, 'Tools').hsn_code).toBe('');
  });
  it('seeds transport cost is always ₹0.10, other categories keep their own value', () => {
    expect(effectiveInput({ ...base, transport_cost: 2 }, 'Seeds').transport_cost).toBe(0.1);
    expect(effectiveInput({ ...base, transport_cost: 2 }, 'Vegetable Seeds').transport_cost).toBe(0.1);
    expect(effectiveInput({ ...base, transport_cost: 2 }, 'Tools').transport_cost).toBe(2);
  });
  it('seeds purchase cost starts at ₹7 but stays editable for combo packs', () => {
    expect(defaultPurchaseCost('Seeds')).toBe(7);
    expect(defaultPurchaseCost('Plants')).toBeNull();
    expect(effectiveInput({ ...base, purchase_cost: 45 }, 'Seeds').purchase_cost).toBe(45);
  });
  it('plants and seeds start at 0% GST while other categories have no GST default', () => {
    expect(defaultGstPercent('Plants')).toBe(0);
    expect(defaultGstPercent('Seeds')).toBe(0);
    expect(defaultGstPercent('Vegetable Seeds')).toBe(0);
    expect(defaultGstPercent('Tools')).toBeNull();
  });
  it('seeds transport default is ₹0.10 and other categories have none', () => {
    expect(defaultTransportCost('Seeds')).toBe(0.1);
    expect(defaultTransportCost('Tools')).toBeNull();
  });
  it('plants transport starts at ₹2', () => {
    expect(defaultTransportCost('Plants')).toBe(2);
    expect(defaultTransportCost(' plants ')).toBe(2);
  });
  it('Shop/B2B Only SKUs never count as pricing pending', () => {
    expect(pricingPending(false, null, null, true)).toBe(false);
    expect(pricingPending(false, null, null, false)).toBe(true);
  });
  it('recognizes the seeds category regardless of case or extra spacing', () => {
    expect(isSeeds('  vegetable   seeds ')).toBe(true);
    expect(isSeeds('SEEDS')).toBe(true);
    expect(isSeeds('Tools')).toBe(false);
  });
  it('uses 0% below 5 dispatches even when a customer return exists', () => {
    for (const platform of ['Meesho', 'Flipkart'] as const) {
      expect(effectiveSources({ ...emptySources(), dispatches: 4, customerReturns: 1, returnPercent: 25 }, 'Seeds', platform, 60)).toMatchObject({ returnPercent: 0, averageReturnCost: 60, basis: 'default' });
      expect(effectiveSources(emptySources(), 'Seeds', platform, 60).returnPercent).toBe(0);
    }
  });
  it('uses actual % from exactly 5 dispatches without requiring 5 returns', () => {
    for (const platform of ['Meesho', 'Flipkart'] as const) {
      expect(effectiveSources({ ...emptySources(), dispatches: 5, customerReturns: 1 }, 'Seeds', platform, 60)).toMatchObject({ returnPercent: 20, averageReturnCost: 60, basis: 'actual' });
      expect(effectiveSources({ ...emptySources(), dispatches: 100, customerReturns: 4 }, 'Seeds', platform, 60).returnPercent).toBe(4);
    }
  });
  it('BHAJI G with 5 dispatches and zero returns has no return burden; 15% ad + 45% margin gives ₹47.33, the 10% + 30% default ₹31.55', () => {
    const s = effectiveSources({ ...emptySources(), dispatches: 5, customerReturns: 0 }, 'Seeds', 'Meesho', 195.87);
    const bhaji = { ...base, sku: '(S) BHAJI G', purchase_cost: 7, fixed_cost: 10, transport_cost: 0.1 };
    const result = calculatePricing({ ...bhaji, advertisement_percent: 15, margin_percent: 45 }, 1.83, s);
    expect(calculatePricing(bhaji, 1.83, s).sellingPrice).toBe(31.55);
    expect(s.returnPercent).toBe(0);
    expect(result.returnBurden).toBe(0);
    expect(result.sellingPrice).toBe(47.33);
    expect(result.advertising).toBe(7.1);
    expect(result.margin).toBe(21.3);
  });
  it('Flipkart plants carry no return cost, Meesho plants do', () => {
    const s = { ...emptySources(), dispatches: 50, customerReturns: 10, returnPercent: 20, averageReturnCost: 40 };
    expect(calculatePricing(base, 0, effectiveSources(s, 'Plants', 'Flipkart', 60)).returnBurden).toBe(0);
    expect(calculatePricing(base, 0, effectiveSources(s, 'Plants', 'Meesho', 60)).returnBurden).toBe(8);
  });
});

describe('automatic default pricing', () => {
  it('Seeds save with ₹7 purchase, 0% GST, HSN 1209, ₹10 fixed and ₹0.10 transport', () => expect(defaultPricingInput('(S) TVR', 'Seeds')).toEqual({ sku: '(S) TVR', purchase_cost: 7, hsn_code: '1209', gst_percent: 0, fixed_cost: 10, transport_cost: 0.1 }));
  it('other categories need manual pricing', () => expect(defaultPricingInput('(P) ROSE', 'Plants')).toBeNull());
});

import { seedPacketGrams } from "@/lib/sku-pricing";
describe("seeds packet weight", () => {
  it("gives 10 gm for a ₹7 packet when seed costs ₹700 per kg", () => { expect(seedPacketGrams(7, 700)).toBe(10); });
  it("gives 14 gm when the rate drops to ₹500 per kg", () => { expect(seedPacketGrams(7, 500)).toBe(14); });
  it("has no weight until the 1 kg rate is entered", () => { expect(seedPacketGrams(7, null)).toBeNull(); expect(seedPacketGrams(7, 0)).toBeNull(); });
});

describe('Flipkart Mapping pricing', () => {
  it('prices a mapping listing with the minimum 10% margin and the same costs and advertisement', () => {
    expect(MAPPING_MARGIN_PERCENT).toBe(10);
    const result = calculatePricing(mappingInput({ ...input, margin_percent: 30 }), 10, sources);
    expect(result.subtotal).toBe(150);
    expect(result.sellingPrice).toBe(187.5);
    expect(result.margin).toBe(18.75);
    expect(result.advertising).toBe(18.75);
  });
  it('uses the mapping price only on Flipkart and only for Mapping SKUs', () => {
    const saved = { ...input, margin_percent: 30 };
    expect(targetInput(saved, 'Flipkart', true).margin_percent).toBe(10);
    expect(targetInput(saved, 'Flipkart', false).margin_percent).toBe(30);
    expect(targetInput(saved, 'Meesho', true).margin_percent).toBe(30);
  });
  it('shows a settlement above the price as plus and below it as short', () => {
    expect(settlementGap(205.5, 187.5)).toEqual({ diff: 18, ok: true });
    expect(settlementGap(163.5, 187.5)).toEqual({ diff: -24, ok: false });
    expect(settlementGap(187.5, 187.5)).toEqual({ diff: 0, ok: true });
    expect(settlementGap(120, null)).toBeNull();
    expect(settlementGap(null, 120)).toBeNull();
  });
});

import { categoryMargin, categoryMargins, marginBlockedSkus } from '@/lib/sku-pricing';
describe('category wise margins', () => {
  const rules = categoryMargins([{ category: 'Tools', margin_percent: 25, mapping_margin_percent: '12' }]);
  it('a category keeps 30% margin and 10% mapping margin until the user sets its own', () => {
    expect(categoryMargin(rules, 'Seeds')).toEqual({ margin: 30, mapping: 10 });
    expect(categoryMargin(undefined, 'Seeds')).toEqual({ margin: 30, mapping: 10 });
  });
  it('uses the margins set for the category, ignoring case and spacing', () => expect(categoryMargin(rules, ' tools ')).toEqual({ margin: 25, mapping: 12 }));
  it('prices a mapping listing with the category mapping margin', () => {
    const saved = { ...input, margin_percent: 30 };
    expect(calculatePricing(mappingInput(saved, 12), 10, sources).sellingPrice).toBe(192.31);
    expect(targetInput(saved, 'Flipkart', true, 12).margin_percent).toBe(12);
    expect(targetInput(saved, 'Meesho', true, 12).margin_percent).toBe(30);
  });
  it('new seed pricing starts with the category margin', () => expect(defaultPricingInput('(S) TVR', 'Seeds', 35)?.margin_percent).toBe(35));
  it('names the SKUs whose advertisement share leaves no room for the margin', () => {
    const list = [{ code: 'A', category: 'Tools' }, { code: 'B', category: 'Tools' }, { code: 'C', category: 'Seeds' }];
    const inputs = new Map([['A', { ...input, sku: 'A', advertisement_percent: 60 }], ['B', { ...input, sku: 'B' }], ['C', { ...input, sku: 'C', advertisement_percent: 90 }]]);
    expect(marginBlockedSkus(list, inputs, 'Tools', 40, 10)).toEqual(['A']);
    expect(marginBlockedSkus(list, inputs, 'Tools', 30, 10)).toEqual([]);
  });
});
