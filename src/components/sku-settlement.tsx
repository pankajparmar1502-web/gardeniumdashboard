import { Fragment, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, TrendingUp, TrendingDown } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { SkuSortButtons } from "@/components/sku-sort-buttons";
import { createSkuResolver, skuIdentity } from "@/lib/sku-resolution";
import { SKU_CATEGORIES } from "@/lib/master-sku-edit";
import { sortSkuRows, type SkuSort } from "@/lib/sku-sort";
import { inr } from "@/lib/finance";
import { packagingCost } from "@/lib/packaging";
import { skuPricingQuery } from "@/lib/sku-pricing-query";
import { categoryMargin, listedSellingPrice, targetInput, type PricingPlatform } from "@/lib/sku-pricing";
import { emptyCell, mappingSkuKeys, settlementVsPrice, topSettlementGaps, type SettlementCell, type SettlementGapEntry } from "@/lib/sku-settlement";

const FIRMS = ["Evergreen Agro And Gardening Mall", "Vrikshaaa", "Krishivanta", "Vanyora", "Baghban Mart"];
const PLATS = ["Meesho", "Flipkart", "Amazon"] as const;
const LISTING_TYPES = ["All", "Own Listings", "Flipkart Mapping"] as const;
const RESULTS = ["All", "Plus (hara)", "Minus (laal)"] as const;
type Line = { platform: string; firm: string; sku: string | null; payment_date: string | null; settlement: number };
type Split = { own: SettlementCell; mapped: SettlementCell };
type Child = { label: string; mapping: boolean; all: SettlementCell; plats: Record<string, SettlementCell> };
type Row = { sku: string; all: SettlementCell; plats: Record<string, Split>; children: Map<string, Child> };
const add = (c: SettlementCell, amount: number) => { c.n++; c.total += amount; };

