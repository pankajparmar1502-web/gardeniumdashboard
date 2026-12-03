import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Pencil, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { recordReturns, restoreReturn } from "@/lib/returns.functions";
import { RETURN_REASONS, RETURN_CONDITIONS, splitReturnRefs, returnDatePending } from "@/lib/returns";
import { returnsQuery } from "@/lib/returns-query";
import { ReturnEditDialog, useRefreshReturns, type ReturnRow } from "@/components/returns";
import { istDate } from "@/lib/dashboard-stats";
import { platformOf } from "@/lib/dispatch-report";

const sel = "h-8 rounded-md border bg-background px-2 text-xs";
type Cat = "RTO" | "CUSTOMER_RETURN";

function AddReturn() {
  const save = useServerFn(recordReturns);
  const refresh = useRefreshReturns();
  const [refs, setRefs] = useState("");
  const [receivedDate, setReceivedDate] = useState(() => istDate(new Date().toISOString()) ?? "");
  const [cat, setCat] = useState<Cat>("RTO");
  const [reason, setReason] = useState<(typeof RETURN_REASONS)[number]>("None");
  const [cond, setCond] = useState<(typeof RETURN_CONDITIONS)[number]>("None");
  const [remark, setRemark] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const list = splitReturnRefs(refs);
    if (!list.length) { toast.error("Enter Order ID or AWB"); return; }
    setBusy(true);
    try {
      const r = await save({ data: { received_date: receivedDate, ids: [], refs: list, return_type: cat, reason, remark: remark || undefined, condition: cat === "RTO" ? undefined : cond } });
      if (r.recorded) toast.success(`${r.recorded} return(s) added`);
      if (r.already) toast.info(`${r.already} already returned`);
      if (r.excluded) toast.info(`${r.excluded} already cancelled/excluded`);
      if (r.unmatched.length) toast.error(`Not found: ${r.unmatched.join(", ")}`);
      if (r.recorded) { setRefs(""); setRemark(""); }
      await refresh();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Return failed"); }
    finally { setBusy(false); }
  };
  return (
    <div className="mb-4 rounded-md border bg-muted/40 p-3">
      <div className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Add new return</div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-xs">Parcel received date (IST)<Input type="date" aria-label="Parcel received date" value={receivedDate} max={istDate(new Date().toISOString()) ?? ""} onChange={e => setReceivedDate(e.target.value)} className="h-8 w-36 text-xs" /></label>
        <Input value={refs} onChange={(e) => setRefs(e.target.value)} placeholder="Order ID / AWB (many: comma se)" className="h-8 w-64 text-xs" />
        <select value={cat} onChange={(e) => setCat(e.target.value as Cat)} className={sel} aria-label="Return type"><option value="RTO">RTO Return</option><option value="CUSTOMER_RETURN">Customer Return</option></select>
        <select value={reason} onChange={(e) => setReason(e.target.value as typeof reason)} className={sel} aria-label="Reason">{RETURN_REASONS.map((x) => <option key={x}>{x}</option>)}</select>
        {cat === "CUSTOMER_RETURN" && <select value={cond} onChange={(e) => setCond(e.target.value as typeof cond)} className={sel} aria-label="Package condition">{RETURN_CONDITIONS.map((x) => <option key={x}>{x}</option>)}</select>}
        <Input value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="Remark (optional)" maxLength={500} className="h-8 w-48 text-xs" />
        <Button size="sm" className="h-8 text-xs" disabled={busy} onClick={submit}>{busy ? "Saving…" : "Add return"}</Button>
      </div>
    </div>
  );
}

export function QuickReturnTab({ orders, scopedOrderIds, from, to }: { orders: any[]; scopedOrderIds?: Set<string>; from: string; to: string }) {
  const { data: returns = [], isLoading } = useQuery(returnsQuery);
  const undo = useServerFn(restoreReturn);
  const refresh = useRefreshReturns();
  const [type, setType] = useState(""); const [q, setQ] = useState(""); const [editing, setEditing] = useState<ReturnRow | null>(null);
  const map = new Map(orders.map((o) => [o.id, o]));
  const rows = returns.map((r) => ({ ...r, day: istDate(r.returned_at) ?? "", o: map.get(r.order_id) }));
  const list = rows.filter((r) => r.day >= from && r.day <= to && (!scopedOrderIds || scopedOrderIds.has(r.order_id)) && (!type || r.return_type === type) && (!q || `${r.order_number} ${r.awb ?? ""} ${r.remark ?? ""}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <div className="p-4">
      <AddReturn />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">{from === to ? from : `${from} → ${to}`}</span>
        <select value={type} onChange={(e) => setType(e.target.value)} className={sel}><option value="">All types</option><option value="RTO">RTO</option><option value="CUSTOMER_RETURN">Customer Return</option></select>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search Order ID / AWB" className="h-8 w-56 text-xs" />
        <span className="ml-auto text-xs text-muted-foreground">{list.length} returns</span>
      </div>
      <div className="max-h-[640px] overflow-auto rounded-md border">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-muted text-[11px] uppercase text-muted-foreground"><tr>{["Date", "Platform", "Seller", "Order ID / AWB", "SKU", "Type", "Reason", "Condition", "Remark", ""].map((h) => <th key={h} className="px-2 py-2">{h}</th>)}</tr></thead>
          <tbody>{list.map((r) => (
            <tr key={r.id} className="border-t">
              <td className="px-2 py-2 font-mono">{returnDatePending(r) ? <span className="font-sans font-medium text-destructive">Date pending</span> : r.day}</td>
              <td className="px-2 py-2">{r.o ? platformOf(r.o) : "—"}</td>
              <td className="px-2 py-2">{r.o?.firm ?? "—"}</td>
              <td className="px-2 py-2 font-mono">{r.order_number}<div className="text-muted-foreground">{r.awb ?? ""}</div></td>
              <td className="px-2 py-2 font-mono">{r.o?.sku ?? "—"}</td>
              <td className="px-2 py-2">{r.return_type === "RTO" ? "RTO" : "Customer Return"}</td>
              <td className="px-2 py-2">{r.reason}</td>
              <td className="px-2 py-2">{r.condition ?? "—"}</td>
              <td className="px-2 py-2 max-w-48 break-words">{r.remark ?? ""}</td>
              <td className="px-2 py-2"><div className="flex gap-1"><Button size="sm" variant="outline" className="h-8 text-xs" aria-label={`Edit return ${r.order_number}`} onClick={() => setEditing(r)}><Pencil className="h-3 w-3" />Edit</Button><Button size="sm" variant="outline" className="h-8 text-xs" onClick={async () => { try { await undo({ data: { id: r.id } }); await refresh(); toast.success("Return undone"); } catch { toast.error("Undo failed"); } }}><RotateCcw className="h-3 w-3" />Undo</Button></div></td>
            </tr>
          ))}</tbody>
        </table>
        {!list.length && <div className="px-5 py-10 text-center text-sm text-muted-foreground">{isLoading ? "Loading returns…" : "No returns yet. Fill the form above and press Add return."}</div>}
      </div>
      {editing && <ReturnEditDialog key={editing.id} row={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
