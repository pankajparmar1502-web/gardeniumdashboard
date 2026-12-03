import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { ORDER_FILE_FIRMS } from "./firms";

type Ctx = { supabase: any; userId: string; claims: any };

async function requireStaff(ctx: Ctx) {
  const { data } = await ctx.supabase.rpc("is_staff", { _user_id: ctx.userId });
  if (!data) throw new Error("Your account has no access yet. Ask an administrator.");
}
async function requireAdmin(ctx: Ctx) {
  const { data } = await ctx.supabase.rpc("has_role", { _user_id: ctx.userId, _role: "admin" });
  if (!data) throw new Error("Only administrators can do this.");
}
async function audit(ctx: Ctx, action: string, entity: string, entity_id: string | null, details: object) {
  await ctx.supabase.from("audit_logs").insert({ user_id: ctx.userId, user_email: ctx.claims?.email ?? null, action, entity, entity_id, details });
}

export const uploadPdf = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ filename: z.string().max(300), base64: z.string().max(30_000_000) }).parse(d))
  .handler(async ({ data, context }) => {
    await requireStaff(context as Ctx);
    const { runAnalysis } = await import("./pipeline.server");
    const bytes = new Uint8Array(Buffer.from(data.base64, "base64"));
    const r = await runAnalysis("upload", { drive: false, uploads: [{ bytes, meta: { source: "upload", filename: data.filename, uploaded_by: context.userId } }] });
    await audit(context as Ctx, "manual_upload", "file", null, { filename: data.filename, result: r });
    return r;
  });

export const importMonthlyOrderCsv = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ platform: z.enum(["Meesho", "Flipkart"]), firm: z.string().max(100), filename: z.string().trim().min(1).max(300), text: z.string().min(1).max(8_000_000) }).refine((v) => (ORDER_FILE_FIRMS[v.platform] as readonly string[]).includes(v.firm), { message: "This firm has no account on that marketplace" }).parse(d))
  .handler(async ({ data, context }) => {
    await requireStaff(context as Ctx);
    const { importOrderCsv } = await import("./pipeline.server");
    const email = (context as Ctx).claims?.email;
    const r = await importOrderCsv(data.text, { platform: data.platform, firm: data.firm, filename: data.filename, uploaded_by: context.userId, uploaded_by_email: typeof email === "string" ? email : null });
    await audit(context as Ctx, "order_csv_import", "file", null, { filename: data.filename, platform: data.platform, firm: data.firm, result: r });
    return r;
  });

export const runNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireAdmin(context as Ctx);
    const { runAnalysis } = await import("./pipeline.server");
    const r = await runAnalysis("manual", { drive: true, driveBudget: 60 });
    await audit(context as Ctx, "manual_run", "analysis", null, { result: r });
    return r;
  });

export const reviewOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid(), status: z.enum(["PENDING", "APPROVED", "ON_HOLD", "CANCEL_RECOMMENDED"]), note: z.string().max(1000).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    await requireStaff(context as Ctx);
    const { error } = await context.supabase.from("orders").update({ review_status: data.status, review_note: data.note ?? null, reviewed_by: context.userId, reviewed_at: new Date().toISOString() }).eq("id", data.id);
    if (error) throw new Error(error.message);
    await audit(context as Ctx, "review_order", "order", data.id, { status: data.status, note: data.note });
    return { ok: true };
  });

export const reviewOrders = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ ids: z.array(z.string().uuid()).min(1).max(200), status: z.enum(["PENDING", "APPROVED", "ON_HOLD", "CANCEL_RECOMMENDED"]), note: z.string().max(1000).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    await requireStaff(context as Ctx);
    const patch = { review_status: data.status, reviewed_by: context.userId, reviewed_at: new Date().toISOString(), ...(data.note !== undefined ? { review_note: data.note } : {}) };
    const { error } = await context.supabase.from("orders").update(patch).in("id", data.ids);
    if (error) throw new Error(error.message);
    await audit(context as Ctx, "review_orders_group", "order", data.ids[0] ?? null, { status: data.status, ids: data.ids, note: data.note });
    return { ok: true, count: data.ids.length };
  });

export const saveTicket = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ ids: z.array(z.string().uuid()).min(1).max(200), ticket_id: z.string().trim().max(100), ticket_status: z.enum(["OPEN", "RESOLVED"]).nullable(), ticket_issue: z.string().trim().max(60).nullable().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    await requireStaff(context as Ctx);
    const patch: Record<string, unknown> = { ticket_id: data.ticket_id || null, ticket_status: data.ticket_id ? data.ticket_status ?? "OPEN" : null };
    if (data.ticket_issue !== undefined) patch["ticket_issue"] = data.ticket_id ? data.ticket_issue || null : null;
    const { error } = await (context.supabase as any).from("orders").update(patch).in("id", data.ids);
    if (error) throw new Error(error.message);
    await audit(context as Ctx, "save_ticket", "order", data.ids[0] ?? null, data);
    return { ok: true };
  });


