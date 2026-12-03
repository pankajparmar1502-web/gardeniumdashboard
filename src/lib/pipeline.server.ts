import { createHash } from "node:crypto";
import { extractText, getDocumentProxy } from "unpdf";
import { parsePages, scoreExtraction, sellerGstin } from "./parser";
import { downloadDriveFile, firmOf, listDrivePdfs, platformOf, yearMonthOf } from "./drive.server";
import { ocrPdf, OcrError } from "./ocr.server";
import { addressKey, mergeRules, normAddress, normName, scoreOrders, type ScoreOrder } from "./risk";
import { sendEmail } from "./gmail.server";
import { firmForGstin } from "./firms";
import { PROVENANCE_REVISION, shouldRefreshProvenance } from "./drive-provenance";
import { dispatchDate, type DispatchOrder } from "./dispatch-report";
import { parcelLabels } from "./duplicate-orders";
import { isRetiredSeller } from "./firms";
import { csvOrderRows, csvReturnFields, csvExclusionFields, isCancelledStatus, parseOrderFile } from "./order-csv";

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

type FileMeta = {
  source: "gmail" | "upload" | "drive";
  drive_file_id?: string;
  drive_path?: string[];
  filename: string;
  gmail_message_id?: string;
  attachment_id?: string;
  email_from?: string | null;
  email_subject?: string | null;
  email_date?: string | null;
  uploaded_by?: string;
};

export type FileResult = { status: string; orders: number; error?: string };

