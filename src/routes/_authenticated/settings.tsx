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
import { PasswordCard } from "@/components/password-card";

export const Route = createFileRoute("/_authenticated/settings")({
  component: Settings,
  head: () => ({ meta: [{ title: "Settings — Dispatch Desk" }, { name: "description", content: "Google Drive folder, report recipients and risk rules." }, { property: "og:title", content: "Settings — Dispatch Desk" }, { property: "og:description", content: "Google Drive folder, report recipients and risk rules." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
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
  useEffect(() => { if (data) { setLabel(data.drive_root_folder); setRcpt(data.report_recipients); setRules(mergeRules(data.risk_rules)); } }, [data]);
  if (!isAdmin) return <p className="text-sm text-muted-foreground">Only administrators can change settings.</p>;
  const submit = async () => {
    setBusy(true);
    try { await save({ data: { drive_root_folder: label.trim(), report_recipients: rcpt.trim(), risk_rules: rules } }); toast.success("Saved. All orders were re-scored."); qc.invalidateQueries(); }
    catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  return (
    <>
      <PageHeader title="Settings & Risk Rules" actions={<Button onClick={submit} disabled={busy}>{busy ? "Saving…" : "Save settings"}</Button>} />
      <section className="mb-6 border-y py-5" aria-labelledby="sku-rules-title">
        <h2 id="sku-rules-title" className="font-semibold">SKU Listing &amp; Suffix Rules</h2>
        <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="font-medium">Single listing — Master SKU</dt><dd className="text-muted-foreground">Jaise (I) 16 MM HOLD 100. Capital/small letters aur extra ya missing spacing ka farq ignore hota hai; spelling sahi rakhein.</dd></div>
          <div><dt className="font-medium">* — Dusri listing, same account</dt><dd className="text-muted-foreground">Jaise (S) Zade*. Ek hi SKU same account mein dobara listed hai.</dd></div>
          <div><dt className="font-medium">V — Variation listing</dt><dd className="text-muted-foreground">Jaise (I) 16 MM HOLD 100V. Har listing ek baar count hogi.</dd></div>
          <div><dt className="font-medium">V* — Dusri variation listing</dt><dd className="text-muted-foreground">Jaise (I) 16 MM HOLD 100V*. Same account mein variation dobara listed hai.</dd></div>
          <div><dt className="font-medium">Pending</dt><dd className="text-muted-foreground">Selected account mein jis Master SKU ki listing nahi hai. All Accounts mein kisi bhi account mein listed nahi.</dd></div>
          <div><dt className="font-medium">SKU mismatch</dt><dd className="text-muted-foreground">Capital/small letters aur extra ya missing spacing ka farq mismatch nahi hai. Master SKU ya allowed suffix na mile, ya spelling alag ho, tab warning aayegi.</dd></div>
        </dl>
      </section>
      <PasswordCard />
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="space-y-4 rounded-lg border bg-card p-5">
          <h2 className="font-semibold">Google Drive &amp; reports</h2>
          <div className="space-y-1.5"><Label htmlFor="drive-root">Drive root folder</Label><Input id="drive-root" value={label} onChange={(e) => setLabel(e.target.value)} className="font-mono" /></div>
          <div className="space-y-1.5"><Label htmlFor="report-recipients">Report recipients</Label><Input id="report-recipients" value={rcpt} onChange={(e) => setRcpt(e.target.value)} placeholder="owner@example.com, ops@example.com" /><p className="text-xs text-muted-foreground">Separate recipients with commas.</p></div>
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
