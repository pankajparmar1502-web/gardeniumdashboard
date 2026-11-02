// Pure parser for Meesho / Flipkart payment Excel files. No I/O; amounts as signed rupees.
import * as XLSX from "xlsx";
import { unzipSync } from "fflate";
import { firmOf } from "./firms";

export const SETTLEMENT_ROOT = "PAYMENT DATA";
export const AMOUNT_FIELDS = ["sale", "sale_return", "commission", "shipping", "return_charges", "ads", "tax", "recovery", "compensation", "other", "settlement"] as const;
export type AmountField = (typeof AMOUNT_FIELDS)[number];
export const AMOUNT_LABELS: Record<AmountField, string> = {
  sale: "Gross sales", sale_return: "Sale returns", commission: "Commission & fees", shipping: "Shipping",
  return_charges: "Return charges", ads: "Advertisement", tax: "Tax (TCS/TDS/GST)", recovery: "Platform recovery",
  compensation: "Compensation", other: "Other adjustments", settlement: "Net settlement",
};
export type SettlementLine = { kind: string; payment_date: string | null; ref: string | null; sku: string | null; status: string | null } & Record<AmountField, number>;
export type ParsedSettlement = { platform: "Meesho" | "Flipkart"; lines: SettlementLine[] };

type Grid = unknown[][];
const num = (v: unknown) => { const n = typeof v === "number" ? v : Number(String(v ?? "").replace(/[,₹\s]/g, "")); return Number.isFinite(n) ? n : 0; };
const norm = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim().toLowerCase();
const str = (v: unknown) => { const s = String(v ?? "").trim(); return s || null; };
export const round2 = (n: number) => Math.round(n * 100) / 100;

export function toIsoDate(v: unknown): string | null {
  if (typeof v === "number" && v > 20000 && v < 80000) { const d = XLSX.SSF.parse_date_code(v); return `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`; }
  const s = String(v ?? "").trim(); let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/); if (m) return `${m[3]}-${(m[2] ?? "").padStart(2, "0")}-${(m[1] ?? "").padStart(2, "0")}`;
  return null;
}
function grid(wb: XLSX.WorkBook, name: string): Grid | null {
  const key = wb.SheetNames.find((n) => norm(n) === norm(name)); if (!key) return null;
  const ws = wb.Sheets[key]; if (!ws) return null;
  return XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null });
}
/** Finds the header row containing `first`; returns column lookup helpers and data rows. */
function table(g: Grid | null, first: string) {
  if (!g) return null;
  const h = g.findIndex((r) => r.some((c) => norm(c).startsWith(first)));
  if (h < 0) return null;
  const head = (g[h] ?? []).map(norm);
  const cols = (...starts: string[]) => head.flatMap((c, i) => (starts.some((s) => c.startsWith(s)) ? [i] : []));
  const col = (...starts: string[]) => cols(...starts)[0] ?? -1;
  return { cols, col, rows: g.slice(h + 1) };
}
const sum = (r: unknown[], idx: number[]) => idx.reduce((a, i) => a + num(r[i]), 0);
function line(base: Partial<SettlementLine>): SettlementLine {
  const l = { kind: "order", payment_date: null, ref: null, sku: null, status: null, ...Object.fromEntries(AMOUNT_FIELDS.map((f) => [f, 0])), ...base } as SettlementLine;
  for (const f of AMOUNT_FIELDS) l[f] = round2(l[f]);
  // "other" absorbs whatever is not broken out so components always add up to net settlement.
  const parts = AMOUNT_FIELDS.filter((f) => f !== "settlement" && f !== "other").reduce((a, f) => a + l[f], 0);
  l.other = round2(l.settlement - parts);
  return l;
}

