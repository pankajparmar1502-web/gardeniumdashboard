import { z } from 'zod';
import { createSkuResolver, skuIdentity } from './sku-resolution';
import { dispatchDate } from './dispatch-report';
import { expandParcels, parcelAwbMap } from './parcels';

export const ADVERTISEMENT_PERCENT = 10;
export const MARGIN_PERCENT = 30;
// Flipkart Mapping (latching on another seller's catalog): the price is market-led, so the floor keeps a 10% margin (user rule).
export const MAPPING_MARGIN_PERCENT = 10;
export const FIXED_COST = 10;
export const SEEDS_PURCHASE_COST = 7;
export const SEEDS_TRANSPORT_COST = 0.1;
export const PLANTS_TRANSPORT_COST = 2;
export const MIN_DISPATCHES = 5;
export const pricingInputSchema = z.object({
  sku: z.string().trim().min(1),
  purchase_cost: z.number().finite().min(0).max(10000000),
  hsn_code: z.string().trim().max(20),
  gst_percent: z.number().finite().min(0).max(100),
  fixed_cost: z.number().finite().min(0).max(10000000),
  transport_cost: z.number().finite().min(0).max(10000000),
  advertisement_percent: z.number().finite().min(0).max(99).default(ADVERTISEMENT_PERCENT),
  margin_percent: z.number().finite().min(0).max(99).default(MARGIN_PERCENT),
  // Seeds only: what 1 kg of loose seed costs, used to work out how many grams go in a packet.
  purchase_rate_per_kg: z.number().finite().positive().max(10000000).nullable().default(null),
}).refine(i => i.advertisement_percent + i.margin_percent < 100, { message: 'Advertisement and margin together must be below 100%' });
export type PricingInput = z.input<typeof pricingInputSchema>;
export type PricingPlatform = 'Meesho' | 'Flipkart';
export type PricingSources = { dispatches: number; customerReturns: number; returnPercent: number | null; averageReturnCost: number | null; chargedReturns: number; positiveSettlementAverage: number | null };
export const emptySources = (): PricingSources => ({ dispatches: 0, customerReturns: 0, returnPercent: null, averageReturnCost: null, chargedReturns: 0, positiveSettlementAverage: null });
const normalizeCategory = (category: string) => category.trim().toLowerCase().replace(/\s+/g, ' ');
export const isSeeds = (category: string) => ['seeds', 'vegetable seeds'].includes(normalizeCategory(category));
export const isPlants = (category: string) => normalizeCategory(category) === 'plants';
export function defaultHsnCode(category: string): string {
  if (isPlants(category)) return '0602';
  if (isSeeds(category)) return '1209';
  return '';
}
// Plants and vegetable seeds carry no GST; the value stays editable per SKU.
export const defaultGstPercent = (category: string) => isPlants(category) || isSeeds(category) ? 0 : null;
// Combo seed packs cost more than a plain ₹7 pack, so purchase cost is only a starting value.
export const defaultPurchaseCost = (category: string) => isSeeds(category) ? SEEDS_PURCHASE_COST : null;
/** Grams of seed in one packet: the packet's purchase cost ÷ the 1 kg rate × 1000 (user rule: ₹7 of seed per packet). */
export function seedPacketGrams(purchaseCost: number, ratePerKg: number | null | undefined): number | null {
  if (!ratePerKg || !(ratePerKg > 0) || !(purchaseCost > 0)) return null;
  return Math.round(purchaseCost / ratePerKg * 1000 * 100) / 100;
}
// Plants start at ₹2 transport (user rule) but stay editable; Seeds are fixed at ₹0.10.
export const defaultTransportCost = (category: string) => isSeeds(category) ? SEEDS_TRANSPORT_COST : isPlants(category) ? PLANTS_TRANSPORT_COST : null;
// Business rules (user): fixed cost is always ₹10; Seeds transport is always ₹0.10.
export function effectiveInput(input: PricingInput, category: string): PricingInput {
  return { ...input, hsn_code: input.hsn_code.trim() || defaultHsnCode(category), fixed_cost: FIXED_COST, transport_cost: isSeeds(category) ? SEEDS_TRANSPORT_COST : input.transport_cost };
}
/** HSN code and GST % as Finance pricing holds them for a SKU; the category rule applies until pricing is saved. */
export function skuTax(input: PricingInput | undefined, category: string): { hsn: string | null; gst: number | null } {
  return { hsn: (input ? effectiveInput(input, category).hsn_code : defaultHsnCode(category)) || null, gst: input ? input.gst_percent : defaultGstPercent(category) };
}
// Seeds have every pricing input fixed by rule, so they can be saved without manual entry.
export function defaultPricingInput(sku: string, category: string, marginPercent?: number): PricingInput | null {
  if (!isSeeds(category)) return null;
  return { sku, purchase_cost: SEEDS_PURCHASE_COST, hsn_code: defaultHsnCode(category), gst_percent: 0, fixed_cost: FIXED_COST, transport_cost: SEEDS_TRANSPORT_COST, ...(marginPercent === undefined ? {} : { margin_percent: marginPercent }) };
}
export const isFlipkartNonReturnable = (category: string, platform: PricingPlatform) => platform === 'Flipkart' && isPlants(category);
export const PLATFORM_AVERAGE_SKU = '__platform_average__';
export type ReturnBasis = 'actual' | 'default' | 'non-returnable';
// Below 5 dispatched parcels use 0%; thereafter use actual customer returns.
// SKUs without their own settlement return charges use the platform-wide average.
export function effectiveSources(s: PricingSources, category: string, platform: PricingPlatform, platformAverageCost: number | null): PricingSources & { basis: ReturnBasis } {
  if (isFlipkartNonReturnable(category, platform)) return { ...s, returnPercent: 0, averageReturnCost: 0, basis: 'non-returnable' };
  const actual = s.dispatches >= MIN_DISPATCHES;
  return { ...s, returnPercent: actual ? s.customerReturns / s.dispatches * 100 : 0, averageReturnCost: s.averageReturnCost ?? platformAverageCost, basis: actual ? 'actual' : 'default' };
}
const round = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
const key = (sku: string, platform: string) => JSON.stringify([skuIdentity(sku), platform.toLowerCase()]);
export const pricingSourceKey = key;

