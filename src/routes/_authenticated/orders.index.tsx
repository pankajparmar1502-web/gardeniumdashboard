import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app-shell";
import { RiskBadge, REVIEW_TEXT, fmtIST } from "@/components/risk";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { returnsQuery } from "@/lib/returns-query";
import { activeOrderIds } from "@/lib/returns";
import { expandParcels, parcelAwbMap } from "@/lib/parcels";
import { parcelLabelsQuery } from "@/lib/parcel-labels-query";
import { useQueryClient } from "@tanstack/react-query";
import { dispatchDate } from "@/lib/dispatch-report";
import { ExportButtons, type ExportTable } from "@/components/export-buttons";

const search = z.object({ level: z.enum(["RED", "YELLOW", "GREEN", "ALL"]).catch("ALL"), page: z.number().int().min(0).catch(0), review: z.string().catch("ALL"), from: z.string().optional().catch(undefined), to: z.string().optional().catch(undefined), flagged: z.boolean().optional().catch(undefined) });

export const Route = createFileRoute("/_authenticated/orders/")({
  validateSearch: search,
  component: Orders,
  head: () => ({ meta: [{ title: "Orders — Dispatch Desk" }, { name: "description", content: "Browse and review orders by risk level." }, { property: "og:title", content: "Orders — Dispatch Desk" }, { property: "og:description", content: "Browse and review orders by risk level." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
});

const TITLES = { RED: "High Risk Orders", YELLOW: "Review Orders", GREEN: "Normal Orders", ALL: "All Orders" };
const PAGE = 50;
const ID_BATCH = 100;

function Orders() {
  const { level, page, review, from, to, flagged } = Route.useSearch();
  const dated = !!(from && to);
  const nav = Route.useNavigate();
  const [q, setQ] = useState("");
  const qc = useQueryClient();
  // One reader for the screen page and for Save: `everything` returns every row of the current filter.
  const load = async (everything: boolean) => {
      const [returns, exclusions] = await Promise.all([qc.fetchQuery(returnsQuery), supabase.from("order_exclusions").select("order_id").is("restored_at", null)]);
      if (exclusions.error) throw exclusions.error;
      // A duplicate order stays listed while any of its tracking IDs is still not returned.
      const retIds = [...new Set(returns.map((r) => r.order_id))];
      // Long ID lists are read in small batches; one request with thousands of IDs is rejected by the server.
      const idBatches: string[][] = []; for (let i = 0; i < retIds.length; i += ID_BATCH) idBatches.push(retIds.slice(i, i + ID_BATCH));
      const [labels, ...retPages] = await Promise.all([qc.fetchQuery(parcelLabelsQuery), ...idBatches.map((ids) => supabase.from("orders").select("id, order_number, awb").in("id", ids))]);
      const retOrders: { id: string; order_number: string; awb: string | null }[] = [];
      for (const p of retPages) { if (p.error) throw p.error; retOrders.push(...(p.data ?? [])); }
      const stillLive = new Set(expandParcels(retOrders, parcelAwbMap(labels), returns).map((r) => r.id));
      const blocked = [...activeOrderIds(exclusions.data ?? [], returns.filter((r) => !stillLive.has(r.order_id)))].filter((id): id is string => !!id);
      let x = supabase.from("orders").select("id, order_number, marketplace, customer_name, city, state, pincode, payment, sku, quantity, risk_score, risk_level, review_status, created_at, cluster_id, drive_path, drive_year, drive_month, drive_platform", { count: "exact" });
      if (flagged) x = x.in("risk_level", ["RED", "YELLOW"]);
      // A short list is excluded by the server; a long one is removed here after reading, with the same result.
      const serverSide = blocked.length <= ID_BATCH; const blockedSet = new Set(blocked);
      if (serverSide && blocked.length) x = x.not("id", "in", `(${blocked.join(",")})`);
      if (level !== "ALL") x = x.eq("risk_level", level);
      if (review !== "ALL") x = x.eq("review_status", review);
      if (q.trim()) { const t = q.trim().replace(/[,%()]/g, ""); x = x.or(`order_number.ilike.%${t}%,customer_name.ilike.%${t}%,pincode.ilike.%${t}%,awb.ilike.%${t}%,city.ilike.%${t}%`); }
      x = x.order("risk_score", { ascending: false }).order("created_at", { ascending: false }).order("id");
      if (dated || everything || !serverSide) {
        const all: any[] = [];
        for (let f = 0; ; f += 1000) { const { data, error } = await x.range(f, f + 999); if (error) throw error; all.push(...(data ?? [])); if (!data || data.length < 1000) break; }
        const hit = all.filter((o) => { if (!serverSide && blockedSet.has(o.id)) return false; if (!dated) return true; const d = dispatchDate(o); return !!d && d >= from! && d <= to!; });
        return { rows: everything ? hit : hit.slice(page * PAGE, page * PAGE + PAGE), count: hit.length };
      }
      const { data, count, error } = await x.range(page * PAGE, page * PAGE + PAGE - 1);
      if (error) throw error;
      return { rows: data ?? [], count: count ?? 0 };
  };
  const { data, isLoading } = useQuery({ queryKey: ["orders", level, page, review, q, from, to, flagged], queryFn: () => load(false) });
  const exportTable = async (): Promise<ExportTable> => {
    const all = await load(true);
    return {
      columns: ["Risk", "Score", "Order No.", "Platform", "Customer", "City", "State", "Pincode", "Payment", "SKU", "Qty", "Decision", "Dispatch date", "Received"],
      rows: all.rows.map((o) => [o.risk_level === "RED" ? "HIGH RISK - MANUAL REVIEW" : o.risk_level === "YELLOW" ? "Review" : "Normal", o.risk_score ?? "", o.order_number ?? "", o.marketplace ?? "", o.customer_name ?? "", o.city ?? "", o.state ?? "", o.pincode ?? "", o.payment ?? "", o.sku ?? "", o.quantity ?? "", REVIEW_TEXT[o.review_status] ?? o.review_status ?? "", dispatchDate(o) ?? "", fmtIST(o.created_at)]),
      summary: [["Risk level", TITLES[level]], ["Decision", review === "ALL" ? "Any" : REVIEW_TEXT[review] ?? review], ["Dispatch dates", dated ? `${from} to ${to}` : "All"], ["Search", q.trim() || "—"], ["Orders", all.rows.length]],
      title: TITLES[level], name: `orders_${level.toLowerCase()}${dated ? `_${from}_${to}` : ""}`,
    };
  };
  const pages = Math.max(1, Math.ceil((data?.count ?? 0) / PAGE));
  return (
    <>
      <PageHeader title={TITLES[level]} subtitle={`${data?.count ?? "…"} orders${dated ? ` · dispatch ${from === to ? from : `${from} → ${to}`}` : ""} · sorted by risk score`} />
      <div className="mb-4 flex flex-wrap gap-2">
        <Input placeholder="Search order no, name, pincode, city, AWB" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-sm bg-card" />
        <select className="rounded-md border bg-card px-3 text-sm" value={level} onChange={(e) => nav({ search: { level: e.target.value as any, page: 0, review, from, to, flagged } })}>
          <option value="ALL">All risk levels</option><option value="RED">High risk</option><option value="YELLOW">Review</option><option value="GREEN">Normal</option>
        </select>
        <select className="rounded-md border bg-card px-3 text-sm" value={review} onChange={(e) => nav({ search: { level, page: 0, review: e.target.value, from, to, flagged } })}>
          <option value="ALL">Any decision</option>{Object.entries(REVIEW_TEXT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <div className="ml-auto"><ExportButtons size="default" table={exportTable} /></div>
      </div>
      <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="border-b bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr><th className="px-4 py-2.5">Risk</th><th className="px-2">Score</th><th className="px-2">Order</th><th className="px-2">Customer</th><th className="px-2">Location</th><th className="px-2">Payment</th><th className="px-2">SKU × Qty</th><th className="px-2">Decision</th><th className="px-4">Received</th></tr>
          </thead>
          <tbody>
            {data?.rows.map((o) => (
              <tr key={o.id} className="border-b last:border-0 hover:bg-muted/40">
                <td className="px-4 py-2"><RiskBadge level={o.risk_level} short /></td>
                <td className="px-2 font-mono">{o.risk_score}</td>
                <td className="px-2 font-mono text-xs"><Link to="/orders/$id" params={{ id: o.id }} className="text-primary hover:underline">{o.order_number}</Link><div className="text-[10px] text-muted-foreground">{o.marketplace}{o.cluster_id ? " · grouped" : ""}</div></td>
                <td className="px-2">{o.customer_name ?? "—"}</td>
                <td className="px-2 text-muted-foreground">{o.city}, {o.pincode}</td>
                <td className="px-2 text-xs">{o.payment}</td>
                <td className="px-2 text-xs">{o.sku} × {o.quantity}</td>
                <td className="px-2 text-xs">{REVIEW_TEXT[o.review_status] ?? o.review_status}</td>
                <td className="px-4 text-xs text-muted-foreground">{fmtIST(o.created_at)}</td>
              </tr>
            ))}
            {!isLoading && !data?.rows.length && <tr><td colSpan={9} className="py-12 text-center text-muted-foreground">No orders found.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="mt-4 flex items-center justify-end gap-2 text-sm">
        <span className="text-muted-foreground">Page {page + 1} of {pages}</span>
        <Button variant="outline" size="sm" disabled={page === 0} onClick={() => nav({ search: { level, review, from, to, flagged, page: page - 1 } })}>Previous</Button>
        <Button variant="outline" size="sm" disabled={page + 1 >= pages} onClick={() => nav({ search: { level, review, from, to, flagged, page: page + 1 } })}>Next</Button>
      </div>
    </>
  );
}
