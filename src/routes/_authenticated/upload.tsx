import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { UploadCloud } from "lucide-react";
import { PageHeader } from "@/components/app-shell";
import { uploadPdf } from "@/lib/api.functions";

export const Route = createFileRoute("/_authenticated/upload")({
  component: Upload,
  head: () => ({ meta: [{ title: "Manual upload — Dispatch Desk" }, { name: "description", content: "Upload label PDFs for testing or backup processing." }, { property: "og:title", content: "Manual upload — Dispatch Desk" }, { property: "og:description", content: "Upload label PDFs for testing or backup processing." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
});

function toB64(buf: ArrayBuffer) {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function Upload() {
  const up = useServerFn(uploadPdf);
  const qc = useQueryClient();
  const [log, setLog] = useState<{ name: string; msg: string; ok: boolean }[]>([]);
  const [busy, setBusy] = useState(false);
  const handle = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    for (const f of Array.from(files)) {
      if (!f.name.toLowerCase().endsWith(".pdf")) { setLog((l) => [{ name: f.name, msg: "Not a PDF — skipped", ok: false }, ...l]); continue; }
      if (f.size > 20_000_000) { setLog((l) => [{ name: f.name, msg: "File larger than 20 MB", ok: false }, ...l]); continue; }
      try {
        const r: any = await up({ data: { filename: f.name, base64: toB64(await f.arrayBuffer()) } });
        const msg = r.ok ? (r.files_duplicate ? "Already processed earlier — no duplicates created" : r.files_failed ? `Failed: ${r.errors?.[0] ?? ""}` : r.files_processed ? `${r.orders_new} new orders added · now ${r.red} high risk, ${r.yellow} review` : "No order labels recognised") : r.message;
        setLog((l) => [{ name: f.name, msg, ok: r.ok && !r.files_failed }, ...l]);
      } catch (e) { setLog((l) => [{ name: f.name, msg: (e as Error).message, ok: false }, ...l]); toast.error((e as Error).message); }
    }
    setBusy(false);
    qc.invalidateQueries();
  };
  return (
    <>
      <PageHeader title="Manual Upload" subtitle="For testing, backup or emergencies. The normal daily workflow reads PDFs from Gmail automatically." />
      <label className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed bg-card p-12 text-center transition-colors hover:border-ring ${busy ? "pointer-events-none opacity-60" : ""}`}
        onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); handle(e.dataTransfer.files); }}>
        <UploadCloud className="h-10 w-10 text-muted-foreground" />
        <div className="mt-3 font-medium">{busy ? "Processing… this can take a minute" : "Drop label PDFs here or click to choose"}</div>
        <div className="mt-1 text-sm text-muted-foreground">Flipkart labels supported. The same PDF is never processed twice.</div>
        <input type="file" accept="application/pdf" multiple className="hidden" onChange={(e) => handle(e.target.files)} />
      </label>
      {log.length > 0 && (
        <ul className="mt-6 divide-y rounded-lg border bg-card text-sm">
          {log.map((l, i) => <li key={i} className="flex justify-between gap-4 px-4 py-3"><span className="font-mono text-xs">{l.name}</span><span className={l.ok ? "text-risk-green" : "text-risk-red"}>{l.msg}</span></li>)}
        </ul>
      )}
    </>
  );
}