export async function processPdf(bytes: Uint8Array, meta: FileMeta, runId: string): Promise<FileResult> {
  const db = await admin();
  const hash = createHash("sha256").update(bytes).digest("hex");
  const base = {
    source: meta.source, filename: meta.filename, file_hash: hash, run_id: runId,
    gmail_message_id: meta.gmail_message_id ?? null, attachment_id: meta.attachment_id ?? null,
    email_from: meta.email_from ?? null, email_subject: meta.email_subject ?? null, email_date: meta.email_date ?? null,
    uploaded_by: meta.uploaded_by ?? null,
    drive_file_id: meta.drive_file_id ?? null, drive_path: meta.drive_path ? meta.drive_path.join(" / ") : null,
  };
  const { data: dup } = await db.from("source_files").select("id").eq("file_hash", hash).eq("status", "PROCESSED").limit(1);
  if (meta.source !== "drive" && dup && dup.length) {
    await db.from("source_files").insert({ ...base, status: "DUPLICATE", error: "Same PDF already processed", processed_at: new Date().toISOString() });
    return { status: "DUPLICATE", orders: 0 };
  }
  const { data: prior } = meta.drive_file_id
    ? await db.from("source_files").select("id").eq("drive_file_id", meta.drive_file_id).limit(1).maybeSingle()
    : { data: null };
  const { data: rec, error: insErr } = prior
    ? await db.from("source_files").update({ ...base, status: "PROCESSING" }).eq("id", prior.id).select("id").single()
    : await db.from("source_files").insert({ ...base, status: "PROCESSING" }).select("id").single();
  if (insErr || !rec) return { status: "FAILED", orders: 0, error: insErr?.message ?? "could not record file" };
  try {
    const pdf = await getDocumentProxy(bytes);
    const { text } = await extractText(pdf, { mergePages: false });
    const pages = text as string[];
    let { orders: parsed, issues } = parsePages(pages);
    // OCR fallback when most pages have no extractable text (scanned PDF)
    const blank = issues.filter((x) => x.reason === "NO_TEXT").length;
    const needAi = pages.length && (blank / pages.length >= 0.5 || (!parsed.length && issues.length > 0));
    if (needAi) {
      try {
        const ocr = (await ocrPdf(bytes, meta.filename)).map(scoreExtraction);
        const have = new Set(parsed.map((p) => p.order_number));
        parsed = [...parsed, ...ocr.filter((o) => !have.has(o.order_number))];
        const ocrPages = new Set(ocr.map((o) => o.page_number));
        issues = issues.filter((x) => !(x.reason === "NO_TEXT" && ocrPages.has(x.page_number)));
        issues = issues.map((x) => (x.reason === "NO_TEXT" ? { ...x, reason: "Scanned page — AI reading found no order" } : x));
      } catch (e) {
        const m = e instanceof OcrError ? e.message : String(e);
        issues = issues.map((x) => (x.reason === "NO_TEXT" ? { ...x, reason: `Scanned page — AI reading failed: ${m}` } : x));
      }
    } else {
      issues = issues.map((x) => (x.reason === "NO_TEXT" ? { ...x, reason: "Page has no readable text" } : x));
    }
    if (issues.length) {
      await db.from("extraction_issues").insert(issues.map((x) => ({ ...x, source_file_id: rec.id, source_pdf: meta.filename })));
    }
    // Closed seller accounts (user rule) are never imported again.
    parsed = parsed.filter((p) => !isRetiredSeller(p.raw_pdf_text));
    if (!parsed.length) {
      await db.from("source_files").update({ provenance_revision: PROVENANCE_REVISION, status: issues.length ? "FAILED" : "IGNORED", page_count: pages.length, error: issues.length ? "No orders could be read — see Extraction Review" : "No order labels recognised in this PDF", processed_at: new Date().toISOString() }).eq("id", rec.id);
      return { status: issues.length ? "FAILED" : "IGNORED", orders: 0, error: issues[0]?.reason ?? "No orders found" };
    }
    // Retain every distinct tracking label before legacy order-number deduplication.
    const labels = parcelLabels(parsed, rec.id, meta.drive_path ? [...meta.drive_path, meta.filename].join(" / ") : null);
    if (labels.length) {
      const currentAwbs = [...new Set(labels.map((label) => label.awb))];
      const { error } = await db.from("order_parcel_labels").delete().eq("source_file_id", rec.id).not("awb", "in", `(${currentAwbs.join(",")})`);
      if (error) throw new Error(error.message);
    }
    for (let i = 0; i < labels.length; i += 200) {
      const { error } = await db.from("order_parcel_labels").upsert(labels.slice(i, i + 200), { onConflict: "source_file_id,order_number,awb" });
      if (error) throw new Error(error.message);
    }
    // de-dupe within the same file, keep the most complete reading
    const uniq = new Map<string, (typeof parsed)[number]>();
    for (const p of parsed) {
      const cur = uniq.get(p.order_number);
      if (!cur || p.extraction_confidence > cur.extraction_confidence) uniq.set(p.order_number, p);
    }
    const nums = [...uniq.keys()];
    const existing = new Map<string, DispatchOrder & { seen_count: number }>();
    for (let i = 0; i < nums.length; i += 200) {
      const { data, error } = await db.from("orders").select("id, order_number, seen_count, drive_path, drive_year, drive_month, drive_platform, marketplace, firm, seller_gstin").in("order_number", nums.slice(i, i + 200));
      if (error) throw new Error(error.message);
      data?.forEach((d) => existing.set(d.order_number, d));
    }
    const path = meta.drive_path ?? [];
    const ym = yearMonthOf(path);
    const fileFirm = firmOf(meta.filename, ...path);
    const readings = [...uniq.values()].map((p) => ({
      ...p,
      marketplace: platformOf(path, p.marketplace),
      firm: firmForGstin(sellerGstin(p.raw_pdf_text)) ?? firmOf(p.raw_pdf_text) ?? fileFirm,
      seller_gstin: sellerGstin(p.raw_pdf_text),
      drive_year: ym.year, drive_month: ym.month, drive_platform: path.length ? platformOf(path, p.marketplace) : null,
      drive_path: path.length ? [...path, meta.filename].join(" / ") : null, drive_file_id: meta.drive_file_id ?? null, name_norm: normName(p.customer_name), address_norm: normAddress(p.address_raw), address_key: addressKey(p.address_raw, p.pincode), source_file_id: rec.id, source_pdf: meta.filename,
    }));
    const fresh = readings.filter((p) => !existing.has(p.order_number));
    for (let i = 0; i < fresh.length; i += 200) {
      const { error } = await db.from("orders").insert(fresh.slice(i, i + 200));
      if (error) throw new Error(error.message);
    }
    for (const p of readings) {
      const e = existing.get(p.order_number);
      if (!e) continue;
      const provenance = meta.source === "drive" && shouldRefreshProvenance(e, { ...p, id: e.id }) ? {
        drive_path: p.drive_path, drive_year: p.drive_year, drive_month: p.drive_month,
        drive_platform: p.drive_platform, drive_file_id: p.drive_file_id,
        firm: p.firm ?? e.firm ?? null, seller_gstin: p.seller_gstin ?? e.seller_gstin ?? null,
        source_file_id: rec.id, source_pdf: meta.filename,
        ...(p.sku ? { sku: p.sku } : {}),
      } : {};
      const { error } = await db.from("orders").update({ ...provenance, seen_count: e.seen_count + (prior ? 0 : 1), updated_at: new Date().toISOString() }).eq("id", e.id);
      if (error) throw new Error(error.message);
    }
    await db.from("source_files").update({ provenance_revision: PROVENANCE_REVISION, status: "PROCESSED", error: null, page_count: pages.length, orders_found: uniq.size, processed_at: new Date().toISOString() }).eq("id", rec.id);
    return { status: "PROCESSED", orders: fresh.length };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await db.from("source_files").update({ status: "FAILED", error: msg.slice(0, 500), processed_at: new Date().toISOString() }).eq("id", rec.id);
    return { status: "FAILED", orders: 0, error: msg };
  }
}

