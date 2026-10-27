// Pure Meesho catalog file mapping: never invents prices or statuses.
export const MEESHO_STATUSES = ["Live", "Blocked", "Pending", "Inactive", "Unknown"] as const;
export type MeeshoStatus = (typeof MEESHO_STATUSES)[number];
export type FieldKey = "sku" | "catalog_id" | "product_name" | "selling_price" | "catalog_status";
export type Mapping = Record<FieldKey, string>; // "" = not in file

const GUESS: Record<FieldKey, RegExp> = {
  sku: /sku/i, catalog_id: /catalog.?id|catalogue.?id/i, product_name: /product.?name|^name$|title/i,
  selling_price: /selling.?price|^price|meesho.?price/i, catalog_status: /status/i,
};
export function guessMapping(headers: string[]): Mapping {
  const m = {} as Mapping;
  for (const k of Object.keys(GUESS) as FieldKey[]) m[k] = headers.find((h) => GUESS[k].test(h)) ?? "";
  return m;
}
export function normalizeStatus(v: unknown): MeeshoStatus {
  const s = String(v ?? "").trim().toLowerCase();
  if (!s) return "Unknown";
  if (/^(live|active|activated)$/.test(s)) return "Live";
  if (/block|reject/.test(s)) return "Blocked";
  if (/pend|review|qc/.test(s)) return "Pending";
  if (/inactive|deactiv|paused|disabled/.test(s)) return "Inactive";
  return "Unknown";
}
export function parsePrice(v: unknown): number | null {
  if (v == null || String(v).trim() === "") return null;
  const n = Number(String(v).replace(/[₹,\s]/g, ""));
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}
export type MappedRow = { sku: string; catalog_id: string | null; product_name: string | null; selling_price: number | null; catalog_status: MeeshoStatus };
export function mapRows(rows: Record<string, unknown>[], m: Mapping) {
  const out = new Map<string, MappedRow>(); const errors: string[] = []; let duplicates = 0;
  const cell = (r: Record<string, unknown>, k: FieldKey) => (m[k] ? String(r[m[k]] ?? "").trim() : "");
  rows.forEach((r, i) => {
    const line = i + 2, sku = cell(r, "sku");
    if (!sku) { errors.push(`Row ${line}: SKU missing`); return; }
    const price = m.selling_price ? parsePrice(r[m.selling_price]) : null;
    if (Number.isNaN(price)) { errors.push(`Row ${line}: invalid price "${cell(r, "selling_price")}"`); return; }
    if (out.has(sku)) duplicates++;
    out.set(sku, { sku, catalog_id: cell(r, "catalog_id") || null, product_name: cell(r, "product_name") || null,
      selling_price: price, catalog_status: m.catalog_status ? normalizeStatus(r[m.catalog_status]) : "Unknown" });
  });
  return { rows: [...out.values()], errors, duplicates };
}
