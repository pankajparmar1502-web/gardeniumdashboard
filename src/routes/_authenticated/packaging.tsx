import { createFileRoute } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Pencil, Plus, Save } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { PageHeader } from '@/components/app-shell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { MATERIAL_KINDS, MATERIAL_LABELS, packagingCost, materialSchema, recipeSchema, type Material, type MaterialKind, type Recipe, type RecipeItem } from '@/lib/packaging';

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
  const read = async (table: 'master_skus' | 'orders' | 'meesho_catalog_items' | 'flipkart_catalog_items' | 'packaging_recipes') => {
    const rows: { sku?: string | null; code?: string; category?: string | null; items?: unknown }[] = [];
    for (let from = 0; ; from += 1000) {
      const columns = table === 'master_skus' ? 'code,category' : table === 'packaging_recipes' ? 'sku,items' : table === 'meesho_catalog_items' ? 'sku,category' : 'sku';
      const { data, error } = await supabase.from(table).select(columns).order(table === 'master_skus' ? 'code' : table === 'packaging_recipes' ? 'sku' : 'id').range(from, from + 999);
      if (error) throw error;
      rows.push(...(data as unknown as typeof rows));
      if (!data || data.length < 1000) break;
    }
    return rows;
  };
  const [masters, orders, meesho, flipkart, recipes, rates] = await Promise.all([
    read('master_skus'), read('orders'), read('meesho_catalog_items'), read('flipkart_catalog_items'), read('packaging_recipes'),
    supabase.from('packaging_materials').select('*').order('kind').order('rate'),
  ]);
  if (rates.error) throw rates.error;
  const skus = new Map<string, string>();
  for (const r of [...masters, ...meesho, ...orders, ...flipkart, ...recipes]) {
    const sku = (r.code ?? r.sku ?? '').trim();
    if (sku && (!skus.has(sku) || r.category)) skus.set(sku, r.category || skus.get(sku) || 'Uncategorized');
  }
  return {
    skus: [...skus].map(([sku, category]) => ({ sku, category })).sort((a, b) => a.sku.localeCompare(b.sku)),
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
  const recipes = useMemo(() => new Map((data.data?.recipes ?? []).map(r => [r.sku, r])), [data.data]);
  const refresh = () => qc.invalidateQueries({ queryKey: ['packaging'] });
  const categories = [...new Set((data.data?.skus ?? []).map(s => s.category))].sort();
  const rows = (data.data?.skus ?? []).filter(r =>
    r.sku.toLowerCase().includes(search.toLowerCase().trim()) && (category === 'All' || r.category === category) &&
    (status === 'All' || (status === 'Saved' ? recipes.has(r.sku) : !recipes.has(r.sku)))
  );
  const detail = (items: RecipeItem[], kind: MaterialKind) => {
    const material = materials.find(m => m.kind === kind && items.some(i => i.material_id === m.id));
    const item = items.find(i => i.material_id === material?.id);
    return material && item ? `${material.size.replaceAll('*', ' × ')}${item.quantity !== 1 ? ` · ${item.quantity} units` : ''}` : '—';
  };
  return <div className="space-y-4">
    <PageHeader title="Packaging" actions={<Button variant="outline" onClick={() => { setTab('rates'); setRate('new'); }}><Plus className="mr-2 h-4 w-4" />Add material</Button>} />
    <div className="flex flex-wrap gap-2">
      <Button variant={tab === 'sku' ? 'default' : 'outline'} onClick={() => setTab('sku')}>SKU Packaging ({data.data?.skus.length ?? 0})</Button>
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
        <table className="w-full min-w-[1100px] text-sm"><thead className="bg-muted text-left"><tr>{['SKU', 'Category', ...MATERIAL_KINDS.map(k => MATERIAL_LABELS[k]), 'Meesho final cost', 'Flipkart final cost', ''].map((h, i) => <th key={i} className="p-3 font-medium">{h}</th>)}</tr></thead>
          <tbody>{rows.slice(page * 25, page * 25 + 25).map(r => {
            const recipe = recipes.get(r.sku);
            const items = recipe?.items ?? [];
            return <tr key={r.sku} className="border-t"><td className="max-w-64 break-words p-3 font-mono">{r.sku}</td><td className="p-3">{r.category}</td>
              {MATERIAL_KINDS.map(k => <td key={k} className="whitespace-nowrap p-3">{detail(items, k)}</td>)}
              <td className="whitespace-nowrap p-3 font-semibold">{recipe ? money(packagingCost(items, materials, 'meesho')) : 'Not set'}</td>
              <td className="whitespace-nowrap p-3 font-semibold">{recipe ? money(packagingCost(items, materials, 'flipkart')) : 'Not set'}</td>
              <td className="p-3"><Button size="sm" variant="outline" aria-label={`Edit packaging ${r.sku}`} onClick={() => setEditing(r.sku)}><Pencil className="mr-1 h-3 w-3" />{recipe ? 'Edit' : 'Fill'}</Button></td></tr>;
          })}{!rows.length && <tr><td colSpan={10} className="p-8 text-center text-muted-foreground">No SKUs found.</td></tr>}</tbody>
        </table>
      </div>
      <div className="flex items-center justify-end gap-3 text-sm"><span>{rows.length} SKUs · Page {page + 1} / {Math.max(1, Math.ceil(rows.length / 25))}</span><Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button><Button size="sm" variant="outline" disabled={(page + 1) * 25 >= rows.length} onClick={() => setPage(page + 1)}>Next</Button></div>
    </>}
    {data.data && tab === 'rates' && <div className="grid gap-x-6 gap-y-8 md:grid-cols-2 xl:grid-cols-3">{MATERIAL_KINDS.map(kind => <section key={kind}>
      <h2 className="mb-3 text-base font-semibold">{MATERIAL_LABELS[kind]}</h2>
      <table className="w-full text-sm"><thead className="border-b text-left text-muted-foreground"><tr><th className="py-2 font-medium">Size</th><th className="py-2 font-medium">₹ / unit</th><th /></tr></thead><tbody>{materials.filter(m => m.kind === kind).map(m => <tr key={m.id} className="border-b"><td className="py-2">{m.size.replaceAll('*', ' × ')}</td><td className="py-2 font-mono">{Number(m.rate)}</td><td className="py-2 text-right"><Button size="icon" variant="ghost" title="Edit rate" aria-label={`Edit rate ${m.size}`} onClick={() => setRate(m)}><Pencil className="h-4 w-4" /></Button></td></tr>)}</tbody></table>
    </section>)}</div>}
    {editing !== null && <RecipeDialog sku={editing} recipe={recipes.get(editing)} materials={materials} onClose={() => setEditing(null)} onSaved={refresh} />}
    {rate !== null && <RateDialog material={rate === 'new' ? undefined : rate} onClose={() => setRate(null)} onSaved={refresh} />}
  </div>;
}

