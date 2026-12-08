import { createFileRoute } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Pencil, Plus, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { PageHeader } from '@/components/app-shell';
import { ExportButtons, type ExportTable } from '@/components/export-buttons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DEFAULT_BUBBLE_ROLL, LABELS_PER_ROLL, printingLabelCost, MATERIAL_KINDS, MATERIAL_LABELS, materialUnitRate, materialUsageCost, packagingCost, packagingMasterList, materialSchema, recipeSchema, type Material, type MaterialKind, type Recipe, type RecipeItem } from '@/lib/packaging';

export const Route = createFileRoute('/_authenticated/packaging')({
  component: PackagingPage,
  head: () => ({ meta: [
    { title: 'Packaging Costs — Gardenium' },
    { name: 'description', content: 'SKU packaging materials, editable rates and Meesho and Flipkart material costs.' },
    { property: 'og:title', content: 'Packaging Costs — Gardenium' },
    { property: 'og:description', content: 'Manual SKU packaging recipes and marketplace-specific material costs.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' },
  ] }),
});

const money = (n: number | null) => n === null ? 'Unavailable' : `₹${n.toFixed(2)}`;
async function getData() {
  const read = async (table: 'master_skus' | 'packaging_recipes') => {
    const rows: { sku?: string | null; code?: string; category?: string | null; shop_only?: boolean; items?: unknown }[] = [];
    for (let from = 0; ; from += 1000) {
      const columns = table === 'master_skus' ? 'code,category,shop_only' : 'sku,items';
      const { data, error } = await supabase.from(table).select(columns).order(table === 'master_skus' ? 'code' : 'sku').range(from, from + 999);
      if (error) throw error;
      rows.push(...(data as unknown as typeof rows));
      if (!data || data.length < 1000) break;
    }
    return rows;
  };
  const [masters, recipes, rates] = await Promise.all([
    read('master_skus'), read('packaging_recipes'),
    supabase.from('packaging_materials').select('*').order('kind').order('rate'),
  ]);
  if (rates.error) throw rates.error;
  return {
    skus: packagingMasterList(masters.flatMap(r => r.code ? [{ code: r.code, category: r.category || 'Uncategorized' }] : [])),
    // Shop/B2B Only SKUs are not couriered, so missing packaging is not pending work.
    shopOnly: new Set(masters.flatMap(r => r.code && r.shop_only ? [r.code] : [])),
    materials: rates.data as Material[],
    recipes: recipes.map(r => recipeSchema.parse({ sku: r.sku, items: r.items })),
  };
}

