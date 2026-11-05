import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { returnInput, unmatchedReturnRefs } from "./returns";

export const recordReturns = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => returnInput.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId, claims } = context;
    const { data: staff, error: accessError } = await supabase.rpc("is_staff", { _user_id: userId });
    if (accessError || !staff) throw new Error("Only staff can record returns.");
    if (!data.ids.length && !data.refs.length) throw new Error("Enter an order number or AWB.");
    const matches = await Promise.all([
      ...(data.ids.length ? [supabase.from("orders").select("id, order_number, awb").in("id", data.ids)] : []),
      ...(data.refs.length ? [supabase.from("orders").select("id, order_number, awb").in("order_number", data.refs), supabase.from("orders").select("id, order_number, awb").in("awb", data.refs)] : []),
    ]);
    for (const result of matches) if (result.error) throw new Error("Unable to match orders. Please retry.");
    const orders = [...new Map(matches.flatMap((r) => r.data ?? []).map((o) => [o.id, o])).values()];
    const unmatched = unmatchedReturnRefs(data.refs, orders);
    if (!orders.length) return { recorded: 0, already: 0, excluded: 0, matched: 0, unmatched };
    const ids = orders.map((o) => o.id);
    const [existing, exclusions] = await Promise.all([
      supabase.from("order_returns").select("order_id").in("order_id", ids).is("restored_at", null),
      supabase.from("order_exclusions").select("order_id").in("order_id", ids).is("restored_at", null),
    ]);
    if (existing.error || exclusions.error) throw new Error("Unable to check existing returns.");
    const returned = new Set((existing.data ?? []).map((r) => r.order_id));
    const excluded = new Set((exclusions.data ?? []).map((r) => r.order_id));
    let recorded = 0, already = 0, excludedCount = 0;
    for (const o of orders) {
      if (returned.has(o.id)) { already++; continue; }
      if (excluded.has(o.id)) { excludedCount++; continue; }
      const { error } = await supabase.from("order_returns").insert({
        order_id: o.id, order_number: o.order_number, awb: o.awb, return_type: data.return_type,
        reason: data.reason, remark: data.remark || null, condition: data.return_type === "RTO" ? null : data.condition ?? null,
        marked_by: userId, marked_by_email: typeof claims.email === "string" ? claims.email : null,
      });
      if (error?.code === "23505") { already++; continue; }
      if (error) throw new Error(`Could not record all returns; ${recorded} saved. Refresh and retry remaining entries.`);
      recorded++;
    }
    const { error: auditError } = await supabase.from("audit_logs").insert({ user_id: userId, user_email: typeof claims.email === "string" ? claims.email : null, action: "record_returns", entity: "order_returns", details: { recorded, already, excluded: excludedCount, return_type: data.return_type, reason: data.reason } });
    if (auditError) console.error("Return audit write failed", auditError.code);
    return { recorded, already, excluded: excludedCount, matched: orders.length, unmatched };
  });

export const restoreReturn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: staff, error } = await context.supabase.rpc("is_staff", { _user_id: context.userId });
    if (error || !staff) throw new Error("Only staff can undo returns.");
    const result = await context.supabase.from("order_returns").update({ restored_at: new Date().toISOString() }).eq("id", data.id).is("restored_at", null).select("id");
    if (result.error) throw new Error("Unable to restore this order.");
    await context.supabase.from("audit_logs").insert({ user_id: context.userId, action: "restore_return", entity: "order_returns", entity_id: data.id, details: {} });
    return { restored: (result.data?.length ?? 0) > 0 };
  });