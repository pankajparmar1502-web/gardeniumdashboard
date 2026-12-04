import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ecomMasters, pendingMasters, resolveListingSku, listingMismatchReason, listingCount, filterCatalogRows } from "@/lib/catalog-listing";
import { autoCategoryChanges, categoryPatch, selectedCategoryChanges, type CategoryChange } from "@/lib/catalog-categories";
import { useMemo, useState } from "react";
import { Upload, Pencil, WandSparkles, ArrowRight } from "lucide-react";
import { ExportButtons, type ExportTable } from "@/components/export-buttons";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { guessMapping, headerSignature, mapRows, importUpdate, staleCatalogIds, validateManual, MEESHO_STATUSES, EDIT_STATUSES, CATEGORIES, categoryOf, catalogSummary, IMPORT_FIELDS, type FieldKey, type Mapping } from "@/lib/meesho-import";
import { useAuth } from "@/hooks/use-auth";
import type { Tables } from "@/integrations/supabase/types";

const FIRMS: [string, ...string[]] = ["Krishivanta", "Vrikshaaa", "Baghban Mart", "Vanyora"];
const FIELDS: [FieldKey, string][] = IMPORT_FIELDS.map(k => [k, k === "sku" ? "Seller SKU *" : k === "customer_return_percent" ? "Customer Return (%)" : k.replace(/_/g, " ")]);
const statusLabel = (status: string) => status === "Review Required" ? "Activation Pending" : status;
const NONE = "__none";
const ALL_ACCOUNTS = "All Accounts";

