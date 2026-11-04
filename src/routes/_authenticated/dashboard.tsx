import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Fragment, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { AlertTriangle, Folder, RefreshCw, Undo2, Ban } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { RiskBadge, fmtIST, REVIEW_TEXT } from "@/components/risk";
import { Button } from "@/components/ui/button";
import { syncDrive, reviewOrders, saveTicket } from "@/lib/api.functions";
import { useAuth } from "@/hooks/use-auth";
import { companyOf, dispatchDate, platformOf } from "@/lib/dispatch-report";
import { Input } from "@/components/ui/input";
import { returnsQuery } from "@/lib/returns-query";
import { activeOrderIds } from "@/lib/returns";
import { groupRelated, inRange, istDate, lastDays, sharePercents, tally } from "@/lib/dashboard-stats";

const todayIST = () => istDate(new Date().toISOString())!;
const DASH_FIRMS = ["Krishivanta", "Vrikshaaa", "Baghban Mart", "Evergreen Agro And Gardening Mall", "Vanyora"];

export const Route = createFileRoute("/_authenticated/dashboard")({
  component: Dashboard,
  head: () => ({ meta: [{ title: "Dashboard — Gardenium Dispatch Desk" }, { name: "description", content: "Daily dispatch orders, risk mix, returns, cancellations and Drive sync status." }, { property: "og:title", content: "Dashboard — Gardenium Dispatch Desk" }, { property: "og:description", content: "Daily dispatch orders, risk mix, returns, cancellations and Drive sync status." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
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
  const { data, error } = useQuery({
    queryKey: ["dashboard", day, dayTo],
    queryFn: async () => {
      const f = () => supabase.from("source_files").select("id", { count: "exact", head: true }).eq("source", "drive");
      const all: any[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from("orders").select("id, order_number, customer_name, city, pincode, payment, amount, risk_score, risk_level, review_status, review_note, ticket_id, ticket_status, ticket_issue, reviewed_at, cluster_id, address_norm, extraction_status, drive_path, drive_year, drive_month, drive_platform, marketplace, firm, seller_gstin, sku").range(from, from + 999);
        if (error) throw error;
        all.push(...(data ?? []));
        if (!data || data.length < 1000) break;
      }
      const [settings, processed, failed, dup, ex] = await Promise.all([
        supabase.from("app_settings").select("*").eq("id", 1).maybeSingle(),
        count(f().eq("status", "PROCESSED")), count(f().eq("status", "FAILED")), count(f().eq("status", "DUPLICATE")),
        supabase.from("order_exclusions").select("order_id, created_at").is("restored_at", null),
      ]);
      if (ex.error) throw ex.error;
      const returns = await qc.fetchQuery(returnsQuery);
      const excluded = activeOrderIds(ex.data ?? [], returns);
      const live = all.map((o) => ({ ...o, d: dispatchDate(o) })).filter((o) => !excluded.has(o.id) && o.d);
      const rows = live.filter((o) => inRange(o.d, day, dayTo));
      const by = (l: string) => rows.filter((o) => o.risk_level === l).length;
      const flagged = rows.filter((o) => o.risk_level === "RED" || o.risk_level === "YELLOW");
      const clusterIds = [...new Set(rows.map((o) => o.cluster_id).filter(Boolean))];
      const clusters = clusterIds.length ? (await supabase.from("clusters").select("*").in("id", clusterIds.slice(0, 200)).neq("risk_level", "GREEN").order("max_score", { ascending: false }).limit(6)).data ?? [] : [];
      const perDay = tally(live, (o) => o.d as string);
      return {
        s: settings.data, rows, red: by("RED"), yellow: by("YELLOW"), green: by("GREEN"), processed, failed, dup,
        top: topGroups(flagged, 12), flaggedCount: flagged.length, clusters,
        total: rows.length, cod: rows.filter((o) => /cod/i.test(o.payment ?? "")).length,
        revenue: rows.reduce((a, o) => a + Number(o.amount ?? 0), 0),
        platforms: tally(rows, (o) => platformOf(o)), firms: tally(rows, (o) => companyOf(o)),
        returns: returns.filter((r) => inRange(istDate(r.returned_at), day, dayTo)),
        cancels: (ex.data ?? []).filter((e) => inRange(istDate(e.created_at), day, dayTo)).length,
        trend: lastDays(dayTo, 7).map((d) => ({ d, n: perDay[d] ?? 0 })),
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
  const firmRows = data ? [...DASH_FIRMS, ...Object.keys(data.firms).filter((k) => !DASH_FIRMS.includes(k))].map((k) => [k, data.firms[k] ?? 0] as const) : [];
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
      <DecisionTabs rows={data?.rows ?? []} />

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <section className="rounded-lg border bg-card xl:col-span-2">
          <div className="flex items-center justify-between border-b px-4 py-3 md:px-5"><h2 className="font-semibold">Review before dispatch {data && <span className="ml-1 rounded-full bg-risk-red-soft px-2 py-0.5 text-xs text-risk-red">{data.flaggedCount}</span>}</h2><Link to="/orders" search={{ level: "ALL", flagged: true, from: day, to: dayTo }} className="text-sm text-primary hover:underline">See all</Link></div>
          {data && <OrderTable rows={data.top} empty="No flagged orders waiting for review." />}
        </section>

        <section className="rounded-lg border bg-card">
          <div className="border-b px-5 py-3"><h2 className="font-semibold">Orders by firm</h2></div>
          <Bars rows={firmRows} />
          <div className="border-y px-5 py-3"><h2 className="font-semibold">By platform</h2></div>
          <Bars rows={Object.entries(data?.platforms ?? {}).sort((a, b) => b[1] - a[1])} empty="No orders" />
        </section>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <section className="rounded-lg border bg-card xl:col-span-2">
          <div className="border-b px-5 py-3"><h2 className="font-semibold">Last 7 days</h2><div className="text-xs text-muted-foreground">Dispatch orders per day, ending {dayTo}</div></div>
          <Trend data={data?.trend ?? []} />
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

function Card({ label, value, sub, icon, className = "" }: { label: string; value?: ReactNode; sub?: ReactNode; icon?: ReactNode; className?: string }) {
  return (
    <div className={`rounded-lg border bg-card p-3 md:p-5 ${className}`}>
      <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground md:text-xs">{icon}{label}</div>
      <div className="mt-1.5 whitespace-nowrap font-mono text-2xl font-semibold md:mt-2">{value ?? "—"}</div>
      {sub && <div className="mt-1 truncate text-[11px] text-muted-foreground md:text-xs">{sub}</div>}
    </div>
  );
}

const GROUP_ACTIONS = [
  { s: "APPROVED", label: "Approve all", variant: "default" },
  { s: "ON_HOLD", label: "Hold all", variant: "outline" },
  { s: "CANCEL_RECOMMENDED", label: "Recommend cancel all", variant: "outline" },
] as const;

function GroupActions({ ids, withNote = false }: { ids: string[]; withNote?: boolean }) {
  const save = useServerFn(reviewOrders);
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const run = async (s: (typeof GROUP_ACTIONS)[number]["s"], label: string) => {
    setBusy(s);
    try {
      await save({ data: { ids, status: s, note: note.trim() || undefined } });
      toast.success(`${label}: ${ids.length} orders updated`);
      setNote("");
      await qc.invalidateQueries({ queryKey: ["dashboard"] });
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not update orders"); }
    finally { setBusy(null); }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs font-semibold text-risk-yellow">Same customer/address · {ids.length} orders — decide together:</span>
      {withNote && <Input value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder="Note for all linked orders (optional)" className="h-7 w-64 text-xs" />}
      {GROUP_ACTIONS.map((a) => (
        <Button key={a.s} size="sm" variant={a.variant} className="h-7 px-2.5 text-xs" disabled={!!busy} onClick={() => run(a.s, a.label)}>
          {busy === a.s ? "Saving…" : a.label}
        </Button>
      ))}
    </div>
  );
}

function topGroups(rows: any[], limit: number) {
  const out: any[] = [];
  for (const g of groupRelated(rows)) { if (out.length >= limit) break; out.push(...g.map((x) => x.row)); }
  return out;
}

function OrderTable({ rows, empty }: { rows: any[]; empty: string }) {
  if (!rows.length) return <div className="px-5 py-10 text-center text-sm text-muted-foreground">{empty}</div>;
  const groups = groupRelated(rows);
  const items = groups.flat();
  const tag = (_x: { size: number; first: boolean }) => null;
  return (
    <>
      <div className="hidden max-h-[480px] overflow-auto md:block">
        <table className="w-full text-sm">
          <thead className="sticky top-0 border-b bg-card text-left text-xs text-muted-foreground"><tr>{["Risk", "Seller Account", "Platform", "SKU", "Order Number", "Customer", "City / Pincode", "Payment", "Score"].map((label) => <th key={label} className="px-2 py-2 first:pl-5">{label}</th>)}</tr></thead>
          <tbody>
            {items.map((x) => { const o = x.row; return (<Fragment key={o.id}>
              {x.size > 1 && x.first && <tr className="border-l-4 border-l-risk-yellow bg-risk-yellow-soft/60"><td colSpan={9} className="px-5 py-1.5"><GroupActions ids={groups.find((g) => g[0]!.row.id === o.id)!.map((y) => y.row.id)} /></td></tr>}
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
              </tr>
            </Fragment>); })}
          </tbody>
        </table>
      </div>
      <div className="max-h-[480px] divide-y overflow-auto md:hidden">
        {items.map((x) => { const o = x.row; return (<Fragment key={o.id}>
          {x.size > 1 && x.first && <div className="border-l-4 border-l-risk-yellow bg-risk-yellow-soft/60 px-4 py-2"><GroupActions ids={groups.find((g) => g[0]!.row.id === o.id)!.map((y) => y.row.id)} /></div>}
          <Link to="/orders/$id" params={{ id: o.id }} className={`block px-4 py-3 active:bg-muted/50 ${x.size > 1 ? "border-l-4 border-l-risk-yellow bg-risk-yellow-soft/30" : ""}`}>
            <div className="flex items-center justify-between gap-2"><span><RiskBadge level={o.risk_level} short />{tag(x)}</span><span className="font-mono text-xs text-muted-foreground">Score {o.risk_score}</span></div>
            <div className="mt-2 font-mono text-sm font-medium">{o.sku || "—"}</div>
            <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground"><span className="text-accent-foreground">{o.firm || "—"}</span><span className="font-medium text-foreground">{platformOf(o)}</span><span className="font-mono">{o.order_number}</span><span>{o.payment}</span></div>
            <div className="mt-1 text-xs">{o.customer_name ?? "—"} · <span className="text-muted-foreground">{o.city} {o.pincode}</span></div>
          </Link>
        </Fragment>); })}
      </div>
    </>
  );
}

const RISK_PARTS = [
  { level: "RED", label: "HIGH RISK - MANUAL REVIEW", bar: "bg-risk-red", tone: "text-risk-red", ring: "border-risk-red" },
  { level: "YELLOW", label: "REVIEW", bar: "bg-risk-yellow", tone: "text-risk-yellow", ring: "border-risk-yellow" },
  { level: "GREEN", label: "NORMAL", bar: "bg-risk-green", tone: "text-risk-green", ring: "border-risk-green" },
] as const;

const isPending = (o: any) => !o.review_status || o.review_status === "PENDING";
const DONE_PART = { level: "DONE", label: "DECISION DONE", bar: "bg-primary", tone: "text-primary", ring: "border-primary" } as const;

function RiskSection({ rows, loading }: { rows: any[]; loading: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const parts = [...RISK_PARTS, DONE_PART];
  const pick = (level: string) => level === "DONE" ? rows.filter((o) => !isPending(o)) : rows.filter((o) => isPending(o) && o.risk_level === level);
  const counts = parts.map((x) => pick(x.level).length);
  const pcts = sharePercents(counts);
  const sel = parts.find((x) => x.level === open);
  return (
    <section className="rounded-lg border bg-card p-4 md:p-5">
      <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">Risk mix</h2><span className="text-xs text-muted-foreground">advisory only · staff decide</span></div>
      <div className="flex h-4 overflow-hidden rounded-full bg-muted">
        {!loading && parts.map((x, i) => (counts[i] ?? 0) > 0 && <div key={x.level} className={x.bar} style={{ width: `${pcts[i] ?? 0}%` }} />)}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {parts.map((x, i) => (
          <button key={x.level} type="button" onClick={() => setOpen(open === x.level ? null : x.level)} className={`rounded-lg border-2 bg-card p-4 text-left transition hover:bg-muted/50 ${open === x.level ? x.ring : "border-border"}`}>
            <div className={`flex items-center gap-2 text-xs font-semibold ${x.tone}`}><span className={`h-2.5 w-2.5 rounded-full ${x.bar}`} />{x.label}</div>
            <div className="mt-2 font-mono text-3xl font-semibold">{loading ? "—" : counts[i]}</div>
            <div className="mt-1 text-xs text-muted-foreground">{loading ? "" : `${pcts[i]}% · click to ${open === x.level ? "hide" : "view"} orders`}</div>
          </button>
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
  { s: "PENDING", label: "Pending decision" },
  { s: "ON_HOLD", label: "Put on hold" },
  { s: "APPROVED", label: "Approved to ship" },
  { s: "CANCEL_RECOMMENDED", label: "Recommended for cancel" },
] as const;

function DecisionTabs({ rows }: { rows: any[] }) {
  const [tab, setTab] = useState<string>("PENDING");
  const inTab = (s: string) => rows.filter((o) => s === "PENDING" ? isPending(o) && o.risk_level !== "GREEN" : o.review_status === s);
  const ticketCount = rows.filter((o) => o.ticket_id).length;
  return (
    <section className="mt-6 rounded-lg border bg-card">
      <div className="flex flex-wrap gap-2 border-b px-4 py-3">
        {DECISION_TABS.map((t) => (
          <Button key={t.s} size="sm" variant={tab === t.s ? "default" : "outline"} onClick={() => setTab(t.s)}>
            {t.label}<span className="ml-1 font-mono">({inTab(t.s).length})</span>
          </Button>
        ))}
        <Button size="sm" variant={tab === "TICKETS" ? "default" : "outline"} onClick={() => setTab("TICKETS")}>
          Tickets<span className="ml-1 font-mono">({ticketCount})</span>
        </Button>
      </div>
      {tab === "TICKETS" ? <TicketsTab rows={rows} /> : <OrderTable rows={inTab(tab).sort((a, b) => (b.risk_score ?? 0) - (a.risk_score ?? 0))} empty="No orders in this tab for the selected dates." />}
    </section>
  );
}

const TICKET_ISSUES = ["Order not process", "Remove Incorrect Breach", "NSZ", "Wrong product", "Missing QTY", "Rto wrong", "Unusual order", "Damaged return", "Not pickup", "Other"];
const PLATFORM_OPTS = ["Meesho", "Flipkart", "Amazon"];
const SELLER_OPTS = ["Krishivanta", "Vrikshaaa", "Baghban Mart", "Evergreen Agro And Gardening Mall", "Vanyora"];
const sel = "h-8 rounded-md border bg-background px-2 text-xs";

function TicketRow({ o }: { o: any }) {
  const save = useServerFn(saveTicket);
  const qc = useQueryClient();
  const [issue, setIssue] = useState<string>(o.ticket_issue ?? "");
  const [tid, setTid] = useState<string>(o.ticket_id ?? "");
  const [st, setSt] = useState<string>(o.ticket_status === "RESOLVED" ? "RESOLVED" : "OPEN");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      await save({ data: { ids: [o.id], ticket_id: tid.trim(), ticket_status: tid.trim() ? (st as "OPEN" | "RESOLVED") : null, ticket_issue: issue || null } });
      toast.success(tid.trim() ? "Ticket saved" : "Ticket removed");
      await qc.invalidateQueries({ queryKey: ["dashboard"] });
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not save ticket"); }
    finally { setBusy(false); }
  };
  return (
    <tr className="border-t">
      <td className="px-2 py-2 font-mono text-xs">{o.d}</td>
      <td className="px-2 py-2 text-xs font-medium">{platformOf(o)}</td>
      <td className="px-2 py-2 text-xs">{o.firm || "—"}</td>
      <td className="px-2 py-2"><select value={issue} onChange={(e) => setIssue(e.target.value)} className={sel}><option value="">Select issue</option>{TICKET_ISSUES.map((i) => <option key={i}>{i}</option>)}</select></td>
      <td className="px-2 py-2 font-mono text-xs"><Link to="/orders/$id" params={{ id: o.id }} className="hover:underline">{o.order_number}</Link></td>
      <td className="px-2 py-2"><Input value={tid} maxLength={100} onChange={(e) => setTid(e.target.value)} placeholder="Ticket ID" className="h-8 w-36 text-xs" /></td>
      <td className="px-2 py-2"><select value={st} onChange={(e) => setSt(e.target.value)} className={sel}><option value="OPEN">Open</option><option value="RESOLVED">Resolved</option></select></td>
      <td className="px-2 py-2"><Button size="sm" variant="outline" className="h-8 text-xs" disabled={busy} onClick={submit}>Save</Button></td>
    </tr>
  );
}

function TicketsTab({ rows }: { rows: any[] }) {
  const [date, setDate] = useState(""); const [pf, setPf] = useState(""); const [seller, setSeller] = useState(""); const [issue, setIssue] = useState(""); const [status, setStatus] = useState("");
  const [orderNo, setOrderNo] = useState("");
  const dates = [...new Set(rows.map((o) => o.d).filter(Boolean))].sort().reverse();
  const added = (o: any) => !!o.ticket_id || o.id === pinned;
  const [pinned, setPinned] = useState<string | null>(null);
  const list = rows.filter((o) => added(o)
    && (!date || o.d === date)
    && (!pf || platformOf(o).toLowerCase().includes(pf.toLowerCase()))
    && (!seller || (o.firm ?? "").toLowerCase().startsWith(seller.toLowerCase().slice(0, 6)))
    && (!issue || o.ticket_issue === issue)
    && (!status || (o.ticket_status ?? "OPEN") === status))
    .sort((a, b) => String(b.d).localeCompare(String(a.d)));
  const addOrder = () => {
    const q = orderNo.trim().toLowerCase();
    const hit = rows.find((o) => String(o.order_number).toLowerCase() === q) ?? rows.find((o) => String(o.order_number).toLowerCase().includes(q));
    if (!q || !hit) { toast.error("Order not found in selected dates"); return; }
    setPinned(hit.id); setOrderNo(""); setDate(""); setPf(""); setSeller(""); setIssue(""); setStatus("");
  };
  return (
    <div className="p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <select value={date} onChange={(e) => setDate(e.target.value)} className={sel}><option value="">All dates</option>{dates.map((d) => <option key={d}>{d}</option>)}</select>
        <select value={pf} onChange={(e) => setPf(e.target.value)} className={sel}><option value="">All platforms</option>{PLATFORM_OPTS.map((x) => <option key={x}>{x}</option>)}</select>
        <select value={seller} onChange={(e) => setSeller(e.target.value)} className={sel}><option value="">All sellers</option>{SELLER_OPTS.map((x) => <option key={x}>{x}</option>)}</select>
        <select value={issue} onChange={(e) => setIssue(e.target.value)} className={sel}><option value="">All issues</option>{TICKET_ISSUES.map((x) => <option key={x}>{x}</option>)}</select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className={sel}><option value="">All status</option><option value="OPEN">Open</option><option value="RESOLVED">Resolved</option></select>
        <div className="ml-auto flex items-center gap-2">
          <Input value={orderNo} onChange={(e) => setOrderNo(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addOrder()} placeholder="Order ID for new ticket" className="h-8 w-48 text-xs" />
          <Button size="sm" className="h-8 text-xs" onClick={addOrder}>Add ticket</Button>
        </div>
      </div>
      <div className="max-h-[640px] overflow-auto rounded-md border">
        <table className="w-full text-left">
          <thead className="sticky top-0 bg-muted text-[11px] uppercase text-muted-foreground"><tr>{["Date", "Platform", "Seller", "Issue", "Order ID", "Ticket ID", "Status", ""].map((h) => <th key={h} className="px-2 py-2">{h}</th>)}</tr></thead>
          <tbody>{list.map((o) => <TicketRow key={`${o.id}-${o.ticket_id}-${o.ticket_status}-${o.ticket_issue}`} o={o} />)}</tbody>
        </table>
        {!list.length && <div className="px-5 py-10 text-center text-sm text-muted-foreground">No tickets for these filters. Type an Order ID above and press Add ticket.</div>}
      </div>
    </div>
  );
}

function Bars({ rows, empty = "—" }: { rows: (readonly [string, number])[]; empty?: string }) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  if (!rows.length) return <div className="px-5 py-4 text-sm text-muted-foreground">{empty}</div>;
  return (
    <div className="space-y-2.5 px-5 py-4">
      {rows.map(([k, v]) => (
        <div key={k}>
          <div className="flex justify-between text-xs"><span className="truncate pr-2">{k}</span><span className="font-mono font-semibold">{v}</span></div>
          <div className="mt-1 h-2 rounded-full bg-muted"><div className="h-2 rounded-full bg-primary" style={{ width: `${(v / max) * 100}%` }} /></div>
        </div>
      ))}
    </div>
  );
}

function Trend({ data }: { data: { d: string; n: number }[] }) {
  const max = Math.max(1, ...data.map((x) => x.n));
  return (
    <div className="flex h-48 items-end gap-2 px-5 pb-4 pt-6">
      {data.map((x) => (
        <div key={x.d} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
          <span className="font-mono text-xs font-semibold">{x.n}</span>
          <div className="flex w-full flex-1 items-end justify-center"><div className="w-full max-w-12 rounded-t bg-sidebar-primary" style={{ height: `${(x.n / max) * 100}%`, minHeight: 2 }} /></div>
          <span className="text-[10px] text-muted-foreground">{new Date(x.d + "T00:00:00Z").toLocaleDateString("en-IN", { day: "2-digit", month: "short", timeZone: "UTC" })}</span>
        </div>
      ))}
    </div>
  );
}

function Row({ k, v }: { k: string; v: ReactNode }) {
  return <div className="flex items-center justify-between px-5 py-2.5"><dt className="text-muted-foreground">{k}</dt><dd>{v}</dd></div>;
}
export { REVIEW_TEXT };
