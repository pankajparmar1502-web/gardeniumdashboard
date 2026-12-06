import { useEffect, useRef, useState } from 'react';
import { useSuspenseQuery, useQueryClient } from '@tanstack/react-query';
import { Calculator, Minus, Pencil, Plus, RefreshCw, Save } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/hooks/use-auth';
import { inr } from '@/lib/finance';
import { packagingCost, type Material, type Recipe } from '@/lib/packaging';
import { skuPricingQuery, saveSkuPricingAll, saveDefaultSkuPricing, applyCategoryMargin } from '@/lib/sku-pricing-query';
import { followsRate, scaleInput, variantDefaults, variantOf, variantSiblings, type VariantMember } from '@/lib/sku-variants';
import { Switch } from '@/components/ui/switch';
import { ExportButtons, type ExportTable } from '@/components/export-buttons';
import { ADVERTISEMENT_PERCENT, MARGIN_PERCENT, categoryMargin, marginBlockedSkus, mappingInput, type CategoryMargin, FIXED_COST, SEEDS_PURCHASE_COST, SEEDS_TRANSPORT_COST, PLANTS_TRANSPORT_COST, MIN_DISPATCHES, PLATFORM_AVERAGE_SKU, defaultGstPercent, defaultHsnCode, defaultPurchaseCost, defaultPricingInput, defaultTransportCost, seedPacketGrams, effectiveInput, effectiveSources, isPlants, isSeeds, calculatePricing, emptySources, pricingInputSchema, pricingSourceKey, pricingPending, type PricingInput, type PricingSources, type PricingPlatform } from '@/lib/sku-pricing';
import { skuIdentity } from '@/lib/sku-resolution';

const money = (v: number | null | undefined) => v == null ? 'Not available' : inr(v);
const percent = (v: number | null) => v === null ? 'Not available' : `${v.toFixed(2)}%`;
const platformAverage = (sources: Map<string, PricingSources>, platform: PricingPlatform) => sources.get(pricingSourceKey(PLATFORM_AVERAGE_SKU, platform))?.averageReturnCost ?? null;
const ruleSources = (sources: Map<string, PricingSources>, sku: string, category: string, platform: PricingPlatform) => effectiveSources(sources.get(pricingSourceKey(sku, platform)) ?? emptySources(), category, platform, platformAverage(sources, platform));

