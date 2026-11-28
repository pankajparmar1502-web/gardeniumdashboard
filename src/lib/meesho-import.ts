// Pure catalog mapping and validation; omitted columns never overwrite stored values.
export const EDIT_STATUSES = ["Active", "Out of Stock", "Blocked", "Review Required", "Permanent Pause"] as const;
export const MEESHO_STATUSES = [...EDIT_STATUSES, "Live", "Pending", "Inactive", "Unknown"] as const;
export type MeeshoStatus = (typeof MEESHO_STATUSES)[number];
export const IMPORT_FIELDS = ["sku", "catalog_id", "catalog_name", "product_name", "product_id", "style_id", "variation", "selling_price", "settlement_price", "purchase_price", "customer_return_percent", "catalog_status", "system_stock_count", "your_stock_count"] as const;
export type FieldKey = (typeof IMPORT_FIELDS)[number];
export type Mapping = Record<FieldKey, string>;
const GUESS: Record<FieldKey, RegExp> = {
  sku: /^(seller[ _-]*)?sku([ _-]*id)?$/i, catalog_id: /catalog.?id|catalogue.?id/i,
  catalog_name: /catalog.?name|catalogue.?name/i, product_name: /product.?name|^name$|title/i,
  product_id: /product.?id/i, style_id: /style.?id/i, variation: /variation|variant/i,
  selling_price: /selling.?price|^price$|meesho.?price/i, settlement_price: /settlement.?price/i,
  purchase_price: /purchase.?price/i, customer_return_percent: /customer.?return/i,
  catalog_status: /status/i, system_stock_count: /system.?stock.?count/i, your_stock_count: /your.?stock.?count/i,
};
const SKU_RE = /^(seller|supplier)?[ _-]*sku([ _-]*(id|code))?$/i;
const COMBINED_SKU_RE = /^product[ _-]*id[ _-]*\/[ _-]*style[ _-]*id$/i;
/** Returns the SKU header only when exactly one column confidently matches; the combined "Product ID/Style ID" column holds seller SKUs in some Meesho exports. */
export function detectSku(headers: string[]): string {
  const hits = headers.filter(h => SKU_RE.test(h.trim()) && !/style|product/i.test(h));
  if (hits.length) return hits.length === 1 ? hits[0]! : "";
  const combined = headers.filter(h => COMBINED_SKU_RE.test(h.trim()));
  return combined.length === 1 ? combined[0]! : "";
}
export function headerSignature(headers: string[]) {
  return headers.map(h => h.trim().toLowerCase()).sort().join("|");
}
export function guessMapping(headers: string[], saved?: Partial<Mapping> | null): Mapping {
  const used = new Set<string>();
  const m = Object.fromEntries(IMPORT_FIELDS.map(k => {
    const s = saved?.[k];
    if (s && headers.includes(s)) { used.add(s); return [k, s]; }
    return [k, ""];
  })) as Mapping;
  const combined = headers.find(h => COMBINED_SKU_RE.test(h.trim()));
  if (combined && !SKU_RE.test(m.sku.trim())) {
    // This export keeps seller SKUs in "Product ID/Style ID"; it overrides older saved numeric Product id choices.
    if (m.sku) used.delete(m.sku);
    for (const k of IMPORT_FIELDS) if (m[k] === combined) m[k] = "";
    m.sku = combined; used.add(combined);
  }
  if (!m.sku) { m.sku = detectSku(headers); if (m.sku) used.add(m.sku); }
  // A numeric "Product id" is never the seller SKU when a Style ID column (holding SKU codes) exists.
  const style = headers.find(h => /^style[ _-]*id$/i.test(h.trim()));
  if (style && (!m.sku || /^product[ _-]*id$/i.test(m.sku.trim()))) {
    if (m.sku) used.delete(m.sku);
    for (const k of IMPORT_FIELDS) if (m[k] === style) m[k] = "";
    m.sku = style; used.add(style);
  }
  for (const k of IMPORT_FIELDS) {
    if (m[k] || k === "sku" || saved?.[k] !== undefined) continue;
    const h = headers.find(h => !used.has(h) && GUESS[k].test(h) && h !== m.sku);
    if (h) { m[k] = h; used.add(h); }
  }
  return m;
}
export function normalizeStatus(v: unknown): MeeshoStatus {
  const s = String(v ?? "").trim().toLowerCase();
  const exact = MEESHO_STATUSES.find(v => v.toLowerCase() === s);
  if (exact) return exact;
  if (/^(activated)$/.test(s)) return "Active";
  if (/block|reject/.test(s)) return "Blocked";
  if (/pend|review|qc/.test(s)) return "Review Required";
  if (/deactiv|paused|disabled/.test(s)) return "Inactive";
  return "Unknown";
}
export function parsePrice(v: unknown): number | null {
  if (v == null || String(v).trim() === "") return null;
  const n = Number(String(v).replace(/[₹,\s]/g, ""));
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}
export function stockStatus(your: unknown, system: unknown) {
  const valid = (v: unknown) => { const n = parsePrice(v); return n != null && Number.isFinite(n) ? n : null; };
  const y = valid(your), s = valid(system), n = y ?? s;
  const status: MeeshoStatus = n == null ? "Review Required" : n === 0 ? "Out of Stock" : n === 51 ? "Blocked" : "Active";
  return { catalog_status: status, stock_quantity_used: y != null ? "Your Stock Count" : s != null ? "System Stock Count" : null };
}
export type MappedRow = { sku: string; catalog_status: MeeshoStatus; stock_quantity_used: string | null; explicitStatus?: boolean } & Partial<Record<Exclude<FieldKey, "sku" | "catalog_status">, string | number | null>>;
export function mapRows(rows: Record<string, unknown>[], m: Mapping) {
  const out = new Map<string, MappedRow>(); const errors: string[] = []; let duplicates = 0;
  if (!m.sku) return { rows: [], errors: ["Choose the Seller SKU column."], duplicates };
  const numeric = new Set<FieldKey>(["selling_price", "settlement_price", "purchase_price", "customer_return_percent"]);
  rows.forEach((r, i) => {
    const sku = String(r[m.sku] ?? "").trim();
    if (!sku) { errors.push(`Row ${i + 2}: SKU missing`); return; }
    // Skip repeated heading lines (e.g. a second header row inside the sheet).
    if (Object.keys(r).some(h => h.trim().toLowerCase() === sku.toLowerCase()) || /^(product|style|catalog|seller)?[ _-]*(id|sku)$/i.test(sku)) return;
    const row: MappedRow = { sku, ...stockStatus(r[m.your_stock_count], r[m.system_stock_count]) };
    if (m.catalog_status && String(r[m.catalog_status] ?? "").trim()) {
      row.catalog_status = normalizeStatus(r[m.catalog_status]);
      row.explicitStatus = row.catalog_status !== "Unknown";
    }
    for (const k of IMPORT_FIELDS) {
      if (!m[k] || k === "sku" || k === "catalog_status") continue;
      const value = r[m[k]];
      if (value == null || String(value).trim() === "") continue;
      if (k === "your_stock_count" || k === "system_stock_count") {
        const n = parsePrice(value); row[k] = n != null && Number.isFinite(n) ? n : null;
      } else if (numeric.has(k)) {
        const n = parsePrice(value);
        if (Number.isNaN(n) || (k === "customer_return_percent" && n != null && n > 100)) { errors.push(`Row ${i + 2}: invalid ${k}`); return; }
        row[k] = n;
      } else row[k] = String(value ?? "").trim() || null;
    }
    if (out.has(sku)) duplicates++;
    out.set(sku, row);
  });
  return { rows: [...out.values()], errors, duplicates };
}
export function importUpdate(row: MappedRow, mapping: Mapping, existing?: { is_manual_status: boolean }) {
  const { explicitStatus, ...patch } = row;
  if (existing?.is_manual_status && (!mapping.catalog_status || !explicitStatus)) {
    const { catalog_status: _status, ...preserved } = patch;
    return preserved;
  }
  return patch;
}
export function validateManual(values: { settlement_price: unknown; purchase_price: unknown; customer_return_percent: unknown; catalog_status: string; category?: string }) {
  const settlement_price = parsePrice(values.settlement_price), purchase_price = parsePrice(values.purchase_price), customer_return_percent = parsePrice(values.customer_return_percent);
  if ([settlement_price, purchase_price, customer_return_percent].some(v => Number.isNaN(v)) || (customer_return_percent != null && customer_return_percent > 100)) throw new Error("Prices must be non-negative; customer returns must be between 0 and 100%.");
  if (!(EDIT_STATUSES as readonly string[]).includes(values.catalog_status)) throw new Error("Choose a valid status.");
  const base = { settlement_price, purchase_price, customer_return_percent, catalog_status: values.catalog_status, is_manual_status: true };
  if (values.category === undefined) return base;
  if (!(CATEGORIES as readonly string[]).includes(values.category)) throw new Error("Choose a valid category.");
  return { ...base, category: values.category, is_manual_category: true };
}
export const CATEGORIES = ["Seeds", "Plants", "Chemicals", "Tools", "Media", "Irrigation", "Uncategorized"] as const;
export type Category = (typeof CATEGORIES)[number];
const PREFIX: Record<string, Category> = { S: "Seeds", P: "Plants", C: "Chemicals", T: "Tools", M: "Media", I: "Irrigation" };
/** Category from the SKU prefix only, e.g. "(S)…"; manual categories win. */
export function detectCategory(sku: string): Category {
  const m = /^\s*\(([a-z])\)/i.exec(sku ?? "");
  return (m && PREFIX[m[1]!.toUpperCase()]) || "Uncategorized";
}
export function categoryOf(r: { sku: string; category?: string | null; is_manual_category?: boolean }): Category {
  if (r.is_manual_category && (CATEGORIES as readonly string[]).includes(r.category ?? "")) return r.category as Category;
  return detectCategory(r.sku);
}
/** Counts unique catalogs per seller account; a catalog whose SKUs disagree on status counts as Mixed. */
export function catalogSummary(rows: { firm_name: string; sku: string; catalog_id: string | null; catalog_status: string }[]) {
  const groups = new Map<string, Set<string>>();
  for (const r of rows) {
    const id = r.catalog_id?.trim();
    const key = id ? `${r.firm_name}|c|${id}` : `${r.firm_name}|s|${r.sku}`;
    const g = groups.get(key) ?? new Set<string>(); g.add(r.catalog_status); groups.set(key, g);
  }
  const counts: Record<string, number> = { Total: groups.size, Active: 0, Blocked: 0, "Out of Stock": 0, "Review Required": 0, Mixed: 0 };
  for (const g of groups.values()) { const k = g.size > 1 ? "Mixed" : [...g][0]!; counts[k] = (counts[k] ?? 0) + 1; }
  return counts;
}

/** Full-account sync: rows of the imported account whose SKU is absent from the latest file. */
export function staleCatalogIds(existing: { id: string; sku: string }[], fileSkus: Iterable<string>) {
  const keep = new Set(fileSkus);
  return existing.filter(r => !keep.has(r.sku)).map(r => r.id);
}
