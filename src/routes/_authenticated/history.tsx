import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app-shell";
import { fmtIST, STATUS_STYLE } from "@/components/risk";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export const Route = createFileRoute("/_authenticated/history")({
  component: History,
  head: () => ({ meta: [{ title: "Analysis history — Dispatch Desk" }, { name: "description", content: "Past analysis runs and processed PDF files." }, { property: "og:title", content: "Analysis history — Dispatch Desk" }, { property: "og:description", content: "Past analysis runs and processed PDF files." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
});

function History() {
  const { data } = useQuery({
    queryKey: ["history"],
    queryFn: async () => {
      const [r, f] = await Promise.all([
        supabase.from("analysis_runs").select("*").order("started_at", { ascending: false }).limit(100),
        supabase.from("source_files").select("*").order("created_at", { ascending: false }).limit(200),
      ]);
      return { runs: r.data ?? [], files: f.data ?? [] };
    },
  });
  const th = "px-3 py-2.5 text-left";
  return (
    <>
      <PageHeader title="Analysis History" subtitle="Every run and every PDF, with its processing status." />
      <Tabs defaultValue="runs">
        <TabsList><TabsTrigger value="runs">Runs</TabsTrigger><TabsTrigger value="files">PDF files</TabsTrigger></TabsList>
        <TabsContent value="runs">
          <div className="overflow-x-auto rounded-lg border bg-card">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="border-b bg-muted/50 text-xs uppercase text-muted-foreground"><tr><th className={th}>Started (IST)</th><th className={th}>Trigger</th><th className={th}>Status</th><th className={th}>PDFs found</th><th className={th}>Processed</th><th className={th}>Failed</th><th className={th}>Duplicate</th><th className={th}>New orders</th><th className={th}>Red / Yellow / Green</th><th className={th}>Issues</th></tr></thead>
              <tbody>
                {data?.runs.map((r) => (
                  <tr key={r.id} className="border-b last:border-0">
                    <td className="px-3 py-2">{fmtIST(r.started_at)}</td><td className="px-3 capitalize">{r.trigger}</td>
                    <td className={`px-3 font-semibold ${STATUS_STYLE[r.status] ?? ""}`}>{r.status}</td>
                    <td className="px-3 font-mono">{r.files_found}</td><td className="px-3 font-mono">{r.files_processed}</td><td className="px-3 font-mono">{r.files_failed}</td><td className="px-3 font-mono">{r.files_duplicate}</td><td className="px-3 font-mono">{r.orders_new}</td>
                    <td className="px-3 font-mono"><span className="text-risk-red">{r.red_count}</span> / <span className="text-risk-yellow">{r.yellow_count}</span> / <span className="text-risk-green">{r.green_count}</span></td>
                    <td className="max-w-xs truncate px-3 text-xs text-muted-foreground" title={r.error ?? ""}>{r.error ?? "—"}</td>
                  </tr>
                ))}
                {data && !data.runs.length && <tr><td colSpan={10} className="py-10 text-center text-muted-foreground">No runs yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </TabsContent>
        <TabsContent value="files">
          <div className="overflow-x-auto rounded-lg border bg-card">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="border-b bg-muted/50 text-xs uppercase text-muted-foreground"><tr><th className={th}>Received</th><th className={th}>File</th><th className={th}>Source</th><th className={th}>Email</th><th className={th}>Status</th><th className={th}>Pages</th><th className={th}>Orders</th><th className={th}>Note</th></tr></thead>
              <tbody>
                {data?.files.map((f) => (
                  <tr key={f.id} className="border-b last:border-0">
                    <td className="px-3 py-2">{fmtIST(f.created_at)}</td><td className="px-3 font-mono text-xs">{f.filename}</td><td className="px-3 capitalize">{f.source}</td>
                    <td className="max-w-[220px] truncate px-3 text-xs text-muted-foreground" title={`${f.email_from ?? ""} — ${f.email_subject ?? ""}`}>{f.email_subject ?? "—"}</td>
                    <td className={`px-3 text-xs font-semibold ${STATUS_STYLE[f.status] ?? ""}`}>{f.status}</td>
                    <td className="px-3 font-mono">{f.page_count ?? "—"}</td><td className="px-3 font-mono">{f.orders_found}</td>
                    <td className="max-w-xs truncate px-3 text-xs text-muted-foreground" title={f.error ?? ""}>{f.error ?? ""}</td>
                  </tr>
                ))}
                {data && !data.files.length && <tr><td colSpan={8} className="py-10 text-center text-muted-foreground">No files yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </TabsContent>
      </Tabs>
    </>
  );
}
