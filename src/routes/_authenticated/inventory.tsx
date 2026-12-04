import { createFileRoute } from '@tanstack/react-router';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { expandParcels, parcelAwbMap } from '@/lib/parcels';
import { parcelLabelsQuery } from '@/lib/parcel-labels-query';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { PageHeader } from '@/components/app-shell';
import { ExportButtons, type ExportTable } from '@/components/export-buttons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { dispatchDate } from '@/lib/dispatch-report';
import { createSkuResolver } from '@/lib/sku-resolution';
import { istDate } from '@/lib/dashboard-stats';
import { isSeeds, seedPacketGrams } from '@/lib/sku-pricing';
import { computeStock, itemSchema, movementSchema, type InvItem, type InvLink, type InvMovement, type InvUnit, type InvUsage } from '@/lib/inventory';

export const Route = createFileRoute('/_authenticated/inventory')({
  component: InventoryPage,
  head: () => ({ meta: [
    { title: 'Inventory — Gardenium' },
    { name: 'description', content: 'Bulk KG and piece stock for Master SKUs with automatic dispatch deduction.' },
    { property: 'og:title', content: 'Inventory — Gardenium' },
    { property: 'og:description', content: 'Track raw material and SKU stock against daily dispatches.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' },
  ] }),
});

