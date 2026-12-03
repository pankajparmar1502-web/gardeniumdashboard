import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Plus, Link2, Unlink, Pencil, FileDown, ClipboardList, Upload } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { expandParcels, parcelAwbMap } from "@/lib/parcels";
import { parcelLabelsQuery } from "@/lib/parcel-labels-query";
import { receiptSkuStats, returnPercent, formatReturnPercent } from "@/lib/return-receipts";
import { dispatchDate } from "@/lib/dispatch-report";
import { createSkuResolver, skuIdentity } from "@/lib/sku-resolution";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { matchesSkuAccount, SKU_CATEGORIES, validateMasterEdit } from "@/lib/master-sku-edit";
import { exportSummaryTable } from "@/lib/order-export";
import { ListingKitDialog, ListingImportDialog } from "@/components/listing-kit";
import { listingSkusQuery } from "@/lib/listing-kit-query";

export const Route = createFileRoute("/_authenticated/sku-mapping")({
  component: SkuMappingPage,
  head: () => ({ meta: [{ title: "SKU's — Gardenium" }, { name: "description", content: "Master SKU list and manual merging of unmatched order SKUs." }, { property: "og:title", content: "SKU's — Gardenium" }, { property: "og:description", content: "Merge unmatched SKUs into master SKUs." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
});

const CATS = SKU_CATEGORIES;
type Master = { code: string; category: string };
type Mapping = { raw_sku: string; master_code: string };

function SkuMappingPage() {
  const qc = useQueryClient();
  const masters = useQuery({ queryKey: ["master_skus"], staleTime: 10 * 60_000, queryFn: async () => { const { data, error } = await supabase.from("master_skus").select("code, category").order("code"); if (error) throw error; return data as Master[]; } });
  const maps = useQuery({ queryKey: ["sku_mappings"], staleTime: 10 * 60_000, queryFn: async () => { const { data, error } = await supabase.from("sku_mappings").select("raw_sku, master_code").order("raw_sku"); if (error) throw error; return data as Mapping[]; } });
  const orderSkus = useQuery({ queryKey: ["order_sku_counts"], queryFn: async () => {
    const counts = new Map<string, number>();
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from("orders").select("sku").not("sku", "is", null).range(from, from + 999);
      if (error) throw error;
      for (const r of data ?? []) { const s = (r.sku ?? "").trim(); if (s) counts.set(s, (counts.get(s) ?? 0) + 1); }
      if (!data || data.length < 1000) break;
    }
    return [...counts.entries()].map(([sku, n]) => ({ sku, n })).sort((a, b) => b.n - a.n);
  }, staleTime: 10 * 60_000 });
  const retStats = useQuery({ queryKey: ["sku_customer_return_pct"], staleTime: 5 * 60_000, queryFn: async () => {
    const awbMap = parcelAwbMap(await qc.fetchQuery(parcelLabelsQuery));
    const orders: { id: string; sku: string | null; marketplace: string; firm: string | null; day: string | null; parcels: number }[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from("orders").select("id, order_number, awb, sku, marketplace, firm, drive_path, drive_year, drive_month").not("sku", "is", null).range(from, from + 999);
      if (error) throw error; for (const o of data ?? []) orders.push({ id: o.id, sku: o.sku, marketplace: o.marketplace, firm: o.firm, day: dispatchDate(o as any), parcels: expandParcels([o], awbMap).length }); if (!data || data.length < 1000) break;
    }
    const ret: { order_id: string; returned_at: string }[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from("order_returns").select("order_id, returned_at").eq("return_type", "CUSTOMER_RETURN").is("restored_at", null).range(from, from + 999);
      if (error) throw error; for (const r of data ?? []) ret.push(r); if (!data || data.length < 1000) break;
    }
    return { orders, ret };
  } });
  const [tab, setTab] = useState<"unmatched" | "merged" | "master" | "returns" | "settle">("master");
  const settleData = useQuery({ queryKey: ["sku_settlement_lines"], enabled: tab === "settle", staleTime: 5 * 60_000, queryFn: async () => {
    const out: { platform: string; firm: string; sku: string | null; payment_date: string | null; settlement: number }[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from("settlement_lines").select("platform, firm, sku, payment_date, settlement").eq("kind", "order").gt("settlement", 0).order("id").range(from, from + 999);
      if (error) throw error; for (const r of data ?? []) out.push({ ...r, settlement: Number(r.settlement) }); if (!data || data.length < 1000) break;
    }
    return out;
  } });
  const [sFirm, setSFirm] = useState("All"); const [sPlat, setSPlat] = useState("All");
  const [q, setQ] = useState(""); const [cat, setCat] = useState("All");
  const [page, setPage] = useState(0);
  const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const [dFrom, setDFrom] = useState(today); const [dTo, setDTo] = useState(today);
  const [sort, setSort] = useState<"high" | "low">("high"); const [rCat, setRCat] = useState("All");
  const shift = (n: number) => new Date(Date.parse(today) + n * 864e5).toISOString().slice(0, 10);
  const presets: [string, string, string][] = [["Today", today, today], ["Yesterday", shift(-1), shift(-1)], ["Last 7 days", shift(-6), today], ["This month", today.slice(0, 8) + "01", today], ["Till date", "2020-01-01", today]];
  const inRange = (d: string | null) => !!d && d >= dFrom && d <= dTo;
  const DateBar = () => (
    <div className="flex flex-wrap items-center gap-2 rounded-md border bg-card p-3 text-sm">
      {presets.map(([l, a, b]) => <Button key={l} size="sm" variant={dFrom === a && dTo === b ? "default" : "outline"} onClick={() => { setDFrom(a); setDTo(b); setPage(0); }}>{l}</Button>)}
      <Input type="date" className="h-8 w-40" value={dFrom} onChange={(e) => { setDFrom(e.target.value); setPage(0); }} />
      <span>to</span>
      <Input type="date" className="h-8 w-40" value={dTo} onChange={(e) => { setDTo(e.target.value); setPage(0); }} />
    </div>
  );
  const [pick, setPick] = useState<Record<string, string>>({});
  const [newCode, setNewCode] = useState(""); const [newCat, setNewCat] = useState("Seeds");
  const [masterFirm, setMasterFirm] = useState("All"); const [masterPlatform, setMasterPlatform] = useState("All");
  const [editing, setEditing] = useState<Master | null>(null);
  const [listing, setListing] = useState<Master | null>(null); const [importing, setImporting] = useState(false);
  const listed = useQuery({ ...listingSkusQuery, enabled: tab === "master" });
  const [editCode, setEditCode] = useState(""); const [editCat, setEditCat] = useState("Seeds"); const [saving, setSaving] = useState(false);

  const masterSet = useMemo(() => new Set((masters.data ?? []).map((m) => skuIdentity(m.code))), [masters.data]);
  const mapSet = useMemo(() => new Set((maps.data ?? []).map((m) => skuIdentity(m.raw_sku))), [maps.data]);
  const ql = q.trim().toLowerCase();
  const unmatched = (orderSkus.data ?? []).filter((r) => !masterSet.has(skuIdentity(r.sku)) && !mapSet.has(skuIdentity(r.sku)) && r.sku.toLowerCase().includes(ql));
  const countOf = (s: string) => orderSkus.data?.find((r) => r.sku === s)?.n ?? 0;
  const refresh = () => { qc.invalidateQueries({ queryKey: ["sku_mappings"] }); qc.invalidateQueries({ queryKey: ["master_skus"] }); };

  async function merge(raw: string) {
    const typed = (pick[raw] ?? suggestions.get(raw) ?? "").trim(); const code = (masters.data ?? []).find((m) => m.code.toUpperCase() === typed.toUpperCase())?.code; if (!code) { toast.error("List me se sahi Master SKU chunein"); return; }
    const { error } = await supabase.from("sku_mappings").insert({ raw_sku: raw, master_code: code });
    if (error) { toast.error(error.message); return; }
    toast.success(`${raw} → ${code}`); refresh();
  }
  async function unmerge(raw: string) {
    const { error } = await supabase.from("sku_mappings").delete().eq("raw_sku", raw);
    if (error) { toast.error(error.message); return; }
    toast.success("Unmerged"); refresh();
  }
  async function addMaster() {
    const code = newCode.trim().replace(/\s+/g, " "); if (!code) return;
    const { error } = await supabase.from("master_skus").insert({ code, category: newCat });
    if (error) { toast.error(error.message); return; }
    setNewCode(""); toast.success("Master SKU added"); refresh();
  }
  async function delMaster(code: string) {
    const { error } = await supabase.from("master_skus").delete().eq("code", code);
    if (error) { toast.error(error.message.includes("foreign") ? "Is SKU se merged SKUs hain, pehle unmerge karein" : error.message); return; }
    refresh();
  }

  async function saveMaster() {
    if (!editing || saving) return;
    try {
      const values = validateMasterEdit(editCode, editCat, editing.code, masters.data ?? []);
      setSaving(true);
      const { error } = await supabase.rpc("edit_master_sku", { original_code: editing.code, new_code: values.code, new_category: values.category });
      if (error) throw error;
      setEditing(null);
      await qc.invalidateQueries();
      toast.success("Master SKU updated");
    } catch (error) { toast.error(error instanceof Error ? error.message : "SKU save nahi hua"); }
    finally { setSaving(false); }
  }

  const suggestions = useMemo(() => {
    const toks = (s: string) => s.toUpperCase().replace(/^\s*\([A-Z]+\)\s*/, "").split(/[^A-Z0-9.]+/).filter(Boolean);
    const ms = (masters.data ?? []).map((m) => ({ code: m.code, t: toks(m.code) })).filter((m) => m.t.length);
    const out = new Map<string, string>();
    for (const r of orderSkus.data ?? []) {
      const rt = new Set(toks(r.sku)); const flat = r.sku.toUpperCase().replace(/[^A-Z0-9]/g, "");
      let best = ""; let score = 0;
      for (const m of ms) {
        const all = m.t.every((t) => rt.has(t)) || flat === m.t.join("");
        if (!all) continue;
        const extraNums = [...rt].filter((t) => /\d/.test(t) && !m.t.includes(t)).length;
        const s = m.t.length * 10 - extraNums * 5;
        if (s > score) { score = s; best = m.code; }
      }
      if (best) out.set(r.sku, best);
    }
    return out;
  }, [masters.data, orderSkus.data]);

  const MasterSelect = ({ raw }: { raw: string }) => (
    <Input list="master-sku-list" className="h-8 w-64" placeholder="Master SKU type karein" value={pick[raw] ?? suggestions.get(raw) ?? ""} onChange={(e) => { const v = e.target.value; setPick((p) => ({ ...p, [raw]: v })); }} />
  );

  const PLATS = ["Meesho", "Flipkart", "Amazon"] as const;
  const catOf = useMemo(() => new Map((masters.data ?? []).map((m) => [m.code, m.category])), [masters.data]);
  const resolveCaseSku = useMemo(() => createSkuResolver(masters.data ?? [], maps.data ?? []), [masters.data, maps.data]);
  const returnRowsAll = useMemo(() => {
    return receiptSkuStats(retStats.data?.orders ?? [], retStats.data?.ret ?? [], raw => resolveCaseSku(raw).code, dFrom, dTo);
  }, [retStats.data, resolveCaseSku, dFrom, dTo]);
  const returnRows = useMemo(() => returnRowsAll.filter(x => x.sku.toLowerCase().includes(ql) && (rCat === "All" || catOf.get(x.sku) === rCat)).sort((a,b) => { const av = (x: typeof a) => returnPercent(x.r["All"]) ?? -1; return sort === "high" ? av(b) - av(a) : av(a) - av(b); }), [returnRowsAll, ql, rCat, catOf, sort]);
  const catSummary = useMemo(() => {
    const out: Record<string, [number, number]> = {};
    for (const x of returnRowsAll) { const c = catOf.get(x.sku) ?? "Other"; const v = x.r["All"]; if (!v) continue; const o = out[c] ?? [0, 0]; o[0] += v[0]; o[1] += v[1]; out[c] = o; }
    return out;
  }, [returnRowsAll, catOf]);
  const masterOrders = useMemo(() => {
    const n = new Map<string, number>();
    for (const o of retStats.data?.orders ?? []) { if (!inRange(o.day) || !matchesSkuAccount(o, masterFirm, masterPlatform)) continue; const raw = (o.sku ?? "").trim(); const k = resolveCaseSku(raw).code; n.set(k, (n.get(k) ?? 0) + 1); }
    return n;
  }, [retStats.data, resolveCaseSku, dFrom, dTo, masterFirm, masterPlatform]);
  const FIRMS = ["Evergreen Agro And Gardening Mall", "Vrikshaaa", "Krishivanta", "Vanyora", "Baghban Mart"];
  const resolveSku = useMemo(() => createSkuResolver(masters.data ?? [], maps.data ?? []), [masters.data, maps.data]);
  const settleBase = useMemo(() => {
    return (settleData.data ?? []).filter((l) => inRange(l.payment_date) && (l.sku ?? "").trim()).map((l) => ({ ...l, key: resolveSku(l.sku ?? "").code }));
  }, [settleData.data, resolveSku, dFrom, dTo]);
  const sumOf = (rows: typeof settleBase) => { const n = rows.length; const t = rows.reduce((a, r) => a + r.settlement, 0); return { n, t }; };
  const settleRows = useMemo(() => {
    const rows = settleBase.filter((l) => (sFirm === "All" || l.firm === sFirm) && (sPlat === "All" || l.platform === sPlat));
    const agg = new Map<string, Record<string, [number, number]>>();
    for (const l of rows) { const r = agg.get(l.key) ?? {}; for (const k of ["All", l.platform]) { const c = r[k] ?? [0, 0]; c[0]++; c[1] += l.settlement; r[k] = c; } agg.set(l.key, r); }
    return [...agg.entries()].map(([sku, r]) => ({ sku, r, all: r["All"] ?? [0, 0] as [number, number] })).filter((x) => x.sku.toLowerCase().includes(ql) && (rCat === "All" || catOf.get(x.sku) === rCat)).sort((a, b) => { const av = (x: typeof a) => x.all[1] / x.all[0]; return sort === "high" ? av(b) - av(a) : av(a) - av(b); });
  }, [settleBase, sFirm, sPlat, ql, rCat, sort, catOf]);
  const inr = (v: number) => `₹${v.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
  const avg = (c?: [number, number]) => c && c[0] ? `${inr(c[1] / c[0])} (${c[0]})` : "—";
  const pct = formatReturnPercent;
  const masterRows = (masters.data ?? []).filter((m) => (cat === "All" || m.category === cat) && m.code.toLowerCase().includes(ql)).sort((a, b) => (masterOrders.get(b.code) ?? 0) - (masterOrders.get(a.code) ?? 0));
  const mergedRows = (maps.data ?? []).filter((m) => (m.raw_sku + m.master_code).toLowerCase().includes(ql));

  return (
    <div className="space-y-4">
      <datalist id="master-sku-list">{(masters.data ?? []).map((m) => <option key={m.code} value={m.code}>{m.category}</option>)}</datalist>
      <PageHeader title="SKU's" subtitle="Unmatched SKUs ko khud Master SKU me merge karein" />
      <div className="flex flex-wrap items-center gap-2">
        {([["master", `Master SKUs (${masters.data?.length ?? 0})`], ["unmatched", `Unmatched (${unmatched.length})`], ["merged", `Merged (${maps.data?.length ?? 0})`], ["returns", "Customer Returns"], ["settle", "Marketplace Settlement"]] as const).map(([k, l]) => (
          <Button key={k} size="sm" variant={tab === k ? "default" : "outline"} onClick={() => { setTab(k); setPage(0); }}>{l}</Button>
        ))}
        <Input className="ml-auto h-8 w-60" placeholder="Search SKU" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
      </div>

      {tab === "unmatched" && (
        <Table head={["Order SKU", "Orders", "Merge into", ""]}>
          {orderSkus.isLoading && <tr><td className="p-3 text-muted-foreground" colSpan={4}>Loading…</td></tr>}
          {unmatched.slice(page * 25, page * 25 + 25).map((r) => (
            <tr key={r.sku} className="border-t">
              <td className="p-2 font-mono">{r.sku}</td><td className="p-2">{r.n}</td>
              <td className="p-2"><MasterSelect raw={r.sku} /></td>
              <td className="p-2"><Button size="sm" onClick={() => merge(r.sku)}><Link2 className="mr-1 h-4 w-4" />Merge</Button></td>
            </tr>
          ))}
          {!orderSkus.isLoading && !unmatched.length && <tr><td className="p-3 text-muted-foreground" colSpan={4}>Koi unmatched SKU nahi</td></tr>}
        </Table>
      )}
      {tab === "unmatched" && unmatched.length > 25 && (
        <div className="flex items-center justify-end gap-2 text-sm">
          <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
          <span>Page {page + 1} / {Math.ceil(unmatched.length / 25)}</span>
          <Button size="sm" variant="outline" disabled={(page + 1) * 25 >= unmatched.length} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}

      {tab === "returns" && (
        <div className="space-y-3">
          <DateBar />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {["All", ...CATS].map((c) => { const v = c === "All" ? Object.values(catSummary).reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0]) : catSummary[c]; return (
              <Button variant="outline" key={c} onClick={() => { setRCat(c); setPage(0); }} className={`h-auto flex-col items-start whitespace-normal rounded-md border p-3 text-left ${rCat === c ? "border-primary bg-primary/10" : "bg-card"}`}>
                <div className="text-xs text-muted-foreground">{c}</div>
                <div className="text-lg font-semibold">{v && v[0] ? `${returnPercent(v)}%` : "—"}</div>
                <div className="text-xs text-muted-foreground">{v ? `${v[1]} received · ${v[0]} dispatched` : "0 orders"}</div>
              </Button>); })}
          </div>
          <div className="flex gap-2"><Button size="sm" variant={sort === "high" ? "default" : "outline"} onClick={() => setSort("high")}>High → Low</Button><Button size="sm" variant={sort === "low" ? "default" : "outline"} onClick={() => setSort("low")}>Low → High</Button></div>
        </div>
      )}
      {tab === "returns" && (
        <Table head={["SKU (Master)", "Return % (received/dispatched)", "Meesho", "Flipkart", "Amazon"]}>
          {retStats.isLoading && <tr><td className="p-3 text-muted-foreground" colSpan={5}>Loading…</td></tr>}
          {retStats.isError && <tr><td className="p-3 text-destructive" colSpan={5}>Returns could not be loaded. <Button variant="outline" size="sm" onClick={() => retStats.refetch()}>Retry</Button></td></tr>}
          {!retStats.isLoading && !retStats.isError && !returnRows.length && <tr><td className="p-3 text-muted-foreground" colSpan={5}>No customer returns or dispatches in this period.</td></tr>}
          {returnRows.slice(page * 50, page * 50 + 50).map((x) => (
            <tr key={x.sku} className="border-t">
              <td className="p-2 font-mono">{x.sku}</td>
              <td className="p-2 font-medium">{pct(x.r["All"])}</td>
              {PLATS.map((p) => <td key={p} className="p-2">{pct(x.r[p])}</td>)}
            </tr>
          ))}
        </Table>
      )}
      {tab === "returns" && returnRows.length > 50 && (
        <div className="flex items-center justify-end gap-2 text-sm">
          <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
          <span>Page {page + 1} / {Math.ceil(returnRows.length / 50)}</span>
          <Button size="sm" variant="outline" disabled={(page + 1) * 50 >= returnRows.length} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}

      {tab === "settle" && (
        <div className="space-y-3">
          <DateBar />
          <p className="text-xs text-muted-foreground">Sirf delivered units (positive bank settlement) ka average. Return/RTO ke negative amounts minus nahi kiye gaye. Payment date ke hisaab se filter.</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {["All", ...FIRMS].map((f) => { const v = sumOf(settleBase.filter((l) => (f === "All" || l.firm === f) && (sPlat === "All" || l.platform === sPlat))); return (
              <button key={f} onClick={() => { setSFirm(f); setPage(0); }} className={`rounded-md border p-3 text-left ${sFirm === f ? "border-primary bg-primary/10" : "bg-card"}`}>
                <div className="truncate text-xs text-muted-foreground">{f === "Vanyora" ? "VANYORA HUB" : f}</div>
                <div className="text-lg font-semibold">{v.n ? inr(v.t / v.n) : "—"}</div>
                <div className="text-xs text-muted-foreground">{v.n} units · {inr(v.t)}</div>
              </button>); })}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {["All", ...PLATS].map((pl) => { const v = sumOf(settleBase.filter((l) => (sFirm === "All" || l.firm === sFirm) && (pl === "All" || l.platform === pl))); return (
              <button key={pl} onClick={() => { setSPlat(pl); setPage(0); }} className={`rounded-md border p-3 text-left ${sPlat === pl ? "border-primary bg-primary/10" : "bg-card"}`}>
                <div className="text-xs text-muted-foreground">{pl}</div>
                <div className="text-lg font-semibold">{v.n ? inr(v.t / v.n) : "—"}</div>
                <div className="text-xs text-muted-foreground">{v.n} units · {inr(v.t)}</div>
              </button>); })}
          </div>
          <div className="flex flex-wrap gap-2">{["All", ...CATS].map((c) => <Button key={c} size="sm" variant={rCat === c ? "secondary" : "ghost"} onClick={() => { setRCat(c); setPage(0); }}>{c}</Button>)}</div>
          <div className="flex gap-2"><Button size="sm" variant={sort === "high" ? "default" : "outline"} onClick={() => setSort("high")}>High → Low</Button><Button size="sm" variant={sort === "low" ? "default" : "outline"} onClick={() => setSort("low")}>Low → High</Button></div>
          <Table head={["Master SKU", "Category", "Delivered Units", "Total Settlement", "Avg / Unit", "Meesho Avg", "Flipkart Avg", "Amazon Avg"]}>
            {settleData.isLoading && <tr><td className="p-3 text-muted-foreground" colSpan={8}>Loading…</td></tr>}
            {settleRows.slice(page * 50, page * 50 + 50).map((x) => (
              <tr key={x.sku} className="border-t">
                <td className="p-2 font-mono">{x.sku}</td><td className="p-2">{catOf.get(x.sku) ?? "—"}</td>
                <td className="p-2">{x.all[0]}</td><td className="p-2">{inr(x.all[1])}</td>
                <td className="p-2 font-semibold">{inr(x.all[1] / x.all[0])}</td>
                {PLATS.map((p) => <td key={p} className="p-2">{avg(x.r[p])}</td>)}
              </tr>
            ))}
            {!settleData.isLoading && !settleRows.length && <tr><td className="p-3 text-muted-foreground" colSpan={8}>Is filter me koi settlement nahi</td></tr>}
          </Table>
          {settleRows.length > 50 && (
            <div className="flex items-center justify-end gap-2 text-sm">
              <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
              <span>Page {page + 1} / {Math.ceil(settleRows.length / 50)}</span>
              <Button size="sm" variant="outline" disabled={(page + 1) * 50 >= settleRows.length} onClick={() => setPage(page + 1)}>Next</Button>
            </div>
          )}
        </div>
      )}

      {tab === "merged" && (
        <Table head={["Order SKU", "Orders", "Master SKU", ""]}>
          {mergedRows.map((m) => (
            <tr key={m.raw_sku} className="border-t">
              <td className="p-2 font-mono">{m.raw_sku}</td><td className="p-2">{countOf(m.raw_sku)}</td>
              <td className="p-2 font-mono font-medium">{m.master_code}</td>
              <td className="p-2"><Button size="sm" variant="outline" onClick={() => unmerge(m.raw_sku)}><Unlink className="mr-1 h-4 w-4" />Unmerge</Button></td>
            </tr>
          ))}
          {!mergedRows.length && <tr><td className="p-3 text-muted-foreground" colSpan={4}>Abhi kuch merge nahi kiya</td></tr>}
        </Table>
      )}

      {tab === "master" && (
        <div className="space-y-3">
          <div role="group" aria-label="Firm filters" className="flex flex-wrap gap-2">
            {["All", ...FIRMS].map(f => <Button key={f} size="sm" className="h-auto min-h-8 whitespace-normal text-left" variant={masterFirm === f ? "secondary" : "ghost"} onClick={() => setMasterFirm(f)}>{f === "Vanyora" ? "VANYORA HUB" : f}</Button>)}
          </div>
          <div role="group" aria-label="Platform filters" className="flex flex-wrap gap-2">
            {["All", ...PLATS].map(p => <Button key={p} size="sm" variant={masterPlatform === p ? "secondary" : "ghost"} onClick={() => setMasterPlatform(p)}>{p}</Button>)}
          </div>
          <div className="flex flex-wrap gap-2">
            {["All", ...CATS].map((c) => <Button key={c} size="sm" variant={cat === c ? "secondary" : "ghost"} onClick={() => setCat(c)}>{c} ({c === "All" ? masters.data?.length ?? 0 : (masters.data ?? []).filter((m) => m.category === c).length} SKU · {(masters.data ?? []).filter((m) => c === "All" || m.category === c).reduce((a, m) => a + (masterOrders.get(m.code) ?? 0), 0)} orders)</Button>)}
          </div>
          <div className="flex flex-wrap items-center gap-2 rounded-md border bg-card p-3">
            <Input className="h-8 w-60" placeholder="New Master SKU, e.g. (T) SICKLE" value={newCode} onChange={(e) => setNewCode(e.target.value)} />
            <Select value={newCat} onValueChange={setNewCat}><SelectTrigger className="h-8 w-40"><SelectValue /></SelectTrigger><SelectContent>{CATS.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select>
            <Button size="sm" onClick={addMaster}><Plus className="mr-1 h-4 w-4" />Add</Button>
            <Button size="sm" variant="outline" className="ml-auto" disabled={!masters.data?.length} onClick={() => setImporting(true)}><Upload className="mr-1 h-4 w-4" />Import listing content</Button>
            <Button size="sm" variant="outline" disabled={!masterRows.length} onClick={() => exportSummaryTable("pdf", ["Master SKU", "Category", "Orders", "Merged SKUs"], masterRows.map((m) => [m.code, m.category, masterOrders.get(m.code) ?? 0, (maps.data ?? []).filter((x) => x.master_code === m.code).length]), [["Firm", masterFirm], ["Platform", masterPlatform], ["Category", cat], ["Master SKUs", masterRows.length]], "Master SKU List", "master_sku_list").catch(() => toast.error("PDF download failed"))}><FileDown className="mr-1 h-4 w-4" />Download PDF</Button>
          </div>
          <DateBar />
          <Table head={["Master SKU", "Category", "Orders", "Merged SKUs", ""]}>
            {masterRows.map((m) => {
              const merged = (maps.data ?? []).filter((x) => x.master_code === m.code).length;
              return (
                <tr key={m.code} className="border-t">
                  <td className="p-2 font-mono">{m.code}</td><td className="p-2">{m.category}</td><td className="p-2 font-medium">{masterOrders.get(m.code) ?? 0}</td><td className="p-2">{merged}</td>
                  <td className="p-2"><div className="flex items-center gap-1"><Button size="sm" variant={listed.data?.has(m.code) ? "outline" : "ghost"} aria-label={`Listing Kit ${m.code}`} onClick={() => setListing(m)}><ClipboardList className="mr-1 h-4 w-4" />{listed.data?.has(m.code) ? "Listing" : "Add listing"}</Button><Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Edit ${m.code}`} title="Edit Master SKU" onClick={() => { setEditing(m); setEditCode(m.code); setEditCat(m.category); }}><Pencil className="h-4 w-4" /></Button>{!merged && <Button size="sm" variant="ghost" onClick={() => delMaster(m.code)}>Delete</Button>}</div></td>
                </tr>
              );
            })}
          </Table>
        </div>
      )}
      {listing && <ListingKitDialog key={listing.code} master={listing} onClose={() => setListing(null)} />}
      {importing && <ListingImportDialog masters={masters.data ?? []} onClose={() => setImporting(false)} />}
      <Dialog open={!!editing} onOpenChange={open => { if (!open && !saving) setEditing(null); }}>
        <DialogContent className="max-w-[calc(100%-2rem)] sm:max-w-lg">
          <DialogHeader><DialogTitle>Edit Master SKU</DialogTitle><DialogDescription>{editing?.code}</DialogDescription></DialogHeader>
          <form className="space-y-4" onSubmit={e => { e.preventDefault(); void saveMaster(); }}>
            <label className="block space-y-2 text-sm font-medium">Master SKU<Input aria-label="Master SKU name" value={editCode} maxLength={300} disabled={saving} onChange={e => setEditCode(e.target.value)} /></label>
            <div className="space-y-2 text-sm font-medium"><span>Category</span><Select value={editCat} onValueChange={setEditCat} disabled={saving}><SelectTrigger aria-label="SKU category"><SelectValue /></SelectTrigger><SelectContent>{CATS.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select></div>
            <DialogFooter><Button type="button" variant="outline" disabled={saving} onClick={() => setEditing(null)}>Cancel</Button><Button type="submit" disabled={saving || !editCode.trim()}>{saving ? "Saving…" : "Save"}</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-md border bg-card">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-left"><tr>{head.map((h, i) => <th key={i} className="p-2 font-medium">{h}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
