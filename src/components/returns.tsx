import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { FileDown, FileSpreadsheet, FileText, Pencil, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import type { Tables } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { istDate } from "@/lib/dashboard-stats";
import { Textarea } from "@/components/ui/textarea";
import { fmtIST } from "@/components/risk";
import { recordReturns, restoreReturn, updateReturn } from "@/lib/returns.functions";
import { RETURN_REASONS, RETURN_CONDITIONS, splitReturnRefs, returnDatePending } from "@/lib/returns";
import { exportSummaryTable } from "@/lib/order-export";

type Order = { id: string; order_number: string; awb?: string | null; firm?: string | null; marketplace?: string; drive_platform?: string | null; sku?: string | null; amount?: number | null };
export type ReturnRow = Tables<"order_returns">;
export function useRefreshReturns() {
  const qc = useQueryClient();
  return async () => { await Promise.all(["order-returns", "report-orders", "orders", "dashboard", "order-exclusions", "sku_customer_return_pct", "inventory", "nav-review-count"].map((key) => qc.invalidateQueries({ queryKey: [key] }))); };
}

export function ReturnDialog({ open, order, onClose }: { open: boolean; order: Order | null; onClose: () => void }) {
  const save = useServerFn(recordReturns);
  const refresh = useRefreshReturns();
  const [refs, setRefs] = useState("");
  const [receivedDate, setReceivedDate] = useState(() => istDate(new Date().toISOString()) ?? "");
  const [category, setCategory] = useState<"RTO" | "CUSTOMER_RETURN">("RTO");
  const [reason, setReason] = useState<(typeof RETURN_REASONS)[number]>("Missing");
  const [remark, setRemark] = useState("");
  const [condition, setCondition] = useState<"" | (typeof RETURN_CONDITIONS)[number]>("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Awaited<ReturnType<typeof save>> | null>(null);
  const submit = async () => {
    const list = splitReturnRefs(refs);
    if (!order && !list.length) { toast.error("Enter at least one order number or AWB"); return; }
    setBusy(true);
    try {
      const r = await save({ data: { received_date: receivedDate, ids: order ? [order.id] : [], refs: order ? [] : list, return_type: category, reason, remark: remark || undefined, condition: category === "RTO" ? undefined : condition || undefined } });
      setResult(r);
      if (r.recorded) toast.success(`${r.recorded} return(s) recorded`);
      await refresh();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Return failed"); await refresh(); }
    finally { setBusy(false); }
  };
  return <Dialog open={open} onOpenChange={(v) => !v && !busy && onClose()}><DialogContent>
    <DialogHeader><DialogTitle>{order ? `Mark Return — ${order.order_number}` : "Quick Return (AWB / Order No)"}</DialogTitle></DialogHeader>
    <label className="text-sm">Parcel received date (IST)<Input type="date" aria-label="Parcel received date" value={receivedDate} max={istDate(new Date().toISOString()) ?? ""} onChange={e => setReceivedDate(e.target.value)} /></label>
    <label className="text-sm">Return category<select aria-label="Return category" className="mt-1 h-9 w-full rounded-md border bg-card px-3" value={category} onChange={(e) => { const v = e.target.value as "RTO" | "CUSTOMER_RETURN"; setCategory(v); }}><option value="RTO">RTO Return</option><option value="CUSTOMER_RETURN">Customer Return</option></select></label>
    {!order && <label className="text-sm">AWBs / Order numbers<Textarea aria-label="AWBs / Order numbers" value={refs} onChange={(e) => setRefs(e.target.value)} rows={5} className="mt-1 font-mono" /></label>}
    <label className="text-sm">Return reason<select aria-label="Return reason" className="mt-1 h-9 w-full rounded-md border bg-card px-3" value={reason} onChange={(e) => setReason(e.target.value as typeof reason)}>{RETURN_REASONS.map((r) => <option key={r}>{r}</option>)}</select></label>
    {category === "CUSTOMER_RETURN" && <label className="text-sm">Package condition (optional)<select aria-label="Package condition" className="mt-1 h-9 w-full rounded-md border bg-card px-3" value={condition} onChange={(e) => setCondition(e.target.value as typeof condition)}><option value="">Not recorded</option>{RETURN_CONDITIONS.map((c) => <option key={c}>{c}</option>)}</select></label>}
    <label className="text-sm">Remark (optional)<Textarea aria-label="Return remark" value={remark} maxLength={500} onChange={(e) => setRemark(e.target.value)} className="mt-1" /></label>
    {result && <div role="status" className="rounded-md border bg-muted p-3 text-sm">{result.matched} matched · {result.recorded} recorded · {result.already} already returned · {result.excluded} already excluded · {result.unmatched.length} not found{result.unmatched.length > 0 && <div className="mt-2 break-all font-mono">Not found: {result.unmatched.join(", ")}</div>}</div>}
    <DialogFooter><Button variant="outline" disabled={busy} onClick={onClose}>Close</Button><Button disabled={busy} onClick={submit}><RotateCcw className="h-4 w-4" />{busy ? "Saving…" : "Record return"}</Button></DialogFooter>
  </DialogContent></Dialog>;
}

/** Edit a saved return: type, receipt date, reason, condition and remark. */
export function ReturnEditDialog({ row, onClose }: { row: ReturnRow; onClose: () => void }) {
  const save = useServerFn(updateReturn);
  const refresh = useRefreshReturns();
  const pending = returnDatePending(row);
  const today = istDate(new Date().toISOString()) ?? "";
  const [keepPending, setKeepPending] = useState(pending);
  const savedDate = pending ? "" : istDate(row.returned_at) ?? "";
  const [date, setDate] = useState(savedDate || today);
  const [category, setCategory] = useState<"RTO" | "CUSTOMER_RETURN">(row.return_type === "RTO" ? "RTO" : "CUSTOMER_RETURN");
  const [reason, setReason] = useState(row.reason);
  const [condition, setCondition] = useState<"" | (typeof RETURN_CONDITIONS)[number]>(RETURN_CONDITIONS.find((c) => c === row.condition) ?? "");
  const [remark, setRemark] = useState(pending ? "" : row.remark ?? "");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!keepPending && !date) { toast.error("Return ki tareekh chunein"); return; }
    setBusy(true);
    try {
      await save({ data: { id: row.id, return_type: category, reason, keep_date_pending: keepPending, ...(keepPending || date === savedDate ? {} : { received_date: date }), ...(remark.trim() ? { remark: remark.trim() } : {}), ...(category !== "RTO" && condition ? { condition } : {}) } });
      // Reports reload thousands of orders, so close first and refresh behind.
      toast.success("Return updated"); onClose(); void refresh();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Save failed"); }
    finally { setBusy(false); }
  };
  return <Dialog open onOpenChange={(v) => !v && !busy && onClose()}><DialogContent>
    <DialogHeader><DialogTitle>Edit Return — {row.order_number}</DialogTitle></DialogHeader>
    {pending && <label className="flex items-center gap-2 text-sm"><input type="checkbox" aria-label="Keep date pending" checked={keepPending} onChange={(e) => setKeepPending(e.target.checked)} />Return ki tareekh abhi pending rakhein</label>}
    {!keepPending && <label className="text-sm">Parcel received date (IST)<Input type="date" aria-label="Edit received date" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></label>}
    <label className="text-sm">Return category<select aria-label="Edit return category" className="mt-1 h-9 w-full rounded-md border bg-card px-3" value={category} onChange={(e) => setCategory(e.target.value as "RTO" | "CUSTOMER_RETURN")}><option value="RTO">RTO Return</option><option value="CUSTOMER_RETURN">Customer Return</option></select></label>
    <label className="text-sm">Return reason<select aria-label="Edit return reason" className="mt-1 h-9 w-full rounded-md border bg-card px-3" value={reason} onChange={(e) => setReason(e.target.value)}>{[...new Set([row.reason, ...RETURN_REASONS])].map((r) => <option key={r}>{r}</option>)}</select></label>
    {category === "CUSTOMER_RETURN" && <label className="text-sm">Package condition<select aria-label="Edit package condition" className="mt-1 h-9 w-full rounded-md border bg-card px-3" value={condition} onChange={(e) => setCondition(e.target.value as typeof condition)}><option value="">Not recorded</option>{RETURN_CONDITIONS.map((c) => <option key={c}>{c}</option>)}</select></label>}
    {!keepPending && <label className="text-sm">Remark (optional)<Textarea aria-label="Edit return remark" value={remark} maxLength={500} onChange={(e) => setRemark(e.target.value)} className="mt-1" /></label>}
    <DialogFooter><Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button><Button disabled={busy} onClick={submit}>{busy ? "Saving…" : "Save changes"}</Button></DialogFooter>
  </DialogContent></Dialog>;
}

export function ReturnsPanel({ returns, orders, grossCount, scope }: { returns: ReturnRow[]; orders: Order[]; grossCount: number; scope: string }) {
  const undo = useServerFn(restoreReturn);
  const refresh = useRefreshReturns();
  const [category, setCategory] = useState("ALL");
  const [firm, setFirm] = useState("ALL");
  const [platform, setPlatform] = useState("ALL");
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<ReturnRow | null>(null);
  const t0 = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const shift = (n: number) => new Date(Date.parse(t0) + n * 864e5).toISOString().slice(0, 10);
  const presets: [string, string, string][] = [["Today", t0, t0], ["Yesterday", shift(-1), shift(-1)], ["Last 7 days", shift(-6), t0], ["This month", t0.slice(0, 8) + "01", t0], ["Till date", "2020-01-01", t0]];
  const [from, setFrom] = useState(t0);
  const [to, setTo] = useState(t0);
  const istDay = (ts: string) => new Date(Date.parse(ts) + 5.5 * 3600e3).toISOString().slice(0, 10);
  const map = new Map(orders.map((o) => [o.id, o]));
  const rows = returns.map((r) => ({ ...r, order: map.get(r.order_id) })).filter((r) => { const d = istDay(r.returned_at); return d >= from && d <= to; }).filter((r) => (category === "ALL" || r.return_type === category) && (firm === "ALL" || r.order?.firm === firm) && (platform === "ALL" || (r.order?.drive_platform ?? r.order?.marketplace) === platform));
  const value = rows.reduce((n, r) => n + Number(r.order?.amount ?? 0), 0);
  const exportList = async (format: "csv" | "xlsx" | "pdf") => {
    if (!rows.length) { toast.error("No returns to export"); return; }
    try { await exportSummaryTable(format, ["Order Number", "AWB", "Seller Account", "Platform", "SKU", "Return Type", "Reason", "Remark", "Condition", "Returned At (IST)", "Marked By", "Value"], rows.map((r) => [r.order_number, r.awb ?? "", r.order?.firm ?? "", r.order?.drive_platform ?? r.order?.marketplace ?? "", r.order?.sku ?? "", r.return_type, r.reason, r.remark ?? "", r.condition ?? "", returnDatePending(r) ? "Date pending" : fmtIST(r.returned_at), r.marked_by_email ?? "", Number(r.order?.amount ?? 0)]), [["Scope", scope], ["Return dates", `${from} to ${to}`], ["Category", category], ["Firm", firm], ["Platform", platform], ["Returns", rows.length], ["Value", value]], "Parcel Returns", "parcel_returns"); } catch { toast.error("Export failed"); }
  };
  const skuRows = [...rows.reduce((m, r) => { const k = r.order?.sku?.trim() || "SKU missing"; const g = m.get(k) ?? { sku: k, total: 0, rto: 0, cust: 0, value: 0 }; g.total++; if (r.return_type === "RTO") g.rto++; else g.cust++; g.value += Number(r.order?.amount ?? 0); m.set(k, g); return m; }, new Map<string, { sku: string; total: number; rto: number; cust: number; value: number }>()).values()].sort((a, b) => b.total - a.total || a.sku.localeCompare(b.sku));
  const exportSku = async (format: "xlsx" | "pdf") => {
    if (!skuRows.length) { toast.error("No returns to export"); return; }
    try { await exportSummaryTable(format, ["SKU", "Total Returns", "RTO", "Customer Return", "Value"], skuRows.map((g) => [g.sku, g.total, g.rto, g.cust, g.value]), [["Return dates", `${from} to ${to}`], ["Firm", firm], ["Platform", platform]], "SKU-wise Returns", "sku_returns"); } catch { toast.error("Export failed"); }
  };
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center gap-2"><span className="text-sm text-muted-foreground">Returned on</span>{presets.map(([l, a, b]) => <Button key={l} size="sm" variant={from === a && to === b ? "default" : "outline"} onClick={() => { setFrom(a); setTo(b); }}>{l}</Button>)}<input type="date" aria-label="Return from date" className="h-9 rounded-md border bg-card px-2 text-sm" value={from} onChange={(e) => { const v = e.target.value || t0; setFrom(v); if (v > to) setTo(v); }} /><span className="text-xs text-muted-foreground">to</span><input type="date" aria-label="Return to date" className="h-9 rounded-md border bg-card px-2 text-sm" value={to} onChange={(e) => { const v = e.target.value || t0; setTo(v); if (v < from) setFrom(v); }} /></div>
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{[["Total returns", `${rows.length} (${grossCount ? (rows.length / grossCount * 100).toFixed(1) : "0"}%)`], ["RTO returns", rows.filter((r) => r.return_type === "RTO").length], ["Customer returns", rows.filter((r) => r.return_type === "CUSTOMER_RETURN").length], ["Returns value", `₹${value.toLocaleString("en-IN")}`]].map(([label, count]) => <div key={label} className="rounded-lg border bg-card p-3"><div className="text-xs text-muted-foreground">{label}</div><div className="mt-1 text-lg font-semibold">{count}</div></div>)}</div>
    <div className="flex flex-wrap gap-2">{([["ALL", "All Returns"], ["RTO", "RTO Only"], ["CUSTOMER_RETURN", "Customer Return Only"]] as const).map(([v, label]) => <Button key={v} size="sm" variant={category === v ? "default" : "outline"} onClick={() => setCategory(v)}>{label}</Button>)}
      <select aria-label="Returns firm" className="h-9 rounded-md border bg-card px-2 text-sm" value={firm} onChange={(e) => setFirm(e.target.value)}><option value="ALL">All firms</option>{[...new Set(orders.map((o) => o.firm).filter((v): v is string => !!v))].sort().map((v) => <option key={v}>{v}</option>)}</select>
      <select aria-label="Returns platform" className="h-9 rounded-md border bg-card px-2 text-sm" value={platform} onChange={(e) => setPlatform(e.target.value)}><option value="ALL">All platforms</option>{[...new Set(orders.map((o) => o.drive_platform ?? o.marketplace).filter((v): v is string => !!v))].sort().map((v) => <option key={v}>{v}</option>)}</select>
      <Button size="sm" variant="outline" onClick={() => exportList("xlsx")}><FileSpreadsheet className="h-4 w-4" />Excel</Button><Button size="sm" variant="outline" onClick={() => exportList("csv")}><FileDown className="h-4 w-4" />CSV</Button><Button size="sm" variant="outline" onClick={() => exportList("pdf")}><FileText className="h-4 w-4" />PDF</Button>
    </div>
    <div className="overflow-x-auto rounded-lg border bg-card"><table className="w-full min-w-[1100px] text-xs"><thead className="border-b bg-muted/50 text-left text-muted-foreground"><tr>{["Order / AWB", "Seller Account / Platform", "SKU", "Return Type", "Reason / Remark", "Condition", "Return Date (IST)", "Marked By", ""].map((h) => <th key={h} className="px-3 py-2">{h}</th>)}</tr></thead><tbody>
      {rows.map((r) => <tr key={r.id} className="border-b align-top last:border-0"><td className="px-3 py-3 font-mono"><Link to="/orders/$id" params={{ id: r.order_id }} className="text-primary hover:underline">{r.order_number}</Link><div className="text-muted-foreground">{r.awb ?? "—"}</div></td><td className="px-3 py-3">{r.order?.firm ?? "—"}<div className="text-muted-foreground">{r.order?.drive_platform ?? r.order?.marketplace ?? "—"}</div></td><td className="px-3 py-3 font-mono">{r.order?.sku ?? "—"}</td><td className="px-3 py-3"><span className={r.return_type === "RTO" ? "rounded bg-return-rto-soft px-2 py-1 text-return-rto" : "rounded bg-return-customer-soft px-2 py-1 text-return-customer"}>{r.return_type === "RTO" ? "RTO" : "Customer Return"}</span></td><td className="max-w-60 px-3 py-3">{r.reason}<div className="break-words text-muted-foreground">{r.remark}</div></td><td className="px-3 py-3">{r.condition ?? "—"}</td><td className="whitespace-nowrap px-3 py-3">{returnDatePending(r) ? <span className="font-medium text-destructive">Date pending</span> : fmtIST(r.returned_at)}</td><td className="px-3 py-3">{r.marked_by_email ?? "—"}</td><td className="px-3 py-3"><div className="flex gap-1"><Button variant="outline" size="sm" aria-label={`Edit return ${r.order_number}`} onClick={() => setEditing(r)}><Pencil className="h-3 w-3" />Edit</Button><Button variant="outline" size="sm" disabled={busy === r.id} onClick={async () => { setBusy(r.id); try { await undo({ data: { id: r.id } }); await refresh(); toast.success("Return undone; order restored"); } catch { toast.error("Restore failed"); } finally { setBusy(null); } }}><RotateCcw className="h-3 w-3" />Undo Return</Button></div></td></tr>)}
      {!rows.length && <tr><td colSpan={9} className="py-12 text-center text-muted-foreground">No returns in this date range.</td></tr>}
    </tbody></table></div>
    {editing && <ReturnEditDialog key={editing.id} row={editing} onClose={() => setEditing(null)} />}
    <section className="space-y-2"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">SKU-wise returns</h3><div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => exportSku("xlsx")}><FileSpreadsheet className="h-4 w-4" />Excel</Button><Button size="sm" variant="outline" onClick={() => exportSku("pdf")}><FileText className="h-4 w-4" />PDF</Button></div></div>
    <div className="overflow-x-auto rounded-lg border bg-card"><table className="w-full text-xs"><thead className="border-b bg-muted/50 text-left text-muted-foreground"><tr><th className="px-3 py-2">SKU</th><th className="px-3 py-2 text-right">Total Returns</th><th className="px-3 py-2 text-right">RTO</th><th className="px-3 py-2 text-right">Customer Return</th><th className="px-3 py-2 text-right">Value (₹)</th></tr></thead><tbody>
      {skuRows.map((g) => <tr key={g.sku} className="border-b last:border-0"><td className="px-3 py-2 font-mono">{g.sku}</td><td className="px-3 py-2 text-right font-mono">{g.total}</td><td className="px-3 py-2 text-right font-mono">{g.rto}</td><td className="px-3 py-2 text-right font-mono">{g.cust}</td><td className="px-3 py-2 text-right font-mono">{g.value.toLocaleString("en-IN")}</td></tr>)}
      {!skuRows.length && <tr><td colSpan={5} className="py-8 text-center text-muted-foreground">No returns in this date range.</td></tr>}
    </tbody></table></div></section>
  </div>;
}