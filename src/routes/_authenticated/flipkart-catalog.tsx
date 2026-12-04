import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import { RefreshCw, KeyRound } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/hooks/use-auth";
import { ExportButtons, type ExportTable } from "@/components/export-buttons";
import { saveFlipkartAccount, syncFlipkartCatalog } from "@/lib/flipkart.functions";

const FIRMS: [string, ...string[]] = ["Krishivanta", "Vrikshaaa", "Baghban Mart", "Evergreen Agro And Gardening Mall", "Vanyora"];

export const Route = createFileRoute("/_authenticated/flipkart-catalog")({
  component: FlipkartCatalog,
  head: () => ({ meta: [{ title: "Flipkart Catalog — Dispatch Desk" }, { name: "description", content: "Flipkart seller listings: SKU, FSN, price and listing status per account." }, { property: "og:title", content: "Flipkart Catalog — Dispatch Desk" }, { property: "og:description", content: "Synced Flipkart listings for every seller account." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
});

function FlipkartCatalog() {
  const { isAdmin } = useAuth();
  const qc = useQueryClient();
  const sync = useServerFn(syncFlipkartCatalog);
  const [accountId, setAccountId] = useState<string>("");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const accounts = useQuery({ queryKey: ["fk-accounts"], queryFn: async () => {
    const { data, error } = await supabase.from("flipkart_accounts").select("id, firm_name, seller_id, last_synced_at, last_sync_status, last_sync_error, last_sync_count").order("firm_name");
    if (error) throw error; return data;
  } });
  const current = accounts.data?.find((a) => a.id === accountId) ?? accounts.data?.[0];
  const items = useQuery({ queryKey: ["fk-items", current?.id], enabled: !!current, queryFn: async () => {
    const all = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from("flipkart_catalog_items").select("*").eq("account_id", current!.id).order("sku").range(from, from + 999);
      if (error) throw error; all.push(...data); if (data.length < 1000) break;
    }
    return all;
  } });
  const rows = useMemo(() => { const s = q.trim().toLowerCase();
    return (items.data ?? []).filter((r) => !s || [r.sku, r.fsn, r.product_name, r.listing_id].some((v) => v?.toLowerCase().includes(s))); }, [items.data, q]);

  const exportTable = (): ExportTable => ({
    columns: ["Seller account", "SKU", "FSN", "Listing ID", "Product", "Selling price", "MRP", "Status"],
    rows: rows.map((r) => [current?.firm_name ?? "", r.sku, r.fsn ?? "", r.listing_id, r.product_name ?? "", r.selling_price ?? "", r.mrp ?? "", r.listing_status ?? ""]),
    summary: [["Seller account", current?.firm_name ?? ""], ["Search", q.trim() || "—"], ["Listings", rows.length]], title: "Flipkart Catalog", name: `flipkart_catalog_${(current?.firm_name ?? "account").replace(/\s+/g, "_")}`,
  });
  const runSync = async () => {
    if (!current) return; setBusy(true);
    try { const r = await sync({ data: { account_id: current.id } });
      if (r.ok) toast.success(`Synced ${r.count} listings.`); else toast.error(r.error ?? "Sync failed."); }
    catch (e) { toast.error((e as Error).message); }
    setBusy(false); qc.invalidateQueries({ queryKey: ["fk-accounts"] }); qc.invalidateQueries({ queryKey: ["fk-items"] });
  };

  return (
    <>
      <PageHeader title="Flipkart Catalog" actions={<div className="flex flex-wrap gap-2">
        <ExportButtons size="default" table={exportTable} disabled={!current} />
        {isAdmin && <Button variant="outline" onClick={() => setOpen(true)}><KeyRound className="mr-2 h-4 w-4" />Account credentials</Button>}
        <Button onClick={runSync} disabled={!current || busy}><RefreshCw className={`mr-2 h-4 w-4 ${busy ? "animate-spin" : ""}`} />{busy ? "Syncing…" : "Sync now"}</Button>
      </div>} />
      {accounts.data && !accounts.data.length ? (
        <p className="rounded-lg border bg-card p-5 text-sm text-muted-foreground">No Flipkart seller account connected yet. {isAdmin ? "Add one with “Account credentials”." : "Ask an administrator to add one."}</p>
      ) : current && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-4">
            <div className="space-y-1.5"><Label>Seller account</Label>
              <Select value={current.id} onValueChange={setAccountId}><SelectTrigger className="w-64"><SelectValue /></SelectTrigger>
                <SelectContent>{accounts.data!.map((a) => <SelectItem key={a.id} value={a.id}>{a.firm_name}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-1.5"><Label htmlFor="fk-q">Search</Label><Input id="fk-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="SKU, FSN or product" className="w-64" /></div>
            <div className="text-sm text-muted-foreground">
              <div>Seller ID: {current.seller_id || "—"}</div>
              <div>Last sync: {current.last_synced_at ? new Date(current.last_synced_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : "never"} · {current.last_sync_status}{current.last_sync_count != null ? ` · ${current.last_sync_count} listings` : ""}</div>
            </div>
          </div>
          {current.last_sync_status === "FAILED" && current.last_sync_error && <p className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">Last sync failed: {current.last_sync_error}. Previously saved listings were kept.</p>}
          <div className="overflow-x-auto rounded-lg border bg-card">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/50 text-left text-xs uppercase text-muted-foreground"><tr>
                {["Seller account", "SKU", "FSN", "Listing ID", "Product", "Selling price", "MRP", "Status", "Settlement"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b last:border-0">
                    <td className="px-3 py-2">{current.firm_name}</td><td className="px-3 py-2 font-mono">{r.sku}</td><td className="px-3 py-2 font-mono text-xs">{r.fsn ?? "—"}</td>
                    <td className="px-3 py-2 font-mono text-xs">{r.listing_id}</td><td className="px-3 py-2">{r.product_name ?? "—"}</td>
                    <td className="px-3 py-2">{r.selling_price != null ? `₹${r.selling_price}` : "—"}</td><td className="px-3 py-2">{r.mrp != null ? `₹${r.mrp}` : "—"}</td>
                    <td className="px-3 py-2">{r.listing_status ? <Badge variant={r.listing_status === "ACTIVE" ? "default" : "secondary"}>{r.listing_status}</Badge> : "—"}</td>
                    <td className="px-3 py-2 text-muted-foreground">N/A</td>
                  </tr>))}
                {!rows.length && <tr><td colSpan={9} className="px-3 py-6 text-center text-muted-foreground">{items.isLoading ? "Loading…" : "No listings yet. Press “Sync now”."}</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {isAdmin && <CredentialsDialog open={open} onOpenChange={setOpen} onSaved={() => qc.invalidateQueries({ queryKey: ["fk-accounts"] })} />}
    </>
  );
}

function CredentialsDialog({ open, onOpenChange, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; onSaved: () => void }) {
  const save = useServerFn(saveFlipkartAccount);
  const [f, setF] = useState({ firm_name: FIRMS[0], seller_id: "", app_id: "", app_secret: "" });
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try { await save({ data: f }); toast.success("Credentials saved securely."); setF({ ...f, app_id: "", app_secret: "" }); onSaved(); onOpenChange(false); }
    catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}><DialogContent>
      <DialogHeader><DialogTitle>Flipkart seller credentials</DialogTitle></DialogHeader>
      <p className="text-xs text-muted-foreground">From Seller Hub → Manage Profile → Developer Access (self-access app). Saved only on the server; never shown again. Saving again replaces them.</p>
      <div className="space-y-3">
        <div className="space-y-1.5"><Label>Seller account</Label><Select value={f.firm_name} onValueChange={(v) => setF({ ...f, firm_name: v })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{FIRMS.map((n) => <SelectItem key={n} value={n}>{n}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1.5"><Label htmlFor="fk-sid">Seller ID (optional)</Label><Input id="fk-sid" value={f.seller_id} onChange={(e) => setF({ ...f, seller_id: e.target.value })} /></div>
        <div className="space-y-1.5"><Label htmlFor="fk-aid">Application ID</Label><Input id="fk-aid" value={f.app_id} onChange={(e) => setF({ ...f, app_id: e.target.value })} autoComplete="off" /></div>
        <div className="space-y-1.5"><Label htmlFor="fk-sec">Application Secret</Label><Input id="fk-sec" type="password" value={f.app_secret} onChange={(e) => setF({ ...f, app_secret: e.target.value })} autoComplete="new-password" /></div>
      </div>
      <DialogFooter><Button onClick={submit} disabled={busy || !f.app_id || !f.app_secret}>{busy ? "Saving…" : "Save"}</Button></DialogFooter>
    </DialogContent></Dialog>
  );
}
