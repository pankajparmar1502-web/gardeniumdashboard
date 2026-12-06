import { skuIdentity } from './sku-resolution';
import { effectiveInput, isSeeds, type PricingInput } from './sku-pricing';

/** One pack of a product sold in several sizes: "(I) RED D 100" is 100 pieces of "(I) RED D", "(M) BON 400" is 0.4 kg of "(M) BON". */
export type Variant = { key: string; base: string; size: number; unit: 'kg' | 'piece' };
type Master = { code: string; category: string };
const WEIGHT_CATEGORIES = ['media', 'seeds', 'vegetable seeds'];
const GRAMS_FROM = 50;
const round4 = (v: number) => Math.round((v + Number.EPSILON) * 10000) / 10000;

/** Reads the pack size from the number that ends a SKU code. Media and Seeds are sold by weight: 0.9 / 4.5 / "25 k" are kg, 250 / 400 are grams. Everything else is a piece count. */
export function variantOf(code: string, category: string): Variant | null {
  const m = code.trim().match(/^(.*?\S)\s+(\d+(?:\.\d+)?)\s*(kg|k|gm|g)?(\s+each)?$/i);
  if (!m) return null;
  const n = Number(m[2]); const suffix = (m[3] ?? '').toLowerCase();
  if (!(n > 0)) return null;
  const byWeight = WEIGHT_CATEGORIES.includes(category.trim().toLowerCase()) || suffix !== '';
  const base = `${m[1]}${m[4] ? ' EACH' : ''}`;
  const size = !byWeight ? n : suffix.startsWith('k') ? n : suffix.startsWith('g') || n >= GRAMS_FROM ? n / 1000 : n;
  return { key: JSON.stringify([category.trim().toLowerCase(), skuIdentity(base)]), base, size, unit: byWeight ? 'kg' : 'piece' };
}

export type VariantMember = Master & { variant: Variant };
/** The other packs of the same product, smallest first; empty when the SKU is not sold in several sizes. */
export function variantSiblings(masters: Master[], code: string): VariantMember[] {
  const self = masters.find(m => m.code === code); const own = self ? variantOf(self.code, self.category) : null;
  if (!own) return [];
  return masters.flatMap(m => { const variant = m.code === code ? null : variantOf(m.code, m.category); return variant && variant.key === own.key ? [{ ...m, variant }] : []; }).sort((a, b) => a.variant.size - b.variant.size);
}

/** Pricing of another pack of the same product: purchase and transport follow the pack size, tax, advertisement and margin are copied. */
export function scaleInput(source: PricingInput, sourceSize: number, target: VariantMember): PricingInput {
  const factor = target.variant.size / sourceSize;
  return effectiveInput({ ...source, sku: target.code, purchase_cost: round4(source.purchase_cost * factor), transport_cost: isSeeds(target.category) ? source.transport_cost : round4(source.transport_cost * factor) }, target.category);
}

const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.0051, Math.abs(b) * 0.001);
/** True when a saved pack already follows the same per-piece / per-kg rate and tax as the source pack. */
export function followsRate(source: PricingInput, sourceSize: number, target: VariantMember, saved: PricingInput) {
  const expected = scaleInput(source, sourceSize, target); const actual = effectiveInput(saved, target.category);
  return near(actual.purchase_cost, expected.purchase_cost) && near(actual.transport_cost, expected.transport_cost) && actual.gst_percent === expected.gst_percent && actual.hsn_code.trim() === expected.hsn_code.trim();
}

/** Packs with no pricing yet whose product already has one rate on every saved pack: they are filled from that rate. Products whose packs carry different rates are left alone. */
export function variantDefaults(masters: Master[], inputs: Map<string, PricingInput>): PricingInput[] {
  const groups = new Map<string, VariantMember[]>();
  for (const m of masters) { const variant = variantOf(m.code, m.category); if (variant) groups.set(variant.key, [...(groups.get(variant.key) ?? []), { ...m, variant }]); }
  return [...groups.values()].flatMap(members => {
    const saved = members.filter(m => inputs.has(m.code)); const first = saved[0]; const source = first ? inputs.get(first.code) : undefined;
    if (!first || !source || saved.length === members.length) return [];
    if (!saved.every(m => m === first || followsRate(source, first.variant.size, m, inputs.get(m.code)!))) return [];
    return members.filter(m => !inputs.has(m.code)).map(m => scaleInput(source, first.variant.size, m));
  });
}
