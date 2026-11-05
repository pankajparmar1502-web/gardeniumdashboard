import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ChevronDown, ChevronRight, FileSpreadsheet, FileText, FileDown, RefreshCw, Folder, ExternalLink } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app-shell";
import { fmtIST } from "@/components/risk";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { syncDrive, logExport, excludeOrders, restoreExclusion } from "@/lib/api.functions";
import { exportCsv, exportPdf, exportXlsx, type ExportRow } from "@/lib/order-export";
import { cn } from "@/lib/utils";
import { dispatchDate } from "@/lib/dispatch-report";
import { inDispatchRange } from "@/lib/report-date-filter";
import { DispatchReport } from "@/components/dispatch-report";
import { ReturnDialog, ReturnsPanel } from "@/components/returns";
import { ShopSales } from "@/components/shop-sales";
import { returnsQuery } from "@/lib/returns-query";
import { activeOrderIds } from "@/lib/returns";

export const Route = createFileRoute("/_authenticated/reports")({
  component: Reports,
  head: () => ({
    meta: [
      { title: "Order Details & Reporting — Dispatch Desk" },
      { name: "description", content: "All orders from Google Drive by year, month, platform and firm, with reports and Excel/CSV/PDF downloads." },
      { property: "og:title", content: "Order Details & Reporting — Dispatch Desk" },
      { property: "og:description", content: "Order details, reports and exports from your Drive order folders." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

const COLS = "id, order_number, purchase_order_number, invoice_number, order_date, invoice_date, created_at, marketplace, firm, seller_gstin, customer_name, address_raw, city, state, pincode, product, sku, size, color, hsn, quantity, gross_amount, discount, taxable_value, tax_amount, amount, payment, courier, awb, drive_year, drive_month, drive_platform, drive_path, drive_file_id, source_pdf, page_number";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const iso = (d: Date) => d.toISOString().slice(0, 10);
const today = new Date();
const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
type Row = any;
type Sel = { year?: string; month?: string; platform?: string; firm?: string };
const inr = (n: number) => "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 2 });

function Reports() {
  const qc = useQueryClient();
  const sync = useServerFn(syncDrive);
  const log = useServerFn(logExport);
  const [from, setFrom] = useState(iso(monthStart));
  const [to, setTo] = useState(iso(today));
  const [sel, setSel] = useState<Sel>({});
  const [payment, setPayment] = useState("ALL");
  const [q, setQ] = useState("");
  const [syncing, setSyncing] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [tab, setTab] = useState("orders");
  const [skuView, setSkuView] = useState("company");
  const [dateMode, setDateMode] = useState<"dispatch" | "order">("dispatch");
  const [excludeRow, setExcludeRow] = useState<Row | null>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnRow, setReturnRow] = useState<Row | null>(null);
  const returns = useQuery(returnsQuery);
  const isDispatch = tab === "dispatch" || tab === "sku";

  const settings = useQuery({ queryKey: ["drive-settings"], queryFn: async () => (await supabase.from("app_settings").select("drive_root_folder, drive_last_sync_at, drive_last_error").eq("id", 1).single()).data });
  const { data: allRows = [], isLoading } = useQuery({
    queryKey: ["report-orders"],
    queryFn: async () => {
      const out: Row[] = [];
      for (let i = 0; ; i += 1000) {
        const { data, error } = await supabase.from("orders").select(COLS)
          .order("id").range(i, i + 999);
        if (error) throw error;
        out.push(...(data ?? []));
        if (!data || data.length < 1000) break;
      }
      return out;
    },
  });
  const exclusions = useQuery({
    queryKey: ["order-exclusions"],
    queryFn: async () => {
      const { data, error } = await supabase.from("order_exclusions").select("id, order_id, order_number, awb, reason, remark, created_at, marked_by").is("restored_at", null).order("created_at", { ascending: false });
      if (error) throw error;
      const rows = data ?? [];
      const ids = [...new Set(rows.map((e) => e.marked_by).filter(Boolean))] as string[];
      const { data: profs } = ids.length ? await supabase.from("profiles").select("id, email").in("id", ids) : { data: [] };
      const emailOf = new Map((profs ?? []).map((p) => [p.id, p.email]));
      return rows.map((e) => ({ ...e, marker_email: e.marked_by ? emailOf.get(e.marked_by) ?? "—" : "—" }));
    },
  });
  const excludedIds = useMemo(() => activeOrderIds(exclusions.data ?? [], returns.data ?? []), [exclusions.data, returns.data]);

  const rows = useMemo(() => allRows.filter((r) => {
    if (excludedIds.has(r.id) || exclusions.isPending || returns.isPending || exclusions.isError || returns.isError) return false;
    if (isDispatch || dateMode === "dispatch") {
      return inDispatchRange(r, from, to);
    }
    const date = r.order_date ?? r.created_at;
    return (!from || new Date(date) >= new Date(`${from}T00:00:00+05:30`)) && (!to || new Date(date) <= new Date(`${to}T23:59:59+05:30`));
  }), [allRows, isDispatch, dateMode, excludedIds, from, to, exclusions.isPending, returns.isPending, exclusions.isError, returns.isError]);

  const grossRows = allRows.filter((r) => inDispatchRange(r, from, to) && (!sel.year || r.drive_year === sel.year) && (!sel.month || r.drive_month === sel.month) && (!sel.platform || (r.drive_platform ?? r.marketplace) === sel.platform) && (!sel.firm || r.firm === sel.firm) && (payment === "ALL" || r.payment === payment) && (!q.trim() || [r.order_number, r.awb, r.sku, r.customer_name, r.city, r.pincode].some((v) => String(v ?? "").toLowerCase().includes(q.trim().toLowerCase()))));
  const grossIds = new Set(grossRows.map((r) => r.id));
  const scopedReturns = (returns.data ?? []).filter((r) => grossIds.has(r.order_id));

  const yearOf = (r: Row) => r.drive_year ?? (r.order_date ?? r.created_at)?.slice(0, 4) ?? "—";
  const monthOf = (r: Row) => r.drive_month ?? MONTHS[new Date(r.order_date ?? r.created_at).getMonth()] ?? "—";
  const platOf = (r: Row) => r.drive_platform ?? r.marketplace ?? "—";
  const firmOf = (r: Row) => r.firm ?? "Unknown firm";

  const tree = useMemo(() => {
    const t: Record<string, Record<string, Record<string, Record<string, number>>>> = {};
    for (const r of rows) {
      const y = yearOf(r), m = monthOf(r), p = platOf(r), f = firmOf(r);
      ((((t[y] ??= {})[m] ??= {})[p] ??= {})[f] = (t[y][m][p][f] ?? 0) + 1);
    }
    return t;
  }, [rows]);

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    return rows.filter((r) =>
      (!sel.year || yearOf(r) === sel.year) && (!sel.month || monthOf(r) === sel.month) &&
      (!sel.platform || platOf(r) === sel.platform) && (!sel.firm || firmOf(r) === sel.firm) &&
      (payment === "ALL" || r.payment === payment) &&
      (!t || [r.order_number, r.customer_name, r.sku, r.product, r.awb, r.pincode, r.city, r.invoice_number].some((v) => v && String(v).toLowerCase().includes(t))));
  }, [rows, sel, payment, q]);

  const filteredOrders = filtered;
  const shopSales = useQuery({ queryKey: ["shop-sales", from, to], queryFn: async () => { const { data, error } = await supabase.from("shop_sales").select("id, sale_date, sku, category, qty, amount, note, customer_name").gte("sale_date", from).lte("sale_date", to).limit(5000); if (error) throw error; return (data ?? []).map((r) => ({ ...r, amount: Number(r.amount) })); } });
  const includeShop = !sel.platform && !sel.firm && (payment === "ALL" || payment === "PREPAID") && !q.trim();
  const shopRows = useMemo(() => (includeShop ? shopSales.data ?? [] : []).map((s) => ({ id: s.id, quantity: s.qty, amount: s.amount, tax_amount: 0, payment: "PREPAID", sku: s.sku, product: s.sku, state: "Shop", drive_platform: "Shop", firm: "Shop", dispatch_date: s.sale_date, order_date: s.sale_date, created_at: s.sale_date, __shop: true }) as unknown as Row), [includeShop, shopSales.data]);
  const summary = useMemo(() => {
    const filtered = [...filteredOrders, ...shopRows];
    const sum = (k: string) => filtered.reduce((a, r) => a + (Number(r[k]) || 0), 0);
    const group = (fn: (r: Row) => string) => {
      const m = new Map<string, { orders: number; qty: number; amount: number }>();
      for (const r of filtered) { const k = fn(r) || "—"; const g = m.get(k) ?? { orders: 0, qty: 0, amount: 0 }; g.orders++; g.qty += r.quantity ?? 0; g.amount += Number(r.amount) || 0; m.set(k, g); }
      return [...m.entries()].sort((a, b) => b[1].amount - a[1].amount);
    };
    return {
      orders: filtered.length, units: sum("quantity"), revenue: sum("amount"), tax: sum("tax_amount"),
      cod: filtered.filter((r) => r.payment === "COD").length, prepaid: filtered.filter((r) => r.payment === "PREPAID").length,
      byPlatform: group(platOf), byFirm: group(firmOf), byProduct: group((r) => r.sku ?? r.product), byState: group((r) => r.state),
      byDay: group((r) => (r as any).__shop ? (r as any).dispatch_date : isDispatch || dateMode === "dispatch" ? dispatchDate(r) ?? "Date missing" : (r.order_date ?? r.created_at)?.slice(0, 10)).sort((a, b) => a[0].localeCompare(b[0])),
    };
  }, [filteredOrders, shopRows, isDispatch, dateMode]);
  const shopCount = shopRows.length;

  const doSync = async () => {
    setSyncing("Checking Google Drive…");
    let total = 0, files = 0;
    try {
      for (let round = 0; round < 40; round++) {
        const r = await sync();
        if (!r.ok) { toast.error(r.message ?? "Sync failed"); break; }
        total += r.orders_new ?? 0; files += r.files_processed ?? 0;
        if (r.errors?.[0]) toast.warning(r.errors[0].slice(0, 200));
        if (!r.driveRemaining) break;
        setSyncing(`Read ${files} files, ${total} new orders · ${r.driveRemaining} files left…`);
      }
      toast.success(`Drive sync done: ${files} new files, ${total} new orders`);
    } catch (e) { toast.error(e instanceof Error ? e.message : String(e)); }
    setSyncing(null);
    qc.invalidateQueries({ queryKey: ["report-orders"] });
    qc.invalidateQueries({ queryKey: ["drive-settings"] });
  };

  const exportRows: ExportRow[] = filtered.map((r) => ({ ...r, dispatch_date: dispatchDate(r), marketplace: platOf(r), drive_year: yearOf(r), drive_month: monthOf(r), order_date: r.order_date ? fmtIST(r.order_date, false) : null, invoice_date: r.invoice_date ? fmtIST(r.invoice_date, false) : null }));
  const scope = [sel.year, sel.month, sel.platform, sel.firm].filter(Boolean).join(" / ") || "All folders";
  const summaryAoa: (string | number)[][] = [
    ["Report", "Value"], ["Folder", scope], ["Date range", `${from} to ${to}`], ["Payment", payment], ["Generated", fmtIST(new Date().toISOString())],
    ["Orders", summary.orders], ["Units", summary.units], ["Revenue", summary.revenue], ["Tax", summary.tax], ["COD orders", summary.cod], ["Prepaid orders", summary.prepaid],
    ...summary.byPlatform.map(([k, v]) => [`Platform: ${k}`, `${v.orders} orders · ${inr(v.amount)}`]),
    ...summary.byFirm.map(([k, v]) => [`Firm: ${k}`, `${v.orders} orders · ${inr(v.amount)}`]),
  ];
  const fname = `orders_${from}_${to}${sel.platform ? "_" + sel.platform : ""}${sel.firm ? "_" + sel.firm.replace(/\s+/g, "") : ""}`;
  const runExport = async (fmt: "xlsx" | "csv" | "pdf") => {
    if (!filtered.length) { toast.error("No orders to export"); return; }
    if (fmt === "csv") exportCsv(exportRows, fname);
    if (fmt === "xlsx") await exportXlsx(exportRows, summaryAoa, fname);
    if (fmt === "pdf") await exportPdf(exportRows, summaryAoa, `Order report — ${scope} — ${from} to ${to}`, fname);
    log({ data: { format: fmt, rows: filtered.length, filters: { ...sel, from, to, payment, q } } }).catch(() => {});
  };

  const PAGE = 100;
  const pageRows = filtered.slice(page * PAGE, page * PAGE + PAGE);
  const s = settings.data;

  return (
    <>
      <PageHeader
        title="Order Details & Reporting"
        subtitle={<>Drive folder “{s?.drive_root_folder ?? "ORDER DATA"}” · last synced {fmtIST(s?.drive_last_sync_at)}{s?.drive_last_error && <span className="ml-2 text-destructive">· {s.drive_last_error}</span>}</>}
        actions={<>
          <Button onClick={doSync} disabled={!!syncing}><RefreshCw className={cn("mr-2 h-4 w-4", syncing && "animate-spin")} />{syncing ?? "Sync from Drive now"}</Button>
          <Button variant="outline" onClick={() => runExport("xlsx")}><FileSpreadsheet className="mr-2 h-4 w-4" />Excel</Button>
          <Button variant="outline" onClick={() => runExport("csv")}><FileDown className="mr-2 h-4 w-4" />CSV</Button>
          <Button variant="outline" onClick={() => runExport("pdf")}><FileText className="mr-2 h-4 w-4" />PDF</Button>
        </>}
      />

      <div className="mb-4 flex flex-wrap items-end gap-2">
        <select className="h-9 rounded-md border bg-card px-3 text-sm font-medium" value={dateMode} onChange={(e) => { setDateMode(e.target.value as "dispatch" | "order"); setPage(0); }}>
          <option value="dispatch">Dispatch date (Drive folders)</option><option value="order">Order date (PDF)</option>
        </select>
        <div className="flex gap-1">
          {[["Today", iso(today), iso(today)], ["Yesterday", iso(new Date(today.getTime() - 864e5)), iso(new Date(today.getTime() - 864e5))], ["Last 7 days", iso(new Date(Date.now() - 6 * 864e5)), iso(today)], ["This month", iso(monthStart), iso(today)]].map(([l, a, b]) => (
            <Button key={l} size="sm" variant={from === a && to === b ? "default" : "outline"} onClick={() => { if (a && b) { setFrom(a); setTo(b); setPage(0); } }}>{l}</Button>
          ))}
        </div>
        <label className="text-xs text-muted-foreground">From<Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(0); }} className="h-9 bg-card" /></label>
        <label className="text-xs text-muted-foreground">To<Input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(0); }} className="h-9 bg-card" /></label>
        <select className="h-9 rounded-md border bg-card px-3 text-sm" value={payment} onChange={(e) => { setPayment(e.target.value); setPage(0); }}>
          <option value="ALL">Any payment</option><option value="COD">COD</option><option value="PREPAID">Prepaid</option><option value="UNKNOWN">Unknown</option>
        </select>
        <Input placeholder="Search order, customer, SKU, AWB, pincode" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} className="h-9 max-w-xs bg-card" />
        <Button size="sm" variant="outline" onClick={() => setQuickOpen(true)}>Cancel / NSZ (order no / AWB)</Button>
        <Button size="sm" variant="outline" onClick={() => { setReturnRow(null); setReturnOpen(true); }}>Quick Return (AWB / Order No)</Button>
      </div>
      {(returns.isError || exclusions.isError) && <div role="alert" className="mb-4 text-sm text-destructive">Unable to load returns or exclusions. Dispatch totals are unavailable. <Button variant="outline" size="sm" onClick={() => { returns.refetch(); exclusions.refetch(); }}>Retry</Button></div>}

      <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
        <FolderTree tree={tree} sel={sel} onSelect={(x) => { setSel(x); setPage(0); }} />

        <div className="min-w-0">
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
            {[["Orders", summary.orders], ["Units", summary.units], ["Revenue", inr(summary.revenue)], ["Tax", inr(summary.tax)], ["COD / Prepaid", `${summary.cod} / ${summary.prepaid}`]].map(([l, v]) => (
              <div key={l as string} className="rounded-lg border bg-card p-3"><div className="text-xs text-muted-foreground">{l}</div><div className="mt-1 text-lg font-semibold">{v}</div></div>
            ))}
          </div>
          <Tabs value={tab} onValueChange={(v) => { setTab(v); setPage(0); }}>
            <div className="mb-3 text-xs text-muted-foreground">Gross dispatch: {grossRows.length} · Returns: {scopedReturns.length} · Net active orders: {summary.orders - shopCount}{shopCount ? ` · Shop sales: ${shopCount}` : ""}</div>
            <TabsList className="h-auto flex flex-wrap justify-start"><TabsTrigger value="orders">Order details</TabsTrigger><TabsTrigger value="report">Report</TabsTrigger><TabsTrigger value="dispatch">Date-wise dispatch</TabsTrigger><TabsTrigger value="sku">Company-wise SKU</TabsTrigger><TabsTrigger value="exceptions">Exceptions / Cancelled{(exclusions.data?.length ?? 0) > 0 ? ` (${exclusions.data?.length})` : ""}</TabsTrigger><TabsTrigger value="returns">Returns{scopedReturns.length ? ` (${scopedReturns.length})` : ""}</TabsTrigger><TabsTrigger value="shop">Shop sales</TabsTrigger></TabsList>
            <TabsContent value="shop"><ShopSales /></TabsContent>
            <TabsContent value="returns"><ReturnsPanel returns={returns.data ?? []} orders={allRows} grossCount={grossRows.length} scope={scope} /></TabsContent>
            <TabsContent value="dispatch"><DispatchReport rows={filtered} mode="date" from={from} to={to} scope={scope} payment={payment} search={q} onExport={(format, count) => { log({ data: { format, rows: count, filters: { ...sel, from, to, payment, q, report: "dispatch" } } }).catch(() => {}); }} /></TabsContent>
            <TabsContent value="sku">
              <Tabs value={skuView} onValueChange={setSkuView}>
                <TabsList className="h-auto flex flex-wrap justify-start"><TabsTrigger value="company">Company-wise SKU</TabsTrigger><TabsTrigger value="master">Master SKU Packing List</TabsTrigger></TabsList>
                <TabsContent value="company"><DispatchReport rows={filtered} mode="sku" from={from} to={to} scope={scope} payment={payment} search={q} onExport={(format, count) => { log({ data: { format, rows: count, filters: { ...sel, from, to, payment, q, report: "company-sku" } } }).catch(() => {}); }} /></TabsContent>
                <TabsContent value="master"><DispatchReport rows={filtered} mode="master" from={from} to={to} scope={scope} payment={payment} search={q} onExport={(format, count) => { log({ data: { format, rows: count, filters: { ...sel, from, to, payment, q, report: "master-sku" } } }).catch(() => {}); }} /></TabsContent>
              </Tabs>
            </TabsContent>
            <TabsContent value="orders">
              <div className="mb-2 text-xs text-muted-foreground">{scope} · {filtered.length} rows</div>
              <div className="overflow-x-auto rounded-lg border bg-card">
                <table className="w-full min-w-[1600px] text-xs">
                  <thead className="border-b bg-muted/50 text-left uppercase tracking-wide text-muted-foreground">
                    <tr>{["Dispatch date", "Order date", "Platform", "Firm", "Order no.", "Customer", "Address", "City / State", "Pincode", "SKU", "Size / Colour", "Qty", "Taxable", "Tax", "Total", "Payment", "Courier / AWB", "Source", ""].map((h) => <th key={h} className="whitespace-nowrap px-2 py-2">{h}</th>)}</tr>
                  </thead>
                  <tbody>
                    {pageRows.map((r) => (
                      <tr key={r.id} className="border-b align-top last:border-0 hover:bg-muted/40">
                        <td className="whitespace-nowrap px-2 py-1.5">{dispatchDate(r) ?? "—"}</td>
                        <td className="whitespace-nowrap px-2 py-1.5">{fmtIST(r.order_date ?? r.created_at, false)}</td>
                        <td className="px-2">{platOf(r)}</td>
                        <td className="px-2">{firmOf(r)}</td>
                        <td className="px-2 font-mono"><Link to="/orders/$id" params={{ id: r.id }} className="text-primary hover:underline">{r.order_number}</Link></td>
                        <td className="px-2">{r.customer_name ?? "—"}</td>
                        <td className="max-w-[220px] px-2 text-muted-foreground"><div className="line-clamp-2" title={r.address_raw ?? ""}>{r.address_raw ?? "—"}</div></td>
                        <td className="px-2">{[r.city, r.state].filter(Boolean).join(", ") || "—"}</td>
                        <td className="px-2 font-mono">{r.pincode ?? "—"}</td>
                        <td className="px-2 font-mono">{r.sku ?? "—"}</td>
                        <td className="px-2">{[r.size, r.color].filter(Boolean).join(" / ") || "—"}</td>
                        <td className="px-2 text-right">{r.quantity}</td>
                        <td className="px-2 text-right">{r.taxable_value ?? "—"}</td>
                        <td className="px-2 text-right">{r.tax_amount ?? "—"}</td>
                        <td className="px-2 text-right font-medium">{r.amount ?? "—"}</td>
                        <td className="px-2">{r.payment}</td>
                        <td className="px-2">{r.courier ?? "—"}<div className="font-mono text-muted-foreground">{r.awb}</div></td>
                        <td className="max-w-[200px] px-2 text-muted-foreground">
                          {r.drive_file_id ? <a href={`https://drive.google.com/file/d/${r.drive_file_id}/view`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">{r.drive_path ?? r.source_pdf}<ExternalLink className="h-3 w-3" /></a> : (r.source_pdf ?? "—")}
                          {r.page_number ? ` · p${r.page_number}` : ""}
                        </td>
                        <td className="px-2"><div className="flex gap-1"><Button size="sm" variant="ghost" className="h-7 px-2 text-destructive" onClick={() => setExcludeRow(r)}>Exclude</Button><Button size="sm" variant="outline" className="h-7 px-2" onClick={() => { setReturnRow(r); setReturnOpen(true); }}>Mark Return</Button></div></td>
                      </tr>
                    ))}
                    {!isLoading && !pageRows.length && <tr><td colSpan={18} className="py-12 text-center text-muted-foreground">No orders in this folder and date range. Try “Sync from Drive now” or widen the dates.</td></tr>}
                    {isLoading && <tr><td colSpan={18} className="py-12 text-center text-muted-foreground">Loading orders…</td></tr>}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 flex items-center justify-end gap-2 text-sm">
                <span className="text-muted-foreground">Page {page + 1} of {Math.max(1, Math.ceil(filtered.length / PAGE))}</span>
                <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
                <Button variant="outline" size="sm" disabled={(page + 1) * PAGE >= filtered.length} onClick={() => setPage(page + 1)}>Next</Button>
              </div>
            </TabsContent>
            <TabsContent value="exceptions">
              <ExceptionsPanel orders={allRows ?? []} exclusions={exclusions.data ?? []} onRestored={() => { exclusions.refetch(); qc.invalidateQueries({ queryKey: ["report-orders"] }); }} />
            </TabsContent>
            <TabsContent value="report">
              <div className="grid gap-4 md:grid-cols-2">
                <Breakdown title="By platform" rows={summary.byPlatform} />
                <Breakdown title="By firm" rows={summary.byFirm} />
                <Breakdown title="By day" rows={summary.byDay} bars />
                <Breakdown title="Top SKU" rows={summary.byProduct.slice(0, 20)} />
                <Breakdown title="By state" rows={summary.byState.slice(0, 20)} />
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>

      <ExcludeDialog order={excludeRow} onClose={() => setExcludeRow(null)} onDone={() => { setExcludeRow(null); exclusions.refetch(); }} />
      <ReturnDialog key={returnOpen ? returnRow?.id ?? "quick-open" : "closed"} open={returnOpen} order={returnRow} onClose={() => { setReturnOpen(false); setReturnRow(null); }} />
      <QuickExcludeDialog open={quickOpen} onClose={() => setQuickOpen(false)} onDone={() => { setQuickOpen(false); exclusions.refetch(); }} />
    </>
  );
}

