import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app-shell";
import { fmtIST } from "@/components/risk";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export const Route = createFileRoute("/_authenticated/extraction")({
  component: Extraction,
  head: () => ({ meta: [{ title: "Extraction review — Dispatch Desk" }, { name: "description", content: "Orders and pages the PDF reader could not read confidently." }, { property: "og:title", content: "Extraction review — Dispatch Desk" }, { property: "og:description", content: "Orders and pages the PDF reader could not read confidently." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
});

const FIELD: Record<string, string> = { customer_name: "Name", address_raw: "Address", pincode: "Pincode", city: "City", state: "State", awb: "Tracking no.", sku: "SKU", product: "Product", courier: "Courier", payment: "Payment type" };

function Extraction() {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["extraction"],
    queryFn: async () => {
      const [o, i] = await Promise.all([
        supabase.from("orders").select("id, order_number, customer_name, source_pdf, page_number, extraction_method, extraction_confidence, missing_fields, created_at").eq("extraction_status", "EXTRACTION_REVIEW_REQUIRED").order("created_at", { ascending: false }).limit(300),
        supabase.from("extraction_issues").select("*").eq("resolved", false).order("created_at", { ascending: false }).limit(300),
      ]);
      return { orders: o.data ?? [], issues: i.data ?? [] };
    },
  });
  const resolve = async (id: string) => {
    const { error } = await supabase.from("extraction_issues").update({ resolved: true }).eq("id", id);
    if (error) toast.error(error.message); else qc.invalidateQueries({ queryKey: ["extraction"] });
  };
  return (
    <>
      <PageHeader title="Extraction Review" subtitle="Reading problems only — separate from risk. Check these against the original PDF." />
      <Tabs defaultValue="orders">
        <TabsList>
          <TabsTrigger value="orders">Uncertain orders ({data?.orders.length ?? 0})</TabsTrigger>
          <TabsTrigger value="pages">Unreadable pages ({data?.issues.length ?? 0})</TabsTrigger>
        </TabsList>
        <TabsContent value="orders">
          <div className="overflow-x-auto rounded-lg border bg-card">
            <table className="w-full min-w-[800px] text-sm">
              <thead className="border-b bg-muted/50 text-left text-xs uppercase text-muted-foreground"><tr><th className="px-4 py-2.5">Order</th><th className="px-3">Customer</th><th className="px-3">Source PDF · page</th><th className="px-3">Method</th><th className="px-3">Confidence</th><th className="px-3">Missing</th></tr></thead>
              <tbody>
                {data?.orders.map((o) => (
                  <tr key={o.id} className="border-b last:border-0">
                    <td className="px-4 py-2 font-mono text-xs"><Link to="/orders/$id" params={{ id: o.id }} className="text-primary hover:underline">{o.order_number}</Link></td>
                    <td className="px-3">{o.customer_name ?? "—"}</td>
                    <td className="px-3 font-mono text-xs">{o.source_pdf} · p{o.page_number}</td>
                    <td className="px-3 text-xs">{o.extraction_method === "OCR" ? "AI reading (scanned)" : "Text"}</td>
                    <td className="px-3 font-mono text-risk-yellow">{Math.round(Number(o.extraction_confidence) * 100)}%</td>
                    <td className="px-3 text-xs">{((o.missing_fields as string[]) ?? []).map((f) => FIELD[f] ?? f).join(", ")}</td>
                  </tr>
                ))}
                {data && !data.orders.length && <tr><td colSpan={6} className="py-10 text-center text-muted-foreground">All orders were read confidently.</td></tr>}
              </tbody>
            </table>
          </div>
        </TabsContent>
        <TabsContent value="pages">
          <div className="space-y-3">
            {data?.issues.map((x) => (
              <details key={x.id} className="rounded-lg border bg-card p-4">
                <summary className="flex cursor-pointer flex-wrap items-center gap-3 text-sm">
                  <span className="font-mono text-xs">{x.source_pdf} · page {x.page_number}</span>
                  <span className="text-risk-red">{x.reason}</span>
                  <span className="ml-auto text-xs text-muted-foreground">{fmtIST(x.created_at)}</span>
                  <Button size="sm" variant="outline" onClick={(e) => { e.preventDefault(); resolve(x.id); }}>Mark checked</Button>
                </summary>
                <pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap rounded bg-muted p-3 font-mono text-xs">{x.raw_pdf_text || "(no text on this page)"}</pre>
              </details>
            ))}
            {data && !data.issues.length && <div className="rounded-lg border bg-card p-10 text-center text-sm text-muted-foreground">No unreadable pages.</div>}
          </div>
        </TabsContent>
      </Tabs>
    </>
  );
}
