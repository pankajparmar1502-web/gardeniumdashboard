import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Pencil, Trash2, FileSpreadsheet, FileText } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { istDate } from "@/lib/dashboard-stats";
import { exportSummaryTable } from "@/lib/order-export";

export const PORTER = { code: "PORTER", category: "Porter" };
const CATS = ["Seeds", "Plants", "Chemicals", "Tools", "Media", "Irrigation", "Porter"];
const sel = "h-8 rounded-md border bg-background px-2 text-xs";
const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

type Sale = { id: string; sale_date: string; sku: string; category: string; qty: number; amount: number; note: string | null; customer_name: string | null };

export function ShopSales() {
  const qc = useQueryClient();
  const today = istDate(new Date().toISOString())!;
  const masters = useQuery({ queryKey: ["master_skus"], staleTime: 10 * 60_000, queryFn: async () => { const { data, error } = await supabase.from("master_skus").select("code, category").order("code"); if (error) throw error; return data; } });
  const skus = useMemo(() => [...(masters.data ?? []).filter((m) => m.code !== PORTER.code), PORTER], [masters.data]);
  const [from, setFrom] = useState(today.slice(0, 8) + "01"); const [to, setTo] = useState(today);
  const sales = useQuery({ queryKey: ["shop-sales", from, to], queryFn: async () => { const { data, error } = await supabase.from("shop_sales").select("id, sale_date, sku, category, qty, amount, note, customer_name").gte("sale_date", from).lte("sale_date", to).order("sale_date", { ascending: false }).order("created_at", { ascending: false }).limit(5000); if (error) throw error; return (data ?? []).map((r) => ({ ...r, amount: Number(r.amount) })) as Sale[]; } });
  const blank = { sale_date: today, customer: "", category: "", sku: "", qty: "1", amount: "", note: "" };
  const [f, setF] = useState(blank); const [busy, setBusy] = useState(false); const [editId, setEditId] = useState<string | null>(null); const [cat, setCat] = useState(""); const [cust, setCust] = useState("");
  const set = (k: keyof typeof blank, v: string) => setF((p) => ({ ...p, [k]: v }));
  const isPorter = f.category === PORTER.category || f.sku === PORTER.code;
  const porterRows = (sales.data ?? []).filter((s) => s.category === PORTER.category);
  const porterTrips = porterRows.reduce((n, s) => n + s.qty, 0), porterAmount = porterRows.reduce((n, s) => n + s.amount, 0);
  const catSkus = skus.filter((s) => !f.category || s.category === f.category);
  const add = async () => {
    const m = skus.find((s) => s.code === f.sku);
    const qty = parseInt(f.qty, 10), amount = Number(f.amount);
    if (!f.sale_date || !m) { toast.error("Date aur SKU select karo"); return; }
    if (!(qty > 0) || !(amount >= 0) || f.amount === "") { toast.error(m.code === PORTER.code ? "Trips aur amount sahi daalo" : "Qty aur amount sahi daalo"); return; }
    setBusy(true);
    const { data: u } = await supabase.auth.getUser();
    const row = { sale_date: f.sale_date, sku: m.code, category: m.category, qty, amount, note: f.note.trim() || null, customer_name: f.customer.trim() || null };
    const { error } = editId ? await supabase.from("shop_sales").update(row).eq("id", editId) : await supabase.from("shop_sales").insert({ ...row, created_by_email: u.user?.email ?? null });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success(editId ? "Sale updated" : "Sale saved"); setEditId(null);
    setF({ ...blank, sale_date: f.sale_date, category: f.category, customer: f.customer });
    qc.invalidateQueries({ queryKey: ["shop-sales"] });
  };
  const remove = async (s: Sale) => {
    if (!confirm(`Delete sale ${s.sku}?`)) return;
    const { error } = await supabase.from("shop_sales").delete().eq("id", s.id);
    if (error) { toast.error(error.message); return; }
    qc.invalidateQueries({ queryKey: ["shop-sales"] });
  };
  const rows = (sales.data ?? []).filter((s) => (!cat || s.category === cat) && (!cust || (s.customer_name || "Walk-in") === cust));
  const byCust = [...(sales.data ?? []).reduce((m, s) => { const k = s.customer_name || "Walk-in"; const v = m.get(k) ?? { qty: 0, amount: 0 }; v.qty += s.qty; v.amount += s.amount; return m.set(k, v); }, new Map<string, { qty: number; amount: number }>())].sort((a, b) => b[1].amount - a[1].amount);
  const total = rows.reduce((n, s) => n + s.amount, 0);
  const byCat = CATS.map((c) => { const r = (sales.data ?? []).filter((s) => s.category === c); return { c, qty: r.reduce((n, s) => n + s.qty, 0), amount: r.reduce((n, s) => n + s.amount, 0), n: r.length }; }).filter((x) => x.n);
  const exp = async (format: "xlsx" | "pdf") => {
    if (!rows.length) { toast.error("No sales to export"); return; }
    try { await exportSummaryTable(format, ["Date", "Customer", "Category", "SKU", "Qty", "Amount", "Note"], rows.map((s) => [s.sale_date, s.customer_name || "Walk-in", s.category, s.sku, s.qty, s.amount, s.note ?? ""]), [["Dates", `${from} to ${to}`], ["Category", cat || "All"], ["Total", total]], "Shop Sales", "shop_sales"); } catch { toast.error("Export failed"); }
  };
  return (
    <div className="space-y-4">
      <div className="rounded-md border bg-muted/40 p-3">
        <div className="mb-2 text-xs font-semibold uppercase text-muted-foreground">{editId ? "Edit shop sale" : "Add shop sale"}</div>
        <div className="flex flex-wrap items-center gap-2">
          <Input type="date" value={f.sale_date} onChange={(e) => set("sale_date", e.target.value)} className="h-8 w-36 text-xs" aria-label="Sale date" />
          <Input value={f.customer} onChange={(e) => set("customer", e.target.value)} placeholder="Customer name" maxLength={120} className="h-8 w-40 text-xs" aria-label="Customer name" />
          <select value={f.category} onChange={(e) => setF((p) => ({ ...p, category: e.target.value, sku: e.target.value === "Porter" ? PORTER.code : "" }))} className={sel} aria-label="Category"><option value="">All categories</option>{CATS.map((c) => <option key={c}>{c}</option>)}</select>
          <Input list="shop-sku-list" value={f.sku} onChange={(e) => set("sku", e.target.value)} placeholder="SKU" className="h-8 w-52 text-xs" aria-label="SKU" />
          <datalist id="shop-sku-list">{catSkus.map((s) => <option key={s.code} value={s.code}>{s.category}</option>)}</datalist>
          <Input type="number" min={1} value={f.qty} onChange={(e) => set("qty", e.target.value)} placeholder={isPorter ? "Trips" : "Qty"} className="h-8 w-20 text-xs" aria-label={isPorter ? "Trips" : "Qty"} />
          <Input type="number" min={0} step="0.01" value={f.amount} onChange={(e) => set("amount", e.target.value)} placeholder="Amount ₹" className="h-8 w-28 text-xs" aria-label="Amount" />
          <Input value={f.note} onChange={(e) => set("note", e.target.value)} placeholder={isPorter ? "Trip details (kahan se → kahan)" : "Note (optional)"} maxLength={300} className={`h-8 text-xs ${isPorter ? "w-60" : "w-44"}`} aria-label={isPorter ? "Trip details" : "Note"} />
          <Button size="sm" className="h-8 text-xs" disabled={busy} onClick={add}>{editId ? "Update sale" : "Add sale"}</Button>
          {editId && <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => { setEditId(null); setF(blank); }}>Cancel</Button>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-xs text-muted-foreground">From <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="inline-block h-8 w-36 text-xs" /></label>
        <label className="text-xs text-muted-foreground">To <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="inline-block h-8 w-36 text-xs" /></label>
        <Button size="sm" variant="outline" onClick={() => exp("xlsx")}><FileSpreadsheet className="h-4 w-4" />Excel</Button>
        <Button size="sm" variant="outline" onClick={() => exp("pdf")}><FileText className="h-4 w-4" />PDF</Button>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <button onClick={() => setCat("")} className={`rounded-lg border p-3 text-left ${!cat ? "bg-secondary" : "bg-card"}`}><div className="text-xs text-muted-foreground">All sales</div><div className="mt-1 text-lg font-semibold">{inr((sales.data ?? []).reduce((n, s) => n + s.amount, 0))}</div></button>
        {byCat.map((x) => <button key={x.c} onClick={() => setCat(x.c)} className={`rounded-lg border p-3 text-left ${cat === x.c ? "bg-secondary" : "bg-card"}`}><div className="text-xs text-muted-foreground">{x.c} · {x.qty} {x.c === PORTER.category ? "trips" : "qty"}</div><div className="mt-1 text-lg font-semibold">{inr(x.amount)}</div></button>)}
      </div>
      {porterRows.length > 0 && <div className="rounded-md border bg-card p-3"><div className="mb-2 flex flex-wrap items-center justify-between gap-2"><div className="text-xs font-semibold uppercase text-muted-foreground">Porter trips</div><Button size="sm" variant={cat === PORTER.category ? "secondary" : "outline"} className="h-7 text-xs" onClick={() => setCat(cat === PORTER.category ? "" : PORTER.category)}>{cat === PORTER.category ? "Sab sales dikhao" : "Sirf Porter dikhao"}</Button></div>
        <div className="grid grid-cols-3 gap-3"><div><div className="text-xs text-muted-foreground">Total trips</div><div className="text-lg font-semibold">{porterTrips}</div></div><div><div className="text-xs text-muted-foreground">Porter amount</div><div className="text-lg font-semibold">{inr(porterAmount)}</div></div><div><div className="text-xs text-muted-foreground">Avg per trip</div><div className="text-lg font-semibold">{inr(porterTrips ? porterAmount / porterTrips : 0)}</div></div></div>
        <div className="mt-1 text-[11px] text-muted-foreground">Porter amount shop sales total me shamil hai.</div></div>}
      {byCust.length > 0 && <div><div className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Customer-wise</div><div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {byCust.map(([k, v]) => <button key={k} onClick={() => setCust(cust === k ? "" : k)} className={`rounded-lg border p-3 text-left ${cust === k ? "bg-secondary" : "bg-card"}`}><div className="truncate text-xs text-muted-foreground">{k} · {v.qty} qty</div><div className="mt-1 text-lg font-semibold">{inr(v.amount)}</div></button>)}
      </div></div>}
      <div className="max-h-[560px] overflow-auto rounded-md border bg-card">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-muted text-[11px] uppercase text-muted-foreground"><tr>{["Date", "Customer", "Category", "SKU", "Qty", "Amount", "Note", ""].map((h) => <th key={h} className="px-2 py-2">{h}</th>)}</tr></thead>
          <tbody>{rows.map((s) => <tr key={s.id} className="border-t"><td className="px-2 py-2 font-mono">{s.sale_date}</td><td className="px-2 py-2">{s.customer_name || "Walk-in"}</td><td className="px-2 py-2">{s.category}</td><td className="px-2 py-2 font-mono">{s.sku}</td><td className="px-2 py-2 font-mono">{s.qty}{s.category === PORTER.category ? " trip" + (s.qty > 1 ? "s" : "") : ""}</td><td className="px-2 py-2 font-mono">{inr(s.amount)}</td><td className="px-2 py-2">{s.note ?? ""}</td><td className="px-2 py-2 whitespace-nowrap"><Button size="sm" variant="ghost" className="h-8 px-2" aria-label="Edit sale" onClick={() => { setEditId(s.id); setF({ sale_date: s.sale_date, customer: s.customer_name ?? "", category: s.category, sku: s.sku, qty: String(s.qty), amount: String(s.amount), note: s.note ?? "" }); window.scrollTo({ top: 0, behavior: "smooth" }); }}><Pencil className="h-3.5 w-3.5" /></Button><Button size="sm" variant="ghost" className="h-8 px-2" aria-label="Delete sale" onClick={() => remove(s)}><Trash2 className="h-3.5 w-3.5" /></Button></td></tr>)}</tbody>
        </table>
        {!rows.length && <div className="px-5 py-10 text-center text-sm text-muted-foreground">{sales.isLoading ? "Loading…" : "No shop sales in these dates."}</div>}
      </div>
    </div>
  );
}
