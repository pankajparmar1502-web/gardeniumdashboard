import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { importMonthlyOrderCsv } from "@/lib/api.functions";
import { MEESHO_FIRMS } from "@/lib/firms";
import { isDispatchedStatus, parseMeeshoOrderCsv } from "@/lib/order-csv";

type Firm = (typeof MEESHO_FIRMS)[number];
export function OrderCsvImportDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const run = useServerFn(importMonthlyOrderCsv);
  const [firm, setFirm] = useState<Firm | "">("");
  const [file, setFile] = useState<{ name: string; text: string; parsed: ReturnType<typeof parseMeeshoOrderCsv> } | null>(null);
  const [busy, setBusy] = useState(false);
  async function read(f: File | undefined) {
    if (!f) return;
    if (!f.name.toLowerCase().endsWith(".csv")) { toast.error("Sirf Meesho ki CSV file chunein"); return; }
    if (f.size > 8_000_000) { toast.error("File 8 MB se badi hai"); return; }
    const text = await f.text();
    setFile({ name: f.name, text, parsed: parseMeeshoOrderCsv(text) });
  }
  async function save() {
    if (!file || !firm) return;
    setBusy(true);
    try {
      const r = await run({ data: { firm, filename: file.name, text: file.text } });
      if (!r.ok) { toast.error(r.errors[0] ?? "Import failed"); return; }
      await qc.invalidateQueries();
      toast.success(`${r.imported} orders added${r.already ? ` · ${r.already} pehle se the` : ""}`);
      onClose();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Import failed"); } finally { setBusy(false); }
  }
  const p = file?.parsed;
  return <Dialog open onOpenChange={(v) => { if (!v && !busy) onClose(); }}><DialogContent className="max-h-[90vh] max-w-[calc(100%-2rem)] overflow-y-auto sm:max-w-lg">
    <DialogHeader><DialogTitle>Monthly order CSV (Meesho)</DialogTitle><DialogDescription>Purane mahine ke orders Meesho seller panel ki order report se. File me dispatch date nahi hoti, isliye Order Date ko dispatch date maana jayega.</DialogDescription></DialogHeader>
    <label className="block space-y-1 text-sm font-medium">Firm<Select value={firm} onValueChange={(v) => setFirm(v as Firm)} disabled={busy}><SelectTrigger aria-label="Firm"><SelectValue placeholder="Firm chunein" /></SelectTrigger><SelectContent>{MEESHO_FIRMS.map((f) => <SelectItem key={f} value={f}>{f === "Vanyora" ? "VANYORA HUB" : f}</SelectItem>)}</SelectContent></Select></label>
    <label className="block space-y-1 text-sm font-medium">Order report (CSV)<Input aria-label="Order report file" type="file" accept=".csv" disabled={busy} onChange={(e) => void read(e.target.files?.[0])} /></label>
    {p && <div className="space-y-2 text-sm">
      {p.errors.length > 0 ? <div role="alert" className="text-destructive">{p.errors.map((e) => <p key={e}>{e}</p>)}</div> : <>
        <p><span className="font-semibold tabular-nums">{p.orders.length}</span> dispatched orders · {p.from} se {p.to}</p>
        <table className="w-full text-sm"><tbody>{Object.entries(p.statusCounts).sort((a, b) => b[1] - a[1]).map(([status, count]) => <tr key={status} className="border-t"><td className="py-1.5">{status}</td><td className="py-1.5 text-right tabular-nums">{count}</td><td className={`py-1.5 pl-3 text-right text-xs ${isDispatchedStatus(status === "(blank)" ? "" : status) ? "text-primary" : "text-muted-foreground"}`}>{isDispatchedStatus(status === "(blank)" ? "" : status) ? "Import" : "Skip"}</td></tr>)}</tbody></table>
        {p.duplicates > 0 && <p className="text-xs text-muted-foreground">{p.duplicates} repeat order number ek hi baar liye jayenge.</p>}
        <p className="text-xs text-muted-foreground">Jo order pehle se maujood hain wo dobara nahi judenge.</p>
      </>}
    </div>}
    <DialogFooter><Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button><Button disabled={busy || !firm || !p?.orders.length || !!p.errors.length} onClick={save}><Upload className="size-4" />{busy ? "Importing…" : "Import orders"}</Button></DialogFooter>
  </DialogContent></Dialog>;
}
