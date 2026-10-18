import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app-shell";
import { RiskBadge, REVIEW_TEXT, fmtIST } from "@/components/risk";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { reviewOrder } from "@/lib/api.functions";

export const Route = createFileRoute("/_authenticated/orders/$id")({
  component: OrderDetail,
  head: () => ({ meta: [{ title: "Order detail — Dispatch Desk" }, { name: "description", content: "Order risk reasons and review decision." }, { property: "og:title", content: "Order detail — Dispatch Desk" }, { property: "og:description", content: "Order risk reasons and review decision." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
});

function OrderDetail() {
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const review = useServerFn(reviewOrder);
  const [note, setNote] = useState("");
  const { data: o } = useQuery({
    queryKey: ["order", id],
    queryFn: async () => {
      const { data } = await supabase.from("orders").select("*").eq("id", id).maybeSingle();
      let file = null;
      if (data?.source_file_id) file = (await supabase.from("source_files").select("filename, source, email_subject, created_at").eq("id", data.source_file_id).maybeSingle()).data;
      return data ? { ...data, file } : null;
    },
  });
  if (!o) return <div className="text-sm text-muted-foreground">Loading…</div>;
  const decide = async (status: "APPROVED" | "ON_HOLD" | "CANCEL_RECOMMENDED" | "PENDING") => {
    try { await review({ data: { id, status, note: note || undefined } }); toast.success("Decision saved"); qc.invalidateQueries(); } catch (e) { toast.error((e as Error).message); }
  };
  const reasons = (o.risk_reasons as string[]) ?? [];
  const F = ({ k, v }: { k: string; v: any }) => <div><dt className="text-xs text-muted-foreground">{k}</dt><dd className="mt-0.5 text-sm">{v ?? "—"}</dd></div>;
  return (
    <>
      <PageHeader title={o.order_number} subtitle={<span className="flex items-center gap-2"><RiskBadge level={o.risk_level} /> score {o.risk_score}</span>} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <section className="rounded-lg border bg-card p-5">
            <h2 className="mb-3 font-semibold">Why this order was flagged</h2>
            {reasons.length ? <ul className="space-y-2 text-sm">{reasons.map((r, i) => <li key={i} className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-foreground/40" />{r}</li>)}</ul> : <p className="text-sm text-muted-foreground">No suspicious patterns found.</p>}
            <p className="mt-4 text-xs text-muted-foreground">These are patterns only. The final decision is made by your team.</p>
            {o.cluster_id && <Link to="/clusters/$id" params={{ id: o.cluster_id }} className="mt-3 inline-block text-sm text-primary hover:underline">View related orders →</Link>}
          </section>
          {o.extraction_status !== "OK" && (
            <div className="rounded-lg border border-risk-yellow/40 bg-risk-yellow-soft p-4 text-sm">
              <b className="text-risk-yellow">EXTRACTION_REVIEW_REQUIRED</b> — read with {Math.round(Number(o.extraction_confidence) * 100)}% confidence. Missing: {((o.missing_fields as string[]) ?? []).join(", ")}. Check against the PDF before relying on the risk result.
            </div>
          )}
          <section className="rounded-lg border bg-card p-5">
            <h2 className="mb-1 font-semibold">Order details (from PDF)</h2>
            <p className="mb-4 text-xs text-muted-foreground">{o.source_pdf ?? o.file?.filename} · page {o.page_number ?? "—"} · {o.extraction_method === "OCR" ? "AI reading" : "text"} · confidence {Math.round(Number(o.extraction_confidence) * 100)}%. Blank = not on the PDF.</p>
            <dl className="grid gap-4 sm:grid-cols-3">
              <F k="Customer" v={o.customer_name} /><F k="City / State" v={`${o.city ?? ""}, ${o.state ?? ""}`} /><F k="Pincode" v={o.pincode} />
              <div className="sm:col-span-3"><F k="Address" v={o.address_raw} /></div>
              <F k="Marketplace" v={o.marketplace} /><F k="Payment" v={o.payment} /><F k="Amount" v={o.amount != null ? `₹${o.amount}` : null} />
              <F k="SKU" v={o.sku} /><F k="Quantity" v={o.quantity} /><F k="Product" v={o.product} />
              <F k="Invoice no." v={o.invoice_number} /><F k="Order date" v={fmtIST(o.order_date)} /><F k="Invoice date" v={fmtIST(o.invoice_date)} />
              <F k="Courier" v={o.courier} /><F k="AWB / tracking" v={<span className="font-mono">{o.awb}</span>} /><F k="Route" v={o.route_code} />
              <F k="PO number" v={o.purchase_order_number} /><F k="Size" v={o.size} /><F k="Colour" v={o.color} />
              <F k="HSN" v={o.hsn} /><F k="Pickup" v={o.pickup_info} /><F k="Shipping codes" v={o.shipping_codes} />
              <F k="Gross" v={o.gross_amount != null ? `₹${o.gross_amount}` : null} /><F k="Discount" v={o.discount != null ? `₹${o.discount}` : null} /><F k="Taxable value" v={o.taxable_value != null ? `₹${o.taxable_value}` : null} />
              <F k="Tax" v={o.tax_amount != null ? `₹${o.tax_amount}` : null} /><F k="Seen in PDFs" v={o.seen_count} /><F k="Received" v={fmtIST(o.created_at)} />
            </dl>
          </section>
          <details className="rounded-lg border bg-card p-5">
            <summary className="cursor-pointer font-semibold">Original PDF text (audit)</summary>
            <pre className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap rounded bg-muted p-3 font-mono text-xs">{o.raw_pdf_text || "(not stored for older orders)"}</pre>
          </details>
        </div>
        <section className="h-fit rounded-lg border bg-card p-5">
          <h2 className="font-semibold">Decision</h2>
          <p className="mt-1 text-sm">Current: <b>{REVIEW_TEXT[o.review_status]}</b></p>
          {o.reviewed_at && <p className="text-xs text-muted-foreground">Updated {fmtIST(o.reviewed_at)}</p>}
          {o.review_note && <p className="mt-2 rounded bg-muted p-2 text-sm">{o.review_note}</p>}
          <Textarea className="mt-4" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="mt-3 grid gap-2">
            <Button onClick={() => decide("APPROVED")}>Approve to ship</Button>
            <Button variant="outline" onClick={() => decide("ON_HOLD")}>Put on hold</Button>
            <Button variant="destructive" onClick={() => decide("CANCEL_RECOMMENDED")}>Recommend cancel</Button>
            <Button variant="ghost" size="sm" onClick={() => decide("PENDING")}>Reset to pending</Button>
          </div>
        </section>
      </div>
    </>
  );
}
