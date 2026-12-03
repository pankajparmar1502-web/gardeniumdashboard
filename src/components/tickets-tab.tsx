import { SUSPICIOUS_ISSUES, groupTicketReferences, matchesTicketReference } from "@/lib/suspicious-tickets";
import { Fragment, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { istDate } from "@/lib/dashboard-stats";
import { platformOf } from "@/lib/dispatch-report";

export const TICKET_ISSUES = SUSPICIOUS_ISSUES;
const PLATFORM_OPTS = ["Meesho", "Flipkart", "Amazon"];
const SELLER_OPTS = ["Krishivanta", "Vrikshaaa", "Baghban Mart", "Evergreen Agro And Gardening Mall", "Vanyora"];
export const COURIERS: Record<string, string[]> = { Meesho: ["Valmo", "Xpress Bees", "Delhivery", "Shadowfax"], Flipkart: ["Ekart Large", "Ekart Non Large"] };
const couriersFor = (pf: string) => COURIERS[pf] ?? [...(COURIERS["Meesho"] ?? []), ...(COURIERS["Flipkart"] ?? [])];
const isPickup = (i: string) => i === "Not pickup";
const sel = "h-8 rounded-md border bg-background px-2 text-xs";

type Ticket = { id: string; ticket_date: string; platform: string; seller: string; issue: string; order_number: string; ticket_id: string | null; status: string; courier_partner: string | null; created_by_email: string | null };

export const ticketsQuery = {
  queryKey: ["support-tickets", "suspicious"],
  queryFn: async (): Promise<Ticket[]> => {
    const all: Ticket[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from("support_tickets").select("id, ticket_date, platform, seller, issue, order_number, ticket_id, status, courier_partner, created_by_email").eq("ticket_kind", "SUSPICIOUS").order("ticket_date", { ascending: false }).order("id").range(from, from + 999);
      if (error) throw error;
      all.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    return all;
  },
};

const today = () => istDate(new Date().toISOString()) ?? "";
const matchSeller = (firm?: string | null) => SELLER_OPTS.find((s) => (firm ?? "").toLowerCase().startsWith(s.toLowerCase().slice(0, 6))) ?? "";
const matchPlatform = (p: string) => PLATFORM_OPTS.find((x) => p.toLowerCase().includes(x.toLowerCase())) ?? "";

function TicketRow({ t }: { t: Ticket }) {
  const qc = useQueryClient();
  const [tid, setTid] = useState(t.ticket_id ?? "");
  const [st, setSt] = useState(t.status);
  const [busy, setBusy] = useState(false);
  const save = async (patch: Partial<Ticket>) => {
    setBusy(true);
    const { error } = await supabase.from("support_tickets").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", t.id).eq("ticket_kind", "SUSPICIOUS");
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Ticket updated");
    qc.invalidateQueries({ queryKey: ticketsQuery.queryKey });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
  };
  const remove = async () => {
    if (!confirm(`Delete ticket for order ${t.order_number}?`)) return;
    const { error } = await supabase.from("support_tickets").delete().eq("id", t.id).eq("ticket_kind", "SUSPICIOUS");
    if (error) { toast.error(error.message); return; }
    toast.success("Ticket deleted");
    qc.invalidateQueries({ queryKey: ticketsQuery.queryKey });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
  };
  return (
    <tr className="border-t">
      <td className="px-2 py-2 font-mono text-xs">{t.ticket_date}</td>
      <td className="px-2 py-2"><select value={t.platform} onChange={(e) => save({ platform: e.target.value })} className={sel} aria-label="Edit platform">{[...new Set([t.platform, ...PLATFORM_OPTS])].map((x) => <option key={x}>{x}</option>)}</select></td>
      <td className="px-2 py-2"><select value={t.seller} onChange={(e) => save({ seller: e.target.value })} className={sel} aria-label="Edit seller">{[...new Set([t.seller, ...SELLER_OPTS])].map((x) => <option key={x}>{x}</option>)}</select></td>
      <td className="px-2 py-2"><select value={t.issue} onChange={(e) => save({ issue: e.target.value, ...(isPickup(e.target.value) ? {} : { courier_partner: null }) })} className={sel} aria-label="Edit issue">{[...new Set([t.issue, ...TICKET_ISSUES])].map((x) => <option key={x}>{x}</option>)}</select>
        {isPickup(t.issue) && <select value={t.courier_partner ?? ""} onChange={(e) => save({ courier_partner: e.target.value || null })} className={`${sel} ml-1`} aria-label="Edit courier"><option value="">Courier partner</option>{[...new Set([...(t.courier_partner ? [t.courier_partner] : []), ...couriersFor(t.platform)])].map((x) => <option key={x}>{x}</option>)}</select>}</td>
      <td className="px-2 py-2 font-mono text-xs">{t.order_number}</td>
      <td className="px-2 py-2"><Input value={tid} maxLength={100} onChange={(e) => setTid(e.target.value)} placeholder="Ticket ID" className="h-8 w-36 text-xs" /></td>
      <td className="px-2 py-2">
        <select value={st} onChange={(e) => { setSt(e.target.value); save({ status: e.target.value }); }} className={sel}>
          <option value="OPEN">Open</option><option value="RESOLVED">Resolved</option>
        </select>
      </td>
      <td className="px-2 py-2 whitespace-nowrap">
        <Button size="sm" variant="outline" className="h-8 text-xs" disabled={busy || tid.trim() === (t.ticket_id ?? "")} onClick={() => save({ ticket_id: tid.trim() || null })}>Save</Button>
        <Button size="sm" variant="ghost" className="ml-1 h-8 px-2" aria-label="Delete ticket" onClick={remove}><Trash2 className="h-3.5 w-3.5" /></Button>
      </td>
    </tr>
  );
}

type TicketOrder = { order_number: string; firm?: string | null; marketplace?: string | null; drive_platform?: string | null; id: string };

function AddTicket({ orders, initialOrder, initialIssue = "" }: { orders: any[]; initialOrder?: TicketOrder; initialIssue?: string }) {
  const qc = useQueryClient();
  const blank = { ticket_date: today(), platform: initialOrder ? matchPlatform(platformOf(initialOrder)) : "", seller: initialOrder ? matchSeller(initialOrder.firm) : "", issue: initialIssue, order_number: initialOrder?.order_number ?? "", ticket_id: "", status: "OPEN", courier_partner: "" };
  const [f, setF] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string[]>(initialOrder ? [initialOrder.order_number] : []);
  const candidates: TicketOrder[] = initialOrder ? orders.filter((o: TicketOrder) => o.firm === initialOrder.firm && platformOf(o) === platformOf(initialOrder)) : [];
  const set = (k: keyof typeof blank, v: string) => setF((p) => ({ ...p, [k]: v }));
  const fillFromOrder = async () => {
    const q = f.order_number.trim();
    if (!q) return;
    let o = orders.find((x) => String(x.order_number).toLowerCase() === q.toLowerCase());
    if (!o) {
      const { data } = await supabase.from("orders").select("order_number, firm, marketplace, drive_platform").ilike("order_number", `${q}%`).limit(1);
      o = data?.[0];
    }
    if (!o) return;
    setF((p) => ({ ...p, platform: p.platform || matchPlatform(platformOf(o)), seller: p.seller || matchSeller(o.firm) }));
  };
  const submit = async () => {
    if (isPickup(f.issue) && !f.courier_partner) { toast.error("Select the courier partner for Not pickup"); return; }
    if (!f.ticket_date || !f.platform || !f.seller || !f.issue || !f.order_number.trim()) { toast.error("Date, platform, seller, issue and Order ID are required"); return; }
    const numbers = initialOrder ? [...new Set(selected)] : [f.order_number.trim()];
    if (!numbers.length) { toast.error("Select at least one order"); return; }
    if (numbers.length > 1 && !f.ticket_id.trim()) { toast.error("Ticket ID is required for merged orders"); return; }
    setBusy(true);
    const { data: u } = await supabase.auth.getUser();
    const { error } = await supabase.from("support_tickets").insert(numbers.map((order_number) => ({ ...f, ticket_kind: "SUSPICIOUS", order_number, ticket_id: f.ticket_id.trim() || null, courier_partner: isPickup(f.issue) ? f.courier_partner || null : null, created_by: u.user?.id ?? null, created_by_email: u.user?.email ?? null })));
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Suspicious ticket added");
    setF({ ...blank, ticket_date: f.ticket_date, platform: f.platform, seller: f.seller });
    setSelected(initialOrder ? [initialOrder.order_number] : []);
    qc.invalidateQueries({ queryKey: ticketsQuery.queryKey });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
  };
  return (
    <div className="mb-4 border-b pb-4">
      <div className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Add suspicious order ticket</div>
      {candidates.length > 1 && <div className="mb-3">
        <h3 className="mb-2 text-sm font-semibold">Merge orders · {selected.length} selected</h3>
        <div className="max-h-40 overflow-auto divide-y border rounded-md">
          {[...new Map(candidates.map((o) => [o.order_number, o])).values()].map((o) => <label key={o.id} className="flex items-center gap-2 px-3 py-2 text-xs"><Checkbox aria-label={`Merge ${o.order_number}`} checked={selected.includes(o.order_number)} disabled={busy} onCheckedChange={(checked) => setSelected((prev) => checked ? [...prev, o.order_number] : prev.filter((n) => n !== o.order_number))} /><span className="break-all font-mono">{o.order_number}</span></label>)}
        </div>
      </div>}
      <div className="flex flex-wrap items-center gap-2">
        <Input type="date" value={f.ticket_date} onChange={(e) => set("ticket_date", e.target.value)} className="h-8 w-36 text-xs" aria-label="Date" />
        <Input value={f.order_number} readOnly={!!initialOrder} aria-label="Order ID" onChange={(e) => set("order_number", e.target.value)} onBlur={fillFromOrder} placeholder="Order ID" maxLength={100} className="h-8 w-48 text-xs" />
        <select value={f.platform} disabled={!!initialOrder} onChange={(e) => set("platform", e.target.value)} className={sel} aria-label="Platform"><option value="">Platform</option>{PLATFORM_OPTS.map((x) => <option key={x}>{x}</option>)}</select>
        <select value={f.seller} disabled={!!initialOrder} onChange={(e) => set("seller", e.target.value)} className={sel} aria-label="Seller"><option value="">Seller</option>{SELLER_OPTS.map((x) => <option key={x}>{x}</option>)}</select>
        <select value={f.issue} onChange={(e) => set("issue", e.target.value)} className={sel} aria-label="Issue"><option value="">Issue</option>{TICKET_ISSUES.map((x) => <option key={x}>{x}</option>)}</select>
        {isPickup(f.issue) && <select value={f.courier_partner} onChange={(e) => set("courier_partner", e.target.value)} className={sel} aria-label="Courier partner"><option value="">Courier partner</option>{couriersFor(f.platform).map((x) => <option key={x}>{x}</option>)}</select>}
        <Input value={f.ticket_id} aria-label="Ticket ID" onChange={(e) => set("ticket_id", e.target.value)} placeholder="Ticket ID" maxLength={100} className="h-8 w-36 text-xs" />
        <select value={f.status} onChange={(e) => set("status", e.target.value)} className={sel} aria-label="Status"><option value="OPEN">Open</option><option value="RESOLVED">Resolved</option></select>
        <Button size="sm" className="h-8 text-xs" disabled={busy} onClick={submit}>Add ticket</Button>
      </div>
    </div>
  );
}

export function OrderTicketDialog({ order, orders, onClose, issue = "" }: { order: TicketOrder | null; orders: TicketOrder[]; onClose: () => void; issue?: string }) {
  const { data: tickets = [], isLoading, error } = useQuery({ ...ticketsQuery, enabled: !!order });
  const existing = order ? tickets.filter((t) => t.order_number === order.order_number && t.platform === matchPlatform(platformOf(order)) && t.seller === matchSeller(order.firm)) : [];
  return <Dialog open={!!order} onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
      <DialogHeader><DialogTitle>Suspicious Order Ticket</DialogTitle></DialogHeader>
      {order && <AddTicket key={order.id} orders={orders} initialOrder={order} initialIssue={issue} />}
      {error && <div role="alert" className="text-sm text-destructive">Previous tickets could not be loaded.</div>}
      {isLoading && <div className="text-sm text-muted-foreground">Loading tickets…</div>}
      {!!existing.length && <div className="overflow-x-auto">
        <h3 className="mb-2 text-sm font-semibold">Saved tickets ({existing.length})</h3>
        <table className="w-full text-left"><thead className="bg-muted text-xs text-muted-foreground"><tr>{["Date", "Platform", "Seller", "Issue", "Order ID", "Ticket ID", "Status", ""].map((h) => <th key={h} className="px-2 py-2">{h}</th>)}</tr></thead><tbody>{existing.map((t) => <TicketRow key={`${t.id}-${t.ticket_id}-${t.status}-${t.issue}-${t.platform}-${t.seller}`} t={t} />)}</tbody></table>
      </div>}
    </DialogContent>
  </Dialog>;
}

export function TicketsTab({ orders }: { orders: any[] }) {
  const { data: tickets = [], isLoading, error, refetch } = useQuery(ticketsQuery);
  const [date, setDate] = useState(""); const [pf, setPf] = useState(""); const [seller, setSeller] = useState(""); const [issue, setIssue] = useState(""); const [status, setStatus] = useState(""); const [q, setQ] = useState("");
  const dates = [...new Set(tickets.map((t) => t.ticket_date))];
  const list = tickets.filter((t) => (!date || t.ticket_date === date) && (!pf || t.platform === pf) && (!seller || t.seller === seller) && (!issue || t.issue === issue) && (!status || t.status === status)
    && matchesTicketReference(t, q));
  return (
    <div className="p-4">
      {error && <div role="alert" className="mb-3 text-sm text-destructive">Tickets could not be loaded. <Button size="sm" variant="outline" onClick={() => refetch()}>Retry</Button></div>}
      <AddTicket orders={orders} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <select value={date} onChange={(e) => setDate(e.target.value)} className={sel}><option value="">All dates</option>{dates.map((d) => <option key={d}>{d}</option>)}</select>
        <select value={pf} onChange={(e) => setPf(e.target.value)} className={sel}><option value="">All platforms</option>{PLATFORM_OPTS.map((x) => <option key={x}>{x}</option>)}</select>
        <select value={seller} onChange={(e) => setSeller(e.target.value)} className={sel}><option value="">All sellers</option>{SELLER_OPTS.map((x) => <option key={x}>{x}</option>)}</select>
        <select value={issue} onChange={(e) => setIssue(e.target.value)} className={sel}><option value="">All issues</option>{TICKET_ISSUES.map((x) => <option key={x}>{x}</option>)}</select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className={sel}><option value="">All status</option><option value="OPEN">Open</option><option value="RESOLVED">Resolved</option></select>
        <Input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search suspicious tickets" placeholder="Search Order ID / Ticket ID" className="h-8 w-56 text-xs" />
        <span className="ml-auto text-xs text-muted-foreground">{list.length} tickets</span>
      </div>
      <div className="max-h-[640px] overflow-auto rounded-md border">
        <table className="w-full text-left">
          <thead className="sticky top-0 bg-muted text-[11px] uppercase text-muted-foreground"><tr>{["Date", "Platform", "Seller", "Issue", "Order ID", "Ticket ID", "Status", ""].map((h) => <th key={h} className="px-2 py-2">{h}</th>)}</tr></thead>
          <tbody>{groupTicketReferences(list).map((group) => <Fragment key={group[0]?.id}>
            {group.length > 1 && <tr className="border-t bg-accent text-accent-foreground"><td colSpan={8} className="px-3 py-2 text-xs font-semibold">Ticket {group[0]?.ticket_id} · {group.length} orders · {group[0]?.seller} · {group[0]?.platform}</td></tr>}
            {group.map((t) => <TicketRow key={`${t.id}-${t.ticket_id}-${t.status}-${t.issue}-${t.platform}-${t.seller}-${t.courier_partner}`} t={t} />)}
          </Fragment>)}</tbody>
        </table>
        {!list.length && <div className="px-5 py-10 text-center text-sm text-muted-foreground">{isLoading ? "Loading tickets…" : "No tickets yet. Fill the form above and press Add ticket."}</div>}
      </div>
    </div>
  );
}
