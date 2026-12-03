import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState, Suspense } from "react";
import { Plus, FileSpreadsheet, FileDown, FileText, Pencil, Trash2, ArrowUpDown, Wallet, Receipt, CalendarDays } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from "@/components/ui/alert-dialog";
import { ExpenseDialog, ExpenseSelect } from "@/components/expense-dialog";
import { FinanceDatePicker } from "@/components/finance-date-picker";
import { SettlementsPanel } from "@/components/settlements";
import { SkuPricingPanel } from "@/components/sku-pricing";
import { SkuSettlementPanel } from "@/components/sku-settlement";
import { expensesQuery } from "@/lib/finance-query";
import { deleteExpense } from "@/lib/finance.functions";
import { exportExpenses } from "@/lib/finance-export";
import { todayIST, financePresets, expenseSummary, inr, EXPENSE_FIRMS, EXPENSE_CATEGORIES, type Expense } from "@/lib/finance";

export const Route = createFileRoute("/_authenticated/finance")({
  loader: ({ context }) => { const day = todayIST(); return context.queryClient.ensureQueryData(expensesQuery(day, day)); },
  component: Finance,
  head: () => ({ meta: [{ title: "Finance & SKU Pricing — Gardenium" }, { name: "description", content: "Daily business expenses, marketplace settlements and Meesho/Flipkart SKU pricing with packaging, returns, GST and margin." }, { property: "og:title", content: "Finance & SKU Pricing — Gardenium" }, { property: "og:description", content: "Track spending and calculate marketplace-specific SKU selling prices with a full cost breakdown." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
});
function Finance() {
  const [range, setRange] = useState(() => ({ from: todayIST(), to: todayIST() }));
  const [category, setCategory] = useState("All categories"); const [search, setSearch] = useState("");
  return <div className="space-y-5"><PageHeader title="Finance & Expenses" subtitle={`${range.from} to ${range.to} · INR`} />
    <div className="flex flex-wrap items-center gap-2">{financePresets(todayIST()).map((p) => <Button key={p.label} size="sm" variant={range.from === p.from && range.to === p.to ? "default" : "outline"} onClick={() => setRange(p)}>{p.label}</Button>)}
      <div className="flex flex-wrap items-center gap-2"><span className="text-sm text-muted-foreground">From</span><FinanceDatePicker label="From Date" value={range.from} onChange={(from) => setRange({ from, to: from > range.to ? from : range.to })} /><span className="text-sm text-muted-foreground">To</span><FinanceDatePicker label="To Date" value={range.to} onChange={(to) => setRange({ to, from: to < range.from ? to : range.from })} /></div>
    </div>
    <Tabs defaultValue="expenses"><TabsList className="h-auto flex-wrap"><TabsTrigger value="expenses">Manual Expenses</TabsTrigger><TabsTrigger value="settlements">Marketplace Settlements</TabsTrigger><TabsTrigger value="sku-settlement">SKU Wise Settlement</TabsTrigger><TabsTrigger value="pricing">SKU Pricing Breakdown</TabsTrigger></TabsList>
    <TabsContent value="expenses" className="space-y-5">
    <div className="grid gap-3 sm:grid-cols-2"><ExpenseSelect label="Filter by Category" value={category} values={["All categories", ...EXPENSE_CATEGORIES]} onChange={setCategory} /><label className="space-y-1.5 text-sm">Search<Input aria-label="Search expenses" placeholder="Vendor or remark" value={search} onChange={(e) => setSearch(e.target.value)} /></label></div>
    <Suspense fallback={<div className="py-16 text-center text-muted-foreground">Loading expenses…</div>}><FinanceResults from={range.from} to={range.to} category={category} search={search} /></Suspense>
    </TabsContent>
    <TabsContent value="settlements"><SettlementsPanel from={range.from} to={range.to} /></TabsContent>
    <TabsContent value="sku-settlement"><SkuSettlementPanel from={range.from} to={range.to} /></TabsContent>
    <TabsContent value="pricing"><Suspense fallback={<div className="py-16 text-center text-muted-foreground">Loading SKU pricing…</div>}><SkuPricingPanel /></Suspense></TabsContent></Tabs>
  </div>;
}
function FinanceResults({ from, to, category, search }: { from: string; to: string; category: string; search: string }) {
  const { data } = useSuspenseQuery(expensesQuery(from, to, undefined, EXPENSE_CATEGORIES.find((v) => v === category)));
  const qc = useQueryClient(); const remove = useServerFn(deleteExpense);
  const [editor, setEditor] = useState<{ expense: Expense | null } | null>(null); const [deleting, setDeleting] = useState<Expense | null>(null); const [busy, setBusy] = useState(false); const [exporting, setExporting] = useState(false);
  const [page, setPage] = useState(0); const [ascending, setAscending] = useState(false);
  const query = search.trim().toLowerCase();
  const rows = data.filter((r) => !query || [r.paid_to, r.remark].some((s) => s.toLowerCase().includes(query))).sort((a, b) => (ascending ? 1 : -1) * a.expense_date.localeCompare(b.expense_date));
  const summary = expenseSummary(rows, from, to); const maxPage = Math.max(0, Math.ceil(rows.length / 25) - 1); const currentPage = Math.min(page, maxPage);
  const refresh = async () => { await qc.invalidateQueries({ queryKey: ["expenses"] }); };
  async function download(format: "csv" | "xlsx" | "pdf") { setExporting(true); try { await exportExpenses(format, rows, from, to, `${category}${query ? ` / Search: ${query}` : ""}`); } catch { toast.error("Report download failed"); } finally { setExporting(false); } }
  const reportTable = (title: string, groups: typeof summary.firms) => <section className="min-w-0"><h2 className="mb-3 font-semibold">{title}</h2><div className="overflow-x-auto border-b"><table className="w-full text-sm"><thead className="border-b text-left text-muted-foreground"><tr><th className="py-2">{title}</th><th className="px-2 text-right">Entries</th><th className="py-2 text-right">Amount</th></tr></thead><tbody>{groups.map((g) => <tr className="border-b" key={g.label}><td className="py-3 pr-3">{g.label}</td><td className="px-2 text-right">{g.count}</td><td className="whitespace-nowrap text-right font-mono">{inr(g.amount)}</td></tr>)}{!groups.length && <tr><td colSpan={3} className="py-6 text-muted-foreground">No expenses</td></tr>}</tbody></table></div></section>;
  return <div className="space-y-5">
    <div className="grid gap-3 sm:grid-cols-3">{[["Total Expenses", inr(summary.total), Wallet], ["Transactions", String(summary.count), Receipt], ["Daily Average", inr(summary.dailyAverage), CalendarDays]].map(([label, value, Icon]) => { const MetricIcon = Icon as typeof Wallet; return <div key={String(label)} className="rounded-lg border bg-card p-4"><div className="flex items-center justify-between text-sm text-muted-foreground">{String(label)}<MetricIcon className="size-4" /></div><div className="mt-2 break-words text-2xl font-semibold">{String(value)}</div></div>; })}</div>
    <section><h2 className="mb-3 text-sm font-semibold">Paid By · Firm-wise Split</h2><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{EXPENSE_FIRMS.map((f) => <div key={f} className="rounded-md border bg-card p-3"><div className="min-h-10 text-xs text-muted-foreground">{f}</div><div className="mt-1 font-mono font-semibold">{inr(summary.firms.find((v) => v.label === f)?.amount ?? 0)}</div></div>)}</div></section>
    <Tabs defaultValue="entries"><div className="flex flex-wrap items-center justify-between gap-3"><TabsList className="h-auto flex-wrap"><TabsTrigger value="entries">Expenses Overview & Entries</TabsTrigger><TabsTrigger value="reports">Expense Reports & Export</TabsTrigger></TabsList><Button onClick={() => setEditor({ expense: null })}><Plus className="size-4" />Add Expense</Button></div>
      <TabsContent value="entries" className="mt-4 space-y-4"><div className="flex flex-wrap gap-2">{summary.categories.slice(0, 5).map((g) => <span key={g.label} className="text-xs text-muted-foreground">{g.label}: <span className="font-medium text-foreground">{inr(g.amount)}</span></span>)}</div>
        <div className="overflow-x-auto rounded-lg border bg-card"><table className="w-full min-w-[1100px] text-xs"><thead className="border-b bg-muted/50 text-left text-muted-foreground"><tr><th className="p-3"><Button size="sm" variant="ghost" onClick={() => setAscending(!ascending)}>Date<ArrowUpDown className="size-3" /></Button></th>{["Paid By (Firm)", "Category", "Description", "Paid To", "Payment Mode", "Amount (₹)", "Actions"].map((h) => <th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>{rows.slice(currentPage * 25, currentPage * 25 + 25).map((r) => <tr key={r.id} className="border-b align-top last:border-0"><td className="whitespace-nowrap p-3 font-mono">{r.expense_date}</td><td className="p-3"><span className="inline-block rounded bg-accent px-2 py-1 text-accent-foreground">{r.firm}</span></td><td className="p-3">{r.category}</td><td className="max-w-64 break-words p-3">{r.remark || "—"}</td><td className="max-w-40 break-words p-3">{r.paid_to || "—"}</td><td className="p-3">{r.payment_mode}</td><td className="whitespace-nowrap p-3 font-mono font-semibold">{inr(Number(r.amount))}</td><td className="p-3"><div className="flex gap-1"><Button size="icon" variant="ghost" aria-label={`Edit expense ${r.paid_to || r.category}`} title="Edit Expense" onClick={() => setEditor({ expense: r })}><Pencil className="size-4" /></Button><Button size="icon" variant="ghost" aria-label={`Delete expense ${r.paid_to || r.category}`} title="Delete Expense" className="text-destructive" onClick={() => setDeleting(r)}><Trash2 className="size-4" /></Button></div></td></tr>)}{!rows.length && <tr><td colSpan={8} className="py-16 text-center text-muted-foreground">No expenses for the selected filters.</td></tr>}</tbody></table></div>
        <div className="flex items-center justify-between text-sm text-muted-foreground"><span>{rows.length} entries · Page {currentPage + 1} of {maxPage + 1}</span><div className="flex gap-2"><Button variant="outline" size="sm" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</Button><Button variant="outline" size="sm" disabled={currentPage === maxPage} onClick={() => setPage(currentPage + 1)}>Next</Button></div></div>
      </TabsContent>
      <TabsContent value="reports" className="mt-5 space-y-6"><div className="flex flex-wrap gap-2"><Button variant="outline" disabled={!rows.length || exporting} onClick={() => download("xlsx")}><FileSpreadsheet className="size-4" />Excel</Button><Button variant="outline" disabled={!rows.length || exporting} onClick={() => download("csv")}><FileDown className="size-4" />CSV</Button><Button variant="outline" disabled={!rows.length || exporting} onClick={() => download("pdf")}><FileText className="size-4" />PDF Report</Button></div>{reportTable("By Category", summary.categories)}{reportTable("By Date", summary.dates)}<div className="flex flex-wrap justify-between gap-3 border-t pt-4 font-semibold"><span>Net Expenditure</span><span className="font-mono">{inr(summary.total)}</span></div></TabsContent>
    </Tabs>
    {editor && <ExpenseDialog expense={editor.expense} onClose={() => setEditor(null)} onSaved={refresh} />}
    <AlertDialog open={!!deleting} onOpenChange={(v) => !v && !busy && setDeleting(null)}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Delete expense?</AlertDialogTitle><AlertDialogDescription>{deleting ? `${inr(Number(deleting.amount))} · ${deleting.firm} · ${deleting.paid_to || deleting.category}. This cannot be undone.` : ""}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel><AlertDialogAction disabled={busy} onClick={async (e) => { e.preventDefault(); if (!deleting) return; setBusy(true); try { await remove({ data: { id: deleting.id } }); await refresh(); toast.success("Expense deleted"); setDeleting(null); } catch (e) { toast.error(e instanceof Error ? e.message : "Delete failed"); } finally { setBusy(false); } }}>{busy ? "Deleting…" : "Delete Expense"}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </div>;
}