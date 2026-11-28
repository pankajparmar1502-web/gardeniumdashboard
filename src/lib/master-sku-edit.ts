export const SKU_CATEGORIES = ["Seeds", "Plants", "Chemicals", "Tools", "Media", "Irrigation"];

export function validateMasterEdit(code: string, category: string, original: string, masters: { code: string }[]) {
  const normalized = code.trim().replace(/\s+/g, " ");
  if (!normalized || normalized.length > 300) throw new Error("Master SKU 1–300 characters ka hona chahiye");
  if (!SKU_CATEGORIES.includes(category)) throw new Error("Sahi category chunein");
  if (masters.some(m => m.code !== original && m.code.replace(/\s+/g, "").toUpperCase() === normalized.replace(/\s+/g, "").toUpperCase())) throw new Error("Yeh Master SKU pehle se hai; alag naam chunein");
  return { code: normalized, category };
}

export function matchesSkuAccount(order: { firm: string | null; marketplace: string }, firm: string, platform: string) {
  return (firm === "All" || order.firm === firm) && (platform === "All" || order.marketplace.toLowerCase() === platform.toLowerCase());
}