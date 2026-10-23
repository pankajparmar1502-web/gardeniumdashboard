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
import { dispatchDate } from "@/lib/dispatch-report";
import { Input } from "@/components/ui/input";
import { returnsQuery } from "@/lib/returns-query";
import { activeOrderIds } from "@/lib/returns";

const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

export const Route = createFileRoute("/_authenticated/dashboard")({
  component: Dashboard,
  head: () => ({ meta: [{ title: "Dashboard — Dispatch Desk" }, { name: "description", content: "Today's dispatch risk and Google Drive processing status." }, { property: "og:title", content: "Dashboard — Dispatch Desk" }, { property: "og:description", content: "Today's dispatch risk and Google Drive processing status." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
});

async function count(q: any) { const { count } = await q; return count ?? 0; }

function Dashboard() {
  const { isAdmin } = useAuth();
  const qc = useQueryClient();
  const run = useServerFn(syncDrive);
  const [busy, setBusy] = useState(false);
  const [day, setDay] = useState(todayIST);
  const [dayTo, setDayTo] = useState(todayIST);
  const t0 = todayIST();
  const shift = (n: number) => new Date(Date.parse(t0) + n * 864e5).toISOString().slice(0, 10);
  const presets: [string, string, string][] = [["Today", t0, t0], ["Yesterday", shift(-1), shift(-1)], ["Last 7 days", shift(-6), t0], ["This month", t0.slice(0, 8) + "01", t0]];
  const { data } = useQuery({
    queryKey: ["dashboard", day, dayTo],
    queryFn: async () => {
      const f = () => supabase.from("source_files").select("id", { count: "exact", head: true }).eq("source", "drive");
      const all: any[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from("orders").select("id, order_number, customer_name, city, pincode, payment, amount, risk_score, risk_level, review_status, cluster_id, extraction_status, drive_path, drive_year, drive_month, drive_platform, marketplace, firm, sku").range(from, from + 999);
        if (error) throw error;
        all.push(...(data ?? []));
        if (!data || data.length < 1000) break;
      }
      const [settings, processed, failed, dup, ex] = await Promise.all([
        supabase.from("app_settings").select("*").eq("id", 1).maybeSingle(),
        count(f().eq("status", "PROCESSED")), count(f().eq("status", "FAILED")), count(f().eq("status", "DUPLICATE")),
        supabase.from("order_exclusions").select("order_id").is("restored_at", null),
      ]);
      if (ex.error) throw ex.error;
      const returns = await qc.fetchQuery(returnsQuery);
      const excluded = activeOrderIds(ex.data ?? [], returns);
      const rows = all.filter((o) => { const d = dispatchDate(o as any); return !excluded.has(o.id) && !!d && d >= day && d <= dayTo; });
      const by = (l: string) => rows.filter((o) => o.risk_level === l).length;
      const flagged = rows.filter((o) => (o.risk_level === "RED" || o.risk_level === "YELLOW") && o.review_status === "PENDING");
      const clusterIds = [...new Set(rows.map((o) => o.cluster_id).filter(Boolean))];
      const clusters = clusterIds.length ? (await supabase.from("clusters").select("*").in("id", clusterIds.slice(0, 200)).neq("risk_level", "GREEN").order("max_score", { ascending: false }).limit(6)).data ?? [] : [];
      const platforms: Record<string, number> = {};
      for (const o of rows) { const k = o.drive_platform || o.marketplace || "Other"; platforms[k] = (platforms[k] ?? 0) + 1; }
      return {
        s: settings.data, red: by("RED"), yellow: by("YELLOW"), green: by("GREEN"), pending: flagged.length, processed, failed, dup,
        top: [...flagged].sort((a, b) => (b.risk_score ?? 0) - (a.risk_score ?? 0)).slice(0, 12), clusters,
        total: rows.length, cod: rows.filter((o) => /cod/i.test(o.payment ?? "")).length,
        revenue: rows.reduce((a, o) => a + Number(o.amount ?? 0), 0), platforms,
        exReview: rows.filter((o) => o.extraction_status === "EXTRACTION_REVIEW_REQUIRED").length, exIssues: 0,
      };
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
        subtitle={<>Last Drive sync: <b className="text-foreground">{fmtIST(s?.drive_last_sync_at)}</b> IST · Auto sync daily at 11:30 AM & 2:00 PM IST</>}
        actions={<div className="flex flex-wrap items-center gap-2"><span className="text-sm text-muted-foreground">Dispatch date</span>{presets.map(([l, a, b]) => <Button key={l} size="sm" variant={day === a && dayTo === b ? "default" : "outline"} onClick={() => { setDay(a); setDayTo(b); }}>{l}</Button>)}<Input type="date" value={day} onChange={(e) => { const v = e.target.value || todayIST(); setDay(v); setDayTo(v); }} className="w-40" />{isAdmin && <Button onClick={doRun} disabled={busy}><RefreshCw className={busy ? "h-4 w-4 animate-spin" : "h-4 w-4"} />{busy ? "Syncing…" : "Sync from Drive now"}</Button>}</div>}
      />

      {s?.drive_last_error && (
        <div className="mb-6 flex gap-3 rounded-lg border border-risk-red/40 bg-risk-red-soft p-4 text-sm">
          <AlertTriangle className="h-5 w-5 shrink-0 text-risk-red" />
          <div><div className="font-semibold text-risk-red">Google Drive sync failed</div><div className="mt-1 text-foreground/80">{s.drive_last_error}</div></div>
        </div>
      )}

      {!!((data?.exReview ?? 0) + (data?.exIssues ?? 0)) && (
        <Link to="/extraction" className="mb-6 flex items-center justify-between rounded-lg border border-risk-yellow/40 bg-risk-yellow-soft p-4 text-sm hover:border-risk-yellow">
          <span><b>Reading problems:</b> {data?.exReview} order(s) in this dispatch need extraction review. These are separate from risk.</span>
          <span className="text-primary">Open →</span>
        </Link>
      )}

      <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-lg border bg-card p-5"><div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Dispatch orders</div><div className="mt-2 font-mono text-3xl font-semibold">{data?.total ?? "—"}</div><div className="mt-1 text-xs text-muted-foreground">{Object.entries(data?.platforms ?? {}).map(([k, v]) => `${k} ${v}`).join(" · ") || "no orders in this date's folders"}</div></div>
        <div className="rounded-lg border bg-card p-5"><div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">COD / Prepaid</div><div className="mt-2 font-mono text-3xl font-semibold">{data ? `${data.cod} / ${data.total - data.cod}` : "—"}</div></div>
        <div className="rounded-lg border bg-card p-5 xl:col-span-2"><div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Order value</div><div className="mt-2 font-mono text-3xl font-semibold">{data ? `₹${data.revenue.toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : "—"}</div><div className="mt-1 text-xs text-muted-foreground">cancelled / excluded orders not counted</div></div>
      </div>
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
              <thead className="border-b text-left text-xs text-muted-foreground"><tr>{["Risk", "Seller Account", "SKU", "Order Number", "Customer", "City / Pincode", "Payment", "Score"].map((label) => <th key={label} className="px-2 py-2">{label}</th>)}</tr></thead>
              <tbody>
                {data?.top.map((o) => (
                  <tr key={o.id} className="border-b last:border-0 hover:bg-muted/50">
                    <td className="px-5 py-2.5"><RiskBadge level={o.risk_level} short /></td>
                    <td className="px-2 py-2.5 text-xs"><span className="inline-block max-w-48 rounded bg-accent px-2 py-1 text-accent-foreground">{o.firm || "—"}</span></td>
                    <td className="px-2 py-2.5 font-mono text-xs text-foreground">{o.sku || "—"}</td>
                    <td className="px-2 py-2.5 font-mono text-xs"><Link to="/orders/$id" params={{ id: o.id }} className="hover:underline">{o.order_number}</Link></td>
                    <td className="px-2 py-2.5">{o.customer_name ?? "—"}</td>
                    <td className="px-2 py-2.5 text-muted-foreground">{o.city} {o.pincode}</td>
                    <td className="px-2 py-2.5 text-xs">{o.payment}</td>
                    <td className="px-5 py-2.5 text-right font-mono">{o.risk_score}</td>
                  </tr>
                ))}
                {data && !data.top.length && <tr><td colSpan={8} className="px-5 py-10 text-center text-muted-foreground">No flagged orders waiting for review.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-lg border bg-card">
          <div className="flex items-center gap-2 border-b px-5 py-3"><Folder className="h-4 w-4" /><h2 className="font-semibold">Google Drive processing</h2></div>
          <dl className="divide-y text-sm">
            <Row k="Root folder" v={<span className="font-mono text-xs">{s?.drive_root_folder}</span>} />
            <Row k="Last Drive sync" v={fmtIST(s?.drive_last_sync_at)} />
            <Row k="Daily Drive sync" v="11:30 AM & 2:00 PM IST" />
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

function Stat({ label, value, tone, bar, to }: { label: string; value?: number | undefined; tone: string; bar: string; to: string }) {
  return (
    <Link to="/orders" search={{ level: to }} className="relative overflow-hidden rounded-lg border bg-card p-5 hover:border-ring">
      <span className={`absolute inset-y-0 left-0 w-1 ${bar}`} />
      <div className={`text-xs font-semibold tracking-wide ${tone}`}>{label}</div>
      <div className="mt-2 font-mono text-3xl font-semibold">{value ?? "—"}</div>
      <div className="mt-1 text-xs text-muted-foreground">orders in this dispatch</div>
    </Link>
  );
}
function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="flex items-center justify-between px-5 py-2.5"><dt className="text-muted-foreground">{k}</dt><dd>{v}</dd></div>;
}
export { REVIEW_TEXT };
