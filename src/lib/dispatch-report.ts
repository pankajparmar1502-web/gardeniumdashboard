import { createSkuResolver } from "./sku-resolution";

export type DispatchOrder = {
  id: string; order_number: string; drive_path?: string | null;
  drive_year?: string | null; drive_month?: string | null;
  drive_platform?: string | null; marketplace?: string | null;
  firm?: string | null; seller_gstin?: string | null; sku?: string | null;
  product?: string | null; quantity?: number | null; parcel_awb?: string | null;
  amount?: number | null; __shop?: boolean;
};

const months = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
function validDate(year: number, month: number, day: number): string | null {
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

// Only folder provenance establishes dispatch dates; never use PDF/import dates.
export function dispatchDate(row: DispatchOrder): string | null {
  if (!row.drive_path) return null;
  const folders = row.drive_path.split(/\s+\/\s+/).slice(0, -1);
  for (const folder of folders) {
    const full = folder.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/);
    if (full) return validDate(Number(full[3]), Number(full[2]), Number(full[1]));
    const iso = folder.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
    if (iso) return validDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  }
  const year = Number(row.drive_year);
  const monthName = row.drive_month?.toLowerCase() ?? "";
  const month = months.indexOf(monthName) + 1 || Number(monthName);
  const platformIndex = folders.findIndex((f) => /^(meesho|flipkart|amazon)$/i.test(f));
  const day = folders.slice(platformIndex + 1).find((f) => /^\d{1,2}$/.test(f));
  return platformIndex >= 0 && day && year && month ? validDate(year, month, Number(day)) : null;
}

export function companyOf(row: DispatchOrder) { return row.firm?.trim() || "Unknown firm"; }
export function platformOf(row: Pick<DispatchOrder, "drive_platform" | "marketplace">) { return row.drive_platform || row.marketplace || "Unknown platform"; }
function orderKey(row: DispatchOrder) { return JSON.stringify([companyOf(row), row.seller_gstin, platformOf(row), row.order_number || row.id, row.parcel_awb ?? null]); }
export function ecommerceOrderContribution(row: { __shop?: boolean; drive_platform?: string | null; marketplace?: string | null }) { return row.__shop || platformOf(row).toLowerCase() === "shop" ? 0 : 1; }
export function orderCount(rows: DispatchOrder[]) { return new Set(rows.filter(ecommerceOrderContribution).map(orderKey)).size; }
export type DispatchGroup = { date: string; firm: string; gstin: string; platform: string; sku: string; product: string; orders: number; lines: number; units: number; amount: number };

export function groupDispatch(rows: DispatchOrder[], mode: "date" | "sku" | "master"): DispatchGroup[] {
  const groups = new Map<string, { row: DispatchGroup; ids: Set<string> }>();
  for (const r of rows) {
    const date = dispatchDate(r) ?? "Date missing", firm = companyOf(r), platform = platformOf(r);
    const gstin = r.seller_gstin || "—", sku = r.sku?.trim() || "SKU missing";
    const key = JSON.stringify(mode === "master" ? [sku] : mode === "date" ? [date, firm, gstin, platform] : [firm, gstin, platform, sku]);
    const g = groups.get(key) ?? { row: { date, firm, gstin, platform, sku, product: r.product || "—", orders: 0, lines: 0, units: 0, amount: 0 }, ids: new Set<string>() };
    if (ecommerceOrderContribution(r)) g.ids.add(orderKey(r)); g.row.orders = g.ids.size; g.row.lines++;
    g.row.units += Number(r.quantity) || 0;
    g.row.amount += Number(r.amount) || 0;
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => g.row).sort((a, b) => mode === "date"
    ? a.date.localeCompare(b.date) || a.firm.localeCompare(b.firm) || a.platform.localeCompare(b.platform)
    : mode === "master" ? b.units - a.units || a.sku.localeCompare(b.sku)
    : a.firm.localeCompare(b.firm) || a.platform.localeCompare(b.platform) || b.orders - a.orders || a.sku.localeCompare(b.sku));
}
/** Applies staff mappings and canonical Master SKU case/spacing; suffixes and sizes remain distinct. */
export function applySkuMapping<T extends DispatchOrder>(rows: T[], mapping: Map<string, string>, masters: { code: string; category: string }[] = []): T[] {
  if (!mapping.size && !masters.length) return rows;
  const resolve = createSkuResolver(masters, [...mapping].map(([raw_sku, master_code]) => ({ raw_sku, master_code })));
  return rows.map((r) => r.sku?.trim() ? { ...r, sku: resolve(r.sku).code } : r);
}
