import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SkuSortButtons } from "@/components/sku-sort-buttons";
import { createSkuResolver } from "@/lib/sku-resolution";
import { SKU_CATEGORIES } from "@/lib/master-sku-edit";
import { sortSkuRows, type SkuSort } from "@/lib/sku-sort";
import { inr } from "@/lib/finance";
import { Badge } from "@/components/ui/badge";
import { packagingCost } from "@/lib/packaging";
import { skuPricingQuery } from "@/lib/sku-pricing-query";
import { MAPPING_MARGIN_PERCENT, listedSellingPrice, settlementGap, targetInput, type PricingPlatform } from "@/lib/sku-pricing";

const FIRMS = ["Evergreen Agro And Gardening Mall", "Vrikshaaa", "Krishivanta", "Vanyora", "Baghban Mart"];
const PLATS = ["Meesho", "Flipkart", "Amazon"] as const;
const LISTING_TYPES = ["All", "Own Listings", "Flipkart Mapping"] as const;
type Line = { platform: string; firm: string; sku: string | null; payment_date: string | null; settlement: number };

/** Average bank settlement per delivered unit for each Master SKU, by payment date. */
export function SkuSettlementPanel({ from, to }: { from: string; to: string }) {
  const masters = useQuery({ queryKey: ["master_skus"], staleTime: 10 * 60_000, queryFn: async () => { const { data, error } = await supabase.from("master_skus").select("code, category, shop_only, flipkart_mapping").order("code"); if (error) throw error; return data; } });
  const maps = useQuery({ queryKey: ["sku_mappings"], staleTime: 10 * 60_000, queryFn: async () => { const { data, error } = await supabase.from("sku_mappings").select("raw_sku, master_code").order("raw_sku"); if (error) throw error; return data; } });
  const lines = useQuery({ queryKey: ["sku_settlement_lines"], staleTime: 5 * 60_000, queryFn: async () => {
    const out: Line[] = [];
    for (let start = 0; ; start += 1000) {
      const { data, error } = await supabase.from("settlement_lines").select("platform, firm, sku, payment_date, settlement").eq("kind", "order").gt("settlement", 0).order("id").range(start, start + 999);
      if (error) throw error; for (const r of data ?? []) out.push({ ...r, settlement: Number(r.settlement) }); if (!data || data.length < 1000) break;
    }
    return out;
  } });
  // Same cached read as the SKU Pricing Breakdown tab: the price each average settlement is compared with.
  const pricing = useQuery(skuPricingQuery);
  const [listingType, setListingType] = useState<(typeof LISTING_TYPES)[number]>("All");
  const mappingSkus = useMemo(() => new Set((masters.data ?? []).flatMap((m) => m.flipkart_mapping ? [m.code] : [])), [masters.data]);
  const [firm, setFirm] = useState("All"); const [plat, setPlat] = useState("All"); const [cat, setCat] = useState("All");
  const [sort, setSort] = useState<SkuSort>("value-high"); const [q, setQ] = useState(""); const [page, setPage] = useState(0);
  const catOf = useMemo(() => new Map((masters.data ?? []).map((m) => [m.code, m.category])), [masters.data]);
  const resolveSku = useMemo(() => createSkuResolver(masters.data ?? [], maps.data ?? []), [masters.data, maps.data]);
  const base = useMemo(() => (lines.data ?? []).filter((l) => !!l.payment_date && l.payment_date >= from && l.payment_date <= to && (l.sku ?? "").trim()).map((l) => ({ ...l, key: resolveSku(l.sku ?? "").code })), [lines.data, resolveSku, from, to]);
  const sumOf = (rows: typeof base) => ({ n: rows.length, t: rows.reduce((a, r) => a + r.settlement, 0) });
  const rows = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const agg = new Map<string, Record<string, [number, number]>>();
    for (const l of base) {
      if ((firm !== "All" && l.firm !== firm) || (plat !== "All" && l.platform !== plat)) continue;
      const r = agg.get(l.key) ?? {};
      for (const k of ["All", l.platform]) { const c = r[k] ?? [0, 0]; c[0]++; c[1] += l.settlement; r[k] = c; }
      agg.set(l.key, r);
    }
    const list = [...agg.entries()].map(([sku, r]) => ({ sku, r, all: r["All"] ?? ([0, 0] as [number, number]) })).filter((x) => x.sku.toLowerCase().includes(ql) && (cat === "All" || catOf.get(x.sku) === cat) && (listingType === "All" || (listingType === "Flipkart Mapping") === mappingSkus.has(x.sku)));
    return sortSkuRows(list, sort, (x) => x.all[0], (x) => x.all[1] / x.all[0], (x) => x.sku, (x) => x.all[1]);
  }, [base, firm, plat, q, cat, sort, catOf, listingType, mappingSkus]);
  const target = (sku: string, platform: PricingPlatform) => {
    const p = pricing.data; const input = p?.inputs.get(sku); if (!p || !input) return null;
    const recipe = p.recipes.get(sku);
    const packaging = recipe ? packagingCost(recipe.items, p.materials, platform === "Meesho" ? "meesho" : "flipkart") : null;
    return listedSellingPrice(targetInput(input, platform, mappingSkus.has(sku)), catOf.get(sku) ?? "", packaging, p.sources, platform);
  };
  // Green: the average settlement is at or above our price; red: it is below, by how much.
  const gapLine = (sku: string, platform: PricingPlatform, c?: [number, number]) => {
    if (!c || !c[0]) return null;
    if (pricing.isLoading) return <span className="block text-xs font-normal text-muted-foreground">Price check…</span>;
    const price = target(sku, platform); const gap = settlementGap(c[1] / c[0], price);
    if (!gap || price === null) return <span className="block text-xs font-normal text-muted-foreground">Price set nahi</span>;
    return <span className={`block text-xs font-semibold ${gap.ok ? "text-risk-green" : "text-destructive"}`}>{gap.ok ? "+" : "−"}{inr(Math.abs(gap.diff))} <span className="font-normal text-muted-foreground">vs {inr(price)}{platform === "Flipkart" && mappingSkus.has(sku) ? " mapping" : ""}</span></span>;
  };
  const avg = (c?: [number, number]) => c && c[0] ? `${inr(c[1] / c[0])} (${c[0]})` : "—";
  const card = (key: string, label: string, active: boolean, v: { n: number; t: number }, pick: () => void) => (
    <button key={key} type="button" aria-pressed={active} onClick={() => { pick(); setPage(0); }} className={`min-w-0 rounded-md border p-3 text-left ${active ? "border-primary bg-primary/10" : "bg-card"}`}>
      <div className="truncate text-xs text-muted-foreground">{label}</div>
      <div className="text-lg font-semibold tabular-nums">{v.n ? inr(v.t / v.n) : "—"}</div>
      <div className="text-xs text-muted-foreground tabular-nums">{v.n} units · {inr(v.t)}</div>
    </button>);
  const pages = Math.max(1, Math.ceil(rows.length / 50)); const current = Math.min(page, pages - 1);
  return <div className="space-y-3">
    <p className="text-xs text-muted-foreground">Sirf delivered units (positive bank settlement) ka average. Return/RTO ke negative amounts minus nahi kiye gaye. Upar chuni hui date payment date ke hisaab se lagti hai. Meesho aur Flipkart average ke neeche SKU Pricing ki price se farq dikhta hai: <span className="font-semibold text-risk-green">hara = price se zyada mila</span>, <span className="font-semibold text-destructive">laal = price se kam mila</span>. Flipkart Mapping SKU ka Flipkart average {MAPPING_MARGIN_PERCENT}% margin wali mapping price se compare hota hai.</p>
    {pricing.isError && <p role="alert" className="text-sm text-destructive">SKU pricing load nahi hui, isliye price se farq nahi dikh raha. <Button size="sm" variant="outline" onClick={() => void pricing.refetch()}>Retry</Button></p>}
    {(lines.isError || masters.isError || maps.isError) && <p role="alert" className="text-sm text-destructive">Settlement data load nahi hua. <Button size="sm" variant="outline" onClick={() => { void lines.refetch(); void masters.refetch(); void maps.refetch(); }}>Retry</Button></p>}
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">{["All", ...FIRMS].map((f) => card(f, f === "Vanyora" ? "VANYORA HUB" : f, firm === f, sumOf(base.filter((l) => (f === "All" || l.firm === f) && (plat === "All" || l.platform === plat))), () => setFirm(f)))}</div>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{["All", ...PLATS].map((p) => card(p, p, plat === p, sumOf(base.filter((l) => (firm === "All" || l.firm === firm) && (p === "All" || l.platform === p))), () => setPlat(p)))}</div>
    <div className="flex flex-wrap gap-2">{["All", ...SKU_CATEGORIES].map((c) => <Button key={c} size="sm" variant={cat === c ? "secondary" : "ghost"} onClick={() => { setCat(c); setPage(0); }}>{c}</Button>)}</div>
    <div role="group" aria-label="Flipkart listing type filters" className="flex flex-wrap gap-2">{LISTING_TYPES.map((t) => <Button key={t} size="sm" aria-pressed={listingType === t} variant={listingType === t ? "secondary" : "ghost"} onClick={() => { setListingType(t); setPage(0); }}>{t}</Button>)}</div>
    <div className="flex flex-wrap items-center gap-2"><SkuSortButtons value={sort} onChange={(s) => { setSort(s); setPage(0); }} valueLabel="Avg" amountLabel="Settlement Amount" /><Input aria-label="Search SKU" className="h-8 w-56 sm:ml-auto" placeholder="Search SKU" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} /></div>
    <div className="overflow-x-auto rounded-md border bg-card"><table className="w-full text-sm">
      <thead className="bg-muted/50 text-left"><tr>{["Master SKU", "Category", "Delivered Units", "Total Settlement", "Avg / Unit", "Meesho Avg", "Flipkart Avg", "Amazon Avg"].map((h) => <th key={h} className="whitespace-nowrap p-2 font-medium">{h}</th>)}</tr></thead>
      <tbody>
        {lines.isLoading && <tr><td className="p-3 text-muted-foreground" colSpan={8}>Loading…</td></tr>}
        {rows.slice(current * 50, current * 50 + 50).map((x) => <tr key={x.sku} className="border-t">
          <td className="p-2 font-mono">{x.sku}{mappingSkus.has(x.sku) && <Badge variant="outline" className="ml-2 font-sans">Mapping</Badge>}</td><td className="p-2">{catOf.get(x.sku) ?? "—"}</td>
          <td className="p-2 tabular-nums">{x.all[0]}</td><td className="p-2 tabular-nums">{inr(x.all[1])}</td>
          <td className="p-2 font-semibold tabular-nums">{inr(x.all[1] / x.all[0])}</td>
          {PLATS.map((p) => <td key={p} className="p-2 align-top tabular-nums">{avg(x.r[p])}{p !== "Amazon" && gapLine(x.sku, p, x.r[p])}</td>)}
        </tr>)}
        {!lines.isLoading && !lines.isError && !rows.length && <tr><td className="p-3 text-muted-foreground" colSpan={8}>Is date aur filter me koi settlement nahi</td></tr>}
      </tbody></table></div>
    {rows.length > 50 && <div className="flex items-center justify-end gap-2 text-sm"><Button size="sm" variant="outline" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</Button><span>Page {current + 1} / {pages}</span><Button size="sm" variant="outline" disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}>Next</Button></div>}
  </div>;
}
