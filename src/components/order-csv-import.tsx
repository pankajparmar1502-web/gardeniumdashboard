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
import { ORDER_FILE_FIRMS, type OrderFilePlatform } from "@/lib/firms";
import { parseOrderFile, type ParsedOrderFile } from "@/lib/order-csv";

const PLATFORMS = Object.keys(ORDER_FILE_FIRMS) as OrderFilePlatform[];
/** Meesho reports are CSV; Flipkart reports are Excel with an "Orders" sheet, read here as CSV text. */
async function fileText(f: File, platform: OrderFilePlatform) {
  if (/\.csv$/i.test(f.name)) return f.text();
  if (platform !== "Flipkart" || !/\.xlsx?$/i.test(f.name)) throw new Error(platform === "Flipkart" ? "Flipkart ki Excel ya CSV file chunein" : "Meesho ki CSV file chunein");
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await f.arrayBuffer());
  const sheet = wb.Sheets[wb.SheetNames.find((n) => /^orders$/i.test(n.trim())) ?? wb.SheetNames[0] ?? ""];
  if (!sheet) throw new Error("File me koi sheet nahi mili");
  // Flipkart's file declares only its header row as the sheet size, so measure the real cells.
  let rows = 0, cols = 0;
  for (const key of Object.keys(sheet)) { if (key.startsWith("!")) continue; const cell = XLSX.utils.decode_cell(key); rows = Math.max(rows, cell.r); cols = Math.max(cols, cell.c); }
  sheet["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows, c: cols } });
  return XLSX.utils.sheet_to_csv(sheet);
}
export function OrderCsvImportDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const run = useServerFn(importMonthlyOrderCsv);
  const [platform, setPlatform] = useState<OrderFilePlatform>("Meesho");
  const [firm, setFirm] = useState("");
  const [file, setFile] = useState<{ name: string; text: string; parsed: ParsedOrderFile } | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const firms: readonly string[] = ORDER_FILE_FIRMS[platform];
  async function read(f: File | undefined) {
    setFile(null);
    if (!f) return;
    if (f.size > 8_000_000) { toast.error("File 8 MB se badi hai"); return; }
    try { const text = await fileText(f, platform); if (text.length > 8_000_000) throw new Error("File bahut badi hai"); setFile({ name: f.name, text, parsed: parseOrderFile(text, platform) }); }
    catch (e) { toast.error(e instanceof Error ? e.message : "File read nahi hui"); }
  }
  async function save() {
    if (!file || !firm) return;
    setBusy(true);
    try {
      const r = await run({ data: { platform, firm, filename: file.name, text: file.text } });
      if (!r.ok) { toast.error(r.errors[0] ?? "Import failed"); return; }
      await qc.invalidateQueries();
      toast.success(`${r.imported} orders added${r.already ? ` · ${r.already} pehle se the` : ""}${r.returns ? ` · ${r.returns} returns bane` : ""}${r.cancelled ? ` · ${r.cancelled} cancelled mark hue` : ""}`);
      onClose();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Import failed"); } finally { setBusy(false); }
  }
  const p = file?.parsed;
  const pending = p?.orders.filter((o) => o.ret && !o.ret.date).length ?? 0;
  return <Dialog open onOpenChange={(v) => { if (!v && !busy) onClose(); }}><DialogContent className="max-h-[90vh] max-w-[calc(100%-2rem)] overflow-y-auto sm:max-w-lg">
    <DialogHeader><DialogTitle>Monthly order file</DialogTitle><DialogDescription>{platform === "Meesho" ? "Purane mahine ke orders Meesho seller panel ki order report (CSV) se. File me dispatch date nahi hoti, isliye Order Date ko dispatch date maana jayega." : "Purane mahine ke orders Flipkart seller panel ki order report (Excel) se. Dispatch date aur return date file se li jayegi; file me price nahi hota, isliye amount khaali rahega."}</DialogDescription></DialogHeader>
    <div className="space-y-1 text-sm font-medium"><span>Marketplace</span><Select value={platform} onValueChange={(v) => { setPlatform(v as OrderFilePlatform); setFirm(""); setFile(null); setFileKey((k) => k + 1); }} disabled={busy}><SelectTrigger aria-label="Marketplace"><SelectValue /></SelectTrigger><SelectContent>{PLATFORMS.map((x) => <SelectItem key={x} value={x}>{x}</SelectItem>)}</SelectContent></Select></div>
    <div className="space-y-1 text-sm font-medium"><span>Firm</span><Select value={firm} onValueChange={setFirm} disabled={busy}><SelectTrigger aria-label="Firm"><SelectValue placeholder="Firm chunein" /></SelectTrigger><SelectContent>{firms.map((f) => <SelectItem key={f} value={f}>{f === "Vanyora" ? "VANYORA HUB" : f}</SelectItem>)}</SelectContent></Select></div>
    <label className="block space-y-1 text-sm font-medium">Order report ({platform === "Meesho" ? "CSV" : "Excel / CSV"})<Input key={fileKey} aria-label="Order report file" type="file" accept={platform === "Meesho" ? ".csv" : ".xlsx,.xls,.csv"} disabled={busy} onChange={(e) => void read(e.target.files?.[0])} /></label>
    {p && <div className="space-y-2 text-sm">
      {p.errors.length > 0 ? <div role="alert" className="text-destructive">{p.errors.map((e) => <p key={e}>{e}</p>)}</div> : <>
        <p><span className="font-semibold tabular-nums">{p.dispatched}</span> dispatched orders{p.from && p.to ? ` · ${p.from} se ${p.to}` : ""}</p>
        {p.cancelled > 0 && <p><span className="font-semibold tabular-nums">{p.cancelled}</span> cancelled orders · Cancelled / Exclusions me jayenge</p>}
        <table className="w-full text-sm"><tbody>{Object.entries(p.statusCounts).sort((a, b) => b[1] - a[1]).map(([status, count]) => <tr key={status} className="border-t"><td className="py-1.5">{status}</td><td className="py-1.5 text-right tabular-nums">{count}</td><td className={`py-1.5 pl-3 text-right text-xs ${p.importedCounts[status] ? "text-primary" : "text-muted-foreground"}`}>{p.importedCounts[status] ? "Import" : "Skip"}</td></tr>)}</tbody></table>
        {p.returns > 0 && <p><span className="font-semibold tabular-nums">{p.returns}</span> orders Returns me bhi jayenge{pending ? ` — ${pending} RTO "RTO date pending" ke saath, kyunki file me return ki tareekh nahi hai` : " — file ki return date ke saath"}.</p>}
        {p.duplicates > 0 && <p className="text-xs text-muted-foreground">{p.duplicates} repeat order number ek hi baar liye jayenge.</p>}
        <p className="text-xs text-muted-foreground">Jo order pehle se maujood hain wo dobara nahi judenge; unka return sirf tab banega jab pehle se na ho.</p>
      </>}
    </div>}
    <DialogFooter><Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button><Button disabled={busy || !firm || !p?.orders.length || !!p.errors.length} onClick={save}><Upload className="size-4" />{busy ? "Importing…" : "Import orders"}</Button></DialogFooter>
  </DialogContent></Dialog>;
}
