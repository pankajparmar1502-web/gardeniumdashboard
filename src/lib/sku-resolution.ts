type MasterSku = { code: string; category: string };
type SkuMapping = { raw_sku: string; master_code: string };

// Only cosmetic whitespace/case differences are equivalent; pack sizes and
// suffixes still require the staff's explicit mapping.
export const skuIdentity = (sku: string) => sku.trim().replace(/\s+/g, " ").toUpperCase();
// Global naming rule: letter case is cosmetic, while extra spaces stay significant here.
export const skuCaseIdentity = (sku: string) => sku.trim().toUpperCase();

function buildSkuResolver(masters: MasterSku[], mappings: SkuMapping[], identity: (sku: string) => string) {
  const masterByKey = new Map(masters.map((m) => [identity(m.code), m]));
  const exactMappings = new Map(mappings.map((m) => [m.raw_sku.trim(), m.master_code]));
  const normalizedMappings = new Map<string, Set<string>>();
  for (const m of mappings) {
    const key = identity(m.raw_sku);
    const targets = normalizedMappings.get(key) ?? new Set<string>();
    targets.add(m.master_code);
    normalizedMappings.set(key, targets);
  }
  return (sku: string) => {
    const raw = sku.trim();
    const candidates = normalizedMappings.get(identity(raw));
    const mapped = exactMappings.get(raw) ?? (candidates?.size === 1 ? [...candidates][0] : undefined);
    const master = masterByKey.get(identity(mapped ?? raw));
    return { code: master?.code ?? mapped ?? raw, category: master?.category };
  };
}

export function createSkuResolver(masters: MasterSku[], mappings: SkuMapping[]) {
  return buildSkuResolver(masters, mappings, skuIdentity);
}

/** Case-insensitive resolution for catalog, packing, returns and inventory; spaces are not collapsed. */
export function createCaseSkuResolver(masters: MasterSku[], mappings: SkuMapping[]) {
  return buildSkuResolver(masters, mappings, skuCaseIdentity);
}