/** Average bank settlement per delivered unit for each Master SKU and each merged SKU inside it, by payment date. */
export function SkuSettlementPanel({ from, to }: { from: string; to: string }) {
  const masters = useQuery({ queryKey: ["master_skus"], staleTime: 10 * 60_000, queryFn: async () => { const { data, error } = await supabase.from("master_skus").select("code, category, shop_only").order("code"); if (error) throw error; return data; } });
  const maps = useQuery({ queryKey: ["sku_mappings"], staleTime: 10 * 60_000, queryFn: async () => { const { data, error } = await supabase.from("sku_mappings").select("raw_sku, master_code, flipkart_mapping").order("raw_sku"); if (error) throw error; return data; } });
  const lines = useQuery({ queryKey: ["sku_settlement_lines"], staleTime: 5 * 60_000, queryFn: async () => {
    const out: Line[] = [];
    for (let start = 0; ; start += 1000) {
      const { data, error } = await supabase.from("settlement_lines").select("platform, firm, sku, payment_date, settlement").eq("kind", "order").gt("settlement", 0).order("id").range(start, start + 999);
      if (error) throw error; for (const r of data ?? []) out.push({ ...r, settlement: Number(r.settlement) }); if (!data || data.length < 1000) break;
    }
    return out;
  } });
  // Same cached read as the SKU Pricing Breakdown tab: the price each settlement is compared with.
  const pricing = useQuery(skuPricingQuery);
  const [firm, setFirm] = useState("All"); const [plat, setPlat] = useState("All"); const [cat, setCat] = useState("All");
  const [listingType, setListingType] = useState<(typeof LISTING_TYPES)[number]>("All"); const [result, setResult] = useState<(typeof RESULTS)[number]>("All");
  const [sort, setSort] = useState<SkuSort>("value-high"); const [q, setQ] = useState(""); const [page, setPage] = useState(0);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const catOf = useMemo(() => new Map((masters.data ?? []).map((m) => [m.code, m.category])), [masters.data]);
  const resolveSku = useMemo(() => createSkuResolver(masters.data ?? [], maps.data ?? []), [masters.data, maps.data]);
  const mappingKeys = useMemo(() => mappingSkuKeys(maps.data ?? []), [maps.data]);
  const base = useMemo(() => (lines.data ?? []).filter((l) => !!l.payment_date && l.payment_date >= from && l.payment_date <= to && (l.sku ?? "").trim()).map((l) => { const raw = skuIdentity(l.sku ?? ""); return { ...l, key: resolveSku(l.sku ?? "").code, raw, label: (l.sku ?? "").trim(), mapping: mappingKeys.has(raw) }; })
    .filter((l) => listingType === "All" || (listingType === "Flipkart Mapping") === l.mapping), [lines.data, resolveSku, mappingKeys, listingType, from, to]);
  const sumOf = (rows: typeof base) => ({ n: rows.length, t: rows.reduce((a, r) => a + r.settlement, 0) });
  const rows = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const agg = new Map<string, Row>();
    for (const l of base) {
      if ((firm !== "All" && l.firm !== firm) || (plat !== "All" && l.platform !== plat)) continue;
      const row = agg.get(l.key) ?? { sku: l.key, all: emptyCell(), plats: {}, children: new Map<string, Child>() }; agg.set(l.key, row);
      add(row.all, l.settlement);
      const split = row.plats[l.platform] ??= { own: emptyCell(), mapped: emptyCell() };
      // Mapping exists only on Flipkart.
      add(l.mapping && l.platform === "Flipkart" ? split.mapped : split.own, l.settlement);
      const child = row.children.get(l.raw) ?? { label: l.label, mapping: l.mapping, all: emptyCell(), plats: {} }; row.children.set(l.raw, child);
      add(child.all, l.settlement); add(child.plats[l.platform] ??= emptyCell(), l.settlement);
    }
    const list = [...agg.values()].filter((x) => (x.sku.toLowerCase().includes(ql) || [...x.children.values()].some((c) => c.label.toLowerCase().includes(ql))) && (cat === "All" || catOf.get(x.sku) === cat));
    return sortSkuRows(list, sort, (x) => x.all.n, (x) => x.all.total / x.all.n, (x) => x.sku, (x) => x.all.total);
  }, [base, firm, plat, q, cat, sort, catOf]);
  const price = (sku: string, platform: PricingPlatform, mapping: boolean) => {
    const p = pricing.data; const input = p?.inputs.get(sku); if (!p || !input) return null;
    const recipe = p.recipes.get(sku);
    const packaging = recipe ? packagingCost(recipe.items, p.materials, platform === "Meesho" ? "meesho" : "flipkart") : null;
    const category = catOf.get(sku) ?? "";
    return listedSellingPrice(targetInput(input, platform, mapping, categoryMargin(p.categoryMargins, category).mapping), category, packaging, p.sources, platform);
  };
  const gapOf = (sku: string, platform: PricingPlatform, own: SettlementCell, mapped: SettlementCell) => settlementVsPrice(own, mapped, own.n ? price(sku, platform, false) : null, mapped.n ? price(sku, "Flipkart", true) : null);
  const childGap = (sku: string, platform: PricingPlatform, c: Child) => { const cell = c.plats[platform] ?? emptyCell(); return c.mapping && platform === "Flipkart" ? gapOf(sku, platform, emptyCell(), cell) : gapOf(sku, platform, cell, emptyCell()); };
  // Finds the Master SKUs holding a merged SKU that settles above (plus) or below (minus) its price.
  const shown = result === "All" ? rows : rows.filter((x) => [...x.children.values()].some((c) => (["Meesho", "Flipkart"] as const).some((p) => { const g = childGap(x.sku, p, c); return !!g && g.ok === (result === "Plus (hara)"); })));
  const topGaps = topSettlementGaps(rows.flatMap((x) => [...x.children.values()].flatMap((c) => (["Meesho", "Flipkart"] as const).flatMap((platform) => {
    const gap = childGap(x.sku, platform, c);
    return gap ? [{ master: x.sku, sku: c.label, platform, mapping: c.mapping && platform === "Flipkart", units: c.plats[platform]?.n ?? 0, gap }] : [];
  }))));
  const summaryLoading = lines.isLoading || masters.isLoading || maps.isLoading || pricing.isLoading;
  const summaryError = lines.isError || masters.isError || maps.isError || pricing.isError;
  const topCard = (label: "Top Plus" | "Top Minus", entry: SettlementGapEntry | null) => {
    const positive = label === "Top Plus";
    const active = result === (positive ? "Plus (hara)" : "Minus (laal)");
    const Icon = positive ? TrendingUp : TrendingDown;
    const sign = positive ? "+" : "−";
    return <Button key={label} variant="outline" aria-label={label} aria-pressed={active} disabled={summaryLoading || summaryError || !entry}
      onClick={() => { setResult(positive ? "Plus (hara)" : "Minus (laal)"); setPage(0); if (entry) setOpen((prev) => new Set([...prev, entry.master])); }}
      className={`h-auto min-h-40 min-w-0 flex-col items-stretch gap-2 whitespace-normal rounded-md p-4 text-left ${positive ? "border-risk-green bg-risk-green-soft text-risk-green hover:bg-risk-green-soft hover:text-risk-green" : "border-risk-red bg-risk-red-soft text-risk-red hover:bg-risk-red-soft hover:text-risk-red"} ${active ? "ring-2 ring-ring" : ""}`}>
      <span className="flex items-center justify-between font-semibold">{label}<Icon className="size-5 shrink-0" /></span>
      {summaryLoading || summaryError ? <span className="text-sm">{summaryError ? "Data check nahi hua" : "Price check…"}</span> : entry ? <>
        <span className="break-words font-mono text-sm">{entry.sku}</span>
        <span className="break-words text-xs text-muted-foreground">{entry.platform} · {entry.mapping ? "Mapping" : "Own"} · {entry.master}</span>
        <span className="break-words text-xl font-semibold tabular-nums">kul {sign}{inr(Math.abs(entry.gap.total))}</span>
        <span className="text-xs tabular-nums">{sign}{inr(Math.abs(entry.gap.perUnit))} / unit · {entry.units} units</span>
      </> : <span className="text-sm">{positive ? "Is filter me plus SKU nahi" : "Is filter me minus SKU nahi"}</span>}
    </Button>;
  };
  // Green: settlement at or above our price; red: below it, with the amount per unit and in total.
  const gapLine = (gap: ReturnType<typeof settlementVsPrice>, units: number, note: string) => {
    if (!units) return null;
    if (pricing.isLoading) return <span className="block text-xs font-normal text-muted-foreground">Price check…</span>;
    if (!gap) return <span className="block text-xs font-normal text-muted-foreground">Price set nahi</span>;
    const sign = gap.ok ? "+" : "−";
    return <span className="block text-xs font-normal"><span className={`block whitespace-nowrap font-semibold ${gap.ok ? "text-risk-green" : "text-destructive"}`}>{sign}{inr(Math.abs(gap.perUnit))} / unit</span><span className={`block whitespace-nowrap font-semibold ${gap.ok ? "text-risk-green" : "text-destructive"}`}>kul {sign}{inr(Math.abs(gap.total))}</span><span className="block text-muted-foreground">vs {inr(gap.price)}{note}</span></span>;
  };
  const avg = (c?: SettlementCell) => c && c.n ? `${inr(c.total / c.n)} (${c.n})` : "—";
  const card = (key: string, label: string, active: boolean, v: { n: number; t: number }, pick: () => void) => (
    <button key={key} type="button" aria-pressed={active} onClick={() => { pick(); setPage(0); }} className={`min-w-0 rounded-md border p-3 text-left ${active ? "border-primary bg-primary/10" : "bg-card"}`}>
      <div className="truncate text-xs text-muted-foreground">{label}</div>
      <div className="text-lg font-semibold tabular-nums">{v.n ? inr(v.t / v.n) : "—"}</div>
      <div className="text-xs text-muted-foreground tabular-nums">{v.n} units · {inr(v.t)}</div>
    </button>);
  const pages = Math.max(1, Math.ceil(shown.length / 50)); const current = Math.min(page, pages - 1);
  const toggle = (sku: string) => setOpen((prev) => { const next = new Set(prev); if (!next.delete(sku)) next.add(sku); return next; });
  const pill = (label: string, active: boolean, pick: () => void) => <Button key={label} size="sm" aria-pressed={active} variant={active ? "secondary" : "ghost"} onClick={() => { pick(); setPage(0); }}>{label}</Button>;
  return <div className="space-y-3">
    <p className="text-xs text-muted-foreground">Sirf delivered units (positive bank settlement) ka average. Return/RTO ke negative amounts minus nahi kiye gaye. Upar chuni hui date payment date ke hisaab se lagti hai. Meesho aur Flipkart average ke neeche SKU Pricing ki price se farq dikhta hai: <span className="font-semibold text-risk-green">hara = price se zyada mila</span>, <span className="font-semibold text-destructive">laal = price se kam mila</span>. Master SKU ke aage ka teer dabane par uske andar ke har merged SKU ka alag plus / minus dikhta hai. Jo merged SKU "Flipkart Mapping" mark hai uska Flipkart settlement us category ke mapping margin wali mapping price se compare hota hai (SKU Pricing Breakdown me upar set hota hai).</p>
    {pricing.isError && <p role="alert" className="text-sm text-destructive">SKU pricing load nahi hui, isliye price se farq nahi dikh raha. <Button size="sm" variant="outline" onClick={() => void pricing.refetch()}>Retry</Button></p>}
    {(lines.isError || masters.isError || maps.isError) && <p role="alert" className="text-sm text-destructive">Settlement data load nahi hua. <Button size="sm" variant="outline" onClick={() => { void lines.refetch(); void masters.refetch(); void maps.refetch(); }}>Retry</Button></p>}
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">{["All", ...FIRMS].map((f) => card(f, f === "Vanyora" ? "VANYORA HUB" : f, firm === f, sumOf(base.filter((l) => (f === "All" || l.firm === f) && (plat === "All" || l.platform === plat))), () => setFirm(f)))}</div>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{["All", ...PLATS].map((p) => card(p, p, plat === p, sumOf(base.filter((l) => (firm === "All" || l.firm === firm) && (p === "All" || l.platform === p))), () => setPlat(p)))}</div>
    <div className="flex flex-wrap gap-2">{["All", ...SKU_CATEGORIES].map((c) => <Button key={c} size="sm" variant={cat === c ? "secondary" : "ghost"} onClick={() => { setCat(c); setPage(0); }}>{c}</Button>)}</div>
    <div className="flex flex-wrap gap-x-6 gap-y-2">
      <div role="group" aria-label="Flipkart listing type filters" className="flex flex-wrap items-center gap-2"><span className="text-xs text-muted-foreground">Listing</span>{LISTING_TYPES.map((t) => pill(t, listingType === t, () => setListingType(t)))}</div>
      <div role="group" aria-label="Plus or minus filters" className="flex flex-wrap items-center gap-2"><span className="text-xs text-muted-foreground">Price se</span>{RESULTS.map((r) => pill(r, result === r, () => setResult(r)))}</div>
    </div>
    <div className="flex flex-wrap items-center gap-2"><SkuSortButtons value={sort} onChange={(s) => { setSort(s); setPage(0); }} valueLabel="Avg" amountLabel="Settlement Amount" /><Input aria-label="Search SKU" className="h-8 w-56 sm:ml-auto" placeholder="Search SKU" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} /></div>
    <div className="grid gap-3 sm:grid-cols-2">{topCard("Top Plus", topGaps.plus)}{topCard("Top Minus", topGaps.minus)}</div>
    <div className="overflow-x-auto rounded-md border bg-card"><table className="w-full text-sm">
      <thead className="bg-muted/50 text-left"><tr>{["Master SKU", "Category", "Delivered Units", "Total Settlement", "Avg / Unit", "Meesho Avg", "Flipkart Avg", "Amazon Avg"].map((h) => <th key={h} className="whitespace-nowrap p-2 font-medium">{h}</th>)}</tr></thead>
      <tbody>
        {lines.isLoading && <tr><td className="p-3 text-muted-foreground" colSpan={8}>Loading…</td></tr>}
        {shown.slice(current * 50, current * 50 + 50).map((x) => {
          const children = [...x.children.values()].sort((a, b) => b.all.n - a.all.n || a.label.localeCompare(b.label));
          const mappingCount = children.filter((c) => c.mapping).length; const isOpen = open.has(x.sku);
          return <Fragment key={x.sku}>
            <tr className="border-t">
              <td className="p-2 align-top font-mono"><button type="button" aria-expanded={isOpen} aria-label={`Merged SKUs ${x.sku}`} onClick={() => toggle(x.sku)} className="flex items-start gap-1 text-left hover:text-primary">{isOpen ? <ChevronDown className="mt-0.5 size-4 shrink-0" /> : <ChevronRight className="mt-0.5 size-4 shrink-0" />}<span>{x.sku}<span className="block font-sans text-xs text-muted-foreground">{children.length} SKU{mappingCount ? ` · ${mappingCount} mapping` : ""}</span></span></button></td>
              <td className="p-2 align-top">{catOf.get(x.sku) ?? "—"}</td>
              <td className="p-2 align-top tabular-nums">{x.all.n}</td><td className="p-2 align-top tabular-nums">{inr(x.all.total)}</td>
              <td className="p-2 align-top font-semibold tabular-nums">{inr(x.all.total / x.all.n)}</td>
              {PLATS.map((p) => { const s = x.plats[p]; const units = s ? s.own.n + s.mapped.n : 0; return <td key={p} className="p-2 align-top tabular-nums">{s ? avg({ n: units, total: s.own.total + s.mapped.total }) : "—"}{p !== "Amazon" && s && gapLine(gapOf(x.sku, p, s.own, s.mapped), units, s.mapped.n ? (s.own.n ? " (own + mapping)" : " mapping") : "")}</td>; })}
            </tr>
            {isOpen && children.map((c) => <tr key={c.label} className="border-t border-dashed bg-muted/30">
              <td className="py-2 pl-8 pr-2 align-top font-mono text-xs">{c.label}<Badge variant={c.mapping ? "default" : "outline"} className="ml-2 font-sans">{c.mapping ? "Mapping" : "Own"}</Badge></td>
              <td className="p-2 align-top text-xs text-muted-foreground">Merged SKU</td>
              <td className="p-2 align-top tabular-nums">{c.all.n}</td><td className="p-2 align-top tabular-nums">{inr(c.all.total)}</td>
              <td className="p-2 align-top tabular-nums">{inr(c.all.total / c.all.n)}</td>
              {PLATS.map((p) => <td key={p} className="p-2 align-top tabular-nums">{avg(c.plats[p])}{p !== "Amazon" && gapLine(childGap(x.sku, p, c), c.plats[p]?.n ?? 0, c.mapping && p === "Flipkart" ? " mapping" : "")}</td>)}
            </tr>)}
          </Fragment>;
        })}
        {!lines.isLoading && !lines.isError && !shown.length && <tr><td className="p-3 text-muted-foreground" colSpan={8}>Is date aur filter me koi settlement nahi</td></tr>}
      </tbody></table></div>
    {shown.length > 50 && <div className="flex items-center justify-end gap-2 text-sm"><Button size="sm" variant="outline" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</Button><span>Page {current + 1} / {pages}</span><Button size="sm" variant="outline" disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}>Next</Button></div>}
  </div>;
}