const today = () => istDate(new Date().toISOString())!;
async function readAll<T>(build: (from: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from);
    if (error) throw error;
    const rows = (data ?? []) as T[]; out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

async function load(qc0: QueryClient) {
  const [items, links, moves, masters, maps, pricing] = await Promise.all([
    readAll<InvItem>(f => supabase.from('inventory_items').select('*').order('name').range(f, f + 999)),
    readAll<InvLink>(f => supabase.from('inventory_sku_links').select('*').range(f, f + 999)),
    readAll<InvMovement & { id: string; note: string | null }>(f => supabase.from('inventory_movements').select('*').order('movement_date', { ascending: false }).range(f, f + 999)),
    readAll<{ code: string; category: string }>(f => supabase.from('master_skus').select('code,category').order('code').range(f, f + 999)),
    readAll<{ raw_sku: string; master_code: string }>(f => supabase.from('sku_mappings').select('raw_sku,master_code').range(f, f + 999)),
    readAll<{ sku: string; purchase_cost: number; purchase_rate_per_kg: number | null }>(f => supabase.from('sku_pricing').select('sku,purchase_cost,purchase_rate_per_kg').not('purchase_rate_per_kg', 'is', null).range(f, f + 999)),
  ]);
  // Seeds: grams per packet worked out in Finance pricing, offered when linking the SKU to its bulk KG stock.
  const seedCategory = new Set(masters.filter(m => isSeeds(m.category)).map(m => m.code));
  const seedGrams = new Map(pricing.flatMap(p => { const g = seedCategory.has(p.sku) ? seedPacketGrams(Number(p.purchase_cost), Number(p.purchase_rate_per_kg)) : null; return g === null ? [] : [[p.sku, g] as const]; }));
  let usage: InvUsage[] = [];
  if (items.length && links.length) {
    type OrderRow = { id: string; order_number: string; awb: string | null; parcel_awb?: string | null; sku: string | null; quantity: number; drive_path: string | null; drive_year: string | null; drive_month: string | null; drive_platform: string | null };
    const [orders, excl, rets, labels] = await Promise.all([
      readAll<OrderRow>(f =>
        supabase.from('orders').select('id,order_number,awb,sku,quantity,drive_path,drive_year,drive_month,drive_platform').not('drive_path', 'is', null).range(f, f + 999)),
      readAll<{ order_id: string | null }>(f => supabase.from('order_exclusions').select('order_id').is('restored_at', null).range(f, f + 999)),
      readAll<{ order_id: string; awb: string | null; condition: string | null; returned_at: string }>(f => supabase.from('order_returns').select('order_id,awb,condition,returned_at').is('restored_at', null).range(f, f + 999)),
      qc0.fetchQuery(parcelLabelsQuery),
    ]);
    const awbMap = parcelAwbMap(labels);
    const ex = new Set(excl.map(e => e.order_id));
    const retsBy = new Map<string, typeof rets>();
    for (const r of rets) retsBy.set(r.order_id, [...(retsBy.get(r.order_id) ?? []), r]);
    // Each tracking ID is a dispatched parcel; match each return to its own parcel (by AWB, else the next free parcel).
    const parcelUsage = (list: OrderRow[]) => {
      const byId = new Map<string, OrderRow[]>();
      for (const p of expandParcels(list, awbMap)) byId.set(p.id, [...(byId.get(p.id) ?? []), p]);
      const out: { o: OrderRow; r: (typeof rets)[number] | undefined }[] = [];
      for (const [id, parcels] of byId) {
        const pending = [...(retsBy.get(id) ?? [])];
        const paired = parcels.map(p => { const i = pending.findIndex(r => (r.awb ?? '').toUpperCase() === (p.parcel_awb ?? '')); return { o: p as OrderRow, r: i >= 0 ? pending.splice(i, 1)[0] : undefined }; });
        for (const p of paired) if (!p.r && pending.length) p.r = pending.shift();
        out.push(...paired);
      }
      return out;
    };
    const resolveSku = createSkuResolver(masters, maps);
    const toUsage = ({ o, r }: { o: OrderRow; r: (typeof rets)[number] | undefined }): InvUsage => { const raw = (o.sku ?? '').trim(); return { sku: resolveSku(raw).code, quantity: o.quantity, date: dispatchDate(o), excluded: ex.has(o.id), returnCondition: r ? r.condition ?? 'None' : null, returnedOn: r ? istDate(r.returned_at) : null }; };
    usage = parcelUsage(orders).map(toUsage);
    // Returns of older orders (dispatched before tracking started) are not in the recent-orders set above;
    // load them too so their physical return still adds stock back.
    const known = new Set(orders.map(o => o.id));
    const missing = rets.map(r => r.order_id).filter(id => !known.has(id));
    for (let i = 0; i < missing.length; i += 200) {
      const { data, error } = await supabase.from('orders').select('id,order_number,awb,sku,quantity,drive_path,drive_year,drive_month,drive_platform').in('id', missing.slice(i, i + 200));
      if (error) throw error;
      usage.push(...parcelUsage((data ?? []) as OrderRow[]).map(toUsage));
    }
    // Shop sales (Evergreen offline counter) also consume stock; Porter trips are not products.
    const shop = await readAll<{ sku: string; qty: number; sale_date: string; category: string }>(f => supabase.from('shop_sales').select('sku,qty,sale_date,category').range(f, f + 999));
    for (const s of shop) if (s.category !== 'Porter') usage.push({ sku: resolveSku(s.sku.trim()).code, quantity: s.qty, date: s.sale_date, excluded: false, returnCondition: null, returnedOn: null });
  }
  return { items, links, moves, masters, usage, seedGrams };
}

const fmt = (n: number, unit: string) => `${Number(n.toFixed(3))} ${unit}`;

function InventoryPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['inventory'], queryFn: () => load(qc) });
  const [tab, setTab] = useState<'stock' | 'skus' | 'history'>('stock');
  const [itemDlg, setItemDlg] = useState<InvItem | 'new' | null>(null);
  const [moveDlg, setMoveDlg] = useState<{ item: InvItem; kind: 'purchase' | 'adjust' | 'damage' } | null>(null);
  const [search, setSearch] = useState('');
  const d = q.data;
  const rows = useMemo(() => d ? computeStock(d.items, d.links, d.moves, d.usage) : [], [d]);
  const refresh = () => qc.invalidateQueries({ queryKey: ['inventory'] });
  const itemName = new Map(d?.items.map(i => [i.id, i]) ?? []);
  const linkBySku = new Map<string, InvLink[]>();
  for (const l of d?.links ?? []) linkBySku.set(l.sku, [...(linkBySku.get(l.sku) ?? []), l]);

  const num = (n: number) => Number(n.toFixed(3));
  const exportTable = (): ExportTable => {
    if (tab === 'history') return {
      columns: ['Date', 'Item', 'Type', 'Qty', 'Unit', 'Note'],
      rows: (d?.moves ?? []).map(m => { const it = itemName.get(m.item_id); return [m.movement_date, it?.name ?? '', m.kind === 'purchase' ? 'Stock in' : m.kind === 'damage' ? 'Damage' : 'Adjust', num(m.kind === 'damage' ? -Math.abs(m.qty) : m.qty), it?.unit ?? '', m.note ?? '']; }),
      summary: [['Entries', d?.moves.length ?? 0]], title: 'Stock History', name: 'stock_history',
    };
    if (tab === 'skus') { const list = (d?.masters ?? []).filter(m => m.code.toLowerCase().includes(search.toLowerCase())); return {
      columns: ['Master SKU', 'Category', 'Stock items (per pack)'],
      rows: list.map(m => [m.code, m.category, (linkBySku.get(m.code) ?? []).map(l => { const it = itemName.get(l.item_id); return `${it?.name ?? '?'} × ${l.qty_per_unit} ${it?.unit ?? ''}`.trim(); }).join(' + ') || 'Not linked']),
      summary: [['Search', search.trim() || '—'], ['Master SKUs', list.length]], title: 'Inventory — Linked Master SKUs', name: 'inventory_sku_links',
    }; }
    return {
      columns: ['Item', 'Unit', 'Tracking from', 'Added', 'Dispatched', 'Returned', 'Damaged', 'Current stock', 'Bags / boxes', 'Linked SKUs', 'Low stock'],
      rows: rows.map(r => [r.name, r.unit, r.tracking_from, num(r.added), num(r.used), num(r.restocked), num(r.damaged), num(r.stock), r.bags ?? '', (d?.links ?? []).filter(l => l.item_id === r.id).length, r.low ? 'Yes' : '']),
      summary: [['Stock items', rows.length]], title: 'Inventory — Current Stock', name: 'inventory_stock',
    };
  };

  async function saveLinks(sku: string, rows: { item_id: string; qty: string }[]) {
    const picked = rows.filter(r => r.item_id);
    if (new Set(picked.map(r => r.item_id)).size !== picked.length) return toast.error('Same product do baar chuna hai');
    const clean = picked.map(r => ({ sku, item_id: r.item_id, qty_per_unit: Number(r.qty) }));
    if (clean.some(r => !(r.qty_per_unit > 0))) return toast.error('Har product ke liye per pack amount daalein');
    const old = linkBySku.get(sku) ?? [];
    const removed = old.filter(o => !clean.some(c => c.item_id === o.item_id)).map(o => o.item_id);
    if (clean.length) { const { error } = await supabase.from('inventory_sku_links').upsert(clean, { onConflict: 'sku,item_id' }); if (error) return toast.error(error.message); }
    if (removed.length) { const { error } = await supabase.from('inventory_sku_links').delete().eq('sku', sku).in('item_id', removed); if (error) return toast.error(error.message); }
    toast.success(clean.length ? 'Saved' : 'Link removed'); return refresh();
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Inventory" subtitle="Stock aate hi add karein — dispatch hone par stock automatically minus hoga. Cancel / RTO / good return wapas judta hai (purane order ka return bhi), damaged return loss me rehta hai." />
      <div className="flex flex-wrap gap-2">
        {(['stock', 'skus', 'history'] as const).map(t => <Button key={t} variant={tab === t ? 'default' : 'outline'} size="sm" onClick={() => setTab(t)}>{t === 'stock' ? 'Stock' : t === 'skus' ? 'Link Master SKUs' : 'Stock History'}</Button>)}
        <div className="ml-auto flex flex-wrap gap-2"><ExportButtons table={exportTable} disabled={!d} /><Button size="sm" variant="secondary" onClick={() => setItemDlg('new')}>+ New stock item</Button></div>
      </div>
      {q.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {q.error && <p className="text-sm text-destructive">{String((q.error as Error).message)}</p>}

      {tab === 'stock' && d && (rows.length === 0 ? <p className="rounded-md border p-6 text-sm text-muted-foreground">Abhi koi stock item nahi hai. "New stock item" se shuru karein (jaise Leca Balls Bulk — KG, bag 11.5; Nutrient Concentrate — Litre, can 20; Pot 5 inch — Box, carton 12).</p> :
        <div className="overflow-x-auto rounded-md border"><table className="w-full text-sm">
          <thead className="bg-muted/50 text-left"><tr>{['Item', 'Tracking from', 'Added', 'Dispatched', 'Returned', 'Damaged', 'Current stock', 'Bags / boxes', 'Linked SKUs', ''].map(h => <th key={h} className="p-2 font-medium">{h}</th>)}</tr></thead>
          <tbody>{rows.map(r => (
            <tr key={r.id} className={`border-t ${r.low ? 'bg-destructive/10' : ''}`}>
              <td className="p-2 font-medium">{r.name}{r.low && <span className="ml-2 rounded bg-destructive px-1.5 py-0.5 text-xs text-destructive-foreground">Low stock</span>}</td>
              <td className="p-2">{r.tracking_from}</td>
              <td className="p-2">{fmt(r.added, r.unit)}</td>
              <td className="p-2">{fmt(r.used, r.unit)}</td>
              <td className="p-2">{fmt(r.restocked, r.unit)}</td>
              <td className="p-2">{fmt(r.damaged, r.unit)}</td>
              <td className="p-2 font-semibold">{fmt(r.stock, r.unit)}</td>
              <td className="p-2">{r.bags ?? '—'}</td>
              <td className="p-2">{d.links.filter(l => l.item_id === r.id).length}</td>
              <td className="p-2"><div className="flex gap-1">
                <Button size="sm" onClick={() => setMoveDlg({ item: r, kind: 'purchase' })}>+ Stock</Button>
                <Button size="sm" variant="outline" onClick={() => setMoveDlg({ item: r, kind: 'damage' })}>Damage</Button>
                <Button size="sm" variant="outline" onClick={() => setMoveDlg({ item: r, kind: 'adjust' })}>Adjust</Button>
                <Button size="sm" variant="ghost" onClick={() => setItemDlg(r)}>Edit</Button>
              </div></td>
            </tr>))}</tbody></table></div>)}

      {tab === 'skus' && d && (<div className="space-y-2">
        <Input placeholder="Search Master SKU" value={search} onChange={e => setSearch(e.target.value)} className="max-w-xs" />
        <p className="text-xs text-muted-foreground">Har SKU ke liye chunein ki 1 pack me kitna stock lagta hai (jaise LECA 0.9 KG → Leca Balls Bulk, 0.9). Liquid ke liye litre item (jaise 0.5 L), box-wise item ke liye box item aur 1, tools jaise items ke liye pcs item aur 1.</p>
        <div className="overflow-x-auto rounded-md border"><table className="w-full text-sm">
          <thead className="bg-muted/50 text-left"><tr>{['Master SKU', 'Category', 'Stock items (per pack)', ''].map(h => <th key={h} className="p-2 font-medium">{h}</th>)}</tr></thead>
          <tbody>{d.masters.filter(m => m.code.toLowerCase().includes(search.toLowerCase())).slice(0, 200).map(m => <LinkRow key={m.code + (linkBySku.get(m.code) ?? []).map(l => l.item_id + l.qty_per_unit).join()} sku={m.code} category={m.category} links={linkBySku.get(m.code) ?? []} items={d.items} seedGrams={d.seedGrams.get(m.code) ?? null} onSave={saveLinks} />)}</tbody>
        </table></div></div>)}

      {tab === 'history' && d && (<div className="overflow-x-auto rounded-md border"><table className="w-full text-sm">
        <thead className="bg-muted/50 text-left"><tr>{['Date', 'Item', 'Type', 'Qty', 'Note', ''].map(h => <th key={h} className="p-2 font-medium">{h}</th>)}</tr></thead>
        <tbody>{d.moves.map(m => { const it = itemName.get(m.item_id); return (
          <tr key={m.id} className="border-t"><td className="p-2">{m.movement_date}</td><td className="p-2">{it?.name}</td>
            <td className="p-2">{m.kind === 'purchase' ? 'Stock in' : m.kind === 'damage' ? 'Damage' : 'Adjust'}</td>
            <td className="p-2">{fmt(m.kind === 'damage' ? -Math.abs(m.qty) : m.qty, it?.unit ?? '')}</td><td className="p-2">{m.note}</td>
            <td className="p-2"><Button size="sm" variant="ghost" onClick={async () => { if (!confirm('Delete this entry?')) return; const { error } = await supabase.from('inventory_movements').delete().eq('id', m.id); if (error) toast.error(error.message); else refresh(); }}>Delete</Button></td></tr>); })}</tbody>
      </table></div>)}

      {itemDlg && <ItemDialog item={itemDlg === 'new' ? null : itemDlg} onClose={() => setItemDlg(null)} onSaved={refresh} />}
      {moveDlg && <MoveDialog {...moveDlg} onClose={() => setMoveDlg(null)} onSaved={refresh} />}
    </div>
  );
}

