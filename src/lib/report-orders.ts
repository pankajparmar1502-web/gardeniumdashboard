// Reports order read: the database filter is only a broad prefilter. dispatchDate() and the
// page's own IST comparisons stay authoritative, so every total is computed exactly as before.
import { supabase } from "@/integrations/supabase/client";
import { dispatchScope, orderScopeFilter } from "./dispatch-scope";
import { istDate } from "./dashboard-stats";
import { readAllPages } from "./paged-read";

export const REPORT_ORDER_COLS = "id, order_number, purchase_order_number, invoice_number, order_date, invoice_date, created_at, marketplace, firm, seller_gstin, customer_name, address_raw, city, state, pincode, product, sku, size, color, hsn, quantity, gross_amount, discount, taxable_value, tax_amount, amount, payment, courier, awb, drive_year, drive_month, drive_platform, drive_path, drive_file_id, source_pdf, page_number";

export type ReportDateMode = "dispatch" | "order";
const DAY = 864e5;
const ID_BATCH = 100;

/** null = read the complete history (Till date, long or invalid ranges), as before. */
export function reportOrderFilter(mode: ReportDateMode, from: string, to: string): string | null {
  const scope = dispatchScope(from, to);
  if (!scope) return null;
  // Dispatch-date orders are always needed: "Gross dispatch" and the dispatch tabs use them in both modes.
  const parts = [orderScopeFilter(scope)];
  if (mode === "order") {
    // One day wider on both sides; the page keeps the exact Asia/Kolkata comparison.
    const a = new Date(Date.parse(`${from}T00:00:00+05:30`) - DAY).toISOString();
    const b = new Date(Date.parse(`${to}T23:59:59+05:30`) + DAY).toISOString();
    parts.push(`and(order_date.gte."${a}",order_date.lte."${b}")`, `and(order_date.is.null,created_at.gte."${a}",created_at.lte."${b}")`);
  }
  return parts.join(",");
}

/** Orders the Returns and Exceptions tabs show for these dates, whenever they were dispatched. */
export function linkedOrderIds(returns: { order_id: string | null; returned_at: string }[], exclusions: { order_id: string | null; created_at: string }[], from: string, to: string): string[] {
  const within = (ts: string) => { const d = istDate(ts) ?? ""; return d >= from && d <= to; };
  const ids = new Set<string>();
  for (const r of returns) if (r.order_id && within(r.returned_at)) ids.add(r.order_id);
  for (const e of exclusions) if (e.order_id && within(e.created_at)) ids.add(e.order_id);
  return [...ids];
}

/** One row per order, in the same id order the full read used. */
export function mergeOrders<T extends { id: string }>(...lists: T[][]): T[] {
  const byId = new Map<string, T>();
  for (const list of lists) for (const row of list) if (!byId.has(row.id)) byId.set(row.id, row);
  return [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

type Page<T> = { data: T[] | null; error: unknown; count?: number | null };
/** Complete read: no order twice, and never fewer orders than the database counted (one retry, then an error). */
export async function readComplete<T extends { id: string }>(page: (from: number, to: number) => PromiseLike<Page<T>>, size = 1000): Promise<T[]> {
  for (let attempt = 0; ; attempt++) {
    let total: number | null = null;
    const rows = mergeOrders(await readAllPages<T>(async (a, b) => {
      const result = await page(a, b);
      if (result.count != null) total = result.count;
      return result;
    }, size));
    if (total === null || rows.length >= total) return rows;
    if (attempt) throw new Error("Orders changed while loading. Please reload the report.");
  }
}

/** The database counts only on the first page; later pages skip the count to keep long ranges cheap. */
const readOrders = (filter: string | null) => readComplete((a, b) => {
  const query = supabase.from("orders").select(REPORT_ORDER_COLS, a === 0 ? { count: "exact" } : {});
  return (filter ? query.or(filter) : query).order("id").range(a, b);
});

export async function readReportOrders(mode: ReportDateMode, from: string, to: string, linked: () => Promise<string[]>) {
  const filter = reportOrderFilter(mode, from, to);
  if (!filter) return readOrders(null);
  try {
    const [rows, ids] = await Promise.all([readOrders(filter), linked()]);
    const have = new Set(rows.map((r) => r.id));
    const missing = ids.filter((id) => !have.has(id));
    const batches: string[][] = [];
    for (let i = 0; i < missing.length; i += ID_BATCH) batches.push(missing.slice(i, i + ID_BATCH));
    const extra = await Promise.all(batches.map(async (batch) => {
      const { data, error } = await supabase.from("orders").select(REPORT_ORDER_COLS).in("id", batch);
      if (error) throw error;
      return data ?? [];
    }));
    return mergeOrders(rows, ...extra);
  } catch {
    // A date-scoped read that fails (for example a database timeout on a busy day) falls back to the
    // previous complete read; the page filters by date itself, so the report is the same either way.
    return readOrders(null);
  }
}