export function pricingPending(saved: boolean, meeshoPrice: number | null, flipkartPrice: number | null, shopOnly = false) {
  return !shopOnly && (!saved || meeshoPrice === null || flipkartPrice === null);
}

/** The selling price shown in Finance for one SKU and marketplace; null until pricing and packaging are set. */
export function listedSellingPrice(input: PricingInput | undefined, category: string, packaging: number | null, sources: Map<string, PricingSources>, platform: PricingPlatform) {
  if (!input) return null;
  const average = sources.get(key(PLATFORM_AVERAGE_SKU, platform))?.averageReturnCost ?? null;
  return calculatePricing(effectiveInput(input, category), packaging, effectiveSources(sources.get(key(input.sku, platform)) ?? emptySources(), category, platform, average)).sellingPrice;
}

/** Margins the user keeps per category: the business margin put on its SKUs and the minimum margin of its Flipkart Mapping listings. */
export type CategoryMargin = { margin: number; mapping: number };
export const categoryMarginSchema = z.object({ category: z.string().trim().min(1), margin_percent: z.number().finite().min(0).max(99), mapping_margin_percent: z.number().finite().min(0).max(99) });
export function categoryMargins(rows: { category: string; margin_percent: number | string; mapping_margin_percent: number | string }[]) {
  return new Map(rows.map(r => [normalizeCategory(r.category), { margin: Number(r.margin_percent), mapping: Number(r.mapping_margin_percent) }] as const));
}
/** A category without its own saved margins keeps the usual 30% and 10%. */
export function categoryMargin(rules: Map<string, CategoryMargin> | undefined, category: string): CategoryMargin {
  return rules?.get(normalizeCategory(category)) ?? { margin: MARGIN_PERCENT, mapping: MAPPING_MARGIN_PERCENT };
}
/** SKUs of a category whose advertisement share leaves no room for the new margins (shares must stay below 100%). */
export function marginBlockedSkus(masters: { code: string; category: string }[], inputs: Map<string, PricingInput>, category: string, margin: number, mapping: number) {
  return masters.filter(m => normalizeCategory(m.category) === normalizeCategory(category)).flatMap(m => {
    const input = inputs.get(m.code);
    return input && (input.advertisement_percent ?? ADVERTISEMENT_PERCENT) + Math.max(margin, mapping) >= 100 ? [m.code] : [];
  });
}
/** Same costs and advertisement, but the minimum margin of a Flipkart Mapping listing (the category's mapping margin, 10% unless changed). */
export const mappingInput = (input: PricingInput, marginPercent: number = MAPPING_MARGIN_PERCENT): PricingInput => ({ ...input, margin_percent: marginPercent });
/** Pricing a marketplace settlement is measured against: only Flipkart, and only for Mapping SKUs, uses the mapping price. */
export const targetInput = (input: PricingInput, platform: PricingPlatform, flipkartMapping: boolean, mappingMargin: number = MAPPING_MARGIN_PERCENT): PricingInput => platform === 'Flipkart' && flipkartMapping ? mappingInput(input, mappingMargin) : input;
/** Average settlement minus the target price: at or above the target is ok (green), below is short (red). */
export function settlementGap(average: number | null | undefined, target: number | null | undefined) {
  if (average == null || target == null) return null;
  const diff = round(average - target);
  return { diff, ok: diff >= 0 };
}

