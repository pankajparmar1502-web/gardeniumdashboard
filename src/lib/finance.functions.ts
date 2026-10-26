import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { expenseInput, expenseDateSchema, EXPENSE_FIRMS, EXPENSE_CATEGORIES } from "./finance";

export const listExpenses = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ from: expenseDateSchema, to: expenseDateSchema, firm: z.enum(EXPENSE_FIRMS).optional(), category: z.enum(EXPENSE_CATEGORIES).optional(), offset: z.number().int().min(0).default(0) }).refine((d) => d.from <= d.to, "From date must not be after To date").parse(d))
  .handler(async ({ data, context }) => {
    let q = context.supabase.from("expenses").select("*").gte("expense_date", data.from).lte("expense_date", data.to);
    if (data.firm) q = q.eq("firm", data.firm);
    if (data.category) q = q.eq("category", data.category);
    const r = await q.order("expense_date", { ascending: false }).order("created_at", { ascending: false }).order("id").range(data.offset, data.offset + 499);
    if (r.error) throw new Error("Unable to load expenses. Please retry.");
    return r.data;
  });
export const saveExpense = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid().optional(), expense: expenseInput }).parse(d))
  .handler(async ({ data, context }) => {
    const staff = await context.supabase.rpc("is_staff", { _user_id: context.userId });
    if (staff.error || !staff.data) throw new Error("Only staff can manage expenses.");
    const r = data.id
      ? await context.supabase.from("expenses").update(data.expense).eq("id", data.id).select("id").single()
      : await context.supabase.from("expenses").insert({ ...data.expense, created_by: context.userId }).select("id").single();
    if (r.error) throw new Error("Expense was not saved. Please retry.");
    return r.data;
  });
export const deleteExpense = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const staff = await context.supabase.rpc("is_staff", { _user_id: context.userId });
    if (staff.error || !staff.data) throw new Error("Only staff can manage expenses.");
    const r = await context.supabase.from("expenses").delete().eq("id", data.id).select("id").single();
    if (r.error) throw new Error("Expense was not deleted. Please retry.");
    return { deleted: true };
  });