function LinkRow({ sku, category, links, items, seedGrams, onSave }: { sku: string; category: string; links: InvLink[]; items: InvItem[]; seedGrams: number | null; onSave: (s: string, rows: { item_id: string; qty: string }[]) => void }) {
  const [rows, setRows] = useState(links.length ? links.map(l => ({ item_id: l.item_id, qty: String(l.qty_per_unit) })) : [{ item_id: '', qty: '' }]);
  const set = (i: number, patch: Partial<{ item_id: string; qty: string }>) => setRows(rows.map((r, j) => j === i ? { ...r, ...patch } : r));
  return (<tr className="border-t align-top"><td className="p-2 font-medium">{sku}{seedGrams !== null && <span className="block text-xs font-normal text-muted-foreground">Pricing: {seedGrams} gm / packet</span>}</td><td className="p-2">{category}</td>
    <td className="p-2"><div className="space-y-1">{rows.map((r, i) => { const unit = items.find(x => x.id === r.item_id)?.unit; return (
      <div key={i} className="flex flex-wrap items-center gap-1">
        <select aria-label="Stock item" className="h-9 max-w-56 rounded-md border bg-background px-2" value={r.item_id} onChange={e => { const u = items.find(x => x.id === e.target.value)?.unit; set(i, { item_id: e.target.value, qty: !r.qty && (u === 'pcs' || u === 'box') ? '1' : r.qty }); }}>
          <option value="">— Not tracked —</option>{items.map(x => <option key={x.id} value={x.id}>{x.name} ({x.unit})</option>)}</select>
        <Input aria-label="Per pack" className="w-24" type="number" step="any" value={r.qty} onChange={e => set(i, { qty: e.target.value })} disabled={!r.item_id} /><span className="text-xs text-muted-foreground">{unit}{unit === 'kg' && Number(r.qty) > 0 ? ` = ${Number((Number(r.qty) * 1000).toFixed(2))} gm` : ''}</span>
        {unit === 'kg' && seedGrams !== null && Number(r.qty) !== Number((seedGrams / 1000).toFixed(5)) && <Button size="sm" variant="outline" aria-label={`Use ${seedGrams} gm for ${sku}`} onClick={() => set(i, { qty: String(Number((seedGrams / 1000).toFixed(5))) })}>Use {seedGrams} gm</Button>}
        {rows.length > 1 && <Button size="sm" variant="ghost" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</Button>}
      </div>); })}
      <Button size="sm" variant="ghost" onClick={() => setRows([...rows, { item_id: '', qty: '' }])}>+ Add product</Button></div></td>
    <td className="p-2"><Button size="sm" variant="outline" onClick={() => onSave(sku, rows)}>Save</Button></td></tr>);
}

