import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export const parcelLabelsQuery = queryOptions({
  queryKey: ["parcel-labels"],
  queryFn: async () => {
    const out: { order_number: string; awb: string }[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from("order_parcel_labels").select("order_number, awb").order("id").range(from, from + 999);
      if (error) throw error;
      out.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    return out;
  },
});