const EXCLUDE_REASONS = ["Cancelled by customer / marketplace", "Non-serviceable zone", "Out of stock"];

function ExcludeDialog({ order, onClose, onDone }: { order: Row | null; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState(EXCLUDE_REASONS[0]);
  const [remark, setRemark] = useState("");
  const [busy, setBusy] = useState(false);
  const exclude = useServerFn(excludeOrders);
  const submit = async () => {
    if (!order) return;
    setBusy(true);
    try {
      await exclude({ data: { ids: [order.id], refs: [], reason: reason as any, remark: remark || undefined } });
      toast.success(`Order ${order.order_number} excluded: ${reason}`);
      onDone();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Exclude failed"); }
    finally { setBusy(false); }
  };
  return (
    <Dialog open={!!order} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Exclude order {order?.order_number}</DialogTitle></DialogHeader>
        <label className="text-sm">Reason
          <select className="mt-1 h-9 w-full rounded-md border bg-card px-3 text-sm" value={reason} onChange={(e) => setReason(e.target.value)}>
            {EXCLUDE_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
        <label className="text-sm">Remark (optional)
          <Textarea value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="Why is this order being removed?" className="mt-1" />
        </label>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="destructive" disabled={busy} onClick={submit}>Exclude from dispatch</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function QuickExcludeDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [refs, setRefs] = useState("");
  const [reason, setReason] = useState(EXCLUDE_REASONS[0]);
  const [remark, setRemark] = useState("");
  const [busy, setBusy] = useState(false);
  const exclude = useServerFn(excludeOrders);
  const submit = async () => {
    const list = refs.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
    if (!list.length) { toast.error("Enter at least one order number or AWB"); return; }
    setBusy(true);
    try {
      const r = await exclude({ data: { ids: [], refs: list, reason: reason as any, remark: remark || undefined } });
      toast.success(`${r.excluded} excluded${r.already ? `, ${r.already} already excluded` : ""}`);
      if (r.excluded === 0 && !r.already) toast.warning("No matching orders found — check the numbers");
      onDone();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Exclude failed"); }
    finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Cancel / NSZ by order no / AWB</DialogTitle></DialogHeader>
        <Textarea value={refs} onChange={(e) => setRefs(e.target.value)} placeholder={"Paste order numbers or AWBs — one per line or comma-separated"} rows={5} className="font-mono" />
        <label className="text-sm">Reason
          <select className="mt-1 h-9 w-full rounded-md border bg-card px-3 text-sm" value={reason} onChange={(e) => setReason(e.target.value)}>
            {EXCLUDE_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
        <label className="text-sm">Remark (optional)
          <Textarea value={remark} onChange={(e) => setRemark(e.target.value)} className="mt-1" />
        </label>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="destructive" disabled={busy} onClick={submit}>Exclude orders</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ExceptionsPanel({ exclusions, orders, onRestored }: { exclusions: any[]; orders: any[]; onRestored: () => void }) {
  const restore = useServerFn(restoreExclusion);
  const [busy, setBusy] = useState<string | null>(null);
  const t0 = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const shift = (n: number) => new Date(Date.parse(t0) + n * 864e5).toISOString().slice(0, 10);
  const presets: [string, string, string][] = [["Today", t0, t0], ["Yesterday", shift(-1), shift(-1)], ["Last 7 days", shift(-6), t0], ["This month", t0.slice(0, 8) + "01", t0]];
  const [from, setFrom] = useState(t0);
  const [to, setTo] = useState(t0);
  const istDay = (ts: string) => new Date(Date.parse(ts) + 5.5 * 3600e3).toISOString().slice(0, 10);
  const all = exclusions;
  const om = new Map(orders.map((o) => [o.id, o]));
  exclusions = all.filter((e) => { const d = istDay(e.created_at); return d >= from && d <= to; });
  const undo = async (id: string) => {
    setBusy(id);
    try { await restore({ data: { id } }); toast.success("Order restored to dispatch"); onRestored(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Restore failed"); }
    finally { setBusy(null); }
  };
  return (
    <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-muted-foreground">Removed on</span>
      {presets.map(([l, a, b]) => <Button key={l} size="sm" variant={from === a && to === b ? "default" : "outline"} onClick={() => { setFrom(a); setTo(b); }}>{l}</Button>)}
      <Input type="date" value={from} onChange={(e) => { const v = e.target.value || t0; setFrom(v); setTo(v); }} className="w-40" />
      <span className="text-xs text-muted-foreground">{exclusions.length} of {all.length} exceptions</span>
    </div>
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full text-xs">
        <thead className="border-b bg-muted/50 text-left uppercase tracking-wide text-muted-foreground">
          <tr>{["Order no.", "AWB", "Seller Account", "Platform", "Reason", "Remark", "Removed on", "Marked by", ""].map((h) => <th key={h} className="whitespace-nowrap px-3 py-2">{h}</th>)}</tr>
        </thead>
        <tbody>
          {exclusions.map((e) => (
            <tr key={e.id} className="border-b last:border-0 hover:bg-muted/40">
              <td className="px-3 py-2 font-mono">{e.order_number ?? "—"}</td>
              <td className="px-3 py-2 font-mono">{e.awb ?? "—"}</td>
              <td className="px-3 py-2">{om.get(e.order_id)?.firm ?? "—"}</td>
              <td className="px-3 py-2">{om.get(e.order_id)?.drive_platform ?? om.get(e.order_id)?.marketplace ?? "—"}</td>
              <td className="px-3 py-2">{e.reason}</td>
              <td className="max-w-[240px] px-3 py-2 text-muted-foreground">{e.remark ?? "—"}</td>
              <td className="whitespace-nowrap px-3 py-2">{fmtIST(e.created_at)}</td>
              <td className="px-3 py-2">{e.marker_email}</td>
              <td className="px-3 py-2"><Button size="sm" variant="outline" disabled={busy === e.id} onClick={() => undo(e.id)}>Restore to dispatch</Button></td>
            </tr>
          ))}
          {!exclusions.length && <tr><td colSpan={9} className="py-12 text-center text-muted-foreground">No excluded orders. Use “Exclude” on any order row, or “Cancel / NSZ” above.</td></tr>}
        </tbody>
      </table>
    </div>
    </div>
  );
}

function Breakdown({ title, rows, bars }: { title: string; rows: [string, { orders: number; qty: number; amount: number }][]; bars?: boolean }) {
  const max = Math.max(1, ...rows.map(([, v]) => v.orders));
  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="mb-2 text-sm font-semibold">{title}</div>
      <table className="w-full text-xs">
        <thead className="text-left text-muted-foreground"><tr><th className="py-1">Name</th><th className="text-right">Orders</th><th className="text-right">Units</th><th className="text-right">Amount</th></tr></thead>
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k} className="border-t">
              <td className="py-1 pr-2">{bars && <div className="mb-0.5 h-1.5 rounded bg-primary/70" style={{ width: `${(v.orders / max) * 100}%` }} />}{k}</td>
              <td className="text-right">{v.orders}</td><td className="text-right">{v.qty}</td><td className="text-right">{inr(v.amount)}</td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={4} className="py-4 text-center text-muted-foreground">No data</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

type Tree = Record<string, Record<string, Record<string, Record<string, number>>>>;
function FolderTree({ tree, sel, onSelect }: { tree: Tree; sel: Sel; onSelect: (s: Sel) => void }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const toggle = (k: string) => setOpen((o) => ({ ...o, [k]: !(o[k] ?? true) }));
  const isOpen = (k: string) => open[k] ?? true;
  const count = (o: any): number => (typeof o === "number" ? o : Object.values(o).reduce((a: number, v) => a + count(v), 0));
  const same = (a: Sel) => a.year === sel.year && a.month === sel.month && a.platform === sel.platform && a.firm === sel.firm;
  const Node = ({ label, k, s, depth, n, kids }: { label: string; k: string; s: Sel; depth: number; n: number; kids?: boolean }) => (
    <div className={cn("flex cursor-pointer items-center gap-1 rounded px-1.5 py-1 text-xs hover:bg-muted", same(s) && "bg-accent font-semibold text-accent-foreground")} style={{ paddingLeft: depth * 12 + 6 }} onClick={() => onSelect(s)}>
      {kids ? <button onClick={(e) => { e.stopPropagation(); toggle(k); }} aria-label="Toggle">{isOpen(k) ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}</button> : <span className="w-3" />}
      <Folder className="h-3.5 w-3.5 text-muted-foreground" /><span className="truncate">{label}</span><span className="ml-auto text-muted-foreground">{n}</span>
    </div>
  );
  const monthIdx = (m: string) => { const i = MONTHS.indexOf(m); return i < 0 ? 99 : i; };
  return (
    <div className="h-fit rounded-lg border bg-card p-2 lg:sticky lg:top-4">
      <div className="px-1.5 pb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Folders</div>
      <Node label="All folders" k="all" s={{}} depth={0} n={count(tree)} />
      {Object.keys(tree).sort().reverse().map((y) => (
        <div key={y}>
          <Node label={y} k={y} s={{ year: y }} depth={0} n={count(tree[y])} kids />
          {isOpen(y) && Object.keys(tree[y]!).sort((a, b) => monthIdx(a) - monthIdx(b)).map((m) => (
            <div key={m}>
              <Node label={m} k={y + m} s={{ year: y, month: m }} depth={1} n={count(tree[y]![m])} kids />
              {isOpen(y + m) && Object.keys(tree[y]![m]!).sort().map((p) => (
                <div key={p}>
                  <Node label={p} k={y + m + p} s={{ year: y, month: m, platform: p }} depth={2} n={count(tree[y]![m]![p])} kids />
                  {isOpen(y + m + p) && Object.keys(tree[y]![m]![p]!).sort().map((f) => (
                    <Node key={f} label={f} k={y + m + p + f} s={{ year: y, month: m, platform: p, firm: f }} depth={3} n={tree[y]![m]![p]![f]!} />
                  ))}
                </div>
              ))}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
