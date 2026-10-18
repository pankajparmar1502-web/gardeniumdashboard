import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app-shell";
import { fmtIST } from "@/components/risk";

export const Route = createFileRoute("/_authenticated/audit")({
  component: Audit,
  head: () => ({ meta: [{ title: "Audit logs — Dispatch Desk" }, { name: "description", content: "Who did what and when." }, { property: "og:title", content: "Audit logs — Dispatch Desk" }, { property: "og:description", content: "Who did what and when." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
});

const ACTIONS: Record<string, string> = { review_order: "Order decision", manual_upload: "Manual upload", manual_run: "Manual analysis run", update_settings: "Settings changed", set_role: "User access changed", gmail_error: "Gmail error" };

function Audit() {
  const { data } = useQuery({ queryKey: ["audit"], queryFn: async () => (await supabase.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(300)).data ?? [] });
  return (
    <>
      <PageHeader title="Audit Logs" subtitle="Latest 300 actions." />
      <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-full min-w-[700px] text-sm">
          <thead className="border-b bg-muted/50 text-left text-xs uppercase text-muted-foreground"><tr><th className="px-4 py-2.5">When (IST)</th><th className="px-4">User</th><th className="px-4">Action</th><th className="px-4">Details</th></tr></thead>
          <tbody>
            {data?.map((a) => (
              <tr key={a.id} className="border-b align-top last:border-0">
                <td className="whitespace-nowrap px-4 py-2.5">{fmtIST(a.created_at)}</td><td className="px-4">{a.user_email ?? "System"}</td><td className="px-4">{ACTIONS[a.action] ?? a.action}</td>
                <td className="max-w-md truncate px-4 font-mono text-xs text-muted-foreground" title={JSON.stringify(a.details)}>{JSON.stringify(a.details)}</td>
              </tr>
            ))}
            {data && !data.length && <tr><td colSpan={4} className="py-10 text-center text-muted-foreground">No activity yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