export const Route = createFileRoute("/_authenticated/meesho-catalog")({
  component: MeeshoCatalog,
  head: () => ({ meta: [{ title: "Meesho Catalog — Dispatch Desk" }, { name: "description", content: "Meesho catalog per seller account, imported from Supplier Panel files." }, { property: "og:title", content: "Meesho Catalog — Dispatch Desk" }, { property: "og:description", content: "Meesho SKUs, catalog IDs, prices and status per account." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
});

function MeeshoCatalog() {
  const { isStaff } = useAuth();
  const qc = useQueryClient();
  const [firm, setFirm] = useState<string>(FIRMS[0]);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState("ALL");
  const [mismatchOnly, setMismatchOnly] = useState(false);
  const [cat, setCat] = useState("ALL");
  const [editing, setEditing] = useState<Tables<"meesho_catalog_items"> | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [targetCategory, setTargetCategory] = useState("Seeds");
  const [categoryBusy, setCategoryBusy] = useState(false);
  const [autoReview, setAutoReview] = useState<CategoryChange[] | null>(null);
  const items = useQuery({ queryKey: ["meesho-items", firm], queryFn: async () => {
    const all = [];
    for (let from = 0; ; from += 1000) {
      const base = supabase.from("meesho_catalog_items").select("*");
      const { data, error } = await (firm === ALL_ACCOUNTS ? base.in("firm_name", FIRMS) : base.eq("firm_name", firm)).order("firm_name").order("sku").range(from, from + 999);
      if (error) throw error; all.push(...data); if (data.length < 1000) break;
    }
    return all;
  } });
  const masters = useQuery({ queryKey: ["master_skus"], queryFn: async () => {
    const all: { code: string; category: string; shop_only: boolean }[] = [];
    for (let from = 0; ; from += 1000) { const { data, error } = await supabase.from("master_skus").select("code,category,shop_only,flipkart_mapping").order("code").range(from, from + 999); if (error) throw error; all.push(...(data ?? [])); if (!data || data.length < 1000) break; }
    return all;
  } });
  const mappings = useQuery({ queryKey: ["catalog-category-mappings"], queryFn: async () => {
    const all: { raw_sku: string; master_code: string }[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from("sku_mappings").select("raw_sku,master_code").order("raw_sku").range(from, from + 999);
      if (error) throw error;
      all.push(...data); if (data.length < 1000) break;
    }
    return all;
  } });
  const pending = useMemo(() => pendingMasters(ecomMasters(masters.data ?? []), items.data ?? [], firm === ALL_ACCOUNTS ? null : firm).filter(m => (cat === "ALL" || m.category === cat) && (!q.trim() || m.code.toLowerCase().includes(q.trim().toLowerCase()))), [masters.data, items.data, firm, cat, q]);
  const inCat = useMemo(() => (items.data ?? []).filter(r => cat === "ALL" || categoryOf(r) === cat), [items.data, cat]);
  const showPending = status === "Pending";
  const showMismatch = mismatchOnly;
  const summary = useMemo(() => catalogSummary(inCat), [inCat]);
  const statusRows = useMemo(() => filterCatalogRows(inCat, { status, mismatchOnly: false, query: q, masters: masters.data ?? null }), [inCat, status, q, masters.data]);
  const mismatchCount = useMemo(() => { const m = masters.data; return m ? statusRows.filter(r => !resolveListingSku(r.sku, m).valid).length : 0; }, [statusRows, masters.data]);
  const rows = useMemo(() => filterCatalogRows(inCat, { status, mismatchOnly, query: q, masters: masters.data ?? null }), [inCat, status, mismatchOnly, q, masters.data]);
  const selectedRows = rows.filter(r => selected.has(r.id));
  const autoChanges = useMemo(() => autoCategoryChanges(rows, masters.data ?? [], mappings.data ?? []), [rows, masters.data, mappings.data]);
  const toggleRow = (id: string, checked: boolean) => setSelected(previous => {
    const next = new Set(previous); if (checked) next.add(id); else next.delete(id); return next;
  });
  const saveCategories = async (changes: CategoryChange[], automatic = false) => {
    if (!isStaff || categoryBusy || !changes.length) return;
    setCategoryBusy(true);
    let saved = 0;
    try {
      for (const category of CATEGORIES) {
        const ids = changes.filter(c => c.category === category).map(c => c.id);
        for (let from = 0; from < ids.length; from += 200) {
          const batch = ids.slice(from, from + 200);
          let update = supabase.from("meesho_catalog_items").update(categoryPatch(category)).in("id", batch);
          if (automatic) update = update.eq("is_manual_category", false);
          const { data, error } = await update.select("id");
          if (error) throw error;
          saved += data.length;
          if (data.length !== batch.length) throw new Error("Some rows changed or could not be saved. Refresh and retry remaining rows.");
        }
      }
      toast.success(`Category updated for ${saved} items.`);
      setSelected(new Set()); setAutoReview(null);
    } catch (error) {
      toast.error(`${saved} of ${changes.length} saved. ${error instanceof Error ? error.message : "Category update failed."}`);
      setAutoReview(null);
    } finally {
      await qc.invalidateQueries({ queryKey: ["meesho-items"] });
      setCategoryBusy(false);
    }
  };
  // Saves the rows on screen: Pending, SKU Mismatch (with the reason) or the filtered listing.
  const exportTable = (): ExportTable => {
    const m = masters.data ?? [];
    const summary: (string | number)[][] = [["Seller account", firm], ["Category", cat === "ALL" ? "All" : cat], ["Status", mismatchOnly && !showPending ? `${status === "ALL" ? "All" : statusLabel(status)} + SKU Mismatch` : statusLabel(status)], ["Search", q.trim() || "—"]];
    const name = firm.replace(/\s+/g, "_");
    if (showPending) return { columns: ["Seller Account", "Master SKU", "Category", "Status"], rows: pending.map(p => [firm, p.code, p.category, "Pending — not listed"]), summary: [...summary, ["Pending SKUs", pending.length]], title: "Meesho Catalog — Pending (not listed)", name: `meesho_pending_${name}` };
    if (mismatchOnly) return { columns: ["Seller Account", "SKU", "Category", "Status", "Catalog ID", "Mismatch reason"], rows: rows.map(r => [r.firm_name, r.sku, categoryOf(r), statusLabel(r.catalog_status ?? ""), r.catalog_id ?? "", listingMismatchReason(r.sku, m) ?? ""]), summary: [...summary, ["Mismatch SKUs", rows.length]], title: "Meesho Catalog — SKU Mismatch", name: `meesho_sku_mismatch_${name}` };
    return { columns: ["Seller Account", "SKU", "Category", "Status", "Catalog ID"], rows: rows.map(r => [r.firm_name, r.sku, categoryOf(r), statusLabel(r.catalog_status ?? ""), r.catalog_id ?? ""]), summary: [...summary, ["Items", rows.length]], title: "Meesho Catalog", name: `meesho_catalog_${name}` };
  };
  const last = items.data?.reduce<string | null>((m, r) => (!m || r.synced_at > m ? r.synced_at : m), null);
  const fmt = (d: string) => new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });

  return (
    <>
      <PageHeader title="Meesho Catalog" actions={<div className="flex flex-wrap gap-2"><ExportButtons size="default" table={exportTable} />{isStaff && <Button onClick={() => setOpen(true)}><Upload className="mr-2 h-4 w-4" />Import CSV / Excel</Button>}</div>} />
      <div className="space-y-4">
        {(items.isError || masters.isError || mappings.isError) && <div role="alert" className="text-sm text-destructive">Catalog, Master SKUs or category mappings could not be loaded. <Button variant="outline" size="sm" onClick={() => { items.refetch(); masters.refetch(); mappings.refetch(); }}>Retry</Button></div>}
        <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
          {(["Total", "Active", "Blocked", "Out of Stock", "Review Required"] as const).map(k => <div key={k} className="rounded-lg border bg-card p-3"><div className="text-xs text-muted-foreground">{k === "Total" ? "Total Catalogs — Total SKUs" : statusLabel(k)}</div><div className="text-xl font-semibold">{k === "Total" ? `${summary[k] ?? 0} — ${listingCount(inCat)}` : summary[k] ?? 0}</div></div>)}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant={showPending ? "default" : "outline"} onClick={() => setStatus(showPending ? "ALL" : "Pending")}>Pending ({pending.length})</Button>
          <Button variant={showMismatch ? "default" : "outline"} onClick={() => setMismatchOnly(v => !v)}>SKU Mismatch ({mismatchCount})</Button>
        </div>
        <div className="flex flex-wrap gap-1">{["ALL", ...CATEGORIES].map(c => <Button key={c} size="sm" variant={cat === c ? "default" : "outline"} onClick={() => { setCat(c); setSelected(new Set()); }}>{c === "ALL" ? "All Categories" : c}</Button>)}</div>
        <div className="flex flex-wrap items-end gap-3 border-y py-4">
          <div className="space-y-1.5"><Label>Seller account</Label>
            <Select value={firm} onValueChange={v => { setFirm(v); setSelected(new Set()); }}><SelectTrigger className="w-64"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value={ALL_ACCOUNTS}>{ALL_ACCOUNTS}</SelectItem>{FIRMS.map((n) => <SelectItem key={n} value={n}>{n}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-1.5"><Label htmlFor="ms-q">Search</Label><Input id="ms-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="SKU, catalog ID or product" className="w-64" /></div>
          <div className="space-y-1.5"><Label>Status</Label><Select value={status} onValueChange={setStatus}><SelectTrigger className="w-48"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="ALL">All</SelectItem><SelectItem value="Pending">Pending — not listed</SelectItem>{EDIT_STATUSES.map(s => <SelectItem key={s} value={s}>{statusLabel(s)}</SelectItem>)}</SelectContent></Select></div>
          <div className="text-sm text-muted-foreground">{items.data?.length ?? 0} SKUs · Last import: {last ? fmt(last) : "never"}</div>
        </div>
        {isStaff && !showPending && <div className="flex flex-wrap items-center gap-3 border-b pb-4">
          <span className="text-sm text-muted-foreground">{selectedRows.length} selected</span>
          <Select value={targetCategory} onValueChange={setTargetCategory} disabled={categoryBusy}><SelectTrigger className="w-44" aria-label="Bulk target category"><SelectValue /></SelectTrigger><SelectContent>{CATEGORIES.filter(c => c !== "Uncategorized").map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select>
          <Button variant="outline" disabled={categoryBusy || !selectedRows.length} onClick={() => saveCategories(selectedCategoryChanges(rows, selected, targetCategory))}><ArrowRight className="mr-2 h-4 w-4" />{categoryBusy ? "Saving…" : "Shift Category"}</Button>
          {selectedRows.length > 0 && <Button variant="ghost" disabled={categoryBusy} onClick={() => setSelected(new Set())}>Clear selection</Button>}
          <Button variant="outline" disabled={categoryBusy || !masters.isSuccess || !mappings.isSuccess || !autoChanges.length} onClick={() => setAutoReview(autoChanges)}><WandSparkles className="mr-2 h-4 w-4" />Auto-Categorize from Mappings ({autoChanges.length})</Button>
        </div>}
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs uppercase text-muted-foreground"><tr>
              {isStaff && <th className="w-10 px-3 py-2">{!showPending && <Checkbox aria-label="Select all filtered catalog rows" disabled={categoryBusy || !rows.length} checked={rows.length > 0 && selectedRows.length === rows.length ? true : selectedRows.length > 0 ? "indeterminate" : false} onCheckedChange={checked => setSelected(checked === true ? new Set(rows.map(r => r.id)) : new Set())} />}</th>}
              {["Seller account", "SKU", "Category", "Status", "Catalog ID", "Actions"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>
              {showPending && pending.map(m => <tr key={m.code} className="border-b">{isStaff && <td />}<td className="px-3 py-2">{firm}</td><td className="px-3 py-2 font-mono">{m.code}</td><td className="px-3 py-2"><Badge variant="outline">{m.category}</Badge></td><td className="px-3 py-2"><Badge variant="secondary">Pending</Badge></td><td className="px-3 py-2">—</td><td /></tr>)}
              {!showPending && rows.map((r) => (
                <tr key={r.id} className="border-b last:border-0">
                  {isStaff && <td className="px-3 py-2"><Checkbox aria-label={`Select ${r.sku} — ${r.firm_name}`} checked={selected.has(r.id)} disabled={categoryBusy} onCheckedChange={checked => toggleRow(r.id, checked === true)} /></td>}
                  <td className="px-3 py-2">{r.firm_name}</td><td className={`px-3 py-2 font-mono ${masters.data && !resolveListingSku(r.sku, masters.data).valid ? "bg-risk-yellow-soft text-risk-yellow" : ""}`}>{r.sku}{masters.data && !resolveListingSku(r.sku, masters.data).valid && <><Badge variant="outline" className="ml-2">SKU mismatch</Badge><div className="mt-1 whitespace-normal font-sans text-xs">{listingMismatchReason(r.sku, masters.data)}</div></>}</td>
                  <td className="px-3 py-2">{isStaff ? <Select value={categoryOf(r)} disabled={categoryBusy} onValueChange={category => saveCategories([{ id: r.id, sku: r.sku, category: categoryPatch(category).category }])}><SelectTrigger className="w-40" aria-label={`Category for ${r.sku} — ${r.firm_name}`}><SelectValue /></SelectTrigger><SelectContent>{CATEGORIES.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select> : <Badge variant="outline">{categoryOf(r)}</Badge>}</td>
                  <td className="px-3 py-2"><Badge variant={r.catalog_status === "Active" || r.catalog_status === "Live" ? "default" : "secondary"}>{statusLabel(r.catalog_status)}</Badge>
                    {r.catalog_status === "Review Required" && <div className="mt-1 text-xs text-muted-foreground">{r.your_stock_count == null && r.system_stock_count == null ? "Reason: no valid stock count in file" : "Reason: status needs checking"} — use Edit to set status</div>}</td>
                  <td className="px-3 py-2 font-mono text-xs">{r.catalog_id ?? "N/A"}</td>
                  <td className="px-3 py-2">{isStaff && <Button variant="ghost" size="icon" disabled={categoryBusy} title="Edit item" aria-label={`Edit ${r.sku}`} onClick={() => setEditing(r)}><Pencil className="h-4 w-4" /></Button>}</td>
                </tr>))}
              {(showPending ? !pending.length : !rows.length) && <tr><td colSpan={isStaff ? 7 : 6} className="px-3 py-6 text-center text-muted-foreground">{(items.isLoading || masters.isLoading) ? "Loading…" : (items.isError || masters.isError) ? "Catalog could not be loaded." : showMismatch ? "No SKU mismatch rows — all SKUs match Master SKUs." : "No matching catalog rows."}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      <Dialog open={autoReview !== null} onOpenChange={open => { if (!open && !categoryBusy) setAutoReview(null); }}><DialogContent className="max-h-[85dvh] overflow-y-auto"><DialogHeader><DialogTitle>Review category updates · {autoReview?.length ?? 0} items</DialogTitle></DialogHeader>
        <div className="divide-y">{autoReview?.map(change => <div key={change.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><span className="break-all font-mono">{change.sku}</span><Badge variant="secondary">{change.category}</Badge></div>)}</div>
        <DialogFooter><Button variant="outline" disabled={categoryBusy} onClick={() => setAutoReview(null)}>Cancel</Button><Button disabled={categoryBusy || !autoReview?.length} onClick={() => { if (autoReview) saveCategories(autoReview, true); }}>{categoryBusy ? "Saving…" : "Apply Categories"}</Button></DialogFooter>
      </DialogContent></Dialog>
      <ImportDialog key={firm} open={open} onOpenChange={setOpen} defaultFirm={firm === ALL_ACCOUNTS ? "" : firm} onDone={(f) => { if (firm !== ALL_ACCOUNTS) setFirm(f); qc.invalidateQueries({ queryKey: ["meesho-items"] }); }} />
      {editing && <EditDialog item={editing} onClose={() => setEditing(null)} onSaved={() => qc.invalidateQueries({ queryKey: ["meesho-items"] })} />}
    </>
  );
}

function ImportDialog({ open, onOpenChange, defaultFirm, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; defaultFirm: string; onDone: (firm: string) => void }) {
  const { isStaff } = useAuth();
  const [firm, setFirm] = useState(defaultFirm);
  const [headers, setHeaders] = useState<string[]>([]);
  const [raw, setRaw] = useState<Record<string, unknown>[]>([]);
  const [map, setMap] = useState<Mapping | null>(null);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [showCols, setShowCols] = useState(false);

  const readFile = async (file: File) => {
    setErrors([]);
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await file.arrayBuffer());
      const firstName = wb.SheetNames[0];
      const sheet = firstName ? wb.Sheets[firstName] : undefined;
      if (!sheet) { toast.error("No sheet found."); return; }
      const data = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
      const first = data[0];
      const h = first ? Object.keys(first) : [];
      if (!h.length) { toast.error("No rows found in the first sheet."); return; }
      let saved: Partial<Mapping> | null = null;
      try { saved = JSON.parse(localStorage.getItem(`meesho-map:${headerSignature(h)}`) ?? "null"); } catch { saved = null; }
      const m = guessMapping(h, saved);
      setHeaders(h); setRaw(data); setMap(m); setShowCols(!m.sku);
    } catch { toast.error("Could not read this file."); }
  };

  const submit = async () => {
    if (!isStaff) { toast.error("Staff access required."); return; }
    if (!(FIRMS as string[]).includes(firm)) { toast.error("Choose one seller account before importing."); return; }
    if (!map?.sku) { toast.error("Choose the SKU column."); return; }
    const res = mapRows(raw, map);
    try { localStorage.setItem(`meesho-map:${headerSignature(headers)}`, JSON.stringify(map)); } catch { /* storage unavailable */ }
    setErrors(res.errors);
    if (!res.rows.length) { toast.error("No valid rows to import."); return; }
    setBusy(true);
    try {
    const now = new Date().toISOString();
    for (let i = 0; i < res.rows.length; i += 500) {
      const slice = res.rows.slice(i, i + 500);
      const { data: existing, error: readError } = await supabase.from("meesho_catalog_items").select("sku,is_manual_status").eq("firm_name", firm).in("sku", slice.map(r => r.sku));
      if (readError) throw readError;
      const bySku = new Map(existing.map(r => [r.sku, r]));
      const batch = res.rows.slice(i, i + 500).map((r) => {
        return { ...importUpdate(r, map, bySku.get(r.sku)), firm_name: firm, synced_at: now, data_source: "CSV/Excel import" };
      });
      // Group equal column sets so omitted status/fields remain untouched by PostgREST.
      const groups = new Map<string, typeof batch>();
      for (const row of batch) { const key = Object.keys(row).sort().join(","); const group = groups.get(key) ?? []; group.push(row); groups.set(key, group); }
      for (const group of groups.values()) {
        const { error } = await supabase.from("meesho_catalog_items").upsert(group as never, { onConflict: "firm_name,sku", defaultToNull: false });
        if (error) throw error;
      }
    }
    // Full-account sync: the latest complete file is the source of truth for this seller account.
    let removed = 0;
    if (res.errors.length) toast.warning("Kuch rows skip huin, isliye purane SKUs nahi hataye gaye. File theek karke dobara import karein.");
    else {
      const existingAll: { id: string; sku: string }[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from("meesho_catalog_items").select("id,sku").eq("firm_name", firm).order("id").range(from, from + 999);
        if (error) throw error; existingAll.push(...data); if (data.length < 1000) break;
      }
      const stale = staleCatalogIds(existingAll, res.rows.map(r => r.sku));
      if (stale.length && window.confirm(`${firm}: ${stale.length} purane SKUs nayi file mein nahi hain. Inhe catalog se hata dein?`)) {
        for (let i = 0; i < stale.length; i += 200) {
          const { error } = await supabase.from("meesho_catalog_items").delete().in("id", stale.slice(i, i + 200));
          if (error) throw error;
        }
        removed = stale.length;
      }
    }
    setBusy(false);
    toast.success(`Imported ${res.rows.length} SKUs${removed ? `, ${removed} old SKUs removed` : ""}${res.duplicates ? ` (${res.duplicates} duplicate rows merged)` : ""}${res.errors.length ? `, ${res.errors.length} rows skipped` : ""}.`);
    onDone(firm);
    if (!res.errors.length) { onOpenChange(false); setHeaders([]); setRaw([]); setMap(null); }
    } catch (error) { toast.error(error instanceof Error ? error.message : "Import failed."); onDone(firm); }
    finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
      <DialogHeader><DialogTitle>Import Meesho catalog</DialogTitle></DialogHeader>
      <div className="space-y-3">
        <div className="space-y-1.5"><Label>Seller account</Label><Select value={firm} onValueChange={setFirm}><SelectTrigger><SelectValue placeholder="Choose seller account" /></SelectTrigger><SelectContent>{FIRMS.map((n) => <SelectItem key={n} value={n}>{n}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1.5"><Label htmlFor="ms-file">File (.xlsx, .xls, .csv)</Label><Input id="ms-file" type="file" accept=".xlsx,.xls,.csv" onChange={(e) => e.target.files?.[0] && readFile(e.target.files[0])} /></div>
        {map && <div className="space-y-2 rounded-md border p-3">
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>{raw.length} rows found. {map.sku ? <>SKU column: <b className="text-foreground">{map.sku}</b> · {FIELDS.filter(([k]) => map[k]).length} columns matched</> : "Please choose the Seller SKU column."}</span>
            <Button type="button" variant="ghost" size="sm" onClick={() => setShowCols(!showCols)}>{showCols ? "Hide columns" : "Adjust columns"}</Button>
          </div>
          {(showCols ? FIELDS : FIELDS.filter(([k]) => k === "sku" && !map.sku)).map(([k, label]) => (
            <div key={k} className="flex items-center gap-2"><span className="w-32 text-sm">{label}</span>
              <Select value={map[k] || NONE} onValueChange={(v) => setMap({ ...map, [k]: v === NONE ? "" : v })}><SelectTrigger className="flex-1"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value={NONE}>Not in file</SelectItem>{headers.map((h) => <SelectItem key={h} value={h}>{h}</SelectItem>)}</SelectContent></Select></div>))}
        </div>}
        {errors.length > 0 && <div className="max-h-32 overflow-y-auto rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
          <div className="font-medium">{errors.length} rows skipped:</div>{errors.slice(0, 50).map((e) => <div key={e}>{e}</div>)}</div>}
      </div>
      <DialogFooter><Button onClick={submit} disabled={busy || !map?.sku || !isStaff}>{busy ? "Importing…" : "Import"}</Button></DialogFooter>
    </DialogContent></Dialog>
  );
}

function EditDialog({ item, onClose, onSaved }: { item: Tables<"meesho_catalog_items">; onClose: () => void; onSaved: () => void }) {
  const { isStaff } = useAuth();
  const [values, setValues] = useState({ settlement_price: item.settlement_price?.toString() ?? "", purchase_price: item.purchase_price?.toString() ?? "", customer_return_percent: item.customer_return_percent?.toString() ?? "", catalog_status: item.catalog_status, category: categoryOf(item) as string });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!isStaff) { toast.error("Staff access required."); return; }
    try {
      const validated = validateManual(values);
      const patch = { catalog_status: validated.catalog_status, is_manual_status: validated.is_manual_status, ...('category' in validated ? { category: validated.category, is_manual_category: validated.is_manual_category } : {}) };
      setBusy(true);
      const { data, error } = await supabase.from("meesho_catalog_items").update(patch).eq("id", item.id).select("id").single();
      if (error) throw error;
      if (!data) throw new Error("Item could not be saved.");
      toast.success("Catalog item saved."); onSaved(); onClose();
    } catch (error) { toast.error(error instanceof Error ? error.message : "Save failed."); }
    finally { setBusy(false); }
  };
  return <Dialog open onOpenChange={o => { if (!o && !busy) onClose(); }}><DialogContent><DialogHeader><DialogTitle>Edit {item.sku}</DialogTitle></DialogHeader>

    <div className="space-y-1.5"><Label>Status</Label><Select value={values.catalog_status} onValueChange={v => setValues({ ...values, catalog_status: v })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{EDIT_STATUSES.map(s => <SelectItem key={s} value={s}>{statusLabel(s)}</SelectItem>)}</SelectContent></Select></div>
    <div className="space-y-1.5"><Label>Category</Label><Select value={values.category} onValueChange={v => setValues({ ...values, category: v })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{CATEGORIES.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select></div>
    <DialogFooter><Button onClick={save} disabled={busy || !isStaff}>{busy ? "Saving…" : "Save"}</Button></DialogFooter>
  </DialogContent></Dialog>;
}
