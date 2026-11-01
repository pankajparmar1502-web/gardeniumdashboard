import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { FileDown, FileSpreadsheet, FileText } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { applySkuMapping, dispatchDate, groupDispatch, orderCount, type DispatchOrder } from "@/lib/dispatch-report";
import { exportSummaryTable } from "@/lib/order-export";
import { CATEGORIES, detectCategory } from "@/lib/meesho-import";

export function DispatchReport({ rows, mode, from, to, scope, payment, search, onExport }: {
  rows: DispatchOrder[]; mode: "date" | "sku" | "master"; from: string; to: string; scope: string; payment: string; search: string;
  onExport: (format: string, count: number) => void;
}) {
  const [exporting, setExporting] = useState(false);
  const [cat, setCat] = useState("ALL");
  const maps = useQuery({ queryKey: ["sku_mappings"], staleTime: 10 * 60_000, enabled: mode === "master", queryFn: async () => { const { data, error } = await supabase.from("sku_mappings").select("raw_sku, master_code"); if (error) throw error; return data; } });
  const masters = useQuery({ queryKey: ["master_skus"], staleTime: 10 * 60_000, enabled: mode === "master", queryFn: async () => { const { data, error } = await supabase.from("master_skus").select("code, category").order("code"); if (error) throw error; return data; } });
  const mapping = useMemo(() => new Map((maps.data ?? []).map((m) => [m.raw_sku, m.master_code])), [maps.data]);
  const masterCat = useMemo(() => new Map((masters.data ?? []).map((m) => [m.code, m.category])), [masters.data]);
  const catOf = (sku: string) => masterCat.get(sku) ?? detectCategory(sku);
  const allGroups = useMemo(() => groupDispatch(mode === "master" ? applySkuMapping(rows, mapping) : rows, mode), [rows, mode, mapping]);
  const groups = mode === "master" && cat !== "ALL" ? allGroups.filter((g) => catOf(g.sku) === cat) : allGroups;
  const catCounts = new Map<string, number>(); if (mode === "master") for (const g of allGroups) { const c = catOf(g.sku); catCounts.set(c, (catCounts.get(c) ?? 0) + g.units); }
  const missing = rows.filter((r) => !dispatchDate(r));
  const dated = rows.filter((r) => dispatchDate(r));
  const days = [...new Set(dated.map((r) => dispatchDate(r)))].sort().map((date) => {
    const orders = dated.filter((r) => dispatchDate(r) === date);
    return { date, orders: orderCount(orders), units: orders.reduce((n, r) => n + (Number(r.quantity) || 0), 0) };
  });
  const columns = mode === "master" ? ["SKU", "Total Orders", "Units"] : mode === "date" ? ["Dispatch date", "Company / Firm", "Platform", "Total Orders", "Units"]
    : ["SKU", "Company / Firm", "Platform", "Total Orders", "Units"];
  const tableRows = groups.map((r) => mode === "master" ? [r.sku, r.orders, r.units] : mode === "date"
    ? [r.date, r.firm, r.platform, r.orders, r.units]
    : [r.sku, r.firm, r.platform, r.orders, r.units]);
  const title = mode === "master" ? (cat === "ALL" ? "Master SKU Packing List" : `${cat} Packing List`) : mode === "date" ? "Date-wise dispatch" : "Company-wise SKU report";
  const download = async (format: "csv" | "xlsx" | "pdf") => {
    if (!groups.length) { toast.error("No dispatch data to export"); return; }
    setExporting(true);
    try {
      await exportSummaryTable(format, columns, tableRows, [
        ["Report", title], ...(mode === "master" ? [["Category", cat === "ALL" ? "All" : cat]] : []), ["Folders", scope], ["Dispatch date range", `${from} to ${to}`], ["Payment", payment], ["Search", search],
        ["Generated", new Date().toISOString()], ["Orders", orderCount(rows)],
        ["Units", rows.reduce((n, r) => n + (Number(r.quantity) || 0), 0)],
        ["Dated dispatch orders", orderCount(dated)],
        ...days.map((day) => [`Dispatch ${day.date}`, `${day.orders} orders / ${day.units} units`]),
        ["Missing Drive date", `${orderCount(missing)} orders; no dispatch date assumed`],
      ], title, `${mode === "master" ? "master_sku" : mode === "date" ? "dispatch" : "company_sku"}_${from}_${to}`);
      onExport(format, groups.length);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Export failed"); }
    finally { setExporting(false); }
  };
  return <section className="mt-4 min-w-0">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-base font-semibold">{title}</h2>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={exporting} onClick={() => download("xlsx")}><FileSpreadsheet className="mr-2 h-4 w-4" />Excel report</Button>
        <Button size="sm" variant="outline" disabled={exporting} onClick={() => download("csv")}><FileDown className="mr-2 h-4 w-4" />CSV report</Button>
        <Button size="sm" variant="outline" disabled={exporting} onClick={() => download("pdf")}><FileText className="mr-2 h-4 w-4" />PDF report</Button>
      </div>
    </div>
    {mode === "master" && <div className="mb-3 flex flex-wrap gap-2">{["ALL", ...CATEGORIES.filter((c) => catCounts.has(c))].map((c) => <Button key={c} size="sm" variant={cat === c ? "default" : "outline"} onClick={() => setCat(c)}>{c === "ALL" ? "All Categories" : c}{c !== "ALL" ? ` (${catCounts.get(c)})` : ""}</Button>)}</div>}
    <p className="mb-3 text-xs text-muted-foreground">{scope} · Dispatch dates {from} to {to} · {orderCount(rows)} orders · {rows.reduce((n, r) => n + (Number(r.quantity) || 0), 0)} units</p>
    {missing.length > 0 && <p className="mb-3 border-l-2 border-destructive pl-3 text-sm text-muted-foreground">Drive date missing: {orderCount(missing)} orders. These are included without an assumed dispatch date.</p>}
    {mode === "date" && days.length > 0 && <div className="mb-4">
      <h3 className="mb-2 text-sm font-semibold">Daily dispatch totals</h3>
      <table className="w-full text-sm"><thead className="border-b text-left text-muted-foreground"><tr><th className="py-2">Dispatch date</th><th className="text-right">Orders</th><th className="text-right">Units</th></tr></thead>
        <tbody>{days.map((day) => <tr key={day.date} className="border-b"><td className="py-2">{day.date}</td><td className="text-right font-mono">{day.orders}</td><td className="text-right font-mono">{day.units}</td></tr>)}</tbody>
        <tfoot><tr className="font-semibold"><td className="py-2">Dated dispatch total</td><td className="text-right">{orderCount(dated)}</td><td className="text-right">{dated.reduce((n, r) => n + (Number(r.quantity) || 0), 0)}</td></tr></tfoot>
      </table>
    </div>}
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full text-xs">
        <thead className="border-b bg-muted/50 text-left text-muted-foreground"><tr>{columns.map((c) => <th key={c} className="whitespace-nowrap px-3 py-3">{c}</th>)}</tr></thead>
        <tbody>{tableRows.map((r, i) => <tr key={JSON.stringify(groups[i])} className="border-b align-top last:border-0 hover:bg-muted/40">{r.map((v, j) => <td key={j} className={j >= r.length - 2 ? "px-3 py-2 text-right font-mono" : "max-w-[240px] px-3 py-2 break-words"}>{v}</td>)}</tr>)}
          {!groups.length && <tr><td colSpan={columns.length} className="py-12 text-center text-muted-foreground">No dispatch orders for the selected folders and dates.</td></tr>}
        </tbody>
      </table>
    </div>
  </section>;
}