function meesho(wb: XLSX.WorkBook): SettlementLine[] {
  const out: SettlementLine[] = [];
  const t = table(grid(wb, "Order Payments"), "sub order no");
  if (t) {
    const c = {
      id: t.col("sub order no"), date: t.col("payment date"), sku: t.col("supplier sku"), st: t.col("live order status"),
      settle: t.cols("final settlement amount"), sale: t.cols("total sale amount"), ret: t.cols("total sale return amount"),
      comm: t.cols("meesho commission (", "meesho gold platform fee", "meesho mall platform fee", "fixed fee", "warehousing fee", "net other support service charges"),
      ship: t.cols("shipping charge"), rch: t.cols("return premium", "return shipping charge"),
      tax: t.cols("tcs", "tds (", "tds", "gst on net other support").filter((i, k, a) => a.indexOf(i) === k),
      rec: t.cols("recovery"), comp: t.cols("compensation", "claims", "gst compensation"),
    };
    c.tax = c.tax.filter((i) => !t.cols("tds rate").includes(i));
    c.rec = c.rec.filter((i) => !t.cols("recovery reason").includes(i));
    c.comp = c.comp.filter((i) => !t.cols("compensation reason", "claims reason").includes(i));
    for (const r of t.rows) {
      const id = str(r[c.id]); if (!id || !/\d/.test(id)) continue;
      out.push(line({ ref: id, payment_date: toIsoDate(r[c.date]), sku: str(r[c.sku]), status: str(r[c.st]), settlement: sum(r, c.settle), sale: sum(r, c.sale), sale_return: sum(r, c.ret), commission: sum(r, c.comm), shipping: sum(r, c.ship), return_charges: sum(r, c.rch), tax: sum(r, c.tax), recovery: sum(r, c.rec), compensation: sum(r, c.comp) }));
    }
  }
  const ads = table(grid(wb, "Ads Cost"), "deduction duration");
  if (ads) {
    const [dur, date, camp] = [ads.col("deduction duration"), ads.col("deduction date"), ads.col("campaign id")]; const total = ads.cols("total ads cost");
    for (const r of ads.rows) { const d = toIsoDate(r[date]); if (!d) continue; const v = sum(r, total); out.push(line({ kind: "ads", payment_date: d, ref: `${str(r[camp]) ?? ""} ${str(r[dur]) ?? ""}`.trim(), ads: v, settlement: v })); }
  }
  const rec = table(grid(wb, "Compensation and Recovery"), "date");
  if (rec) {
    const [date, prog, reason] = [rec.col("date"), rec.col("program name"), rec.col("reason")]; const amt = rec.cols("amount");
    for (const r of rec.rows) { const d = toIsoDate(r[date]); if (!d) continue; const v = sum(r, amt); out.push(line({ kind: "recovery", payment_date: d, ref: str(r[prog]), status: str(r[reason]), [v < 0 ? "recovery" : "compensation"]: v, settlement: v })); }
  }
  const ref = table(grid(wb, "Referral Payments"), "reward id");
  if (ref) {
    const [id, date] = [ref.col("reward id"), ref.col("payment date")]; const amt = ref.cols("net referral amount");
    for (const r of ref.rows) { const d = toIsoDate(r[date]); if (!d) continue; const v = sum(r, amt); out.push(line({ kind: "referral", payment_date: d, ref: str(r[id]), compensation: v, settlement: v })); }
  }
  return out;
}

