import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { parseSettlementFile, settlementFirm, SETTLEMENT_ROOT } from "./settlements";

/** Reads new/changed payment Excel files under PAYMENTS DATA in Drive (a few per call). */
export const syncSettlements = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { data: staff } = await supabase.rpc("is_staff", { _user_id: userId });
    if (!staff) throw new Error("Only staff can sync payments.");
    const { downloadDriveFile, listDriveSheets } = await import("./drive.server");
    const files = await listDriveSheets(SETTLEMENT_ROOT);
    const { data: known, error } = await supabase.from("settlement_files").select("drive_file_id, modified_time, status");
    if (error) throw new Error("Could not read synced files.");
    const done = new Map((known ?? []).map((k) => [k.drive_file_id, k]));
    const todo = files.filter((f) => { const k = done.get(f.id); return !k || k.modified_time !== f.modifiedTime; });
    const batch = todo.slice(0, 8); let processed = 0, lines = 0; const errors: string[] = [];
    for (const f of batch) {
      const path = f.path.join(" / ");
      try {
        const parsed = parseSettlementFile(await downloadDriveFile(f.id), f.name);
        let firm = settlementFirm(f.path, f.name);
        if (firm === "Unknown firm" && parsed) {
          // Identify the seller account from the orders already imported from label PDFs.
          const refs = [...new Set(parsed.lines.map((l) => l.ref).filter((r): r is string => !!r))];
          const keys = [...refs, ...refs.map((r) => "OD" + r), ...refs.map((r) => "OD" + r.slice(0, -1) + "0")];
          const votes = new Map<string, number>();
          for (let i = 0; i < keys.length; i += 150) {
            const { data: hit } = await supabase.from("orders").select("firm").in("order_number", keys.slice(i, i + 150)).not("firm", "is", null);
            for (const h of hit ?? []) votes.set(h.firm!, (votes.get(h.firm!) ?? 0) + 1);
          }
          if (!votes.size) {
            // Fallback: which firm sells these SKUs on the same platform.
            const skus = [...new Set(parsed.lines.map((l) => l.sku).filter((s): s is string => !!s))].slice(0, 150);
            if (skus.length) {
              const { data: hit } = await supabase.from("orders").select("firm").eq("marketplace", parsed.platform).in("sku", skus).not("firm", "is", null).limit(1000);
              for (const h of hit ?? []) votes.set(h.firm!, (votes.get(h.firm!) ?? 0) + 1);
            }
          }
          const best = [...votes].sort((a, b) => b[1] - a[1])[0];
          if (best) firm = best[0];
        }
        const platform = parsed?.platform ?? "Unknown";
        const { error: fe } = await supabase.from("settlement_files").upsert({ drive_file_id: f.id, file_name: f.name, drive_path: path, platform, firm, modified_time: f.modifiedTime, status: parsed ? "PROCESSED" : "IGNORED", error: parsed ? null : "Not a Meesho/Flipkart payment file", line_count: parsed?.lines.length ?? 0, synced_at: new Date().toISOString() });
        if (fe) throw new Error(fe.message);
        const { error: de } = await supabase.from("settlement_lines").delete().eq("drive_file_id", f.id);
        if (de) throw new Error(de.message);
        const rows = (parsed?.lines ?? []).map((l) => ({ ...l, drive_file_id: f.id, platform, firm }));
        for (let i = 0; i < rows.length; i += 500) { const { error: ie } = await supabase.from("settlement_lines").insert(rows.slice(i, i + 500)); if (ie) throw new Error(ie.message); }
        processed++; lines += rows.length;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e); errors.push(`${f.name}: ${msg}`);
        await supabase.from("settlement_files").upsert({ drive_file_id: f.id, file_name: f.name, drive_path: path, platform: "Unknown", firm: settlementFirm(f.path, f.name), modified_time: null, status: "FAILED", error: msg.slice(0, 500), line_count: 0 });
      }
    }
    return { found: files.length, processed, lines, remaining: todo.length - batch.length, errors };
  });

export const settlementLines = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(d))
  .handler(async ({ data, context }) => {
    const out = [];
    for (let i = 0; ; i += 1000) {
      const { data: rows, error } = await context.supabase.from("settlement_lines").select("platform, firm, kind, payment_date, ref, sku, status, sale, sale_return, commission, shipping, return_charges, ads, tax, recovery, compensation, other, settlement").gte("payment_date", data.from).lte("payment_date", data.to).order("payment_date", { ascending: false }).order("id").range(i, i + 999);
      if (error) throw new Error("Could not load settlements.");
      out.push(...(rows ?? [])); if ((rows ?? []).length < 1000) break;
    }
    const { data: files } = await context.supabase.from("settlement_files").select("file_name, drive_path, platform, firm, status, error, line_count, synced_at").order("synced_at", { ascending: false }).limit(50);
    return { lines: out.map((r) => ({ ...r, sale: Number(r.sale), sale_return: Number(r.sale_return), commission: Number(r.commission), shipping: Number(r.shipping), return_charges: Number(r.return_charges), ads: Number(r.ads), tax: Number(r.tax), recovery: Number(r.recovery), compensation: Number(r.compensation), other: Number(r.other), settlement: Number(r.settlement) })), files: files ?? [] };
  });