function RecipeDialog({ sku, recipe, materials, onClose, onSaved }: { sku: string; recipe: Recipe | undefined; materials: Material[]; onClose: () => void; onSaved: () => void }) {
  const [items, setItems] = useState<RecipeItem[]>(recipe?.items ?? []);
  const [busy, setBusy] = useState(false);
  const update = (kind: MaterialKind, id: string) => {
    setItems(prev => [...prev.filter(i => materials.find(m => m.id === i.material_id)?.kind !== kind), ...(id === 'none' ? [] : [{ material_id: id, quantity: 1 }])]);
  };
  async function save() {
    const result = recipeSchema.safeParse({ sku, items });
    if (!result.success) { toast.error('Material quantity sahi bharein'); return; }
    setBusy(true);
    try {
      const { error } = await supabase.from('packaging_recipes').upsert(result.data);
      if (error) throw error;
      toast.success('Packaging saved'); onSaved(); onClose();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Save failed'); } finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={v => !v && onClose()}><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl"><DialogHeader><DialogTitle>SKU Packaging</DialogTitle><p className="break-words font-mono text-sm text-muted-foreground">{sku}</p></DialogHeader>
    <div className="space-y-4">{MATERIAL_KINDS.map(kind => {
      const options = materials.filter(m => m.kind === kind);
      const item = items.find(i => options.some(m => m.id === i.material_id));
      return <div key={kind} className="grid grid-cols-[minmax(0,1fr)_90px] gap-3">
        <label className="min-w-0 space-y-1 text-sm"><span>{MATERIAL_LABELS[kind]}</span><Select value={item?.material_id ?? 'none'} onValueChange={id => update(kind, id)}><SelectTrigger aria-label={MATERIAL_LABELS[kind]}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">None</SelectItem>{options.map(m => <SelectItem key={m.id} value={m.id}>{m.size.replaceAll('*', ' × ')} · ₹{Number(m.rate)}</SelectItem>)}</SelectContent></Select></label>
        <label className="space-y-1 text-sm"><span>Qty</span><Input aria-label={`${MATERIAL_LABELS[kind]} quantity`} type="number" min="0.001" max="1000" step="any" disabled={!item} value={item?.quantity ?? ''} onChange={e => { const quantity = Number(e.target.value); setItems(prev => prev.map(i => i.material_id === item?.material_id ? { ...i, quantity } : i)); }} /></label>
      </div>;
    })}</div>
    <div className="grid grid-cols-2 gap-4 border-t pt-4 text-sm"><div>Meesho final material price<div className="mt-1 text-xl font-semibold">{money(packagingCost(items, materials, 'meesho'))}</div></div><div>Flipkart final material price<div className="mt-1 text-xl font-semibold">{money(packagingCost(items, materials, 'flipkart'))}</div></div></div>
    <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={busy} onClick={save}><Save className="mr-2 h-4 w-4" />{busy ? 'Saving…' : 'Save packaging'}</Button></DialogFooter>
  </DialogContent></Dialog>;
}

function RateDialog({ material, onClose, onSaved }: { material: Material | undefined; onClose: () => void; onSaved: () => void }) {
  const [kind, setKind] = useState<MaterialKind>(material?.kind ?? 'loose');
  const [size, setSize] = useState(material?.size ?? '');
  const [rate, setRate] = useState(material ? String(material.rate) : '');
  const [busy, setBusy] = useState(false);
  async function save() {
    const result = materialSchema.safeParse({ kind, size, rate: rate.trim() === '' ? NaN : rate });
    if (!result.success) { toast.error('Size aur zero ya positive rate bharein'); return; }
    setBusy(true);
    try {
      const response = material ? await supabase.from('packaging_materials').update({ rate: result.data.rate }).eq('id', material.id) : await supabase.from('packaging_materials').insert(result.data);
      if (response.error) throw response.error;
      toast.success('Material rate saved'); onSaved(); onClose();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Save failed'); } finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={v => !v && onClose()}><DialogContent><DialogHeader><DialogTitle>{material ? 'Edit material rate' : 'Add material'}</DialogTitle></DialogHeader>
    <label className="space-y-1 text-sm">Material<Select disabled={!!material} value={kind} onValueChange={v => { if (MATERIAL_KINDS.includes(v as MaterialKind)) setKind(v as MaterialKind); }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{MATERIAL_KINDS.map(k => <SelectItem key={k} value={k}>{MATERIAL_LABELS[k]}</SelectItem>)}</SelectContent></Select></label>
    <label className="space-y-1 text-sm">Size<Input maxLength={80} disabled={!!material} value={size} onChange={e => setSize(e.target.value)} /></label>
    <label className="space-y-1 text-sm">Rate (₹ / unit)<Input aria-label="Rate per unit" type="number" min="0" max="1000000" step="any" value={rate} onChange={e => setRate(e.target.value)} /></label>
    <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save rate'}</Button></DialogFooter>
  </DialogContent></Dialog>;
}