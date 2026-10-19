import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Folder, RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app-shell";
import { RiskBadge, fmtIST, REVIEW_TEXT } from "@/components/risk";
import { Button } from "@/components/ui/button";
import { syncDrive } from "@/lib/api.functions";
import { useAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/_authenticated/dashboard")({
  component: Dashboard,
  head: () => ({ meta: [{ title: "Dashboard — Dispatch Desk" }, { name: "description", content: "Today's flagged orders and Google Drive processing status." }, { property: "og:title", content: "Dashboard — Dispatch Desk" }, { property: "og:description", content: "Today's flagged orders and Google Drive processing status." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
});

async function count(q: any) { const { count } = await q; return count ?? 0; }

function Dashboard() {
  const { isAdmin } = useAuth();
  const qc = useQueryClient();
  const run = useServerFn(syncDrive);
  const [busy, setBusy] = useState(false);
  const { data } = useQuery({
    queryKey: ["dashboard"],
    queryFn: async () => {
      const o = () => supabase.from("orders").select("id", { count: "exact", head: true });
      const f = () => supabase.from("source_files").select("id", { count: "exact", head: true }).eq("source", "drive");
      const [settings, red, yellow, green, pending, processed, failed, dup, top, clusters, exReview, exIssues] = await Promise.all([
        supabase.from("app_settings").select("*").eq("id", 1).maybeSingle(),
        count(o().eq("risk_level", "RED")), count(o().eq("risk_level", "YELLOW")), count(o().eq("risk_level", "GREEN")),
        count(o().in("risk_level", ["RED", "YELLOW"]).eq("review_status", "PENDING")),
        count(f().eq("status", "PROCESSED")), count(f().eq("status", "FAILED")), count(f().eq("status", "DUPLICATE")),
        supabase.from("orders").select("id, order_number, customer_name, city, pincode, payment, risk_score, risk_level, review_status, cluster_id").in("risk_level", ["RED", "YELLOW"]).eq("review_status", "PENDING").order("risk_score", { ascending: false }).limit(12),
        supabase.from("clusters").select("*").neq("risk_level", "GREEN").order("max_score", { ascending: false }).limit(6),
        count(o().eq("extraction_status", "EXTRACTION_REVIEW_REQUIRED")),
        count(supabase.from("extraction_issues").select("id", { count: "exact", head: true }).eq("resolved", false)),
      ]);
      return { s: settings.data, red, yellow, green, pending, processed, failed, dup, top: top.data ?? [], clusters: clusters.data ?? [], exReview, exIssues };
    },
  });

  const doRun = async () => {
    setBusy(true);
    try {
      let files = 0, orders = 0;
      for (let round = 0; round < 40; round++) {
        const r = await run();
        if (!r.ok) { toast.error(r.message ?? "Drive sync failed"); return; }
        files += r.files_processed ?? 0;
        orders += r.orders_new ?? 0;
        if (r.errors?.[0]) toast.warning(r.errors[0]);
        if (!r.driveRemaining) { toast.success(`Drive sync done: ${files} PDFs, ${orders} new orders`); break; }
      }
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); qc.invalidateQueries(); }
  };

  const s = data?.s;
  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle={<>Last Drive sync: <b className="text-foreground">{fmtIST(s?.drive_last_sync_at)}</b> IST · Daily sync at 11:15 AM IST · 11:30 AM update pending</>}
        actions={isAdmin && <Button onClick={doRun} disabled={busy}><RefreshCw className={busy ? "h-4 w-4 animate-spin" : "h-4 w-4"} />{busy ? "Syncing…" : "Sync from Drive now"}</Button>}
      />

      {s?.drive_last_error && (
        <div className="mb-6 flex gap-3 rounded-lg border border-risk-red/40 bg-risk-red-soft p-4 text-sm">
          <AlertTriangle className="h-5 w-5 shrink-0 text-risk-red" />
          <div><div className="font-semibold text-risk-red">Google Drive sync failed</div><div className="mt-1 text-foreground/80">{s.drive_last_error}</div></div>
        </div>
      )}

      {!!((data?.exReview ?? 0) + (data?.exIssues ?? 0)) && (
        <Link to="/extraction" className="mb-6 flex items-center justify-between rounded-lg border border-risk-yellow/40 bg-risk-yellow-soft p-4 text-sm hover:border-risk-yellow">
          <span><b>Reading problems:</b> {data?.exReview} order(s) need extraction review · {data?.exIssues} unreadable page(s). These are separate from risk.</span>
          <span className="text-primary">Open →</span>
        </Link>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat to="RED" label="HIGH RISK - MANUAL REVIEW" value={data?.red} tone="text-risk-red" bar="bg-risk-red" />
        <Stat to="YELLOW" label="REVIEW" value={data?.yellow} tone="text-risk-yellow" bar="bg-risk-yellow" />
        <Stat to="ALL" label="NORMAL" value={data?.green} tone="text-risk-green" bar="bg-risk-green" />
        <div className="rounded-lg border bg-card p-5"><div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Awaiting decision</div><div className="mt-2 font-mono text-3xl font-semibold">{data?.pending ?? "—"}</div><div className="mt-1 text-xs text-muted-foreground">flagged, not yet reviewed</div></div>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <section className="rounded-lg border bg-card xl:col-span-2">
          <div className="flex items-center justify-between border-b px-5 py-3"><h2 className="font-semibold">Review before dispatch</h2><Link to="/orders" search={{ level: "RED" }} className="text-sm text-primary hover:underline">See all</Link></div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <tbody>
                {data?.top.map((o) => (
                  <tr key={o.id} className="border-b last:border-0 hover:bg-muted/50">
                    <td className="px-5 py-2.5"><RiskBadge level={o.risk_level} short /></td>
                    <td className="px-2 py-2.5 font-mono text-xs"><Link to="/orders/$id" params={{ id: o.id }} className="hover:underline">{o.order_number}</Link></td>
                    <td className="px-2 py-2.5">{o.customer_name ?? "—"}</td>
                    <td className="px-2 py-2.5 text-muted-foreground">{o.city} {o.pincode}</td>
                    <td className="px-2 py-2.5 text-xs">{o.payment}</td>
                    <td className="px-5 py-2.5 text-right font-mono">{o.risk_score}</td>
                  </tr>
                ))}
                {data && !data.top.length && <tr><td className="px-5 py-10 text-center text-muted-foreground">No flagged orders waiting for review.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-lg border bg-card">
          <div className="flex items-center gap-2 border-b px-5 py-3"><Folder className="h-4 w-4" /><h2 className="font-semibold">Google Drive processing</h2></div>
          <dl className="divide-y text-sm">
            <Row k="Root folder" v={<span className="font-mono text-xs">{s?.drive_root_folder}</span>} />
            <Row k="Last Drive sync" v={fmtIST(s?.drive_last_sync_at)} />
            <Row k="Daily Drive sync" v="11:15 AM IST" />
            <Row k="PDFs processed" v={<span className="font-mono text-risk-green">{data?.processed ?? "—"}</span>} />
            <Row k="PDFs failed" v={<span className="font-mono text-risk-red">{data?.failed ?? "—"}</span>} />
            <Row k="Duplicate PDFs ignored" v={<span className="font-mono">{data?.dup ?? "—"}</span>} />
          </dl>
        </section>
      </div>

      <section className="mt-6 rounded-lg border bg-card">
        <div className="border-b px-5 py-3"><h2 className="font-semibold">Related order groups</h2></div>
        <div className="grid gap-px bg-border sm:grid-cols-2 xl:grid-cols-3">
          {data?.clusters.map((c) => (
            <Link key={c.id} to="/clusters/$id" params={{ id: c.id }} className="bg-card p-4 hover:bg-muted/50">
              <div className="flex items-center justify-between"><RiskBadge level={c.risk_level} short /><span className="font-mono text-xs text-muted-foreground">{c.order_count} orders</span></div>
              <div className="mt-2 text-sm">{c.summary}</div>
            </Link>
          ))}
          {data && !data.clusters.length && <div className="bg-card p-6 text-sm text-muted-foreground">No related order groups flagged.</div>}
        </div>
      </section>
    </>
  );
}

function Stat({ label, value, tone, bar, to }: { label: string; value?: number; tone: string; bar: string; to: string }) {
  return (
    <Link to="/orders" search={{ level: to }} className="relative overflow-hidden rounded-lg border bg-card p-5 hover:border-ring">
      <span className={`absolute inset-y-0 left-0 w-1 ${bar}`} />
      <div className={`text-xs font-semibold tracking-wide ${tone}`}>{label}</div>
      <div className="mt-2 font-mono text-3xl font-semibold">{value ?? "—"}</div>
      <div className="mt-1 text-xs text-muted-foreground">orders in comparison window</div>
    </Link>
  );
}
function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="flex items-center justify-between px-5 py-2.5"><dt className="text-muted-foreground">{k}</dt><dd>{v}</dd></div>;
}
export { REVIEW_TEXT };