function PackagingPage() {
  const qc = useQueryClient();
  const data = useQuery({ queryKey: ['packaging'], queryFn: getData });
  const [tab, setTab] = useState('sku');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [status, setStatus] = useState('All');
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  const [rate, setRate] = useState<Material | 'new' | null>(null);
  const materials = data.data?.materials ?? [];
  const shopOnly = data.data?.shopOnly ?? new Set<string>();
  const recipes = useMemo(() => new Map((data.data?.recipes ?? []).map(r => [r.sku, r])), [data.data]);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['packaging'] }); void qc.invalidateQueries({ queryKey: ['sku-pricing'] }); };
  const categories = [...new Set((data.data?.skus ?? []).map(s => s.category))].sort();
  const rows = (data.data?.skus ?? []).filter(r =>
    r.sku.toLowerCase().includes(search.toLowerCase().trim()) && (category === 'All' || r.category === category) &&
    (status === 'All' || (status === 'Saved' ? recipes.has(r.sku) : !recipes.has(r.sku) && !shopOnly.has(r.sku)))
  );
  const detail = (items: RecipeItem[], kind: MaterialKind) => kind === 'printing' ? `1 pcs · ${money(printingLabelCost(materials))}` : items.flatMap(item => {
    const material = materials.find(m => m.id === item.material_id && m.kind === kind);
    return material ? [`${material.size.replaceAll('*', ' × ')}${material.pricing_mode === 'roll' ? ` · ${item.width_cm ?? '?'} × ${item.length_cm ?? '?'} cm` : ''} · ${item.quantity} pcs`] : [];
  }).join(' + ') || '—';
  const notSet = (sku: string) => shopOnly.has(sku) ? 'Shop/B2B — not needed' : 'Not set';
  const exportTable = (): ExportTable => {
    if (tab === 'rates') return {
      columns: ['Material', 'Size / Bag Number', 'Bag Size', 'Purchase price', 'Pieces / labels per pack', 'Roll width (cm)', 'Roll length (m)', 'Cost per piece (INR)'],
      rows: MATERIAL_KINDS.flatMap(kind => materials.filter(m => m.kind === kind).map(m => { const unit = m.pricing_mode === 'roll' ? null : materialUnitRate(m); return [MATERIAL_LABELS[kind], m.size, m.bag_size ?? '', m.purchase_price ?? '', m.pieces_per_kg ?? '', m.roll_width_cm ?? '', m.roll_length_m ?? '', unit === null ? '' : Number(unit.toFixed(4))]; })),
      summary: [['Materials', materials.length]], title: 'Packaging Material Rates', name: 'packaging_material_rates',
    };
    return {
      columns: ['SKU', 'Category', 'Meesho final cost', 'Flipkart final cost', ...MATERIAL_KINDS.map(k => MATERIAL_LABELS[k])],
      rows: rows.map(r => { const recipe = recipes.get(r.sku); const items = recipe?.items ?? []; const cost = (p: 'meesho' | 'flipkart') => { const c = recipe ? packagingCost(items, materials, p) : null; return recipe ? (c === null ? 'Unavailable' : Number(c.toFixed(2))) : notSet(r.sku); }; return [r.sku, r.category, cost('meesho'), cost('flipkart'), ...MATERIAL_KINDS.map(k => recipe ? detail(items, k) : '')]; }),
      summary: [['Category', category], ['Packaging', status], ['Search', search.trim() || '—'], ['SKUs', rows.length]], title: 'Master SKU Packaging', name: 'sku_packaging',
    };
  };
  return <div className="space-y-4">
    <PageHeader title="Packaging" actions={<div className="flex flex-wrap gap-2"><ExportButtons size="default" table={exportTable} disabled={!data.data} /><Button variant="outline" onClick={() => { setTab('rates'); setRate('new'); }}><Plus className="mr-2 h-4 w-4" />Add material</Button></div>} />
    <div className="flex flex-wrap gap-2">
      <Button variant={tab === 'sku' ? 'default' : 'outline'} onClick={() => setTab('sku')}>Master SKU Packaging ({data.data?.skus.length ?? 0})</Button>
      <Button variant={tab === 'rates' ? 'default' : 'outline'} onClick={() => setTab('rates')}>Material Rates ({materials.length})</Button>
    </div>
    {data.isError && <div role="alert" className="text-destructive">{data.error.message}<Button variant="outline" className="ml-3" onClick={() => data.refetch()}>Retry</Button></div>}
    {data.isLoading && <div className="py-10 text-muted-foreground">Loading packaging…</div>}
    {data.data && tab === 'sku' && <>
      <div className="flex flex-wrap gap-3">
        <Input aria-label="Search SKU" placeholder="Search SKU" className="w-full sm:w-64" value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} />
        <Select value={category} onValueChange={v => { setCategory(v); setPage(0); }}><SelectTrigger aria-label="Category" className="w-44"><SelectValue /></SelectTrigger><SelectContent>{['All', ...categories].map(c => <SelectItem key={c} value={c}>{c === 'All' ? 'All categories' : c}</SelectItem>)}</SelectContent></Select>
        <Select value={status} onValueChange={v => { setStatus(v); setPage(0); }}><SelectTrigger aria-label="Packaging status" className="w-44"><SelectValue /></SelectTrigger><SelectContent>{['All', 'Saved', 'Not set'].map(s => <SelectItem key={s} value={s}>{s === 'All' ? 'All packaging' : s}</SelectItem>)}</SelectContent></Select>
      </div>
      <div className="overflow-x-auto rounded-md border bg-card">
        <table className="w-full min-w-[1100px] text-sm"><thead className="bg-muted text-left"><tr>{['SKU', 'Category', 'Meesho final cost', 'Flipkart final cost', ...MATERIAL_KINDS.map(k => MATERIAL_LABELS[k]), ''].map((h, i) => <th key={i} className="p-3 font-medium">{h}</th>)}</tr></thead>
          <tbody>{rows.slice(page * 25, page * 25 + 25).map(r => {
            const recipe = recipes.get(r.sku);
            const items = recipe?.items ?? [];
            return <tr key={r.sku} className="border-t"><td className="max-w-64 break-words p-3 font-mono">{r.sku}</td><td className="p-3">{r.category}</td>
              <td className="whitespace-nowrap p-3 font-semibold">{recipe ? money(packagingCost(items, materials, 'meesho')) : notSet(r.sku)}</td>
              <td className="whitespace-nowrap p-3 font-semibold">{recipe ? money(packagingCost(items, materials, 'flipkart')) : notSet(r.sku)}</td>
              {MATERIAL_KINDS.map(k => <td key={k} className="whitespace-nowrap p-3">{detail(items, k)}</td>)}
              <td className="p-3"><Button size="sm" variant="outline" aria-label={`Edit packaging ${r.sku}`} onClick={() => setEditing(r.sku)}><Pencil className="mr-1 h-3 w-3" />{recipe ? 'Edit' : 'Fill'}</Button></td></tr>;
          })}{!rows.length && <tr><td colSpan={MATERIAL_KINDS.length + 5} className="p-8 text-center text-muted-foreground">No SKUs found.</td></tr>}</tbody>
        </table>
      </div>
      <div className="flex items-center justify-end gap-3 text-sm"><span>{rows.length} SKUs · Page {page + 1} / {Math.max(1, Math.ceil(rows.length / 25))}</span><Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button><Button size="sm" variant="outline" disabled={(page + 1) * 25 >= rows.length} onClick={() => setPage(page + 1)}>Next</Button></div>
    </>}
    {data.data && tab === 'rates' && <div className="grid gap-x-6 gap-y-8 md:grid-cols-2 xl:grid-cols-3">{MATERIAL_KINDS.map(kind => <section key={kind}>
      <h2 className="mb-3 text-base font-semibold">{MATERIAL_LABELS[kind]}</h2>
      <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="border-b text-left text-muted-foreground"><tr><th className="py-2 pr-2 font-medium">{kind === 'meesho' || kind === 'flipkart' ? 'Bag Number' : kind === 'printing' ? 'Material' : kind === 'bubble' ? 'Variant / Cut size' : kind === 'tape' ? 'Tape name' : 'Size'}</th>{(kind === 'meesho' || kind === 'flipkart') && <th className="px-2 py-2 font-medium">Bag Size</th>}<th className="py-2 font-medium">Purchase / Yield</th><th className="py-2 font-medium">Cost</th><th /></tr></thead><tbody>{materials.filter(m => m.kind === kind).map(m => <tr key={m.id} className="border-b"><td className="py-2 pr-2">{m.size.replaceAll('*', ' × ')}</td>{(kind === 'meesho' || kind === 'flipkart') && <td className="max-w-32 break-words px-2 py-2">{m.bag_size || '—'}</td>}<td className="py-2 text-xs text-muted-foreground">{m.pricing_mode === 'kg' ? (kind === 'printing' ? `₹${m.purchase_price} / roll · ${m.pieces_per_kg} labels` : `₹${m.purchase_price} / kg · ${m.pieces_per_kg} pcs`) : m.pricing_mode === 'roll' ? `₹${m.purchase_price} / roll · ${m.roll_width_cm} cm × ${m.roll_length_m} m` : 'Per unit'}</td><td className="py-2 font-mono">{m.pricing_mode === 'roll' ? `${materialUnitRate(m)?.toFixed(6)} / cm²` : `${money(materialUnitRate(m))} / ${kind === 'printing' ? 'label' : 'bag or unit'}`}</td><td className="py-2 text-right"><Button size="icon" variant="ghost" title="Edit rate" aria-label={`Edit rate ${m.size}`} onClick={() => setRate(m)}><Pencil className="h-4 w-4" /></Button></td></tr>)}</tbody></table></div>
    </section>)}</div>}
    {editing !== null && <RecipeDialog sku={editing} recipe={recipes.get(editing)} materials={materials} onClose={() => setEditing(null)} onSaved={refresh} />}
    {rate !== null && <RateDialog recipes={data.data?.recipes ?? []} material={rate === 'new' ? undefined : rate} onClose={() => setRate(null)} onSaved={refresh} />}
  </div>;
}

