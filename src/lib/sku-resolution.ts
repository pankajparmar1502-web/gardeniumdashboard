type MasterSku = { code: string; category: string };
type SkuMapping = { raw_sku: string; master_code: string };

// Cosmetic whitespace/case differences are equivalent everywhere; pack sizes
// and suffixes still require the staff's explicit mapping.
export const skuIdentity = (sku: string) => sku.trim().replace(/\s+/g, " ").toUpperCase();

export function createSkuResolver(masters: MasterSku[], mappings: SkuMapping[]) {
  const masterByKey = new Map(masters.map((m) => [skuIdentity(m.code), m]));
  const exactMappings = new Map(mappings.map((m) => [m.raw_sku.trim(), m.master_code]));
  const normalizedMappings = new Map<string, Set<string>>();
  for (const m of mappings) {
    const key = skuIdentity(m.raw_sku);
    const targets = normalizedMappings.get(key) ?? new Set<string>();
    targets.add(m.master_code);
    normalizedMappings.set(key, targets);
  }
  return (sku: string) => {
    const raw = sku.trim();
    const candidates = normalizedMappings.get(skuIdentity(raw));
    const mapped = exactMappings.get(raw) ?? (candidates?.size === 1 ? [...candidates][0] : undefined);
    const master = masterByKey.get(skuIdentity(mapped ?? raw));
    return { code: master?.code ?? mapped ?? raw, category: master?.category };
  };
}
