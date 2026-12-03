import { gstinForFirm } from "./firms";

/** Minimal RFC-4180 reader: quoted cells may hold commas, quotes and line breaks. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cell = ""; let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = ""; if (row.some((v) => v.trim() !== "")) rows.push(row); row = [];
    } else cell += c;
  }
  row.push(cell); if (row.some((v) => v.trim() !== "")) rows.push(row);
  return rows;
}

export type CsvOrder = { order_number: string; awb: string | null; sku: string | null; product: string | null; quantity: number; amount: number | null; state: string | null; order_date: string; status: string };
// A parcel that was cancelled or never left is not a dispatch; delivered, RTO, lost and exchanged parcels are.
export const isDispatchedStatus = (status: string) => status.trim() !== "" && !/cancel|pending|ready[_ ]?to[_ ]?ship|hold/i.test(status);

function isoDate(value: string): string | null {
  const v = value.trim();
  const iso = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/), dmy = v.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})/);
  const [y, m, d] = iso ? [Number(iso[1]), Number(iso[2]), Number(iso[3])] : dmy ? [Number(dmy[3]), Number(dmy[2]), Number(dmy[1])] : [0, 0, 0];
  const date = new Date(Date.UTC(y, m - 1, d));
  if (!y || date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Reads a Meesho seller-panel order report. Only dispatched rows become orders. */
export function parseMeeshoOrderCsv(text: string) {
  const [header, ...lines] = parseCsv(text);
  const heads = (header ?? []).map((h) => h.trim().toLowerCase());
  const col = (re: RegExp) => heads.findIndex((h) => re.test(h));
  const c = { status: col(/^reason for credit entry$/), order: col(/^sub order no/), date: col(/^order date$/), state: col(/^customer state$/), product: col(/^product name$/), sku: col(/^sku$/), qty: col(/^quantity$/), price: col(/^supplier discounted price/), awb: col(/^packet id$/) };
  const missing = ([["Reason for Credit Entry", c.status], ["Sub Order No", c.order], ["Order Date", c.date], ["SKU", c.sku], ["Quantity", c.qty]] as const).filter(([, i]) => i < 0).map(([name]) => name);
  const statusCounts: Record<string, number> = {}; const errors: string[] = []; const orders = new Map<string, CsvOrder>();
  let duplicates = 0;
  if (missing.length) return { orders: [] as CsvOrder[], statusCounts, errors: [`Missing column(s): ${missing.join(", ")}`], duplicates, rows: lines.length, from: null as string | null, to: null as string | null };
  const at = (line: string[], i: number) => i < 0 ? "" : (line[i] ?? "").trim();
  lines.forEach((line, index) => {
    const status = at(line, c.status) || "(blank)";
    statusCounts[status] = (statusCounts[status] ?? 0) + 1;
    if (!isDispatchedStatus(at(line, c.status))) return;
    const order_number = at(line, c.order), order_date = isoDate(at(line, c.date)), quantity = Number(at(line, c.qty));
    if (!order_number || !order_date || !Number.isInteger(quantity) || quantity < 1) { if (errors.length < 20) errors.push(`Row ${index + 2}: order number, date or quantity is not readable`); return; }
    if (orders.has(order_number)) { duplicates++; return; }
    const price = Number(at(line, c.price));
    orders.set(order_number, { order_number, awb: at(line, c.awb) || null, sku: at(line, c.sku) || null, product: at(line, c.product) || null, quantity, amount: at(line, c.price) && Number.isFinite(price) ? Math.round(price * quantity * 100) / 100 : null, state: at(line, c.state) || null, order_date, status });
  });
  const dates = [...orders.values()].map((o) => o.order_date).sort();
  return { orders: [...orders.values()], statusCounts, errors, duplicates, rows: lines.length, from: dates[0] ?? null, to: dates[dates.length - 1] ?? null };
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/**
 * The report has no dispatch date, so the order date stands in for it, written as the
 * same dated folder path that Drive imports use — every report then reads it the same way.
 */
export function csvOrderRows(orders: CsvOrder[], meta: { firm: string; filename: string; source_file_id: string }) {
  const file = meta.filename.replace(/\s*\/\s*/g, "-");
  return orders.map((o) => {
    const [y, m, d] = o.order_date.split("-") as [string, string, string];
    const month = MONTHS[Number(m) - 1]!;
    return {
      order_number: o.order_number, marketplace: "Meesho", awb: o.awb, sku: o.sku, product: o.product, quantity: o.quantity, amount: o.amount, state: o.state,
      order_date: `${o.order_date}T00:00:00+05:30`, firm: meta.firm, seller_gstin: gstinForFirm(meta.firm),
      drive_year: y, drive_month: month, drive_platform: "Meesho", drive_path: `${y} / ${month.toUpperCase()} / ${d}-${m}-${y} / MEESHO / ${file}`,
      source_file_id: meta.source_file_id, source_pdf: file, extraction_method: "CSV",
    };
  });
}
