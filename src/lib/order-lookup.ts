// Finds orders by any reference staff may type: order no., sub-order no., invoice no., AWB,
// or any number printed on the label (e.g. Meesho AWB not extracted into the awb column).
export type FoundOrder = { id: string; order_number: string; awb: string | null };

export async function findOrdersByRefs(supabase: any, refs: string[]) {
  const clean = [...new Set(refs.map((r) => r.trim().replace(/["(),]/g, "")).filter(Boolean))];
  const found = new Map<string, FoundOrder>();
  const matchedRefs = new Set<string>();
  if (!clean.length) return { orders: [] as FoundOrder[], unmatched: [] as string[] };
  const cols = ["order_number", "purchase_order_number", "invoice_number", "awb"];
  const results = await Promise.all(cols.map((c) => supabase.from("orders").select(`id, order_number, awb, ${c}`).in(c, clean)));
  results.forEach((res: any, i: number) => {
    if (res.error) throw new Error("Unable to match orders. Please retry.");
    for (const o of res.data ?? []) { found.set(o.id, { id: o.id, order_number: o.order_number, awb: o.awb }); matchedRefs.add(String(o[cols[i] as string])); }
  });
  for (const ref of clean.filter((r) => !matchedRefs.has(r) && r.length >= 6)) {
    const { data, error } = await supabase.from("orders").select("id, order_number, awb").ilike("raw_pdf_text", `%${ref}%`).limit(20);
    if (error) throw new Error("Unable to match orders. Please retry.");
    for (const o of data ?? []) { found.set(o.id, { ...o, awb: o.awb ?? ref }); matchedRefs.add(ref); }
  }
  return { orders: [...found.values()], unmatched: clean.filter((r) => !matchedRefs.has(r)) };
}
