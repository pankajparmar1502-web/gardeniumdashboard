import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Upload } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { guessMapping, mapRows, type FieldKey, type Mapping } from "@/lib/meesho-import";

const FIRMS: [string, ...string[]] = ["Krishivanta", "Vrikshaaa", "Baghban Mart", "Evergreen Agro And Gardening Mall", "Green Hub Garden Store"];
const FIELDS: [FieldKey, string][] = [["sku", "Seller SKU *"], ["catalog_id", "Catalog ID"], ["product_name", "Product name"], ["selling_price", "Selling price"], ["catalog_status", "Status"]];
const NONE = "__none";

export const Route = createFileRoute("/_authenticated/meesho-catalog")({
  component: MeeshoCatalog,
  head: () => ({ meta: [{ title: "Meesho Catalog — Dispatch Desk" }, { name: "description", content: "Meesho catalog per seller account, imported from Supplier Panel files." }, { property: "og:title", content: "Meesho Catalog — Dispatch Desk" }, { property: "og:description", content: "Meesho SKUs, catalog IDs, prices and status per account." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
});

function MeeshoCatalog() {
  const qc = useQueryClient();
  const [firm, setFirm] = useState(FIRMS[0]);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const items = useQuery({ queryKey: ["meesho-items", firm], queryFn: async () => {
    const all = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from("meesho_catalog_items").select("*").eq("firm_name", firm).order("sku").range(from, from + 999);
      if (error) throw error; all.push(...data); if (data.length < 1000) break;
    }
    return all;
  } });
  const rows = useMemo(() => { const s = q.trim().toLowerCase();
    return (items.data ?? []).filter((r) => !s || [r.sku, r.catalog_id, r.product_name].some((v) => v?.toLowerCase().includes(s))); }, [items.data, q]);
  const last = items.data?.reduce<string | null>((m, r) => (!m || r.synced_at > m ? r.synced_at : m), null);
  const fmt = (d: string) => new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });

  return (
    <>
      <PageHeader title="Meesho Catalog" actions={<Button onClick={() => setOpen(true)}><Upload className="mr-2 h-4 w-4" />Import CSV / Excel</Button>} />
      <div className="space-y-4">
        <p className="rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">Read-only. Meesho API access is not connected; data comes from Supplier Panel file imports. Nothing is changed on Meesho.</p>
        <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-4">
          <div className="space-y-1.5"><Label>Seller account</Label>
            <Select value={firm} onValueChange={setFirm}><SelectTrigger className="w-64"><SelectValue /></SelectTrigger>
              <SelectContent>{FIRMS.map((n) => <SelectItem key={n} value={n}>{n}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-1.5"><Label htmlFor="ms-q">Search</Label><Input id="ms-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="SKU, catalog ID or product" className="w-64" /></div>
          <div className="text-sm text-muted-foreground">{items.data?.length ?? 0} SKUs · Last import: {last ? fmt(last) : "never"}</div>
        </div>
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs uppercase text-muted-foreground"><tr>
              {["Seller account", "SKU", "Catalog ID", "Product", "Selling price", "Status", "Last synced", "Source"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b last:border-0">
                  <td className="px-3 py-2">{r.firm_name}</td><td className="px-3 py-2 font-mono">{r.sku}</td>
                  <td className="px-3 py-2 font-mono text-xs">{r.catalog_id ?? "N/A"}</td><td className="px-3 py-2">{r.product_name ?? "N/A"}</td>
                  <td className="px-3 py-2">{r.selling_price != null ? `₹${r.selling_price}` : "N/A"}</td>
                  <td className="px-3 py-2"><Badge variant={r.catalog_status === "Live" ? "default" : "secondary"}>{r.catalog_status}</Badge></td>
                  <td className="px-3 py-2 text-xs">{fmt(r.synced_at)}</td><td className="px-3 py-2 text-xs">{r.data_source}</td>
                </tr>))}
              {!rows.length && <tr><td colSpan={8} className="px-3 py-6 text-center text-muted-foreground">{items.isLoading ? "Loading…" : "No catalog rows yet. Use “Import CSV / Excel”."}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      <ImportDialog open={open} onOpenChange={setOpen} defaultFirm={firm} onDone={(f) => { setFirm(f); qc.invalidateQueries({ queryKey: ["meesho-items"] }); }} />
    </>
  );
}

function ImportDialog({ open, onOpenChange, defaultFirm, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; defaultFirm: string; onDone: (firm: string) => void }) {
  const [firm, setFirm] = useState(defaultFirm);
  const [headers, setHeaders] = useState<string[]>([]);
  const [raw, setRaw] = useState<Record<string, unknown>[]>([]);
  const [map, setMap] = useState<Mapping | null>(null);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  const readFile = async (file: File) => {
    setErrors([]);
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await file.arrayBuffer());
      const data = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]!]!, { defval: "" });
      const h = data.length ? Object.keys(data[0]!) : [];
      if (!h.length) { toast.error("No rows found in the first sheet."); return; }
      setHeaders(h); setRaw(data); setMap(guessMapping(h));
    } catch { toast.error("Could not read this file."); }
  };

  const submit = async () => {
    if (!map?.sku) { toast.error("Choose the SKU column."); return; }
    const res = mapRows(raw, map);
    setErrors(res.errors);
    if (!res.rows.length) { toast.error("No valid rows to import."); return; }
    setBusy(true);
    const now = new Date().toISOString();
    for (let i = 0; i < res.rows.length; i += 500) {
      const batch = res.rows.slice(i, i + 500).map((r) => {
        const row: Record<string, unknown> = { firm_name: firm, sku: r.sku, synced_at: now, data_source: "CSV/Excel import", catalog_status: r.catalog_status };
        // Only overwrite fields the file actually contains.
        if (map.catalog_id) row["catalog_id"] = r.catalog_id;
        if (map.product_name) row["product_name"] = r.product_name;
        if (map.selling_price) row["selling_price"] = r.selling_price;
        return row;
      });
      const { error } = await supabase.from("meesho_catalog_items").upsert(batch as never, { onConflict: "firm_name,sku" });
      if (error) { setBusy(false); toast.error(`Import stopped at row batch ${i / 500 + 1}: ${error.message}`); return; }
    }
    setBusy(false);
    toast.success(`Imported ${res.rows.length} SKUs${res.duplicates ? ` (${res.duplicates} duplicate rows merged)` : ""}${res.errors.length ? `, ${res.errors.length} rows skipped` : ""}.`);
    onDone(firm);
    if (!res.errors.length) { onOpenChange(false); setHeaders([]); setRaw([]); setMap(null); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-w-lg">
      <DialogHeader><DialogTitle>Import Meesho catalog</DialogTitle></DialogHeader>
      <div className="space-y-3">
        <div className="space-y-1.5"><Label>Seller account</Label><Select value={firm} onValueChange={setFirm}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{FIRMS.map((n) => <SelectItem key={n} value={n}>{n}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1.5"><Label htmlFor="ms-file">File (.xlsx, .xls, .csv)</Label><Input id="ms-file" type="file" accept=".xlsx,.xls,.csv" onChange={(e) => e.target.files?.[0] && readFile(e.target.files[0])} /></div>
        {map && <div className="space-y-2 rounded-md border p-3">
          <div className="text-xs text-muted-foreground">{raw.length} rows found. Match your file's columns:</div>
          {FIELDS.map(([k, label]) => (
            <div key={k} className="flex items-center gap-2"><span className="w-32 text-sm">{label}</span>
              <Select value={map[k] || NONE} onValueChange={(v) => setMap({ ...map, [k]: v === NONE ? "" : v })}><SelectTrigger className="flex-1"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value={NONE}>Not in file</SelectItem>{headers.map((h) => <SelectItem key={h} value={h}>{h}</SelectItem>)}</SelectContent></Select></div>))}
        </div>}
        {errors.length > 0 && <div className="max-h-32 overflow-y-auto rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
          <div className="font-medium">{errors.length} rows skipped:</div>{errors.slice(0, 50).map((e) => <div key={e}>{e}</div>)}</div>}
      </div>
      <DialogFooter><Button onClick={submit} disabled={busy || !map}>{busy ? "Importing…" : "Import"}</Button></DialogFooter>
    </DialogContent></Dialog>
  );
}
