import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export const returnsQuery = queryOptions({
  queryKey: ["order-returns"],
  queryFn: async () => {
    const out = [];
    for (let start = 0; ; start += 1000) {
      const { data, error } = await supabase.from("order_returns").select("*").is("restored_at", null).order("returned_at", { ascending: false }).order("id").range(start, start + 999);
      if (error) throw error;
      out.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    return out;
  },
});