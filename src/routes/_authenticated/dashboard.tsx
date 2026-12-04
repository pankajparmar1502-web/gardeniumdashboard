import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Fragment, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { AlertTriangle, Folder, RefreshCw, Undo2, Ban, TicketPlus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { RiskBadge, fmtIST, REVIEW_TEXT } from "@/components/risk";
import { Button } from "@/components/ui/button";
import { syncDrive } from "@/lib/api.functions";
import { OrderTicketDialog, TicketsTab, ticketsQuery } from "@/components/tickets-tab";
import { useAuth } from "@/hooks/use-auth";
import { dispatchDate, platformOf } from "@/lib/dispatch-report";
import { Input } from "@/components/ui/input";
import { returnsQuery } from "@/lib/returns-query";
import { activeOrderIds } from "@/lib/returns";
import { expandParcels, parcelAwbMap } from "@/lib/parcels";
import { groupRelated, inRange, istDate, riskRows, sharePercents, tally } from "@/lib/dashboard-stats";
import { duplicateGroups, duplicateRiskResolver, type ParcelLabel } from "@/lib/duplicate-orders";
import { ticketRiskResolver } from "@/lib/suspicious-tickets";
import { DuplicateOrders } from "@/components/duplicate-orders";
import { dispatchScope, orderScopeFilter } from "@/lib/dispatch-scope";
import { readAllPages } from "@/lib/paged-read";
import { parcelLabelsQuery } from "@/lib/parcel-labels-query";

const todayIST = () => istDate(new Date().toISOString()) ?? "";

export const Route = createFileRoute("/_authenticated/dashboard")({
  component: Dashboard,
  head: () => ({ meta: [{ title: "Dashboard — Gardenium Dispatch Desk" }, { name: "description", content: "Daily dispatch orders, risk mix, returns, cancellations and Drive sync status." }, { property: "og:title", content: "Dashboard — Gardenium Dispatch Desk" }, { property: "og:description", content: "Daily dispatch orders, risk mix, returns, cancellations and Drive sync status." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
});

async function count(q: any) { const { count } = await q; return count ?? 0; }
const ORDER_COLS = "id, order_number, awb, customer_name, city, pincode, payment, amount, risk_score, risk_level, review_status, review_note, ticket_id, ticket_status, ticket_issue, reviewed_at, cluster_id, address_norm, extraction_status, drive_path, drive_year, drive_month, drive_platform, marketplace, firm, seller_gstin, sku";

function Dashboard() {
  const { isAdmin } = useAuth();
  const qc = useQueryClient();
  const run = useServerFn(syncDrive);
  const [busy, setBusy] = useState(false);
  const [day, setDay] = useState(todayIST);
  const [dayTo, setDayTo] = useState(todayIST);
  const t0 = todayIST();
  const shift = (n: number) => new Date(Date.parse(t0) + n * 864e5).toISOString().slice(0, 10);
  const presets: [string, string, string][] = [["Today", t0, t0], ["Yesterday", shift(-1), shift(-1)], ["Last 7 days", shift(-6), t0], ["This month", t0.slice(0, 8) + "01", t0], ["Till date", "2020-01-01", t0]];
  const { data, error } = useQuery({
    queryKey: ["dashboard", day, dayTo],
    queryFn: async () => {
      const f = () => supabase.from("source_files").select("id", { count: "exact", head: true }).eq("source", "drive");
      const scope = dispatchScope(day, dayTo);
      const readOrders = async () => {
        // Retain the full-history behaviour for long ranges (including Till date).
        const all: any[] = [];
        for (let from = 0; ; from += 1000) {
          const query = supabase.from("orders").select(ORDER_COLS);
          const { data, error } = await (scope ? query.or(orderScopeFilter(scope)) : query).range(from, from + 999);
          if (error) throw error;
          all.push(...(data ?? []));
          if (!data || data.length < 1000) break;
        }
        return all;
      };
      const readLabels = () => readAllPages<ParcelLabel>((from, to) => {
        const query = supabase.from("order_parcel_labels").select("*", { count: "exact" });
        return (scope ? query.filter("drive_path", "match", scope.datedFolder) : query).order("id").range(from, to);
      });
      // Independent reads no longer wait behind the entire orders history.
      const [all, [settings, processed, failed, dup, ex], returns, labels, allAwbs, tickets] = await Promise.all([
        readOrders(),
        Promise.all([
          supabase.from("app_settings").select("*").eq("id", 1).maybeSingle(),
          count(f().eq("status", "PROCESSED")), count(f().eq("status", "FAILED")), count(f().eq("status", "DUPLICATE")),
          // Deliberately unchanged: fixing the existing first-1000 behaviour is not Phase 1.
          supabase.from("order_exclusions").select("order_id, created_at").is("restored_at", null),
        ]),
        qc.fetchQuery(returnsQuery),
        readLabels(),
        // AWBs can occur on different dates: parcel expansion still uses the complete history.
        scope ? qc.fetchQuery(parcelLabelsQuery) : null,
        qc.fetchQuery(ticketsQuery),
      ]);
      if (ex.error) throw ex.error;
      const excluded = activeOrderIds(ex.data ?? [], []);
      // Each distinct tracking ID is one dispatched order; a return removes only its own parcel.
      const live = expandParcels(all, parcelAwbMap(allAwbs ?? labels), returns).map((o) => ({ ...o, d: dispatchDate(o) })).filter((o) => !excluded.has(o.id) && o.d);
      const dupGroups = duplicateGroups(labels, day, dayTo);
      // Duplicate orders count as high risk until their ticket is raised.
      const rows = live.filter((o) => inRange(o.d, day, dayTo)).map(duplicateRiskResolver(dupGroups)).map(ticketRiskResolver(tickets));
      const by = (l: string) => rows.filter((o) => o.risk_level === l).length;
      const flagged = rows.filter((o) => o.risk_level === "RED" || o.risk_level === "YELLOW");
      const clusterIds = [...new Set(rows.map((o) => o.cluster_id).filter(Boolean))];
      const clusters = clusterIds.length ? (await supabase.from("clusters").select("*").in("id", clusterIds.slice(0, 200)).neq("risk_level", "GREEN").order("max_score", { ascending: false }).limit(6)).data ?? [] : [];
      return {
        s: settings.data, rows, duplicateGroups: dupGroups, red: by("RED"), yellow: by("YELLOW"), green: by("GREEN"), processed, failed, dup,
        top: topGroups(flagged, 12), flaggedCount: flagged.length, clusters,
        total: rows.length, cod: rows.filter((o) => /cod/i.test(o.payment ?? "")).length,
        revenue: rows.reduce((a, o) => a + Number(o.amount ?? 0), 0),
        platforms: tally(rows, (o) => platformOf(o)),
        returns: returns.filter((r) => inRange(istDate(r.returned_at), day, dayTo)),
        cancels: (ex.data ?? []).filter((e) => inRange(istDate(e.created_at), day, dayTo)).length,
        exReview: rows.filter((o) => o.extraction_status === "EXTRACTION_REVIEW_REQUIRED").length,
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
  const rto = data?.returns.filter((r) => r.return_type === "RTO").length ?? 0;
  return (
    <>
      <div className="mb-6 flex flex-wrap items-center gap-2 rounded-lg border bg-card px-4 py-3">
        <h1 className="mr-2 text-lg font-semibold tracking-tight">Dashboard</h1>
        <div className="flex flex-wrap items-center gap-1.5">
          {presets.map(([l, a, b]) => <Button key={l} size="sm" variant={day === a && dayTo === b ? "default" : "outline"} onClick={() => { setDay(a); setDayTo(b); }}>{l}</Button>)}
          <Input type="date" aria-label="Dispatch date" value={day} onChange={(e) => { const v = e.target.value || todayIST(); setDay(v); setDayTo(v); }} className="h-8 w-36" />
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <span className="text-xs text-muted-foreground">Last Drive sync <b className="text-foreground">{fmtIST(s?.drive_last_sync_at)}</b> IST</span>
          {isAdmin && <Button size="sm" onClick={doRun} disabled={busy}><RefreshCw className={busy ? "h-4 w-4 animate-spin" : "h-4 w-4"} />{busy ? "Syncing…" : "Sync now"}</Button>}
        </div>
      </div>

      {error && <div className="mb-6 rounded-lg border border-risk-red/40 bg-risk-red-soft p-4 text-sm text-risk-red">Could not load dashboard: {(error as Error).message}</div>}

      {s?.drive_last_error && (
        <div className="mb-6 flex gap-3 rounded-lg border border-risk-red/40 bg-risk-red-soft p-4 text-sm">
          <AlertTriangle className="h-5 w-5 shrink-0 text-risk-red" />
          <div><div className="font-semibold text-risk-red">Google Drive sync failed</div><div className="mt-1 text-foreground/80">{s.drive_last_error}</div></div>
        </div>
      )}

      {!!data?.exReview && (
        <Link to="/extraction" className="mb-6 flex items-center justify-between rounded-lg border border-risk-yellow/40 bg-risk-yellow-soft p-4 text-sm hover:border-risk-yellow">
          <span><b>Reading problems:</b> {data.exReview} order(s) in this dispatch need extraction review. These are separate from risk.</span>
          <span className="text-primary">Open →</span>
        </Link>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 2xl:grid-cols-5">
        <Card label="Total orders" value={data?.total} sub={Object.entries(data?.platforms ?? {}).map(([k, v]) => `${k} ${v}`).join(" · ") || "no orders in these folders"} />
        <Card label="COD / Prepaid" value={data ? `${data.cod} / ${data.total - data.cod}` : undefined} />
        <Card label="Order value" value={data ? `₹${data.revenue.toLocaleString("en-IN", { maximumFractionDigits: 0 })}` : undefined} sub="cancelled & returned not counted" />
        <Card label="Returns" icon={<Undo2 className="h-3.5 w-3.5" />} value={data?.returns.length} sub={data ? `RTO ${rto} · Customer ${data.returns.length - rto}` : undefined} />
        <Card label="Cancel / NSZ" icon={<Ban className="h-3.5 w-3.5" />} value={data?.cancels} sub="marked in this period" className="col-span-2 md:col-span-1" />
      </div>

      <RiskSection rows={data?.rows ?? []} loading={!data} />
      <DuplicateOrders groups={data?.duplicateGroups ?? []} orders={data?.rows ?? []} loading={!data} />
      <DecisionTabs rows={data?.rows ?? []} />

      <section className="mt-6 rounded-lg border bg-card">
        <div className="flex items-center justify-between border-b px-4 py-3 md:px-5"><h2 className="font-semibold">Review before dispatch {data && <span className="ml-1 rounded-full bg-risk-red-soft px-2 py-0.5 text-xs text-risk-red">{data.flaggedCount}</span>}</h2><Link to="/orders" search={{ level: "ALL", flagged: true, from: day, to: dayTo }} className="text-sm text-primary hover:underline">See all</Link></div>
        {data && <OrderTable rows={data.top} empty="No flagged orders waiting for review." />}
      </section>

      <div className="mt-6">
        <section className="rounded-lg border bg-card">
          <div className="flex items-center gap-2 border-b px-5 py-3"><Folder className="h-4 w-4" /><h2 className="font-semibold">Google Drive processing</h2></div>
          <dl className="divide-y text-sm">
            <Row k="Root folder" v={<span className="font-mono text-xs">{s?.drive_root_folder}</span>} />
            <Row k="Last Drive sync" v={fmtIST(s?.drive_last_sync_at)} />
            <Row k="Drive sync" v="Manual only" />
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

function Card({ label, value, sub, icon, className = "" }: { label: string; value?: ReactNode; sub?: ReactNode; icon?: ReactNode; className?: string }) {
  return (
    <div className={`rounded-lg border bg-card p-3 md:p-5 ${className}`}>
      <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground md:text-xs">{icon}{label}</div>
      <div className="mt-1.5 whitespace-nowrap font-mono text-2xl font-semibold md:mt-2">{value ?? "—"}</div>
      {sub && <div className="mt-1 truncate text-[11px] text-muted-foreground md:text-xs">{sub}</div>}
    </div>
  );
}

function topGroups(rows: any[], limit: number) {
  const out: any[] = [];
  for (const g of groupRelated(rows)) { if (out.length >= limit) break; out.push(...g.map((x) => x.row)); }
  return out;
}

function OrderTable({ rows, empty }: { rows: any[]; empty: string }) {
  const [ticketOrder, setTicketOrder] = useState<any | null>(null);
  if (!rows.length) return <div className="px-5 py-10 text-center text-sm text-muted-foreground">{empty}</div>;
  const groups = groupRelated(rows);
  const items = groups.flat();
  const tag = (x: { row: { duplicate?: boolean } }) => x.row.duplicate ? <span className="ml-1 rounded bg-risk-red-soft px-1.5 py-0.5 text-[10px] font-medium text-risk-red">Duplicate</span> : null;
  return (
    <>
      <div className="hidden max-h-[480px] overflow-auto md:block">
        <table className="w-full text-sm">
          <thead className="sticky top-0 border-b bg-card text-left text-xs text-muted-foreground"><tr>{["Risk", "Seller Account", "Platform", "SKU", "Order Number", "Customer", "City / Pincode", "Payment", "Score", "Ticket"].map((label) => <th key={label} className="px-2 py-2 first:pl-5">{label}</th>)}</tr></thead>
          <tbody>
            {items.map((x) => { const o = x.row; return (<Fragment key={o.parcel_key ?? o.id}>
              {x.size > 1 && x.first && <tr className="border-l-4 border-l-risk-yellow bg-risk-yellow-soft/60"><td colSpan={10} className="px-5 py-1.5"><span className="text-xs font-medium">Same customer / address · {x.size} orders</span></td></tr>}
              <tr className={`hover:bg-muted/50 ${x.size > 1 ? "border-l-4 border-l-risk-yellow bg-risk-yellow-soft/30" : ""} border-b last:border-b-0`}>
                <td className="whitespace-nowrap px-5 py-2.5"><RiskBadge level={o.risk_level} short />{tag(x)}</td>
                <td className="px-2 py-2.5 text-xs"><span className="inline-block max-w-48 rounded bg-accent px-2 py-1 text-accent-foreground">{o.firm || "—"}</span></td>
                <td className="px-2 py-2.5 text-xs font-medium">{platformOf(o)}</td>
                <td className="whitespace-nowrap px-2 py-2.5 font-mono text-xs">{o.sku || "—"}</td>
                <td className="px-2 py-2.5 font-mono text-xs"><Link to="/orders/$id" params={{ id: o.id }} className="hover:underline">{o.order_number}</Link></td>
                <td className="px-2 py-2.5">{o.customer_name ?? "—"}</td>
                <td className="px-2 py-2.5 text-muted-foreground">{o.city} {o.pincode}</td>
                <td className="px-2 py-2.5 text-xs">{o.payment}</td>
                <td className="px-5 py-2.5 text-right font-mono">{o.risk_score}</td>
                <td className="px-2 py-2.5"><Button size="sm" variant="outline" aria-label={`Ticket for ${o.order_number}`} onClick={() => setTicketOrder(o)}><TicketPlus className="h-4 w-4" />Ticket</Button></td>
              </tr>
            </Fragment>); })}
          </tbody>
        </table>
      </div>
      <div className="max-h-[480px] divide-y overflow-auto md:hidden">
        {items.map((x) => { const o = x.row; return (<Fragment key={o.parcel_key ?? o.id}>
          {x.size > 1 && x.first && <div className="border-l-4 border-l-risk-yellow bg-risk-yellow-soft/60 px-4 py-2"><span className="text-xs font-medium">Same customer / address · {x.size} orders</span></div>}
          <Link to="/orders/$id" params={{ id: o.id }} className={`block px-4 py-3 active:bg-muted/50 ${x.size > 1 ? "border-l-4 border-l-risk-yellow bg-risk-yellow-soft/30" : ""}`}>
            <div className="flex items-center justify-between gap-2"><span><RiskBadge level={o.risk_level} short />{tag(x)}</span><span className="font-mono text-xs text-muted-foreground">Score {o.risk_score}</span></div>
            <div className="mt-2 font-mono text-sm font-medium">{o.sku || "—"}</div>
            <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground"><span className="text-accent-foreground">{o.firm || "—"}</span><span className="font-medium text-foreground">{platformOf(o)}</span><span className="font-mono">{o.order_number}</span><span>{o.payment}</span></div>
            <div className="mt-1 text-xs">{o.customer_name ?? "—"} · <span className="text-muted-foreground">{o.city} {o.pincode}</span></div>
          </Link>
          <div className="px-4 pb-3"><Button size="sm" variant="outline" aria-label={`Ticket for ${o.order_number}`} onClick={() => setTicketOrder(o)}><TicketPlus className="h-4 w-4" />Ticket</Button></div>
        </Fragment>); })}
      </div>
      <OrderTicketDialog order={ticketOrder} orders={rows} onClose={() => setTicketOrder(null)} />
    </>
  );
}

const RISK_PARTS = [
  { level: "RED", label: "HIGH RISK - MANUAL REVIEW", bar: "bg-risk-red", tone: "text-risk-red", ring: "border-risk-red" },
  { level: "YELLOW", label: "REVIEW", bar: "bg-risk-yellow", tone: "text-risk-yellow", ring: "border-risk-yellow" },
  { level: "GREEN", label: "NORMAL", bar: "bg-risk-green", tone: "text-risk-green", ring: "border-risk-green" },
] as const;

const isPending = (o: any) => !o.review_status || o.review_status === "PENDING";

function RiskSection({ rows, loading }: { rows: any[]; loading: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const parts = RISK_PARTS;
  const pick = (level: string) => riskRows(rows, level);
  const counts = parts.map((x) => pick(x.level).length);
  const pcts = sharePercents(counts);
  const sel = parts.find((x) => x.level === open);
  return (
    <section className="rounded-lg border bg-card p-4 md:p-5">
      <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">Risk mix</h2><span className="text-xs text-muted-foreground">advisory only · staff decide</span></div>
      <div className="flex h-4 overflow-hidden rounded-full bg-muted">
        {!loading && parts.map((x, i) => (counts[i] ?? 0) > 0 && <div key={x.level} className={x.bar} style={{ width: `${pcts[i] ?? 0}%` }} />)}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {parts.map((x, i) => (
          <Button key={x.level} type="button" variant="outline" aria-expanded={open === x.level} onClick={() => setOpen(open === x.level ? null : x.level)} className={`block h-auto whitespace-normal rounded-lg border-2 bg-card p-4 text-left transition hover:bg-muted/50 ${open === x.level ? x.ring : "border-border"}`}>
            <div className={`flex items-center gap-2 text-xs font-semibold ${x.tone}`}><span className={`h-2.5 w-2.5 rounded-full ${x.bar}`} />{x.label}</div>
            <div className="mt-2 font-mono text-3xl font-semibold">{loading ? "—" : counts[i]}</div>
            <div className="mt-1 text-xs text-muted-foreground">{loading ? "" : `${pcts[i]}% · click to ${open === x.level ? "hide" : "view"} orders`}</div>
          </Button>
        ))}
      </div>
      {sel && (
        <div className="mt-4 rounded-lg border">
          <div className={`border-b px-4 py-2 text-sm font-semibold ${sel.tone}`}>{sel.label} orders</div>
          <OrderTable rows={pick(sel.level).sort((a, b) => (b.risk_score ?? 0) - (a.risk_score ?? 0))} empty="No orders in this card." />
        </div>
      )}
    </section>
  );
}

const DECISION_TABS = [
  { s: "PENDING", label: "Pending Orders" },
] as const;

function DecisionTabs({ rows }: { rows: any[] }) {
  const [tab, setTab] = useState<string>("PENDING");
  const inTab = (s: string) => rows.filter((o) => s === "PENDING" ? isPending(o) && o.risk_level !== "GREEN" : o.review_status === s);
  const { data: tickets = [] } = useQuery(ticketsQuery);
  const ticketCount = tickets.filter((t) => t.status === "OPEN").length;
  return (
    <section className="mt-6 rounded-lg border bg-card">
      <div className="flex flex-wrap gap-2 border-b px-4 py-3">
        {DECISION_TABS.map((t) => (
          <Button key={t.s} size="sm" variant={tab === t.s ? "default" : "outline"} onClick={() => setTab(t.s)}>
            {t.label}<span className="ml-1 font-mono">({inTab(t.s).length})</span>
          </Button>
        ))}
        <Button size="sm" variant={tab === "TICKETS" ? "default" : "outline"} onClick={() => setTab("TICKETS")}>
          Suspicious Order Tickets<span className="ml-1 font-mono">({ticketCount} open)</span>
        </Button>
      </div>
      {tab === "TICKETS" ? <TicketsTab orders={rows} /> : <OrderTable rows={inTab(tab).sort((a, b) => (b.risk_score ?? 0) - (a.risk_score ?? 0))} empty="No orders in this tab for the selected dates." />}
    </section>
  );
}

function Row({ k, v }: { k: string; v: ReactNode }) {
  return <div className="flex items-center justify-between px-5 py-2.5"><dt className="text-muted-foreground">{k}</dt><dd>{v}</dd></div>;
}
export { REVIEW_TEXT };
