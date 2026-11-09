import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { excludeOrders, restoreExclusion } from "@/lib/api.functions";
import { exclusionsQuery } from "@/lib/exclusions-query";
import { istDate } from "@/lib/dashboard-stats";
import { platformOf } from "@/lib/dispatch-report";

const sel = "h-8 rounded-md border bg-background px-2 text-xs";
export const EXCLUDE_REASONS = ["Cancelled by customer / marketplace", "Non-serviceable zone", "Out of stock"] as const;

function useRefreshExclusions() {
  const qc = useQueryClient();
  return async () => {
    await qc.invalidateQueries({ queryKey: exclusionsQuery.queryKey });
    await qc.invalidateQueries({ queryKey: ["report-orders"] });
  };
}

function AddExclusion() {
  const save = useServerFn(excludeOrders);
  const refresh = useRefreshExclusions();
  const [refs, setRefs] = useState("");
  const [reason, setReason] = useState<(typeof EXCLUDE_REASONS)[number]>(EXCLUDE_REASONS[0]);
  const [remark, setRemark] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const list = refs.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
    if (!list.length) { toast.error("Enter Order ID or AWB"); return; }
    setBusy(true);
    try {
      const r = await save({ data: { ids: [], refs: list, reason, remark: remark || undefined } });
      if (r.excluded) toast.success(`${r.excluded} order(s) cancelled/excluded`);
      if (r.already) toast.info(`${r.already} already excluded`);
      if (r.excluded === 0 && !r.already) toast.warning("No matching orders found — check the numbers");
      if (r.excluded) { setRefs(""); setRemark(""); }
      await refresh();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Exclude failed"); }
    finally { setBusy(false); }
  };
  return (
    <div className="mb-4 rounded-md border bg-muted/40 p-3">
      <div className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Add cancel / NSZ</div>
      <div className="flex flex-wrap items-center gap-2">
        <Input value={refs} onChange={(e) => setRefs(e.target.value)} placeholder="Order ID / AWB (many: comma se)" className="h-8 w-64 text-xs" />
        <select value={reason} onChange={(e) => setReason(e.target.value as typeof reason)} className={sel} aria-label="Reason">{EXCLUDE_REASONS.map((x) => <option key={x}>{x}</option>)}</select>
        <Input value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="Remark (optional)" maxLength={500} className="h-8 w-48 text-xs" />
        <Button size="sm" className="h-8 text-xs" disabled={busy} onClick={submit}>{busy ? "Saving…" : "Add"}</Button>
      </div>
    </div>
  );
}

export function ExclusionsTab({ orders }: { orders: any[] }) {
  const { data: exclusions = [], isLoading } = useQuery(exclusionsQuery);
  const undo = useServerFn(restoreExclusion);
  const refresh = useRefreshExclusions();
  const [date, setDate] = useState(""); const [reason, setReason] = useState(""); const [q, setQ] = useState("");
  const map = new Map(orders.map((o) => [o.id, o]));
  const rows = exclusions.map((e) => ({ ...e, day: istDate(e.created_at) ?? "", o: map.get(e.order_id) }));
  const dates = [...new Set(rows.map((r) => r.day))];
  const list = rows.filter((r) => (!date || r.day === date) && (!reason || r.reason === reason) && (!q || `${r.order_number} ${r.awb ?? ""} ${r.o?.awb ?? ""} ${r.o?.purchase_order_number ?? ""} ${r.o?.invoice_number ?? ""} ${r.remark ?? ""}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <div className="p-4">
      <AddExclusion />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <select value={date} onChange={(e) => setDate(e.target.value)} className={sel}><option value="">All dates</option>{dates.map((d) => <option key={d}>{d}</option>)}</select>
        <select value={reason} onChange={(e) => setReason(e.target.value)} className={sel}><option value="">All reasons</option>{EXCLUDE_REASONS.map((x) => <option key={x}>{x}</option>)}</select>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search Order ID / AWB" className="h-8 w-56 text-xs" />
        <span className="ml-auto text-xs text-muted-foreground">{list.length} cancelled / NSZ</span>
      </div>
      <div className="max-h-[640px] overflow-auto rounded-md border">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-muted text-[11px] uppercase text-muted-foreground"><tr>{["Date", "Platform", "Seller", "Order ID / AWB", "SKU", "Reason", "Remark", "Marked by", ""].map((h) => <th key={h} className="px-2 py-2">{h}</th>)}</tr></thead>
          <tbody>{list.map((r) => (
            <tr key={r.id} className="border-t">
              <td className="px-2 py-2 font-mono">{r.day}</td>
              <td className="px-2 py-2">{r.o ? platformOf(r.o) : "—"}</td>
              <td className="px-2 py-2">{r.o?.firm ?? "—"}</td>
              <td className="px-2 py-2 font-mono">{r.order_number}<div className="text-muted-foreground">{r.awb ?? ""}</div></td>
              <td className="px-2 py-2 font-mono">{r.o?.sku ?? "—"}</td>
              <td className="px-2 py-2">{r.reason}</td>
              <td className="px-2 py-2 max-w-48 break-words">{r.remark ?? ""}</td>
              <td className="px-2 py-2">{r.marker_email}</td>
              <td className="px-2 py-2"><Button size="sm" variant="outline" className="h-8 text-xs" onClick={async () => { try { await undo({ data: { id: r.id } }); await refresh(); toast.success("Order restored to dispatch"); } catch { toast.error("Undo failed"); } }}><RotateCcw className="h-3 w-3" />Undo</Button></td>
            </tr>
          ))}</tbody>
        </table>
        {!list.length && <div className="px-5 py-10 text-center text-sm text-muted-foreground">{isLoading ? "Loading…" : "No cancelled / NSZ orders yet. Fill the form above and press Add."}</div>}
      </div>
    </div>
  );
}
