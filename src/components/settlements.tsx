import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { RefreshCw, FileSpreadsheet, FileText } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ExpenseSelect } from "@/components/expense-dialog";
import { syncSettlements, settlementLines } from "@/lib/settlements.functions";
import { AMOUNT_FIELDS, AMOUNT_LABELS, totals, type AmountField } from "@/lib/settlements";
import { exportSummaryTable } from "@/lib/order-export";
const SHOWN = AMOUNT_FIELDS.filter((f) => f !== "sale" && f !== "sale_return");
import { inr } from "@/lib/finance";
import { SkuSortButtons } from "@/components/sku-sort-buttons";
import { sortSkuRows, type SkuSort } from "@/lib/sku-sort";

const CARDS: AmountField[] = ["settlement", "commission", "return_charges", "ads", "tax", "recovery", "compensation"];

export function SettlementsPanel({ from, to }: { from: string; to: string }) {
  const load = useServerFn(settlementLines); const sync = useServerFn(syncSettlements); const qc = useQueryClient();
  const q = useQuery({ queryKey: ["settlements", from, to], queryFn: () => load({ data: { from, to } }) });
  const [platform, setPlatform] = useState("All platforms"); const [firm, setFirm] = useState("All firms"); const [search, setSearch] = useState(""); const [busy, setBusy] = useState(false); const [page, setPage] = useState(0);
  const [open, setOpen] = useState<AmountField | null>(null); const [dPage, setDPage] = useState(0);
  const [sort, setSort] = useState<SkuSort>("amount-high");
  const [detailSort, setDetailSort] = useState<SkuSort>("value-high");
  const label = (f: AmountField) => f === "commission" ? "Marketplace fees & commission" : f === "return_charges" ? "Return shipping" : AMOUNT_LABELS[f];
  const all = q.data?.lines ?? [];
  const firms = useMemo(() => [...new Set(all.map((l) => l.firm))].sort(), [all]);
  const s = search.trim().toLowerCase();
  const rows = all.filter((l) => (platform === "All platforms" || l.platform === platform) && (firm === "All firms" || l.firm === firm) && (!s || [l.ref, l.sku, l.status].some((v) => v?.toLowerCase().includes(s))));
  const t = totals(rows);
  const groups = useMemo(() => { const m = new Map<string, typeof rows>(); for (const r of rows) { const k = `${r.firm}|${r.platform}`; m.set(k, [...(m.get(k) ?? []), r]); } return sortSkuRows([...m].map(([k, v]) => ({ firm: v[0]?.firm ?? k, platform: v[0]?.platform ?? "", orders: v.filter((x) => x.kind === "order").length, t: totals(v) })), sort, g => g.orders, g => g.t.settlement, g => `${g.firm}|${g.platform}`); }, [rows, sort]);
  const orders = sortSkuRows(rows.filter((r) => r.kind === "order"), sort, () => 1, r => r.settlement, r => r.ref ?? ""); const pages = Math.max(1, Math.ceil(orders.length / 25)); const cur = Math.min(page, pages - 1);

  async function runSync() {
    setBusy(true);
    try {
      let r = await sync(); let n = r.processed, guard = 0;
      while (r.remaining > 0 && guard++ < 10) { r = await sync(); n += r.processed; }
      toast.success(`${r.found} payment files found · ${n} read${r.remaining ? ` · ${r.remaining} still waiting, press again` : ""}`);
      if (r.errors.length) toast.error(r.errors.slice(0, 3).join("\n"));
      await qc.invalidateQueries({ queryKey: ["settlements"] });
    } catch (e) { toast.error(e instanceof Error ? e.message : "Sync failed"); } finally { setBusy(false); }
  }
  async function download(format: "xlsx" | "pdf") {
    const cols = ["Firm", "Platform", "Orders", ...SHOWN.map((f) => AMOUNT_LABELS[f])];
    const body = groups.map((g) => [g.firm, g.platform, g.orders, ...SHOWN.map((f) => g.t[f])]);
    await exportSummaryTable(format, cols, body, [["Period", `${from} to ${to}`], ["Filters", `${platform} / ${firm}`], ...SHOWN.map((f) => [AMOUNT_LABELS[f], t[f]])], "Marketplace Settlements", `settlements_${from}_${to}`);
  }
  const last = q.data?.files[0]?.synced_at;

  return <div className="space-y-5">
    <div className="flex flex-wrap items-center gap-2">
      <Button onClick={runSync} disabled={busy}><RefreshCw className={`mr-2 h-4 w-4 ${busy ? "animate-spin" : ""}`} />{busy ? "Reading Drive…" : "Sync payments from Drive now"}</Button>
      <span className="text-sm text-muted-foreground">Folder: PAYMENT DATA / Year / Month / Date (firm name in folder or file name){last ? ` · Last synced ${new Date(last).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}` : ""}</span>
      <div className="ml-auto flex gap-2"><Button variant="outline" size="sm" onClick={() => download("xlsx")} disabled={!rows.length}><FileSpreadsheet className="mr-1 h-4 w-4" />Excel</Button><Button variant="outline" size="sm" onClick={() => download("pdf")} disabled={!rows.length}><FileText className="mr-1 h-4 w-4" />PDF</Button></div>
    </div>
    <div className="grid gap-3 sm:grid-cols-3"><ExpenseSelect label="Platform" value={platform} values={["All platforms", "Meesho", "Flipkart", "Amazon"]} onChange={setPlatform} /><ExpenseSelect label="Firm" value={firm} values={["All firms", ...firms]} onChange={setFirm} /><label className="space-y-1.5 text-sm">Search<Input placeholder="Order ID, SKU or status" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} /></label></div>
    {q.isLoading ? <div className="py-16 text-center text-muted-foreground">Loading payments…</div> : q.isError ? <div className="py-16 text-center text-destructive">Could not load payments.</div> : <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">{CARDS.map((f) => { const v = f === "commission" ? t.commission + t.shipping : t[f]; return <button type="button" key={f} onClick={() => { setOpen(open === f ? null : f); setDPage(0); }} className={`rounded-lg border p-3 text-left transition-colors hover:border-primary ${open === f ? "border-primary bg-primary/10 ring-1 ring-primary" : f === "settlement" ? "border-primary bg-primary/5" : ""}`}><div className="text-xs text-muted-foreground">{label(f)}</div><div className={`mt-1 font-mono text-lg font-semibold ${v < 0 ? "text-destructive" : ""}`}>{inr(v)}</div></button>; })}</div>
      <p className="text-xs text-muted-foreground">Payment date wise · {orders.length} order lines · Other adjustments {inr(t.other)}. Minus (−) means money deducted by the platform. Click any card to see its details.</p>
      <SkuSortButtons value={sort} onChange={v => { setSort(v); setPage(0); }} showOrders={false} amountLabel="Settlement Amount" />
      {open && (() => { const val = (r: typeof rows[number]) => open === "commission" ? r.commission + r.shipping : r[open]; const det = sortSkuRows(rows.filter((r) => Math.abs(val(r)) > 0.001), detailSort, () => 1, r => Math.abs(val(r)), r => r.ref ?? "", r => r.settlement); const dp = Math.max(1, Math.ceil(det.length / 25)); const dc = Math.min(dPage, dp - 1);
        return <section className="rounded-lg border border-primary p-3"><div className="mb-2 flex flex-wrap items-center gap-2"><h2 className="font-semibold">{label(open)} details · {det.length} lines · {inr(det.reduce((a, r) => a + val(r), 0))}</h2><div className="ml-auto flex gap-2"><Button size="sm" variant="outline" disabled={!det.length} onClick={() => exportSummaryTable("xlsx", ["Date", "Firm", "Platform", "Type", "Order / Ref", "SKU", "Status / Reason", label(open), "Settlement"], det.map((r) => [r.payment_date ?? "", r.firm ?? "", r.platform ?? "", r.kind ?? "", r.ref ?? "", r.sku ?? "", r.status ?? "", val(r), r.settlement]), [["Period", `${from} to ${to}`]], `${label(open)} details`, `${open}_${from}_${to}`)}><FileSpreadsheet className="mr-1 h-4 w-4" />Excel</Button><Button size="sm" variant="ghost" onClick={() => setOpen(null)}>Close</Button></div></div>
          <div className="mb-2"><SkuSortButtons value={detailSort} onChange={v => { setDetailSort(v); setDPage(0); }} showOrders={false} valueLabel="Charge Size" amountLabel="Settlement Amount" /></div>
          <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="border-b text-left text-muted-foreground"><tr><th className="py-2">Date</th><th>Firm</th><th>Platform</th><th>Type</th><th>Order / Ref</th><th>SKU</th><th>Status / Reason</th><th className="text-right">{label(open)}</th><th className="text-right">Settlement</th></tr></thead>
            <tbody>{det.slice(dc * 25, dc * 25 + 25).map((r, i) => <tr key={`${r.ref}-${i}`} className="border-b"><td className="whitespace-nowrap py-2 pr-2">{r.payment_date}</td><td>{r.firm}</td><td>{r.platform}</td><td className="capitalize">{r.kind}</td><td className="font-mono text-xs">{r.ref}</td><td>{r.sku}</td><td>{r.status}</td><td className={`text-right font-mono ${val(r) < 0 ? "text-destructive" : ""}`}>{inr(val(r))}</td><td className="text-right font-mono">{inr(r.settlement)}</td></tr>)}
              {!det.length && <tr><td colSpan={9} className="py-6 text-muted-foreground">No lines for this item.</td></tr>}</tbody></table></div>
          {dp > 1 && <div className="mt-2 flex items-center gap-2 text-sm"><Button size="sm" variant="outline" disabled={dc === 0} onClick={() => setDPage(dc - 1)}>Previous</Button>Page {dc + 1} of {dp}<Button size="sm" variant="outline" disabled={dc >= dp - 1} onClick={() => setDPage(dc + 1)}>Next</Button></div>}</section>; })()}
      <section><h2 className="mb-2 font-semibold">Firm-wise payout</h2><div className="overflow-x-auto border-b"><table className="w-full text-sm"><thead className="border-b text-left text-muted-foreground"><tr><th className="py-2">Firm</th><th>Platform</th><th className="text-right">Orders</th><th className="text-right">Return shipping</th><th className="text-right">Fees</th><th className="text-right">Ads</th><th className="text-right">Tax</th><th className="text-right">Recovery</th><th className="text-right">Net payout</th></tr></thead>
        <tbody>{groups.map((g) => <tr key={g.firm + g.platform} className="border-b"><td className="py-2 pr-2">{g.firm}</td><td>{g.platform}</td><td className="text-right">{g.orders}</td><td className="text-right font-mono">{inr(g.t.return_charges)}</td><td className="text-right font-mono">{inr(g.t.commission + g.t.shipping)}</td><td className="text-right font-mono">{inr(g.t.ads)}</td><td className="text-right font-mono">{inr(g.t.tax)}</td><td className="text-right font-mono">{inr(g.t.recovery)}</td><td className="text-right font-mono font-semibold">{inr(g.t.settlement)}</td></tr>)}
          {!groups.length && <tr><td colSpan={9} className="py-6 text-muted-foreground">No payments for these dates. Put payment Excel files in Drive and press Sync.</td></tr>}</tbody></table></div></section>
      <section><h2 className="mb-2 font-semibold">Order-wise payments</h2><div className="overflow-x-auto border-b"><table className="w-full text-sm"><thead className="border-b text-left text-muted-foreground"><tr><th className="py-2">Date</th><th>Firm</th><th>Platform</th><th>Order</th><th>SKU</th><th>Status</th><th className="text-right">Settlement</th></tr></thead>
        <tbody>{orders.slice(cur * 25, cur * 25 + 25).map((r, i) => <tr key={`${r.ref}-${i}`} className="border-b"><td className="whitespace-nowrap py-2 pr-2">{r.payment_date}</td><td>{r.firm}</td><td>{r.platform}</td><td className="font-mono text-xs">{r.ref}</td><td>{r.sku}</td><td>{r.status}</td><td className="text-right font-mono">{inr(r.settlement)}</td></tr>)}</tbody></table></div>
        {pages > 1 && <div className="mt-2 flex items-center gap-2 text-sm"><Button size="sm" variant="outline" disabled={cur === 0} onClick={() => setPage(cur - 1)}>Previous</Button>Page {cur + 1} of {pages}<Button size="sm" variant="outline" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>Next</Button></div>}</section>
      {!!q.data?.files.some((f) => f.status !== "PROCESSED") && <section><h2 className="mb-2 font-semibold">Files not read</h2><ul className="text-sm text-muted-foreground">{q.data.files.filter((f) => f.status !== "PROCESSED").map((f) => <li key={f.file_name + f.drive_path}>{f.drive_path} / {f.file_name} — {f.error}</li>)}</ul></section>}
    </>}
  </div>;
}