export async function rescore(): Promise<{ red: number; yellow: number; green: number }> {
  const db = await admin();
  const { data: s } = await db.from("app_settings").select("risk_rules").eq("id", 1).single();
  const rules = mergeRules(s?.risk_rules);
  const since = new Date(Date.now() - rules.windowDays * 86400000).toISOString();
  const rows: (ScoreOrder & { risk_score: number; risk_level: string; cluster_id: string | null })[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("orders")
      .select("id, order_number, awb, payment, name_norm, address_norm, pincode, sku, quantity, seen_count, customer_name, risk_score, risk_level, cluster_id")
      .gte("created_at", since).order("created_at").range(from, from + 999);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const { results, clusters } = scoreOrders(rows, rules);
  const byId = new Map(results.map((r) => [r.id, r]));
  // clusters
  const keyToId = new Map<string, string>();
  const keys = [...clusters.keys()];
  if (keys.length) {
    const cl = keys.map((k) => {
      const members = clusters.get(k)!.map((id) => byId.get(id)!);
      const max = Math.max(...members.map((m) => m.risk_score));
      const level = members.some((m) => m.risk_level === "RED") ? "RED" : members.some((m) => m.risk_level === "YELLOW") ? "YELLOW" : "GREEN";
      return { cluster_key: k, order_count: members.length, max_score: max, risk_level: level, summary: members[0]?.risk_reasons[0] ?? null, updated_at: new Date().toISOString() };
    });
    for (let i = 0; i < cl.length; i += 500) {
      const { data, error } = await db.from("clusters").upsert(cl.slice(i, i + 500), { onConflict: "cluster_key" }).select("id, cluster_key");
      if (error) throw new Error(error.message);
      data?.forEach((d) => keyToId.set(d.cluster_key, d.id));
    }
  }
  const changed = results.map((r) => ({ ...r, cluster_id: r.cluster_key ? keyToId.get(r.cluster_key) ?? null : null }))
    .filter((r) => { const o = rows.find((x) => x.id === r.id)!; return o.risk_score !== r.risk_score || o.risk_level !== r.risk_level || o.cluster_id !== r.cluster_id || true; });
  for (let i = 0; i < changed.length; i += 500) {
    const batch = changed.slice(i, i + 500).map((r) => ({ id: r.id, order_number: r.order_number, risk_score: r.risk_score, risk_level: r.risk_level, risk_reasons: r.risk_reasons, cluster_id: r.cluster_id }));
    const { error } = await db.from("orders").upsert(batch, { onConflict: "id" });
    if (error) throw new Error(error.message);
  }
  if (keys.length) await db.from("clusters").delete().not("cluster_key", "in", `(${keys.map((k) => `"${k}"`).join(",")})`);
  else await db.from("clusters").delete().neq("cluster_key", "");
  return {
    red: results.filter((r) => r.risk_level === "RED").length,
    yellow: results.filter((r) => r.risk_level === "YELLOW").length,
    green: results.filter((r) => r.risk_level === "GREEN").length,
  };
}

async function acquireLock(): Promise<boolean> {
  const db = await admin();
  const until = new Date(Date.now() + 10 * 60000).toISOString();
  const { data: cur } = await db.from("job_locks").select("locked_until").eq("name", "analysis").maybeSingle();
  if (cur && new Date(cur.locked_until) > new Date()) return false;
  await db.from("job_locks").upsert({ name: "analysis", locked_until: until });
  return true;
}
async function releaseLock() {
  const db = await admin();
  await db.from("job_locks").delete().eq("name", "analysis");
}

async function recipients(): Promise<string> {
  const db = await admin();
  const { data } = await db.from("app_settings").select("report_recipients").eq("id", 1).single();
  return (data?.report_recipients ?? "").trim();
}

async function trySend(subject: string, html: string): Promise<string | null> {
  const to = await recipients();
  if (!to) return "No report recipients set in Settings";
  try { await sendEmail(to, subject, html); return null; } catch (e) { return e instanceof Error ? e.message : String(e); }
}

export type RunTrigger = "scheduled" | "manual" | "upload";

export async function runAnalysis(trigger: RunTrigger, opts: { uploads?: { bytes: Uint8Array; meta: FileMeta }[]; drive?: boolean; driveBudget?: number } = {}) {
  const db = await admin();
  if (!(await acquireLock())) return { ok: false, message: "Another analysis is already running. Try again in a few minutes." };
  const { data: run } = await db.from("analysis_runs").insert({ trigger }).select("id").single();
  const runId = run!.id;
  const counts = { files_found: 0, files_processed: 0, files_failed: 0, files_duplicate: 0, orders_new: 0 };
  const errors: string[] = [];
  const tally = (r: FileResult) => {
    counts.files_found++;
    if (r.status === "PROCESSED") { counts.files_processed++; counts.orders_new += r.orders; }
    else if (r.status === "FAILED") { counts.files_failed++; if (r.error) errors.push(r.error); }
    else if (r.status === "DUPLICATE") counts.files_duplicate++;
  };
  try {
    for (const u of opts.uploads ?? []) tally(await processPdf(u.bytes, u.meta, runId));

    let driveRemaining = 0;
    if (opts.drive ?? trigger !== "upload") {
      try {
        const { data: s } = await db.from("app_settings").select("drive_root_folder").eq("id", 1).single();
        const files = await listDrivePdfs(s?.drive_root_folder ?? "ORDER DATA");
        const done = new Set<string>();
        const ids = files.map((f) => f.id);
        for (let i = 0; i < ids.length; i += 200) {
          const { data, error } = await db.from("source_files").select("drive_file_id, drive_path, filename, provenance_revision").in("drive_file_id", ids.slice(i, i + 200)).in("status", ["PROCESSED", "DUPLICATE", "IGNORED"]);
          if (error) throw new Error(error.message);
          data?.forEach((d) => {
            const current = files.find((f) => f.id === d.drive_file_id);
            if (current && d.provenance_revision === PROVENANCE_REVISION && d.drive_path === current.path.join(" / ") && d.filename === current.name) done.add(current.id);
          });
        }
        const folderDate = (f: (typeof files)[number]) => { const ym = yearMonthOf(f.path); return dispatchDate({ id: f.id, order_number: "", drive_path: [...f.path, f.name].join(" / "), drive_year: ym.year, drive_month: ym.month }) ?? ""; };
        const todo = files.filter((f) => !done.has(f.id)).sort((a, b) => folderDate(b).localeCompare(folderDate(a)) || a.id.localeCompare(b.id));
        const batch = todo.slice(0, opts.driveBudget ?? 15);
        driveRemaining = todo.length - batch.length;
        for (const f of batch) {
          try {
            const bytes = await downloadDriveFile(f.id);
            tally(await processPdf(bytes, { source: "drive", filename: f.name, drive_file_id: f.id, drive_path: f.path }, runId));
          } catch (e) { tally({ status: "FAILED", orders: 0, error: `${f.name}: ${e instanceof Error ? e.message : e}` }); }
        }
        await db.from("app_settings").update({ drive_last_sync_at: new Date().toISOString(), drive_last_error: null }).eq("id", 1);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        errors.push(`Drive: ${msg}`);
        await db.from("app_settings").update({ drive_last_error: msg.slice(0, 500) }).eq("id", 1);
      }
    }

    const sc = await rescore();
    const finished = new Date().toISOString();
    const status = errors.length ? (counts.files_processed ? "PARTIAL" : "FAILED") : "SUCCESS";
    await db.from("analysis_runs").update({ ...counts, red_count: sc.red, yellow_count: sc.yellow, green_count: sc.green, status, finished_at: finished, error: errors.join(" | ").slice(0, 1000) || null }).eq("id", runId);
    if (status !== "FAILED") await db.from("app_settings").update({ last_analysis_at: finished }).eq("id", 1);

    if (trigger === "scheduled") {
      const html = `<h2>Daily order risk analysis</h2><p>${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST — status <b>${status}</b></p>
<ul><li>PDFs found: ${counts.files_found}</li><li>PDFs processed: ${counts.files_processed}</li><li>PDFs failed: ${counts.files_failed}</li><li>Duplicate PDFs ignored: ${counts.files_duplicate}</li><li>New orders: ${counts.orders_new}</li></ul>
<p><b style="color:#b91c1c">HIGH RISK - MANUAL REVIEW: ${sc.red}</b><br/><b style="color:#a16207">REVIEW: ${sc.yellow}</b><br/>NORMAL: ${sc.green}</p>
<p>Please review flagged orders before packing/dispatch. These are pattern alerts, not final decisions.</p>${errors.length ? `<p>Issues: ${errors.join("<br/>")}</p>` : ""}`;
      await trySend(`Order risk report: ${sc.red} high risk, ${sc.yellow} review`, html);
    }
    return { ok: true, status, ...counts, ...sc, errors, driveRemaining };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await db.from("analysis_runs").update({ ...counts, status: "FAILED", finished_at: new Date().toISOString(), error: msg.slice(0, 1000) }).eq("id", runId);
    return { ok: false, message: msg };
  } finally {
    await releaseLock();
  }
}

/** Loads a past month from a marketplace order report. Orders already present are left untouched; returned rows become returns once. */
export async function importOrderCsv(text: string, meta: { platform: "Meesho" | "Flipkart"; firm: string; filename: string; uploaded_by: string; uploaded_by_email: string | null }) {
  const db = await admin();
  const parsed = parseOrderFile(text, meta.platform);
  if (parsed.errors.length) return { ok: false as const, errors: parsed.errors };
  if (!parsed.orders.length) return { ok: false as const, errors: ["No importable orders found in this file"] };
  const hash = createHash("sha256").update(text).digest("hex");
  const { data: rec, error: recErr } = await db.from("source_files").insert({ source: "csv", filename: meta.filename, file_hash: hash, status: "PROCESSING", uploaded_by: meta.uploaded_by }).select("id").single();
  if (recErr || !rec) return { ok: false as const, errors: [recErr?.message ?? "Could not record file"] };
  try {
    const known = new Map<string, { id: string; awb: string | null }>();
    const readOrders = async (nums: string[]) => {
      for (let i = 0; i < nums.length; i += 200) {
        const { data, error } = await db.from("orders").select("id, order_number, awb").in("order_number", nums.slice(i, i + 200));
        if (error) throw new Error(error.message);
        data?.forEach((d) => known.set(d.order_number, { id: d.id, awb: d.awb }));
      }
    };
    await readOrders(parsed.orders.map((o) => o.order_number));
    const already = known.size;
    const fresh = csvOrderRows(parsed.orders.filter((o) => !known.has(o.order_number)), { marketplace: meta.platform, firm: meta.firm, filename: meta.filename, source_file_id: rec.id });
    for (let i = 0; i < fresh.length; i += 200) {
      const { error } = await db.from("orders").upsert(fresh.slice(i, i + 200), { onConflict: "order_number", ignoreDuplicates: true });
      if (error) throw new Error(error.message);
    }
    // Returned rows: one active return per order, never on a cancelled order and never a second time.
    const returned = parsed.orders.filter((o) => o.ret);
    const cancelled = parsed.orders.filter((o) => isCancelledStatus(o.status));
    const inactive = [...returned, ...cancelled];
    await readOrders(inactive.filter((o) => !known.has(o.order_number)).map((o) => o.order_number));
    const ids = inactive.flatMap((o) => known.get(o.order_number)?.id ?? []);
    const closed = new Set<string>();
    for (let i = 0; i < ids.length; i += 100) {
      const part = ids.slice(i, i + 100);
      const [r, x] = await Promise.all([
        db.from("order_returns").select("order_id").in("order_id", part).is("restored_at", null),
        db.from("order_exclusions").select("order_id").in("order_id", part).is("restored_at", null),
      ]);
      if (r.error || x.error) throw new Error(r.error?.message ?? x.error?.message);
      [...(r.data ?? []), ...(x.data ?? [])].forEach((d) => { if (d.order_id) closed.add(d.order_id); });
    }
    const returnRows = returned.flatMap((o) => {
      const order = known.get(o.order_number), fields = csvReturnFields(o);
      return order && fields && !closed.has(order.id) ? [{ order_id: order.id, order_number: o.order_number, awb: order.awb, ...fields, marked_by: meta.uploaded_by, marked_by_email: meta.uploaded_by_email }] : [];
    });
    for (let i = 0; i < returnRows.length; i += 200) {
      const { error } = await db.from("order_returns").insert(returnRows.slice(i, i + 200));
      if (error) throw new Error(error.message);
    }
    const exclusionRows = cancelled.flatMap((o) => {
      const order = known.get(o.order_number), fields = csvExclusionFields(o);
      return order && fields && !closed.has(order.id) ? [{ order_id: order.id, order_number: o.order_number, awb: order.awb, ...fields, marked_by: meta.uploaded_by }] : [];
    });
    for (let i = 0; i < exclusionRows.length; i += 200) {
      const { error } = await db.from("order_exclusions").insert(exclusionRows.slice(i, i + 200));
      if (error) throw new Error(error.message);
    }
    await db.from("source_files").update({ status: "PROCESSED", orders_found: parsed.orders.length, processed_at: new Date().toISOString() }).eq("id", rec.id);
    return { ok: true as const, imported: fresh.length, already, returns: returnRows.length, cancelled: exclusionRows.length, skipped: parsed.rows - parsed.orders.length, from: parsed.from, to: parsed.to };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await db.from("source_files").update({ status: "FAILED", error: msg.slice(0, 500), processed_at: new Date().toISOString() }).eq("id", rec.id);
    return { ok: false as const, errors: [msg] };
  }
}