function RecipeDialog({ sku, recipe, materials, onClose, onSaved }: { sku: string; recipe: Recipe | undefined; materials: Material[]; onClose: () => void; onSaved: () => void }) {
  const [items, setItems] = useState<RecipeItem[]>(recipe?.items ?? []);
  const [busy, setBusy] = useState(false);
  const update = (kind: MaterialKind, id: string) => {
    setItems(prev => [...prev.filter(i => materials.find(m => m.id === i.material_id)?.kind !== kind), ...(id === 'none' ? [] : [{ material_id: id, quantity: 1 }])]);
  };
  async function save() {
    if (new Set(items.map(i => i.material_id)).size !== items.length) { toast.error('Same bag size ke liye quantity badhayein'); return; }
    if (items.some(i => { const m = materials.find(m => m.id === i.material_id); return m && materialUsageCost(i, m) === null; })) { toast.error('Bubble cut width aur length cm mein bharein'); return; }
    const result = recipeSchema.safeParse({ sku, items });
    if (!result.success) { toast.error('Material quantity sahi bharein'); return; }
    setBusy(true);
    try {
      const { error } = await supabase.from('packaging_recipes').upsert(result.data);
      if (error) throw error;
      toast.success('Packaging saved'); onSaved(); onClose();
    } catch (e) { toast.error(e instanceof Error ? e.message : typeof e === 'object' && e !== null && 'message' in e ? String(e.message) : 'Save failed'); } finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={v => !v && onClose()}><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl"><DialogHeader><DialogTitle>SKU Packaging</DialogTitle><p className="break-words font-mono text-sm text-muted-foreground">{sku}</p></DialogHeader>
    <section className="space-y-3 border-b pb-4">
      <div className="flex items-center justify-between"><h3 className="text-sm font-medium">Loose bags</h3><Button size="sm" variant="outline" disabled={!materials.some(m => m.kind === 'loose' && !items.some(i => i.material_id === m.id))} onClick={() => { const next = materials.find(m => m.kind === 'loose' && !items.some(i => i.material_id === m.id)); if (next) setItems(prev => [...prev, { material_id: next.id, quantity: 1 }]); }}><Plus className="mr-1 h-4 w-4" />Add loose bag</Button></div>
      {items.filter(i => materials.find(m => m.id === i.material_id)?.kind === 'loose').map((item, index) => <div key={item.material_id} className="grid grid-cols-[minmax(0,1fr)_80px_36px] items-end gap-2">
        <label className="min-w-0 space-y-1 text-sm">Bag {index + 1}<Select value={item.material_id} onValueChange={id => setItems(prev => prev.map(i => i.material_id === item.material_id ? { ...i, material_id: id } : i))}><SelectTrigger aria-label={`Loose bag ${index + 1}`}><SelectValue /></SelectTrigger><SelectContent>{materials.filter(m => m.kind === 'loose' && (m.id === item.material_id || !items.some(i => i.material_id === m.id))).map(m => <SelectItem key={m.id} value={m.id}>{m.size.replaceAll('*', ' × ')} · {money(materialUnitRate(m))}</SelectItem>)}</SelectContent></Select></label>
        <label className="space-y-1 text-sm">Qty<Input aria-label={`Loose bag ${index + 1} quantity`} type="number" min="0.001" max="1000" step="any" value={item.quantity} onChange={e => setItems(prev => prev.map(i => i.material_id === item.material_id ? { ...i, quantity: Number(e.target.value) } : i))} /></label>
        <Button size="icon" variant="ghost" aria-label={`Remove loose bag ${index + 1}`} title="Remove loose bag" onClick={() => setItems(prev => prev.filter(i => i.material_id !== item.material_id))}><Trash2 className="h-4 w-4" /></Button>
      </div>)}
    </section>
    <div className="space-y-4">{MATERIAL_KINDS.filter(k => k !== 'loose' && k !== 'printing').map(kind => {
      const options = materials.filter(m => m.kind === kind);
      const item = items.find(i => options.some(m => m.id === i.material_id));
      const selected = options.find(m => m.id === item?.material_id);
      return <div key={kind} className="grid grid-cols-[minmax(0,1fr)_110px] gap-3">
        <label className="min-w-0 space-y-1 text-sm"><span>{MATERIAL_LABELS[kind]}</span><Select value={item?.material_id ?? 'none'} onValueChange={id => update(kind, id)}><SelectTrigger aria-label={MATERIAL_LABELS[kind]}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">None</SelectItem>{options.map(m => <SelectItem key={m.id} value={m.id}>{m.size.replaceAll('*', ' × ')} · {m.pricing_mode === 'roll' ? 'Roll' : money(materialUnitRate(m))}</SelectItem>)}</SelectContent></Select></label>
        <label className="space-y-1 text-sm"><span>{selected?.pricing_mode === 'roll' ? 'Cuts / Layers' : 'Qty'}</span><Input aria-label={`${MATERIAL_LABELS[kind]} quantity`} type="number" min="0.001" max="1000" step="any" disabled={!item} value={item?.quantity ?? ''} onChange={e => { const quantity = Number(e.target.value); setItems(prev => prev.map(i => i.material_id === item?.material_id ? { ...i, quantity } : i)); }} /></label>
        {selected?.pricing_mode === 'roll' && item && <div className="col-span-2 grid grid-cols-2 gap-3 border-l-2 pl-3">{(['width_cm', 'length_cm'] as const).map(field => <label key={field} className="space-y-1 text-sm"><span>{field === 'width_cm' ? 'Cut width (cm)' : 'Cut length (cm)'}</span><Input aria-label={field === 'width_cm' ? 'Cut width (cm)' : 'Cut length (cm)'} type="number" min="0.001" step="any" value={item[field] ?? ''} onChange={e => setItems(prev => prev.map(i => i.material_id === item.material_id ? { ...i, [field]: Number(e.target.value) } : i))} /></label>)}<div className="col-span-2 text-sm text-muted-foreground">Bubble cost: {money(materialUsageCost(item, selected))}</div></div>}
      </div>;
    })}</div>
    <div className="space-y-1 text-sm">{materials.filter(m => m.kind === 'printing').map(m => <div key={m.id}>{m.size} · 1 per order · {money(materialUnitRate(m))}</div>)}<div className="font-medium">Printing materials total · {money(printingLabelCost(materials))}</div></div><div className="grid grid-cols-2 gap-4 border-t pt-4 text-sm"><div>Meesho final material price<div className="mt-1 text-xl font-semibold">{money(packagingCost(items, materials, 'meesho'))}</div></div><div>Flipkart final material price<div className="mt-1 text-xl font-semibold">{money(packagingCost(items, materials, 'flipkart'))}</div></div></div>
    <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={busy} onClick={save}><Save className="mr-2 h-4 w-4" />{busy ? 'Saving…' : 'Save packaging'}</Button></DialogFooter>
  </DialogContent></Dialog>;
}

function RateDialog({ material, recipes, onClose, onSaved }: { material: Material | undefined; recipes: Recipe[]; onClose: () => void; onSaved: () => void }) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const usedBy = recipes.filter(r => r.items.some(i => i.material_id === material?.id)).map(r => r.sku);
  const [kind, setKind] = useState<MaterialKind>(material?.kind ?? 'loose');
  const [size, setSize] = useState(material?.size ?? '');
  const [bagSize, setBagSize] = useState(material?.bag_size ?? '');
  const [mode, setMode] = useState<'unit' | 'kg' | 'roll'>(material?.pricing_mode ?? (material ? 'unit' : 'kg'));
  const [rate, setRate] = useState(material ? String(material.rate) : '');
  const [purchase, setPurchase] = useState(String(material?.purchase_price ?? ''));
  const [pieces, setPieces] = useState(String(material?.pieces_per_kg ?? (material?.kind === 'printing' ? LABELS_PER_ROLL : '')));
  const [width, setWidth] = useState(String(material?.roll_width_cm ?? DEFAULT_BUBBLE_ROLL.widthCm));
  const [length, setLength] = useState(String(material?.roll_length_m ?? DEFAULT_BUBBLE_ROLL.lengthM));
  const [busy, setBusy] = useState(false);
  const number = (v: string) => v.trim() === '' ? NaN : Number(v);
  const values = { kind, size, bag_size: kind === 'meesho' || kind === 'flipkart' ? bagSize.trim() || null : null, rate: mode === 'unit' ? number(rate) : 0, pricing_mode: mode, purchase_price: mode === 'unit' ? null : number(purchase), pieces_per_kg: mode === 'kg' ? number(pieces) : null, roll_width_cm: mode === 'roll' ? number(width) : null, roll_length_m: mode === 'roll' ? number(length) : null };
  const validated = materialSchema.safeParse(values);
  const calculated = validated.success ? materialUnitRate({ ...validated.data, id: material?.id ?? 'preview' }) : null;
  async function save() {
    if (!validated.success) { toast.error('Size, rate aur quantity sahi bharein'); return; }
    setBusy(true);
    try {
      const payload = { ...validated.data, bag_size: validated.data.bag_size ?? null, pricing_mode: validated.data.pricing_mode ?? 'unit', purchase_price: validated.data.purchase_price ?? null, pieces_per_kg: validated.data.pieces_per_kg ?? null, roll_width_cm: validated.data.roll_width_cm ?? null, roll_length_m: validated.data.roll_length_m ?? null };
      const response = material ? await supabase.from('packaging_materials').update(payload).eq('id', material.id) : await supabase.from('packaging_materials').insert(payload);
      if (response.error) throw response.error;
      toast.success('Material rate saved'); onSaved(); onClose();
    } catch (e) { toast.error(e instanceof Error ? e.message : typeof e === 'object' && e !== null && 'message' in e ? String(e.message) : 'Save failed'); } finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={v => !v && onClose()}><DialogContent className="max-h-[90vh] overflow-y-auto"><DialogHeader><DialogTitle>{material ? 'Edit material rate' : 'Add material'}</DialogTitle></DialogHeader>
    <label className="space-y-1 text-sm">Material<Select disabled={!!material} value={kind} onValueChange={v => { if (MATERIAL_KINDS.includes(v as MaterialKind)) { setKind(v as MaterialKind); setMode(v === 'loose' || v === 'printing' ? 'kg' : v === 'bubble' ? 'roll' : 'unit'); setSize(v === 'printing' ? 'Printing Label' : ''); if (v === 'printing') setPieces(String(LABELS_PER_ROLL)); if (v === 'bubble') { setWidth(String(DEFAULT_BUBBLE_ROLL.widthCm)); setLength(String(DEFAULT_BUBBLE_ROLL.lengthM)); } } }}><SelectTrigger aria-label="Material type"><SelectValue /></SelectTrigger><SelectContent>{MATERIAL_KINDS.map(k => <SelectItem key={k} value={k}>{MATERIAL_LABELS[k]}</SelectItem>)}</SelectContent></Select></label>
    {kind === 'bubble' && mode === 'unit' && <div className="text-sm text-muted-foreground">Existing cut rate · Per unit</div>}
    {(kind === 'loose' || (kind === 'bubble' && mode === 'roll') || kind === 'printing') && <label className="space-y-1 text-sm">Rate basis<Select value={mode} onValueChange={v => { if (v === 'unit' || v === 'kg' || v === 'roll') setMode(v); }}><SelectTrigger aria-label="Rate basis"><SelectValue /></SelectTrigger><SelectContent>{kind !== 'bubble' && <SelectItem value="unit">Per unit</SelectItem>}<SelectItem value={kind === 'bubble' ? 'roll' : 'kg'}>{kind === 'loose' ? 'Per KG' : 'Per roll'}</SelectItem></SelectContent></Select></label>}
    {kind === 'bubble' && mode === 'roll' ? <label className="space-y-1 text-sm">Variant<Input aria-label="Bubble variant" maxLength={80} placeholder="e.g. 3.5 KG Roll" value={size} onChange={e => setSize(e.target.value)} /></label> : <label className="space-y-1 text-sm">{kind === 'meesho' || kind === 'flipkart' ? 'Bag Number' : kind === 'printing' ? 'Material' : kind === 'tape' ? 'Tape name' : 'Size'}<Input aria-label={kind === 'meesho' || kind === 'flipkart' ? 'Bag Number' : kind === 'printing' ? 'Material name' : kind === 'tape' ? 'Tape name' : 'Material size'} placeholder={kind === 'printing' ? 'Material' : kind === 'tape' ? 'Tape name' : 'Size'} maxLength={80} disabled={!!material && kind !== 'printing'} value={size} onChange={e => setSize(e.target.value)} /></label>}
    {(kind === 'meesho' || kind === 'flipkart') && <label className="space-y-1 text-sm">Bag Size<Input aria-label="Bag Size" maxLength={80} placeholder="e.g. 10 × 14 inches" value={bagSize} onChange={e => setBagSize(e.target.value)} /></label>}
    {mode === 'unit' ? <label className="space-y-1 text-sm">Rate (₹ / unit)<Input aria-label="Rate per unit" type="number" min="0" step="any" value={rate} onChange={e => setRate(e.target.value)} /></label> : <>
      <label className="space-y-1 text-sm">{mode === 'kg' && kind !== 'printing' ? 'Price per KG (₹)' : 'Roll price (₹)'}<Input aria-label="Purchase price" type="number" min="0" step="any" value={purchase} onChange={e => setPurchase(e.target.value)} /></label>
      {mode === 'kg' ? <label className="space-y-1 text-sm">{kind === 'printing' ? 'Labels per roll' : 'Pieces per KG'}<Input aria-label={kind === 'printing' ? 'Labels per roll' : 'Pieces per KG'} type="number" min="1" step="1" value={pieces} onChange={e => setPieces(e.target.value)} /></label> : <div className="grid grid-cols-2 gap-3"><label className="space-y-1 text-sm">Roll width (cm)<Input aria-label="Roll width (cm)" type="number" min="0.001" step="any" value={width} onChange={e => setWidth(e.target.value)} /></label><label className="space-y-1 text-sm">Roll length (m)<Input aria-label="Roll length (m)" type="number" min="0.001" step="any" value={length} onChange={e => setLength(e.target.value)} /></label></div>}
      <div className="border-t pt-3 text-sm font-semibold">{mode === 'kg' ? `${kind === 'printing' ? 'Per label cost' : 'Per bag cost'}: ${money(calculated)}` : `Per cm² cost: ${calculated === null ? 'Unavailable' : `₹${calculated.toFixed(6)}`}`}</div>
    </>}
    {material && <div className="border-t pt-3">
      {usedBy.length > 0 && <p className="mb-2 break-words text-xs text-muted-foreground">Used in {usedBy.length} SKU(s): {usedBy.join(', ')}. Remove this material from these SKUs before deleting.</p>}
      {confirmDelete ? <div className="space-y-2"><p className="text-sm text-destructive">Permanently delete {material.size}?</p><div className="flex gap-2"><Button variant="destructive" disabled={busy} onClick={async () => { setBusy(true); try { const result = await supabase.from('packaging_materials').delete().eq('id', material.id).select('id').single(); if (result.error) throw result.error; toast.success('Material deleted'); onSaved(); onClose(); } catch (error) { toast.error(error instanceof Error ? error.message : 'Delete failed'); } finally { setBusy(false); } }}>Confirm delete</Button><Button variant="outline" onClick={() => setConfirmDelete(false)}>Keep material</Button></div></div> : <Button variant="destructive" disabled={busy || usedBy.length > 0 || material.kind === 'printing'} onClick={() => setConfirmDelete(true)}><Trash2 className="mr-2 h-4 w-4" />Delete material</Button>}
    </div>}
    <DialogFooter><Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button><Button disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save rate'}</Button></DialogFooter>
  </DialogContent></Dialog>;
}