function ItemDialog({ item, onClose, onSaved }: { item: InvItem | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ name: item?.name ?? '', unit: item?.unit ?? 'kg', bag_size: item?.bag_size ? String(item.bag_size) : '', low_stock: String(item?.low_stock ?? 0), tracking_from: item?.tracking_from ?? today() });
  async function save() {
    const p = itemSchema.safeParse({ ...f, bag_size: f.bag_size ? Number(f.bag_size) : null, low_stock: Number(f.low_stock || 0) });
    if (!p.success) { toast.error('Check the fields'); return; }
    const { error } = item ? await supabase.from('inventory_items').update(p.data).eq('id', item.id) : await supabase.from('inventory_items').insert(p.data);
    if (error) { toast.error(error.message); return; } toast.success('Saved'); onSaved(); onClose();
  }
  return (<Dialog open onOpenChange={o => !o && onClose()}><DialogContent><DialogHeader><DialogTitle>{item ? 'Edit stock item' : 'New stock item'}</DialogTitle></DialogHeader>
    <div className="grid gap-3 text-sm">
      <label className="grid gap-1">Name<Input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="Leca Balls Bulk" /></label>
      <label className="grid gap-1">Unit<select className="h-9 rounded-md border bg-background px-2" value={f.unit} onChange={e => setF({ ...f, unit: e.target.value as InvUnit })}><option value="kg">KG (bulk / bori)</option><option value="litre">Litre (bulk can / drum)</option><option value="pcs">Pieces</option><option value="box">Box</option></select></label>
      <label className="grid gap-1">Bag / bori / box size ({f.unit}) — optional<Input type="number" value={f.bag_size} onChange={e => setF({ ...f, bag_size: e.target.value })} placeholder={f.unit === 'litre' ? '20' : f.unit === 'box' ? '12' : '11.5'} /><span className="text-xs text-muted-foreground">{f.unit === 'box' ? '1 carton / bori me kitne box aate hain — jaise 12.' : `1 bag / bori / box me kitna ${f.unit} aata hai — jaise ${f.unit === 'litre' ? '20 litre can' : '11.5 kg bori'}.`}</span></label>
      <label className="grid gap-1">Low stock alert below ({f.unit})<Input type="number" value={f.low_stock} onChange={e => setF({ ...f, low_stock: e.target.value })} /><span className="text-xs text-muted-foreground">Stock iske barabar ya kam hote hi laal "Low stock" dikhega — box items ke liye bhi {f.unit} me.</span></label>
      <label className="grid gap-1">Tracking from (is date se dispatch minus hoga)<Input type="date" value={f.tracking_from} onChange={e => setF({ ...f, tracking_from: e.target.value })} /></label>
    </div>
    <DialogFooter>{item && <Button variant="destructive" onClick={async () => { if (!confirm('Delete item, its links and history?')) return; const { error } = await supabase.from('inventory_items').delete().eq('id', item.id); if (error) toast.error(error.message); else { onSaved(); onClose(); } }}>Delete</Button>}<Button onClick={save}>Save</Button></DialogFooter>
  </DialogContent></Dialog>);
}

