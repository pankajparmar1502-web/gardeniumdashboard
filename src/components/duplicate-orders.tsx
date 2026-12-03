import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy, TicketPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { OrderTicketDialog, ticketsQuery } from "@/components/tickets-tab";
import type { ParcelLabel } from "@/lib/duplicate-orders";
import { DUPLICATE_ISSUE } from "@/lib/suspicious-tickets";

type Order = { id: string; order_number: string; firm?: string | null; marketplace?: string | null; drive_platform?: string | null };
const same = (a: string, b: string) => a.replace(/\s+/g, "").toUpperCase() === b.replace(/\s+/g, "").toUpperCase();

export function DuplicateOrders({ groups, orders, loading }: { groups: ParcelLabel[][]; orders: Order[]; loading: boolean }) {
  const [open, setOpen] = useState(false);
  const [ticketOrder, setTicketOrder] = useState<Order | null>(null);
  const { data: tickets = [] } = useQuery(ticketsQuery);
  // A parcel label still identifies the order when the order itself is returned or cancelled.
  const orderOf = (label: ParcelLabel): Order => orders.find((o) => same(o.order_number, label.order_number)) ?? { id: label.id, order_number: label.order_number, firm: label.firm, marketplace: label.platform };
  return <section className="my-4">
    <Button variant="outline" aria-expanded={open} onClick={() => setOpen(!open)} className="h-auto min-h-24 w-full justify-start gap-4 rounded-lg bg-card p-4 text-left sm:w-72">
      <Copy className="h-5 w-5 shrink-0 text-risk-red" />
      <span><span className="block text-xs font-semibold uppercase text-muted-foreground">Duplicate orders · high risk</span><span className="mt-1 block font-mono text-3xl font-semibold">{loading ? "—" : groups.length}</span></span>
    </Button>
    {open && <div className="mt-4 space-y-4">
      {!groups.length && <p className="py-4 text-sm text-muted-foreground">No duplicate orders for these dates.</p>}
      {groups.map((group) => { const first = group[0]; if (!first) return null; const raised = tickets.some((t) => same(t.order_number, first.order_number)); return <div key={first.id} className="overflow-hidden rounded-lg border bg-card">
        <div className="flex flex-wrap items-center gap-3 border-b bg-muted px-4 py-3 text-sm"><b className="font-mono">{first.order_number}</b><span className="text-muted-foreground">{group.length} parcels</span>{raised && <span className="rounded bg-risk-green-soft px-2 py-0.5 text-xs font-medium text-risk-green">Ticket raised</span>}
          <Button size="sm" variant="outline" className="ml-auto" aria-label={`Ticket for ${first.order_number}`} onClick={() => setTicketOrder(orderOf(first))}><TicketPlus className="h-4 w-4" />{raised ? "View ticket" : "Raise ticket"}</Button></div>
        <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b text-xs text-muted-foreground"><tr>{["Platform", "Seller Account", "Order Number", "Tracking ID / AWB", "SKU", "Customer", "PDF page"].map((label) => <th key={label} className="whitespace-nowrap px-4 py-2">{label}</th>)}</tr></thead>
          <tbody>{group.map((label) => <tr key={label.id} className="border-b last:border-0"><td className="px-4 py-3">{label.platform}</td><td className="px-4 py-3">{label.firm ?? "—"}</td><td className="px-4 py-3 font-mono text-xs">{label.order_number}</td><td className="px-4 py-3 font-mono text-xs">{label.awb}</td><td className="px-4 py-3">{label.sku ?? "—"}</td><td className="px-4 py-3">{label.customer_name ?? "—"}</td><td className="px-4 py-3">{label.page_number}</td></tr>)}</tbody></table></div>
      </div>; })}
    </div>}
    <OrderTicketDialog order={ticketOrder} orders={orders} issue={DUPLICATE_ISSUE} onClose={() => setTicketOrder(null)} />
  </section>;
}