// Ad budget and margin are shares of the final selling price, not markups on cost.
// Preserve precision until final price; displayed rows reconcile to that price.
export function calculatePricing(input: PricingInput, packaging: number | null, sources: PricingSources) {
  const gst = input.purchase_cost * input.gst_percent / 100;
  const returnBurden = sources.returnPercent === null ? null : sources.returnPercent === 0 ? 0 : sources.averageReturnCost === null ? null : sources.averageReturnCost * sources.returnPercent / 100;
  const subtotal = packaging === null || returnBurden === null ? null : input.purchase_cost + gst + input.fixed_cost + input.transport_cost + packaging + returnBurden;
  const adPercent = input.advertisement_percent ?? ADVERTISEMENT_PERCENT;
  const marginPercent = input.margin_percent ?? MARGIN_PERCENT;
  const sellingPrice = subtotal === null || adPercent + marginPercent >= 100 ? null : round(subtotal / (1 - (adPercent + marginPercent) / 100));
  const advertising = sellingPrice === null ? null : round(sellingPrice * adPercent / 100);
  const margin = sellingPrice === null ? null : round(sellingPrice * marginPercent / 100);
  const rounding = sellingPrice === null || subtotal === null || advertising === null || margin === null ? null : round(sellingPrice - (round(input.purchase_cost) + round(gst) + round(input.fixed_cost) + round(input.transport_cost) + round(packaging ?? 0) + round(returnBurden ?? 0) + advertising + margin));
  return { gst: round(gst), returnBurden: returnBurden === null ? null : round(returnBurden), subtotal: subtotal === null ? null : round(subtotal), sellingPrice, advertising, margin, rounding };
}

type Master = { code: string; category: string };
type Mapping = { raw_sku: string; master_code: string };
export type PricingOrder = { id: string; order_number: string; awb: string | null; marketplace: string; firm: string | null; sku: string | null; drive_path: string | null; drive_year: string | null; drive_month: string | null; drive_platform: string | null };
export type PricingLabel = { order_number: string; awb: string; platform: string; firm: string | null; sku: string | null };
export type PricingReturn = { order_id: string; awb: string | null; return_type: string; restored_at: string | null };
export type PricingSettlement = { id: string; ref: string | null; sku: string | null; platform: string; firm: string; return_charges: number; settlement: number; status: string | null };
const normAwb = (v: string | null) => (v ?? '').replace(/\s+/g, '').toUpperCase();
const accountKey = (firm: string | null, platform: string) => JSON.stringify([firm?.trim() ?? '', platform.toLowerCase()]);

