import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app-shell";
import { RiskBadge, REVIEW_TEXT, fmtIST } from "@/components/risk";

export const Route = createFileRoute("/_authenticated/clusters/$id")({
  component: Cluster,
  head: () => ({ meta: [{ title: "Related orders — Dispatch Desk" }, { name: "description", content: "Orders grouped by shared address or name." }, { property: "og:title", content: "Related orders — Dispatch Desk" }, { property: "og:description", content: "Orders grouped by shared address or name." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
});

function Cluster() {
  const { id } = Route.useParams();
  const { data } = useQuery({
    queryKey: ["cluster", id],
    queryFn: async () => {
      const [c, o] = await Promise.all([
        supabase.from("clusters").select("*").eq("id", id).maybeSingle(),
        supabase.from("orders").select("id, order_number, customer_name, address_raw, city, pincode, payment, sku, quantity, awb, risk_score, risk_level, review_status, created_at").eq("cluster_id", id).order("created_at"),
      ]);
      return { c: c.data, orders: o.data ?? [] };
    },
  });
  if (!data) return <div className="text-sm text-muted-foreground">Loading…</div>;
  if (!data.c) return <div className="text-sm text-muted-foreground">This group no longer exists (it may have been recalculated).</div>;
  return (
    <>
      <PageHeader title="Related order group" subtitle={<span className="flex items-center gap-2"><RiskBadge level={data.c.risk_level} /> {data.c.order_count} orders · highest score {data.c.max_score}</span>} />
      <p className="mb-4 text-sm text-muted-foreground">These orders share a similar address and/or the same customer name in the same pincode.</p>
      <div className="space-y-3">
        {data.orders.map((o) => (
          <Link key={o.id} to="/orders/$id" params={{ id: o.id }} className="block rounded-lg border bg-card p-4 hover:border-ring">
            <div className="flex flex-wrap items-center gap-3"><RiskBadge level={o.risk_level} short /><span className="font-mono text-xs">{o.order_number}</span><span className="font-mono text-xs text-muted-foreground">score {o.risk_score}</span><span className="ml-auto text-xs text-muted-foreground">{REVIEW_TEXT[o.review_status]} · {fmtIST(o.created_at)}</span></div>
            <div className="mt-2 text-sm font-medium">{o.customer_name}</div>
            <div className="text-sm text-muted-foreground">{o.address_raw}, {o.city} {o.pincode}</div>
            <div className="mt-1 text-xs">{o.payment} · {o.sku} × {o.quantity} · AWB <span className="font-mono">{o.awb}</span></div>
          </Link>
        ))}
      </div>
    </>
  );
}
