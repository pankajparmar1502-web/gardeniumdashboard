import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DEFAULT_RULES, RULE_LABELS, mergeRules, type RiskRules } from "@/lib/risk";
import { saveSettings } from "@/lib/api.functions";
import { useAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/_authenticated/settings")({
  component: Settings,
  head: () => ({ meta: [{ title: "Settings — Dispatch Desk" }, { name: "description", content: "Gmail label, report recipients and risk rules." }, { property: "og:title", content: "Settings — Dispatch Desk" }, { property: "og:description", content: "Gmail label, report recipients and risk rules." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
});

function Settings() {
  const { isAdmin } = useAuth();
  const save = useServerFn(saveSettings);
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["settings"], queryFn: async () => (await supabase.from("app_settings").select("*").eq("id", 1).maybeSingle()).data });
  const [label, setLabel] = useState("");
  const [rcpt, setRcpt] = useState("");
  const [rules, setRules] = useState<RiskRules>(DEFAULT_RULES);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data) { setLabel(data.gmail_label); setRcpt(data.report_recipients); setRules(mergeRules(data.risk_rules)); } }, [data]);
  if (!isAdmin) return <p className="text-sm text-muted-foreground">Only administrators can change settings.</p>;
  const submit = async () => {
    setBusy(true);
    try { await save({ data: { gmail_label: label.trim(), report_recipients: rcpt.trim(), risk_rules: rules } }); toast.success("Saved. All orders were re-scored."); qc.invalidateQueries(); }
    catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  return (
    <>
      <PageHeader title="Settings & Risk Rules" actions={<Button onClick={submit} disabled={busy}>{busy ? "Saving…" : "Save settings"}</Button>} />
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="space-y-4 rounded-lg border bg-card p-5">
          <h2 className="font-semibold">Gmail</h2>
          <div className="space-y-1.5"><Label>Gmail label to read</Label><Input value={label} onChange={(e) => setLabel(e.target.value)} className="font-mono" /><p className="text-xs text-muted-foreground">Only emails with this label are checked. Create the label in Gmail and use a filter to apply it to marketplace order emails.</p></div>
          <div className="space-y-1.5"><Label>Report &amp; alert recipients</Label><Input value={rcpt} onChange={(e) => setRcpt(e.target.value)} placeholder="owner@example.com, ops@example.com" /><p className="text-xs text-muted-foreground">Receives the daily 11:15 AM report and Gmail failure alerts. Separate with commas.</p></div>
        </section>
        <section className="rounded-lg border bg-card p-5">
          <div className="flex items-center justify-between"><h2 className="font-semibold">Risk scoring rules</h2><Button variant="ghost" size="sm" onClick={() => setRules(DEFAULT_RULES)}>Reset defaults</Button></div>
          <div className="mt-4 grid gap-3">
            {(Object.keys(DEFAULT_RULES) as (keyof RiskRules)[]).map((k) => (
              <div key={k} className="flex items-center justify-between gap-4">
                <Label className="text-sm font-normal">{RULE_LABELS[k]}</Label>
                <Input type="number" step={k === "addressSimilarity" ? 0.05 : 1} className="w-24 font-mono" value={rules[k]} onChange={(e) => setRules({ ...rules, [k]: Number(e.target.value) })} />
              </div>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