export function SkuPricingPanel() {
  const { data, isFetching } = useSuspenseQuery(skuPricingQuery);
  const qc = useQueryClient();
  const { isStaff } = useAuth();
  const autoSaved = useRef(new Set<string>());
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [page, setPage] = useState(0);
  const [savedOnly, setSavedOnly] = useState(false);
  const [selected, setSelected] = useState<{ code: string; category: string } | null>(null);
  const categories = [...new Set(data.masters.map(m => m.category))].sort();
  const rows = data.masters.filter(m => skuIdentity(m.code).includes(skuIdentity(search)) && (category === 'All' || m.category === category) && (!savedOnly || data.inputs.has(m.code)));
  const maxPage = Math.max(0, Math.ceil(rows.length / 25) - 1);
  const current = Math.min(page, maxPage);
  const price = (sku: string, category: string, platform: PricingPlatform, mapping = false) => {
    const input = data.inputs.get(sku); const recipe = data.recipes.get(sku);
    if (!input) return null;
    const packaging = recipe ? packagingCost(recipe.items, data.materials, platform === 'Meesho' ? 'meesho' : 'flipkart') : null;
    return calculatePricing(effectiveInput(mapping ? mappingInput(input, categoryMargin(data.categoryMargins, category).mapping) : input, category), packaging, ruleSources(data.sources, sku, category, platform)).sellingPrice;
  };
  // SKUs whose inputs are fully fixed by rule (Seeds) save themselves once packaging is set.
  const autoSave = data.masters.flatMap(m => {
    if (data.inputs.has(m.code) || autoSaved.current.has(m.code)) return [];
    const input = defaultPricingInput(m.code, m.category, categoryMargin(data.categoryMargins, m.category).margin); const recipe = data.recipes.get(m.code);
    if (!input || !recipe) return [];
    const ready = (['Meesho', 'Flipkart'] as const).every(platform => calculatePricing(input, packagingCost(recipe.items, data.materials, platform === 'Meesho' ? 'meesho' : 'flipkart'), ruleSources(data.sources, m.code, m.category, platform)).sellingPrice !== null);
    return ready ? [input] : [];
  });
  // Packs of a product that already has one rate on its saved packs are filled from that rate.
  autoSave.push(...variantDefaults(data.masters, data.inputs).filter(i => !autoSaved.current.has(i.sku) && !autoSave.some(a => a.sku === i.sku)));
  const exportTable = (): ExportTable => ({
    columns: ['SKU', 'Category', 'HSN code', 'GST %', 'Purchase cost', 'Transport', 'Fixed cost', 'Advertisement %', 'Margin %', 'Meesho packaging', 'Flipkart packaging', 'Meesho selling price', 'Flipkart selling price', 'Mapping margin %', 'Flipkart mapping price', 'Status'],
    rows: rows.map(m => {
      const saved = data.inputs.get(m.code); const input = saved ? effectiveInput(saved, m.category) : null; const recipe = data.recipes.get(m.code);
      const pack = (p: 'meesho' | 'flipkart') => { const c = recipe ? packagingCost(recipe.items, data.materials, p) : null; return c === null ? '' : Number(c.toFixed(2)); };
      const meesho = price(m.code, m.category, 'Meesho'); const flipkart = price(m.code, m.category, 'Flipkart');
      return [m.code, m.category, input?.hsn_code ?? '', input?.gst_percent ?? '', input?.purchase_cost ?? '', input?.transport_cost ?? '', input?.fixed_cost ?? '', input ? input.advertisement_percent ?? ADVERTISEMENT_PERCENT : '', input ? input.margin_percent ?? MARGIN_PERCENT : '', pack('meesho'), pack('flipkart'), meesho ?? '', flipkart ?? '', categoryMargin(data.categoryMargins, m.category).mapping, price(m.code, m.category, 'Flipkart', true) ?? '', m.shop_only ? 'Shop/B2B Only' : pricingPending(Boolean(saved), meesho, flipkart) ? 'Pricing pending' : 'Saved'];
    }),
    summary: [['Category', category], ['Search', search.trim() || '—'], ['Only saved', savedOnly ? 'Yes' : 'No'], ['SKUs', rows.length]], title: 'SKU Pricing Breakdown', name: 'sku_pricing',
  });
  const autoSaveKey = autoSave.map(i => i.sku).join('\n');
  useEffect(() => {
    if (!isStaff || !autoSave.length) return;
    autoSave.forEach(i => autoSaved.current.add(i.sku));
    saveDefaultSkuPricing(autoSave)
      .then(() => qc.invalidateQueries({ queryKey: ['sku-pricing'] }))
      .catch(e => toast.error(e instanceof Error ? e.message : 'Pricing save failed'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSaveKey, isStaff, qc]);
  return <section className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="flex items-center gap-2 text-lg font-semibold"><Calculator className="size-5 text-primary" />SKU Pricing Breakdown</h2><p className="mt-1 text-sm text-muted-foreground">Till date · Customer returns and synced marketplace payments · INR / SKU pack</p></div><Button size="icon" variant="outline" aria-label="Refresh pricing data" title="Refresh pricing data" disabled={isFetching} onClick={() => qc.invalidateQueries({ queryKey: ['sku-pricing'] })}><RefreshCw className={`size-4 ${isFetching ? 'animate-spin' : ''}`} /></Button></div>
    <CategoryMarginTable masters={data.masters} inputs={data.inputs} rules={data.categoryMargins} />
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[['Master SKUs', data.masters.length], ['Pricing saved', data.masters.filter(m => data.inputs.has(m.code)).length], ['Advertisement budget', `${ADVERTISEMENT_PERCENT}%`], ['Default margin', `${MARGIN_PERCENT}%`]].map(([label, value]) => label === 'Pricing saved' ? <Button key={label} variant="outline" aria-pressed={savedOnly} onClick={() => { setSavedOnly(v => !v); setPage(0); }} className={`h-auto flex-col items-start gap-0 whitespace-normal p-4 text-left ${savedOnly ? 'border-primary bg-primary/10' : 'bg-card'}`}><span className="text-xs font-normal text-muted-foreground">{label}</span><span className="mt-2 text-xl font-semibold tabular-nums">{value}</span></Button> : <div key={label} className="rounded-md border bg-card p-4"><div className="text-xs text-muted-foreground">{label}</div><div className="mt-2 text-xl font-semibold tabular-nums">{value}</div></div>)}</div>
    <div className="flex flex-wrap items-center gap-3"><Input aria-label="Search pricing SKU" placeholder="Search SKU" className="w-full sm:w-64" value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} /><Select value={category} onValueChange={v => { setCategory(v); setPage(0); }}><SelectTrigger aria-label="Pricing category" className="w-48"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="All">All categories</SelectItem>{categories.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select><div className="sm:ml-auto"><ExportButtons table={exportTable} /></div></div>
    <div className="overflow-x-auto rounded-md border bg-card"><table className="w-full min-w-[1000px] text-sm"><thead className="border-b bg-muted text-left"><tr>{['SKU', 'Category', 'Purchase cost', 'GST %', 'Meesho selling price', 'Flipkart selling price', 'Flipkart mapping price', ''].map((h, i) => <th key={i} className="p-3 font-medium">{h}</th>)}</tr></thead><tbody>{rows.slice(current * 25, current * 25 + 25).map(m => { const input = data.inputs.get(m.code); const meesho = price(m.code, m.category, 'Meesho'); const flipkart = price(m.code, m.category, 'Flipkart'); const pending = pricingPending(Boolean(input), meesho, flipkart, m.shop_only); return <tr key={m.code} className={`border-b last:border-0 ${pending ? 'bg-destructive/5' : ''}`}><td className="max-w-64 break-words p-3 font-mono">{m.code}{pending && <span className="mt-1 block font-sans text-xs font-medium text-destructive">Pricing pending</span>}{m.shop_only && <span className="mt-1 block font-sans text-xs text-muted-foreground">Shop/B2B Only</span>}</td><td className="p-3">{m.category}</td><td className="whitespace-nowrap p-3 tabular-nums">{input ? inr(input.purchase_cost) : isSeeds(m.category) ? inr(SEEDS_PURCHASE_COST) : 'Not set'}{(() => { const grams = input && isSeeds(m.category) ? seedPacketGrams(input.purchase_cost, input.purchase_rate_per_kg) : null; return grams === null ? null : <span className="block text-xs font-normal text-muted-foreground">{grams} gm / packet</span>; })()}</td><td className="p-3">{input ? `${input.gst_percent}%` : '—'}</td><td className="whitespace-nowrap p-3 font-semibold tabular-nums">{meesho === null ? 'Incomplete' : inr(meesho)}</td><td className="whitespace-nowrap p-3 font-semibold tabular-nums">{flipkart === null ? 'Incomplete' : inr(flipkart)}</td>{(() => { const mapped = price(m.code, m.category, 'Flipkart', true); return <td className="whitespace-nowrap p-3 tabular-nums">{mapped === null ? 'Incomplete' : inr(mapped)}<span className="block text-xs text-muted-foreground">{categoryMargin(data.categoryMargins, m.category).mapping}% margin</span></td>; })()}<td className="p-3"><Button size="sm" variant="outline" aria-label={`Pricing breakdown ${m.code}`} onClick={() => setSelected(m)}><Pencil className="size-3.5" />{input ? 'Breakdown' : 'Set pricing'}</Button></td></tr>; })}{!rows.length && <tr><td colSpan={8} className="p-8 text-center text-muted-foreground">No Master SKUs found.</td></tr>}</tbody></table></div>
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground"><span>{rows.length} SKUs · Page {current + 1} / {maxPage + 1}</span><div className="flex gap-2"><Button size="sm" variant="outline" disabled={!current} onClick={() => setPage(current - 1)}>Previous</Button><Button size="sm" variant="outline" disabled={current >= maxPage} onClick={() => setPage(current + 1)}>Next</Button></div></div>
    {selected && <PricingEditor key={selected.code} master={selected} saved={data.inputs.get(selected.code)} recipe={data.recipes.get(selected.code)} materials={data.materials} sources={data.sources} margins={categoryMargin(data.categoryMargins, selected.category)} siblings={variantSiblings(data.masters, selected.code)} inputs={data.inputs} onClose={() => setSelected(null)} />}
  </section>;
}

function PricingEditor({ master, saved: savedRow, recipe, materials, sources, margins, siblings, inputs, onClose }: { master: { code: string; category: string }; saved: PricingInput | undefined; recipe: Recipe | undefined; materials: Material[]; sources: Map<string, PricingSources>; margins: CategoryMargin; siblings: VariantMember[]; inputs: Map<string, PricingInput>; onClose: () => void }) {
  const own = siblings.length ? variantOf(master.code, master.category) : null;
  // A pack with no pricing yet starts from the rate of another saved pack of the same product.
  const [start] = useState(() => { const from = own && !savedRow ? siblings.find(s => inputs.has(s.code)) : undefined; const row = from ? inputs.get(from.code) : undefined; return own && from && row ? scaleInput(row, from.variant.size, { ...master, variant: own }) : undefined; });
  const saved = savedRow ?? start;
  // Auto-apply starts on unless the saved packs carry different rates (bulk rates): those are never overwritten silently.
  const [sameRate] = useState(() => !own || !saved || siblings.every(s => { const row = inputs.get(s.code); return !row || followsRate(saved, own.size, s, row); }));
  const [applyAll, setApplyAll] = useState(sameRate);
  const allKey = (on: boolean) => on && own ? '|variants' : '';
  const { isStaff } = useAuth(); const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const lastSaved = useRef(savedRow ? JSON.stringify(effectiveInput(pricingInputSchema.parse(savedRow), master.category)) + allKey(sameRate) : '');
  const failedSave = useRef('');
  const [saveStatus, setSaveStatus] = useState(savedRow ? 'Saved' : '');
  const seeds = isSeeds(master.category);
  const [form, setForm] = useState({ purchase_cost: saved ? String(saved.purchase_cost) : String(defaultPurchaseCost(master.category) ?? ''), hsn_code: saved?.hsn_code.trim() || defaultHsnCode(master.category), gst_percent: saved ? String(saved.gst_percent) : String(defaultGstPercent(master.category) ?? ''), fixed_cost: String(FIXED_COST), transport_cost: saved ? String(saved.transport_cost) : String(defaultTransportCost(master.category) ?? 0), advertisement_percent: String(saved?.advertisement_percent ?? ADVERTISEMENT_PERCENT), margin_percent: String(saved?.margin_percent ?? margins.margin), purchase_rate_per_kg: saved?.purchase_rate_per_kg ? String(saved.purchase_rate_per_kg) : '' });
  const number = (v: string) => v.trim() ? Number(v) : NaN;
  const raw = pricingInputSchema.safeParse({ sku: master.code, purchase_cost: number(form.purchase_cost), hsn_code: form.hsn_code, gst_percent: number(form.gst_percent), fixed_cost: number(form.fixed_cost), transport_cost: number(form.transport_cost), advertisement_percent: number(form.advertisement_percent), margin_percent: number(form.margin_percent), purchase_rate_per_kg: seeds && form.purchase_rate_per_kg.trim() ? Number(form.purchase_rate_per_kg) : null });
  const packetGrams = seeds ? seedPacketGrams(Number(form.purchase_cost), Number(form.purchase_rate_per_kg)) : null;
  const parsed = raw.success ? { success: true as const, data: effectiveInput(raw.data, master.category) } : raw;
  const payload = parsed.success ? JSON.stringify(parsed.data) : '';
  const saveKey = payload && payload + allKey(applyAll);
  const withVariants = (input: PricingInput) => [input, ...(applyAll && own ? siblings.map(s => scaleInput(input, own.size, s)) : [])];
  const complete = parsed.success && (['Meesho', 'Flipkart'] as const).every(platform => {
    const packing = recipe ? packagingCost(recipe.items, materials, platform === 'Meesho' ? 'meesho' : 'flipkart') : null;
    return calculatePricing(parsed.data, packing, ruleSources(sources, master.code, master.category, platform)).sellingPrice !== null;
  });
  useEffect(() => {
    if (!isStaff || busy || !complete || !saveKey || saveKey === lastSaved.current || saveKey === failedSave.current) return;
    setSaveStatus('Unsaved changes');
    const timer = setTimeout(async () => {
      setBusy(true); setSaveStatus('Saving…');
      try {
        const input = pricingInputSchema.parse(JSON.parse(payload));
        await saveSkuPricingAll(withVariants(input));
        lastSaved.current = saveKey;
        setSaveStatus('Saved');
        await qc.invalidateQueries({ queryKey: ['sku-pricing'] });
      } catch (e) {
        failedSave.current = saveKey; setSaveStatus('Save failed');
        toast.error(e instanceof Error ? e.message : 'Pricing save failed');
      } finally { setBusy(false); }
    }, 800);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveKey, complete, isStaff, busy, qc]);
  const fields = [['purchase_cost', 'Purchase cost, excl. GST (₹)'], ['hsn_code', 'HSN Code'], ['gst_percent', 'GST %'], ['fixed_cost', 'Fixed cost (₹)'], ['transport_cost', 'Transport cost (₹)'], ['advertisement_percent', 'Advertisement budget (%)'], ['margin_percent', 'Business margin (%)']] as const;
  async function save() {
    if (!isStaff || busy) return;
    if (!parsed.success) { toast.error('Inputs sahi bharein; Advertisement aur Margin ka total 100% se kam rakhein'); return; }
    setBusy(true);
    try { const rows = withVariants(parsed.data); await saveSkuPricingAll(rows); lastSaved.current = saveKey; setSaveStatus('Saved'); await qc.invalidateQueries({ queryKey: ['sku-pricing'] }); toast.success(rows.length > 1 ? `Pricing saved · ${rows.length} variants` : 'SKU pricing saved'); onClose(); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Pricing save failed'); }
    finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={v => !v && !busy && onClose()}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl"><DialogHeader><DialogTitle className="break-words">{master.code}</DialogTitle><p className="text-sm text-muted-foreground">{master.category} · Pricing Breakdown · Till date</p></DialogHeader>
    <form onSubmit={e => { e.preventDefault(); void save(); }} className="space-y-5">
      <section className="space-y-3"><h3 className="text-sm font-semibold">Common purchase costs</h3><div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{fields.map(([field, label]) => <label key={field} className="min-w-0 space-y-1.5 text-sm"><span className="block">{label}</span><Input aria-label={label} disabled={!isStaff || busy || field === 'fixed_cost' || (seeds && field === 'transport_cost')} type={field === 'hsn_code' ? 'text' : 'number'} {...(field === 'hsn_code' ? { maxLength: 20 } : { min: 0, max: ['gst_percent', 'advertisement_percent', 'margin_percent'].includes(field) ? 100 : 10000000, step: 'any' })} value={form[field]} onChange={e => setForm(v => ({ ...v, [field]: e.target.value }))} /></label>)}<div className="space-y-1.5 text-sm"><span className="block text-muted-foreground">GST amount (₹)</span><div className="flex h-9 items-center font-semibold tabular-nums">{parsed.success ? inr(parsed.data.purchase_cost * parsed.data.gst_percent / 100) : '—'}</div></div></div></section>
      {own && <section aria-label="Product variants" className="space-y-3 rounded-md border bg-muted/40 p-3">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3"><div className="min-w-0"><h3 className="text-sm font-semibold">{own.base} · {siblings.length + 1} variants</h3><p className="mt-1 text-xs text-muted-foreground">{parsed.success ? `Rate: ${inr(parsed.data.purchase_cost / own.size)} / ${own.unit} · Transport: ₹${(parsed.data.transport_cost / own.size).toFixed(4).replace(/0+$/, '').replace(/\.$/, '')} / ${own.unit}` : 'Purchase cost bharein — rate apne aap niklega.'}</p></div><label className="flex shrink-0 items-center gap-2 text-sm"><Switch aria-label="Baki variants me bhi lagao" checked={applyAll} disabled={!isStaff || busy} onCheckedChange={setApplyAll} />Baki variants me bhi lagao</label></div>
        {!sameRate && <p role="note" className="text-xs text-muted-foreground">Is product ke variants ke rate abhi alag-alag save hain, isliye apne aap nahi badlenge. Switch on karne par sab variants isi rate par aa jayenge.</p>}
        <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1 pr-3 font-medium">Variant</th><th className="py-1 pr-3 font-medium">Purchase cost</th><th className="py-1 pr-3 font-medium">Transport</th><th className="py-1 font-medium">HSN · GST</th></tr></thead><tbody>{siblings.map(s => { const row = applyAll && parsed.success ? scaleInput(parsed.data, own.size, s) : inputs.get(s.code); return <tr key={s.code} className="border-t"><td className="py-1.5 pr-3 font-mono">{s.code}</td><td className="py-1.5 pr-3 tabular-nums">{row ? inr(row.purchase_cost) : 'Not set'}</td><td className="py-1.5 pr-3 tabular-nums">{row ? inr(row.transport_cost) : '—'}</td><td className="py-1.5 tabular-nums">{row ? `${row.hsn_code || '—'} · ${row.gst_percent}%` : '—'}</td></tr>; })}</tbody></table></div>
        <p className="text-xs text-muted-foreground">{applyAll ? 'Yahan rate, HSN, GST, advertisement ya margin badalne par upar ke sab variants me apne aap save hota hai.' : 'Abhi sirf yahi SKU save hoga.'}</p>
      </section>}
      {seeds && <section className="space-y-3 rounded-md border bg-muted/40 p-3"><h3 className="text-sm font-semibold">Seeds packet weight</h3><div className="grid grid-cols-2 gap-3 sm:grid-cols-3"><label className="min-w-0 space-y-1.5 text-sm"><span className="block">1 kg purchase rate (₹)</span><Input aria-label="1 kg purchase rate (₹)" type="number" min={0} max={10000000} step="any" placeholder="jaise 700" disabled={!isStaff || busy} value={form.purchase_rate_per_kg} onChange={e => setForm(v => ({ ...v, purchase_rate_per_kg: e.target.value }))} /></label><div className="space-y-1.5 text-sm"><span className="block text-muted-foreground">Seeds per packet</span><div className="flex h-9 items-center text-lg font-bold tabular-nums text-primary" aria-label="Seeds per packet">{packetGrams === null ? '—' : `${packetGrams} gm`}</div></div></div><p className="text-xs text-muted-foreground">Packet ki purchase cost ÷ 1 kg rate × 1000. Rate ya packet ki cost badalne par gram apne aap badal jata hai.</p></section>}
      <Tabs defaultValue="Meesho"><TabsList className="grid w-full grid-cols-2"><TabsTrigger value="Meesho">Meesho</TabsTrigger><TabsTrigger value="Flipkart">Flipkart</TabsTrigger></TabsList>{(['Meesho', 'Flipkart'] as const).map(platform => {
        const s = ruleSources(sources, master.code, master.category, platform);
        const packaging = recipe ? packagingCost(recipe.items, materials, platform === 'Meesho' ? 'meesho' : 'flipkart') : null;
        const result = parsed.success ? calculatePricing(parsed.data, packaging, s) : null;
        const mappingPrice = platform === 'Flipkart' && parsed.success ? calculatePricing(mappingInput(parsed.data, margins.mapping), packaging, s).sellingPrice : null;
        const missing = [...(!parsed.success ? ['Purchase / GST / advertisement / margin inputs'] : []), ...(packaging === null ? ['Packaging recipe'] : []), ...(s.returnPercent !== null && s.returnPercent > 0 && s.averageReturnCost === null ? ['Marketplace return charges'] : [])];
        return <TabsContent key={platform} value={platform} className="space-y-4">
          <dl className="grid grid-cols-2 gap-x-5 gap-y-3 border-b py-3 text-sm sm:grid-cols-3">{[['Customer Return %', percent(s.returnPercent)], ['Avg. return charge', money(s.averageReturnCost)], ['Packaging cost', money(packaging)], ['Dispatched parcels', s.dispatches], ['Customer return parcels', s.customerReturns], ['Settlement return samples', s.chargedReturns]].map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 font-semibold tabular-nums">{value}</dd></div>)}</dl>
          <div role="note" className="text-xs text-muted-foreground">{s.basis === 'non-returnable' ? 'Flipkart Plants are non-returnable — no return cost added.' : s.basis === 'default' ? `Fewer than ${MIN_DISPATCHES} dispatched parcels — using 0% return rate.` : 'At least 5 dispatched parcels — actual customer returns ÷ dispatched parcels × 100.'}{seeds ? ` Seeds transport cost is fixed at ₹${SEEDS_TRANSPORT_COST}. Purchase cost starts at ₹${SEEDS_PURCHASE_COST} — change it for combo packs.` : ''}{isPlants(master.category) || seeds ? ' GST starts at 0% for plants and seeds.' : ''} {isPlants(master.category) ? ` Plants transport starts at ₹${PLANTS_TRANSPORT_COST}.` : ''} Fixed cost is always ₹{FIXED_COST}.</div>
          <div className="text-xs text-muted-foreground">Positive delivered settlement average: <span className="font-semibold text-foreground">{money(s.positiveSettlementAverage)}</span></div>
          <div className="overflow-hidden rounded-md border bg-card"><dl className="divide-y text-sm">{[
            ['Purchase cost', parsed.success ? parsed.data.purchase_cost : null],
            ['GST amount', result?.gst], ['Fixed cost', parsed.success ? parsed.data.fixed_cost : null], ['Transport cost', parsed.success ? parsed.data.transport_cost : null],
            [`${platform} packaging`, packaging], ['Return burden (return % × avg. return charge)', result?.returnBurden],
            ['Total cost before ads & margin', result?.subtotal], [`Advertisement · ${form.advertisement_percent}% of selling price`, result?.advertising], [`Margin · ${form.margin_percent}% of selling price`, result?.margin],
            ...(result?.rounding ? [['Rounding adjustment', result.rounding]] : []),
          ].map(([label, value]) => <div key={String(label)} className="flex items-center justify-between gap-4 px-4 py-2.5"><dt className="min-w-0">{label}</dt><dd className="shrink-0 font-mono tabular-nums">{money(typeof value === 'number' ? value : null)}</dd></div>)}<div className="flex flex-wrap items-center justify-between gap-3 bg-primary/10 px-4 py-4 text-primary"><dt className="font-semibold">{platform} Selling Price</dt><dd className="text-2xl font-bold tabular-nums" aria-label={`${platform} calculated selling price`}>{result?.sellingPrice == null ? 'Incomplete' : inr(result.sellingPrice)}</dd></div>{platform === 'Flipkart' && <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"><dt className="min-w-0"><span className="font-semibold">Flipkart Mapping Price</span><span className="block text-xs text-muted-foreground">Mapping listing ke liye minimum price · {margins.mapping}% margin ({master.category})</span></dt><dd className="text-xl font-bold tabular-nums" aria-label="Flipkart mapping price">{mappingPrice === null ? 'Incomplete' : inr(mappingPrice)}</dd></div>}</dl></div>
          {missing.length > 0 && <div role="status" className="text-sm text-muted-foreground">Not set: {missing.join(' · ')}</div>}
        </TabsContent>;
      })}</Tabs>
      <DialogFooter><span role="status" className="mr-auto self-center text-sm text-muted-foreground">{saveStatus}</span><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Close</Button><Button type="submit" disabled={busy || !isStaff}><Save className="size-4" />{busy ? 'Saving…' : 'Save pricing'}</Button></DialogFooter>
    </form>
  </DialogContent></Dialog>;
}
const clampPercent = (v: number) => Math.min(99, Math.max(0, Math.round(v * 100) / 100));
/** Category-wise margins: the business margin goes onto every priced SKU of the category on Apply; the mapping margin prices its Flipkart Mapping listings. */
function CategoryMarginTable({ masters, inputs, rules }: { masters: { code: string; category: string }[]; inputs: Map<string, PricingInput>; rules: Map<string, CategoryMargin> }) {
  const { isStaff } = useAuth(); const qc = useQueryClient();
  const [draft, setDraft] = useState<Record<string, { margin: string; mapping: string }>>({});
  const [busy, setBusy] = useState('');
  const categories = [...new Set(masters.map(m => m.category))].sort();
  async function apply(category: string, margin: number, mapping: number) {
    const blocked = marginBlockedSkus(masters, inputs, category, margin, mapping);
    if (blocked.length) { toast.error(`${blocked.slice(0, 3).join(', ')}${blocked.length > 3 ? ` +${blocked.length - 3}` : ''}: Advertisement aur Margin ka total 100% se kam rakhein`); return; }
    setBusy(category);
    try {
      const changed = await applyCategoryMargin({ category, margin_percent: margin, mapping_margin_percent: mapping });
      await qc.invalidateQueries({ queryKey: ['sku-pricing'] });
      setDraft(({ [category]: _done, ...rest }) => rest);
      toast.success(`${category}: margin ${margin}% · mapping ${mapping}% save hua, ${changed} SKU ka margin badla`);
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Category margin save nahi hua'); }
    finally { setBusy(''); }
  }
  return <div className="space-y-2">
    <div><h3 className="text-sm font-semibold">Category wise margin</h3><p className="mt-1 text-xs text-muted-foreground">Margin badal kar Apply dabayein: us category ke har SKU par wahi business margin lag jata hai. Mapping margin se us category ki Flipkart Mapping price banti hai.</p></div>
    <div className="overflow-x-auto rounded-md border bg-card"><table className="w-full min-w-[640px] text-sm"><thead className="border-b bg-muted text-left"><tr>{['Category', 'SKUs', 'Business margin %', 'Flipkart mapping margin %', ''].map((h, i) => <th key={i} className="p-3 font-medium">{h}</th>)}</tr></thead><tbody>{categories.map(category => {
      const saved = categoryMargin(rules, category); const row = draft[category] ?? { margin: String(saved.margin), mapping: String(saved.mapping) };
      const margin = row.margin.trim() ? Number(row.margin) : NaN; const mapping = row.mapping.trim() ? Number(row.mapping) : NaN;
      const valid = [margin, mapping].every(v => Number.isFinite(v) && v >= 0 && v <= 99);
      const priced = masters.filter(m => m.category === category).flatMap(m => { const input = inputs.get(m.code); return input ? [input.margin_percent ?? MARGIN_PERCENT] : []; });
      const different = priced.filter(v => v !== saved.margin).length;
      const changed = margin !== saved.margin || mapping !== saved.mapping;
      const disabled = !isStaff || busy !== '';
      const stepper = (field: 'margin' | 'mapping', label: string) => { const value = field === 'margin' ? margin : mapping; const set = (v: string) => setDraft(d => ({ ...d, [category]: { ...row, [field]: v } })); const step = (by: number) => set(String(clampPercent((Number.isFinite(value) ? value : 0) + by))); return <div className="flex items-center gap-1"><Button type="button" size="icon" variant="outline" className="size-8 shrink-0" disabled={disabled} aria-label={`${label} kam karein`} onClick={() => step(-1)}><Minus className="size-3.5" /></Button><Input aria-label={label} type="number" min={0} max={99} step="any" className="h-8 w-20 text-center tabular-nums" disabled={disabled} value={row[field]} onChange={e => set(e.target.value)} /><Button type="button" size="icon" variant="outline" className="size-8 shrink-0" disabled={disabled} aria-label={`${label} badhayein`} onClick={() => step(1)}><Plus className="size-3.5" /></Button></div>; };
      return <tr key={category} className={`border-b last:border-0 ${changed ? 'bg-primary/5' : ''}`}><td className="p-3 font-medium">{category}</td><td className="p-3 tabular-nums">{masters.filter(m => m.category === category).length}{different > 0 && <span className="block text-xs text-muted-foreground">{different} SKU ka margin alag</span>}</td><td className="p-3">{stepper('margin', `${category} business margin %`)}</td><td className="p-3">{stepper('mapping', `${category} Flipkart mapping margin %`)}</td><td className="p-3"><Button size="sm" disabled={disabled || !valid || (!changed && different === 0)} aria-label={`Apply ${category} margin`} onClick={() => void apply(category, margin, mapping)}>{busy === category ? 'Saving…' : 'Apply'}</Button></td></tr>;
    })}</tbody></table></div>
  </div>;
}
