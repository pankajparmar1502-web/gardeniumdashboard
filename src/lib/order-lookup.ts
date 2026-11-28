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
  // Duplicate orders: second/third parcel AWBs live only on parcel labels.
  const upper = clean.map((r) => r.replace(/\s+/g, "").toUpperCase());
  const lab = await supabase.from("order_parcel_labels").select("order_number, awb").in("awb", upper);
  if (lab.error) throw new Error("Unable to match orders. Please retry.");
  if (lab.data?.length) {
    const byNo = await supabase.from("orders").select("id, order_number, awb").in("order_number", [...new Set(lab.data.map((l: any) => l.order_number))]);
    if (byNo.error) throw new Error("Unable to match orders. Please retry.");
    for (const l of lab.data) {
      const ref = clean[upper.indexOf(l.awb)] ?? l.awb;
      for (const o of (byNo.data ?? []).filter((x: any) => x.order_number === l.order_number)) {
        found.set(`${o.id}:${l.awb}`, { id: o.id, order_number: o.order_number, awb: l.awb });
        matchedRefs.add(ref);
      }
    }
  }
  for (const ref of clean.filter((r) => !matchedRefs.has(r) && r.length >= 6)) {
    const { data, error } = await supabase.from("orders").select("id, order_number, awb").ilike("raw_pdf_text", `%${ref}%`).limit(20);
    if (error) throw new Error("Unable to match orders. Please retry.");
    for (const o of data ?? []) { found.set(o.id, { ...o, awb: o.awb ?? ref }); matchedRefs.add(ref); }
  }
  const orders = [...found.values()].filter((o, _i, all) => !(found.get(o.id) === o && all.some((x) => x !== o && x.id === o.id && x.awb === o.awb)));
  return { orders, unmatched: clean.filter((r) => !matchedRefs.has(r)) };
}
