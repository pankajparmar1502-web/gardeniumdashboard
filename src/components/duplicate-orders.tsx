import { useState } from "react";
import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ParcelLabel } from "@/lib/duplicate-orders";

export function DuplicateOrders({ groups, loading }: { groups: ParcelLabel[][]; loading: boolean }) {
  const [open, setOpen] = useState(false);
  return <section className="my-4">
    <Button variant="outline" aria-expanded={open} onClick={() => setOpen(!open)} className="h-auto min-h-24 w-full justify-start gap-4 rounded-lg bg-card p-4 text-left sm:w-72">
      <Copy className="h-5 w-5 shrink-0 text-risk-yellow" />
      <span><span className="block text-xs font-semibold uppercase text-muted-foreground">Duplicate orders</span><span className="mt-1 block font-mono text-3xl font-semibold">{loading ? "—" : groups.length}</span></span>
    </Button>
    {open && <div className="mt-4 space-y-4">
      {!groups.length && <p className="py-4 text-sm text-muted-foreground">No duplicate orders for these dates.</p>}
      {groups.map((group) => <div key={group[0]?.id} className="overflow-hidden rounded-lg border bg-card">
        <div className="flex flex-wrap gap-3 border-b bg-muted px-4 py-3 text-sm"><b className="font-mono">{group[0]?.order_number}</b><span className="text-muted-foreground">{group.length} parcels</span></div>
        <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b text-xs text-muted-foreground"><tr>{["Platform", "Seller Account", "Order Number", "Tracking ID / AWB", "SKU", "Customer", "PDF page"].map((label) => <th key={label} className="whitespace-nowrap px-4 py-2">{label}</th>)}</tr></thead>
          <tbody>{group.map((label) => <tr key={label.id} className="border-b last:border-0"><td className="px-4 py-3">{label.platform}</td><td className="px-4 py-3">{label.firm ?? "—"}</td><td className="px-4 py-3 font-mono text-xs">{label.order_number}</td><td className="px-4 py-3 font-mono text-xs">{label.awb}</td><td className="px-4 py-3">{label.sku ?? "—"}</td><td className="px-4 py-3">{label.customer_name ?? "—"}</td><td className="px-4 py-3">{label.page_number}</td></tr>)}</tbody></table></div>
      </div>)}
    </div>}
  </section>;
}