// Lifetime dispatched parcels are the denominator; receipt records are counted
// independently of their dispatch date. Cancelled parcels never enter either count.
export function pricingSources(masters: Master[], mappings: Mapping[], orders: PricingOrder[], labels: PricingLabel[], returns: PricingReturn[], excludedIds: Set<string>, settlements: PricingSettlement[]) {
  const resolve = createSkuResolver(masters, mappings);
  const masterKeys = new Set(masters.map(m => skuIdentity(m.code)));
  const out = new Map<string, PricingSources>();
  const get = (sku: string, platform: string) => {
    const resolved = resolve(sku).code;
    if (!masterKeys.has(skuIdentity(resolved)) || !['meesho', 'flipkart'].includes(platform.toLowerCase())) return null;
    const k = key(resolved, platform);
    const existing = out.get(k);
    if (existing) return existing;
    const row = emptySources(); out.set(k, row); return row;
  };
  const byAccount = new Map<string, PricingOrder[]>();
  for (const order of orders) {
    if (excludedIds.has(order.id) || !dispatchDate(order)) continue;
    const k = accountKey(order.firm, order.marketplace);
    const rows = byAccount.get(k) ?? []; rows.push(order); byAccount.set(k, rows);
  }
  const customerReturns = [...new Map(returns.filter(r => !r.restored_at && r.return_type === 'CUSTOMER_RETURN').map(r => [JSON.stringify([r.order_id, normAwb(r.awb)]), r])).values()];
  for (const [account, rows] of byAccount) {
    const accountLabels = labels.filter(l => accountKey(l.firm, l.platform) === account);
    const awbs = parcelAwbMap(accountLabels);
    const removed = new Set(expandParcels(rows, awbs, customerReturns).map(p => p.parcel_key));
    for (const parcel of expandParcels(rows, awbs)) {
      const label = accountLabels.find(l => l.order_number === parcel.order_number && normAwb(l.awb) === normAwb(parcel.awb));
      const sku = label?.sku || parcel.sku;
      if (!sku) continue;
      const s = get(sku, parcel.marketplace); if (!s) continue;
      s.dispatches++;
      if (!removed.has(parcel.parcel_key)) s.customerReturns++;
    }
  }
  // Consolidate payment revisions/adjustments for the same seller+platform+ref.
  // Refund credits offset return deductions only, never the delivered average.
  const returnGroups = new Map<string, { sku: string; platform: string; signedCharge: number; returned: boolean }>();
  const positive = new Map<string, { total: number; count: number }>();
  for (const line of settlements) {
    if (!line.sku) continue;
    const s = get(line.sku, line.platform); if (!s) continue;
    const k = key(resolve(line.sku).code, line.platform);
    if (line.settlement > 0) {
      const p = positive.get(k) ?? { total: 0, count: 0 }; p.total += line.settlement; p.count++; positive.set(k, p);
    }
    const groupKey = JSON.stringify([accountKey(line.firm, line.platform), line.ref || line.id, k]);
    const g = returnGroups.get(groupKey) ?? { sku: line.sku, platform: line.platform, signedCharge: 0, returned: false };
    g.signedCharge += line.return_charges;
    g.returned ||= line.return_charges < 0 || /^(return|exchange|expect product|product delivered)$/i.test(line.status?.trim() ?? '');
    returnGroups.set(groupKey, g);
  }
  const costs = new Map<string, number>();
  const platformTotals = new Map<string, { total: number; count: number }>();
  for (const g of returnGroups.values()) {
    if (!g.returned) continue;
    const s = get(g.sku, g.platform); if (!s) continue;
    const k = key(resolve(g.sku).code, g.platform);
    s.chargedReturns++;
    const cost = Math.max(0, -g.signedCharge);
    costs.set(k, (costs.get(k) ?? 0) + cost);
    const pk = g.platform.toLowerCase() === 'meesho' ? 'Meesho' : 'Flipkart';
    const t = platformTotals.get(pk) ?? { total: 0, count: 0 }; t.total += cost; t.count++; platformTotals.set(pk, t);
  }
  for (const [k, s] of out) {
    s.returnPercent = s.dispatches ? s.customerReturns / s.dispatches * 100 : null;
    s.averageReturnCost = s.chargedReturns ? (costs.get(k) ?? 0) / s.chargedReturns : null;
    const p = positive.get(k);
    s.positiveSettlementAverage = p?.count ? p.total / p.count : null;
  }
  for (const [platform, t] of platformTotals) out.set(key(PLATFORM_AVERAGE_SKU, platform), { ...emptySources(), chargedReturns: t.count, averageReturnCost: t.total / t.count });
  return out;
}