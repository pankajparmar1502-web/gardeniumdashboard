import { skuIdentity } from './sku-resolution';

export type SettlementCell = { n: number; total: number };
export const emptyCell = (): SettlementCell => ({ n: 0, total: 0 });
const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

/** Flipkart Mapping is marked on a merged SKU, never on the whole Master SKU (user rule); case and spacing are ignored. */
export function mappingSkuKeys(mappings: { raw_sku: string; flipkart_mapping?: boolean | null }[]) {
  return new Set(mappings.flatMap(m => m.flipkart_mapping ? [skuIdentity(m.raw_sku)] : []));
}

/**
 * Settlement received against our price: own-listing units against the own price and
 * mapping units against the mapping price. Null when a needed price is not set.
 */
export function settlementVsPrice(own: SettlementCell, mapped: SettlementCell, ownPrice: number | null, mappingPrice: number | null) {
  const n = own.n + mapped.n;
  if (!n || (own.n > 0 && ownPrice === null) || (mapped.n > 0 && mappingPrice === null)) return null;
  const target = own.n * (ownPrice ?? 0) + mapped.n * (mappingPrice ?? 0);
  const total = round2(own.total + mapped.total - target);
  return { perUnit: round2(total / n), total, price: round2(target / n), ok: total >= 0 };
}