function MoveDialog({ item, kind, onClose, onSaved }: { item: InvItem; kind: 'purchase' | 'adjust' | 'damage'; onClose: () => void; onSaved: () => void }) {
  const [bags, setBags] = useState(''); const [qty, setQty] = useState(''); const [date, setDate] = useState(today()); const [note, setNote] = useState('');
  const total = bags && item.bag_size ? Number(bags) * item.bag_size : Number(qty);
  async function save() {
    const p = movementSchema.safeParse({ item_id: item.id, qty: kind === 'damage' ? Math.abs(total) : total, kind, movement_date: date, note: note || null });
    if (!p.success) { toast.error('Enter a quantity'); return; }
    const { error } = await supabase.from('inventory_movements').insert(p.data);
    if (error) { toast.error(error.message); return; } toast.success('Stock updated'); onSaved(); onClose();
  }
  return (<Dialog open onOpenChange={o => !o && onClose()}><DialogContent><DialogHeader><DialogTitle>{kind === 'purchase' ? 'Add stock' : kind === 'damage' ? 'Record damage / loss' : 'Adjust stock (+ / −)'} — {item.name}</DialogTitle></DialogHeader>
    <div className="grid gap-3 text-sm">
      {kind === 'purchase' && item.bag_size && <label className="grid gap-1">Number of bags / boxes (× {item.bag_size} {item.unit})<Input type="number" value={bags} onChange={e => setBags(e.target.value)} /></label>}
      <label className="grid gap-1">{bags ? 'Total' : `Quantity (${item.unit})`}<Input type="number" step="0.001" value={bags ? String(total) : qty} disabled={!!bags} onChange={e => setQty(e.target.value)} placeholder={kind === 'adjust' ? 'e.g. -2.5 or 3' : ''} /></label>
      <label className="grid gap-1">Date<Input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
      <label className="grid gap-1">Note<Input value={note} onChange={e => setNote(e.target.value)} /></label>
    </div>
    <DialogFooter><Button onClick={save}>Save</Button></DialogFooter>
  </DialogContent></Dialog>);
}
