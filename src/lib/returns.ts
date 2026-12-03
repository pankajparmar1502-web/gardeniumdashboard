import { z } from "zod";

export const RETURN_REASONS = ["None", "Missing", "Used product", "Defective / Wrong item"] as const;
export const RETURN_CONDITIONS = ["None", "Intact / Resellable", "Damaged", "Missing parts"] as const;
export const returnInput = z.object({
  ids: z.array(z.string().uuid()).max(500).default([]),
  refs: z.array(z.string().trim().min(1).max(100)).max(500).default([]),
  return_type: z.enum(["RTO", "CUSTOMER_RETURN"]),
  reason: z.enum(RETURN_REASONS),
  remark: z.string().trim().max(500).optional(),
  condition: z.enum(RETURN_CONDITIONS).optional(),
  received_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
export const splitReturnRefs = (text: string) => [...new Set(text.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean))];
export function unmatchedReturnRefs(refs: string[], orders: { order_number: string; awb: string | null }[]) {
  const found = new Set(orders.flatMap((o) => [o.order_number, o.awb]).filter(Boolean));
  return [...new Set(refs)].filter((ref) => !found.has(ref));
}
export function activeOrderIds(exclusions: { order_id: string | null }[], returns: { order_id: string | null; restored_at?: string | null }[]) {
  return new Set([...exclusions, ...returns.filter((r) => !r.restored_at)].map((r) => r.order_id));
}
// A return taken from a marketplace order file that carries no return date: it sits on the
// dispatch date until staff record the parcel's real receipt date.
export const RETURN_DATE_PENDING = "RTO date pending";
export const returnDatePending = (r: { remark?: string | null }) => r.remark === RETURN_DATE_PENDING;

export const returnEditInput = z.object({
  id: z.string().uuid(),
  return_type: z.enum(["RTO", "CUSTOMER_RETURN"]),
  reason: z.string().trim().min(1).max(100),
  remark: z.string().trim().max(500).optional(),
  condition: z.enum(RETURN_CONDITIONS).optional(),
  received_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  keep_date_pending: z.boolean().default(false),
});
export type ReturnEdit = z.infer<typeof returnEditInput>;
/** What an edit writes: RTO never keeps a package condition; a return left "date pending" keeps its held date and marker; the receipt time changes only when a new date is given. */
export function returnEditFields(edit: ReturnEdit, timestamp: (day: string) => string) {
  return {
    return_type: edit.return_type, reason: edit.reason,
    condition: edit.return_type === "RTO" ? null : edit.condition ?? null,
    ...(edit.keep_date_pending ? { remark: RETURN_DATE_PENDING } : { remark: edit.remark || null, ...(edit.received_date ? { returned_at: timestamp(edit.received_date) } : {}) }),
  };
}
