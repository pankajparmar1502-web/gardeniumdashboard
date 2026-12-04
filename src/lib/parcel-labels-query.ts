import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "./paged-read";

export const parcelLabelsQuery = queryOptions({
  queryKey: ["parcel-labels"],
  queryFn: async () => {
    return readAllPages<{ order_number: string; awb: string }>((from, to) => supabase.from("order_parcel_labels").select("order_number, awb", { count: "exact" }).order("id").range(from, to));
  },
});