export const saveSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ drive_root_folder: z.string().trim().min(1).max(100), report_recipients: z.string().max(1000), risk_rules: z.record(z.string(), z.number()) }).parse(d))
  .handler(async ({ data, context }) => {
    await requireAdmin(context as Ctx);
    const { error } = await context.supabase.from("app_settings").update({ ...data, updated_at: new Date().toISOString() }).eq("id", 1);
    if (error) throw new Error(error.message);
    await audit(context as Ctx, "update_settings", "settings", "1", data);
    const { rescore } = await import("./pipeline.server");
    await rescore();
    return { ok: true };
  });

export const listUsers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireAdmin(context as Ctx);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: profiles } = await supabaseAdmin.from("profiles").select("id, email, created_at").order("created_at");
    const { data: roles } = await supabaseAdmin.from("user_roles").select("user_id, role");
    return (profiles ?? []).map((p) => ({ ...p, roles: (roles ?? []).filter((r) => r.user_id === p.id).map((r) => r.role as string) }));
  });

export const setUserRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ userId: z.string().uuid(), role: z.enum(["admin", "reviewer", "none"]) }).parse(d))
  .handler(async ({ data, context }) => {
    await requireAdmin(context as Ctx);
    if (data.userId === context.userId && data.role !== "admin") throw new Error("You cannot remove your own admin access.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("user_roles").delete().eq("user_id", data.userId);
    if (data.role !== "none") await supabaseAdmin.from("user_roles").insert({ user_id: data.userId, role: data.role });
    await audit(context as Ctx, "set_role", "user", data.userId, { role: data.role });
    return { ok: true };
  });

export const syncDrive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireStaff(context as Ctx);
    const { runAnalysis } = await import("./pipeline.server");
    const r = await runAnalysis("manual", { drive: true, driveBudget: 12 });
    await audit(context as Ctx, "drive_sync", "drive", null, { result: r });
    return r as { ok: boolean; message?: string; files_found?: number; files_processed?: number; files_duplicate?: number; files_failed?: number; orders_new?: number; errors?: string[]; driveRemaining?: number };
  });

const REASONS = ["Cancelled by customer / marketplace", "Non-serviceable zone", "Out of stock"] as const;

export const excludeOrders = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    ids: z.array(z.string().uuid()).max(500).default([]),
    refs: z.array(z.string().trim().min(1).max(100)).max(500).default([]),
    reason: z.enum(REASONS), remark: z.string().max(500).optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    await requireStaff(context as Ctx);
    if (!data.ids.length && !data.refs.length) throw new Error("Give at least one order.");
    let orders: any[] = [];
    if (data.ids.length) {
      const { data: rows, error } = await context.supabase.from("orders").select("id, order_number, awb").in("id", data.ids);
      if (error) throw new Error(error.message);
      orders = rows ?? [];
    }
    let notFoundRefs: string[] = [];
    if (data.refs.length) {
      const { findOrdersByRefs } = await import("./order-lookup");
      const lookup = await findOrdersByRefs(context.supabase, data.refs);
      orders.push(...lookup.orders);
      notFoundRefs = lookup.unmatched;
    }
    const uniq = [...new Map(orders.map((o) => [o.id, o])).values()];
    if (!uniq.length) throw new Error(`Order not found: ${notFoundRefs.join(", ") || "given numbers"}`);
    const { data: existing } = await context.supabase.from("order_exclusions").select("order_id").in("order_id", uniq.map((o) => o.id)).is("restored_at", null);
    const already = new Set((existing ?? []).map((e: any) => e.order_id));
    for (const o of uniq.filter((x) => already.has(x.id) && x.awb))
      await context.supabase.from("order_exclusions").update({ awb: o.awb }).eq("order_id", o.id).is("restored_at", null).is("awb", null);
    const fresh = uniq.filter((o) => !already.has(o.id));
    if (fresh.length) {
      const { error } = await context.supabase.from("order_exclusions").insert(
        fresh.map((o) => ({ order_id: o.id, order_number: o.order_number, awb: o.awb, reason: data.reason, remark: data.remark ?? null, marked_by: context.userId })));
      if (error) throw new Error(error.message);
    }
    await audit(context as Ctx, "exclude_orders", "orders", null, { count: fresh.length, skipped: already.size, reason: data.reason, remark: data.remark });
    return { excluded: fresh.length, already: already.size, notFound: notFoundRefs.length };
  });

export const restoreExclusion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await requireStaff(context as Ctx);
    const { error } = await context.supabase.from("order_exclusions").update({ restored_at: new Date().toISOString() }).eq("id", data.id).is("restored_at", null);
    if (error) throw new Error(error.message);
    await audit(context as Ctx, "restore_exclusion", "order_exclusion", data.id, {});
    return { ok: true };
  });

export const logExport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ format: z.string().max(10), rows: z.number(), filters: z.record(z.string(), z.any()) }).parse(d))
  .handler(async ({ data, context }) => {
    await requireStaff(context as Ctx);
    await audit(context as Ctx, "export_orders", "orders", null, data);
    return { ok: true };
  });
