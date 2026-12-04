import { useState } from "react";
import { FileSpreadsheet, FileText } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { exportSummaryTable } from "@/lib/order-export";

export type ExportTable = { columns: string[]; rows: (string | number)[][]; summary: (string | number)[][]; title: string; name: string };
const PDF_ROW_LIMIT = 5000;

/** Save the rows currently on screen (after filters) as Excel or PDF. */
export function ExportButtons({ table, disabled, size = "sm" }: { table: () => ExportTable | Promise<ExportTable>; disabled?: boolean; size?: "sm" | "default" }) {
  const [busy, setBusy] = useState<"xlsx" | "pdf" | null>(null);
  const run = async (format: "xlsx" | "pdf") => {
    if (busy) return;
    setBusy(format);
    try {
      const t = await table();
      if (!t.rows.length) { toast.error("Save karne ke liye koi data nahi hai"); return; }
      if (format === "pdf" && t.rows.length > PDF_ROW_LIMIT) { toast.error(`PDF ke liye ${t.rows.length} rows bahut zyada hain — Excel lein ya filter lagayein`); return; }
      await exportSummaryTable(format, t.columns, t.rows, t.summary, t.title, t.name);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Download failed"); }
    finally { setBusy(null); }
  };
  return <div className="flex gap-2">
    <Button type="button" size={size} variant="outline" className="border-primary/40 text-primary hover:text-primary" disabled={disabled || busy !== null} onClick={() => run("xlsx")}><FileSpreadsheet className="mr-1 h-4 w-4" />{busy === "xlsx" ? "Saving…" : "Excel"}</Button>
    <Button type="button" size={size} variant="outline" className="border-destructive/40 text-destructive hover:text-destructive" disabled={disabled || busy !== null} onClick={() => run("pdf")}><FileText className="mr-1 h-4 w-4" />{busy === "pdf" ? "Saving…" : "PDF"}</Button>
  </div>;
}
