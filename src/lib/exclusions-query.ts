import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export const exclusionsQuery = queryOptions({
  queryKey: ["order-exclusions"],
  queryFn: async () => {
    const { data, error } = await supabase.from("order_exclusions").select("id, order_id, order_number, awb, reason, remark, created_at, marked_by").is("restored_at", null).order("created_at", { ascending: false });
    if (error) throw error;
    const rows = data ?? [];
    const ids = [...new Set(rows.map((e) => e.marked_by).filter(Boolean))] as string[];
    const { data: profs } = ids.length ? await supabase.from("profiles").select("id, email").in("id", ids) : { data: [] };
    const emailOf = new Map((profs ?? []).map((p) => [p.id, p.email]));
    return rows.map((e) => ({ ...e, marker_email: e.marked_by ? emailOf.get(e.marked_by) ?? "—" : "—" }));
  },
});