// Flipkart non-order sheets: sheet → which bucket its settlement value belongs to.
const FK_SHEETS: [string, AmountField][] = [
  ["Ads", "ads"], ["Google Ads Services", "ads"], ["Fines", "recovery"], ["TCS_Recovery", "recovery"], ["TDS", "tax"],
  ["Storage_Recall", "commission"], ["Value Added Services", "commission"], ["Support Services Services", "commission"],
  ["Review Accelerator Services", "commission"], ["Insight Subscription Services", "commission"],
  ["Non_Order_SPF", "compensation"], ["MP Fee Rebate", "compensation"],
];
function flipkart(wb: XLSX.WorkBook): SettlementLine[] {
  const out: SettlementLine[] = [];
  const t = table(grid(wb, "Orders"), "neft id");
  if (t) {
    const c = {
      item: t.col("order item id"), date: t.col("payment date"), sku: t.col("seller sku"), st: t.col("item return status"),
      settle: t.cols("bank settlement value"), sale: t.cols("sale amount (rs.)"), ret: t.cols("refund"), tax: t.cols("taxes"),
      ship: t.cols("shipping fee"), rch: t.cols("reverse shipping fee"), fee: t.cols("marketplace fee"),
    };
    for (const r of t.rows) {
      const id = str(r[c.item]); if (!id || !/\d/.test(id)) continue;
      const ship = sum(r, c.ship), rch = sum(r, c.rch);
      out.push(line({ ref: id, payment_date: toIsoDate(r[c.date]), sku: str(r[c.sku]), status: str(r[c.st]), settlement: sum(r, c.settle), sale: sum(r, c.sale), sale_return: sum(r, c.ret), shipping: ship, return_charges: rch, commission: sum(r, c.fee) - ship - rch, tax: sum(r, c.tax) }));
    }
  }
  for (const [name, field] of FK_SHEETS) {
    const s = table(grid(wb, name), name === "TCS_Recovery" ? "settlement value" : "neft id"); if (!s) continue;
    const settle = s.cols("settlement value"); const date = s.col("payment date", "purchase date"); const neft = s.col("neft id");
    for (const r of s.rows) {
      if (!settle.some((i) => r[i] !== null && r[i] !== "" && Number.isFinite(Number(r[i])))) continue;
      const v = sum(r, settle); out.push(line({ kind: name.toLowerCase(), payment_date: toIsoDate(r[date]), ref: str(r[neft]), [field]: v, settlement: v }));
    }
  }
  return out;
}

/** Reads an .xlsx or a .zip holding payment .xlsx files (Meesho downloads come zipped). */
export function parseSettlementFile(bytes: Uint8Array, fileName: string): ParsedSettlement | null {
  if (!/\.zip$/i.test(fileName.trim()) && !(bytes[0] === 0x50 && bytes[1] === 0x4b && !isWorkbook(bytes))) return parseSettlement(bytes);
  const parts = Object.entries(unzipSync(bytes)).filter(([n]) => /\.xlsx?$/i.test(n) && !n.startsWith("__MACOSX")).map(([, b]) => parseSettlement(b)).filter((p): p is ParsedSettlement => !!p);
  const first = parts[0]; if (!first) return null;
  return { platform: first.platform, lines: parts.flatMap((p) => p.lines) };
}
function isWorkbook(bytes: Uint8Array) { try { return Object.keys(unzipSync(bytes, { filter: (f) => f.name === "[Content_Types].xml" })).length > 0; } catch { return false; } }

export function parseSettlement(bytes: Uint8Array): ParsedSettlement | null {
  const wb = XLSX.read(bytes, { type: "array" });
  const names = wb.SheetNames.map(norm);
  if (names.includes("order payments")) return { platform: "Meesho", lines: meesho(wb) };
  if (names.includes("orders") && names.some((n) => n.startsWith("summary"))) return { platform: "Flipkart", lines: flipkart(wb) };
  return null;
}
export function settlementFirm(path: string[], fileName: string) { return firmOf(...path, fileName) ?? "Unknown firm"; }

/** Totals in integer paise to avoid float drift, returned as rupees. */
export function totals(rows: Partial<Record<AmountField, number | string>>[]) {
  const p = Object.fromEntries(AMOUNT_FIELDS.map((f) => [f, 0])) as Record<AmountField, number>;
  for (const r of rows) for (const f of AMOUNT_FIELDS) p[f] += Math.round(Number(r[f] ?? 0) * 100);
  return Object.fromEntries(AMOUNT_FIELDS.map((f) => [f, p[f] / 100])) as Record<AmountField, number>;
}
