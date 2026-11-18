import { createFileRoute } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { PageHeader } from '@/components/app-shell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { dispatchDate } from '@/lib/dispatch-report';
import { istDate } from '@/lib/dashboard-stats';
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

async function load() {
  const [items, links, moves, masters, maps] = await Promise.all([
    readAll<InvItem>(f => supabase.from('inventory_items').select('*').order('name').range(f, f + 999)),
    readAll<InvLink>(f => supabase.from('inventory_sku_links').select('*').range(f, f + 999)),
    readAll<InvMovement & { id: string; note: string | null }>(f => supabase.from('inventory_movements').select('*').order('movement_date', { ascending: false }).range(f, f + 999)),
    readAll<{ code: string; category: string }>(f => supabase.from('master_skus').select('code,category').order('code').range(f, f + 999)),
    readAll<{ raw_sku: string; master_code: string }>(f => supabase.from('sku_mappings').select('raw_sku,master_code').range(f, f + 999)),
  ]);
  let usage: InvUsage[] = [];
  if (items.length && links.length) {
    const start = items.map(i => i.tracking_from).sort()[0]!;
    const since = new Date(Date.parse(start) - 2 * 864e5).toISOString();
    type OrderRow = { id: string; order_number: string; sku: string | null; quantity: number; drive_path: string | null; drive_year: string | null; drive_month: string | null; drive_platform: string | null };
    const [orders, excl, rets] = await Promise.all([
      readAll<OrderRow>(f =>
        supabase.from('orders').select('id,order_number,sku,quantity,drive_path,drive_year,drive_month,drive_platform').gte('updated_at', since).not('drive_path', 'is', null).range(f, f + 999)),
      readAll<{ order_id: string | null }>(f => supabase.from('order_exclusions').select('order_id').is('restored_at', null).range(f, f + 999)),
      readAll<{ order_id: string; condition: string | null; returned_at: string }>(f => supabase.from('order_returns').select('order_id,condition,returned_at').is('restored_at', null).range(f, f + 999)),
    ]);
    const ex = new Set(excl.map(e => e.order_id));
    const rt = new Map(rets.map(r => [r.order_id, { condition: r.condition ?? 'None', returnedOn: r.returned_at.slice(0, 10) }]));
    const map = new Map(maps.map(m => [m.raw_sku.trim(), m.master_code]));
    const toUsage = (o: OrderRow): InvUsage => { const raw = (o.sku ?? '').trim(); const r = rt.get(o.id); return { sku: map.get(raw) ?? raw, quantity: o.quantity, date: dispatchDate(o), excluded: ex.has(o.id), returnCondition: r ? r.condition : null, returnedOn: r ? r.returnedOn : null }; };
    usage = orders.map(toUsage);
    // Returns of older orders (dispatched before tracking started) are not in the recent-orders set above;
    // load them too so their physical return still adds stock back.
    const known = new Set(orders.map(o => o.id));
    const missing = rets.map(r => r.order_id).filter(id => !known.has(id));
    for (let i = 0; i < missing.length; i += 200) {
      const { data, error } = await supabase.from('orders').select('id,order_number,sku,quantity,drive_path,drive_year,drive_month,drive_platform').in('id', missing.slice(i, i + 200));
      if (error) throw error;
      usage.push(...((data ?? []) as OrderRow[]).map(toUsage));
    }
  }
  return { items, links, moves, masters, usage };
}

const fmt = (n: number, unit: string) => `${Number(n.toFixed(3))} ${unit}`;

function InventoryPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['inventory'], queryFn: load });
  const [tab, setTab] = useState<'stock' | 'skus' | 'history'>('stock');
  const [itemDlg, setItemDlg] = useState<InvItem | 'new' | null>(null);
  const [moveDlg, setMoveDlg] = useState<{ item: InvItem; kind: 'purchase' | 'adjust' | 'damage' } | null>(null);
  const [search, setSearch] = useState('');
  const d = q.data;
  const rows = useMemo(() => d ? computeStock(d.items, d.links, d.moves, d.usage) : [], [d]);
  const refresh = () => qc.invalidateQueries({ queryKey: ['inventory'] });
  const itemName = new Map(d?.items.map(i => [i.id, i]) ?? []);
  const linkBySku = new Map(d?.links.map(l => [l.sku, l]) ?? []);

  async function saveLink(sku: string, item_id: string, qty: string) {
    if (!item_id) { const { error } = await supabase.from('inventory_sku_links').delete().eq('sku', sku); if (error) return toast.error(error.message); toast.success('Link removed'); return refresh(); }
    const n = Number(qty); if (!(n > 0)) return toast.error('Enter amount per pack');
    const { error } = await supabase.from('inventory_sku_links').upsert({ sku, item_id, qty_per_unit: n });
    if (error) return toast.error(error.message); toast.success('Saved'); refresh();
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Inventory" subtitle="Stock aate hi add karein — dispatch hone par stock automatically minus hoga. Cancel / RTO / good return wapas judta hai (purane order ka return bhi), damaged return loss me rehta hai." />
      <div className="flex flex-wrap gap-2">
        {(['stock', 'skus', 'history'] as const).map(t => <Button key={t} variant={tab === t ? 'default' : 'outline'} size="sm" onClick={() => setTab(t)}>{t === 'stock' ? 'Stock' : t === 'skus' ? 'Link Master SKUs' : 'Stock History'}</Button>)}
        <Button size="sm" variant="secondary" className="ml-auto" onClick={() => setItemDlg('new')}>+ New stock item</Button>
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
          <thead className="bg-muted/50 text-left"><tr>{['Master SKU', 'Category', 'Stock item', 'Per pack', ''].map(h => <th key={h} className="p-2 font-medium">{h}</th>)}</tr></thead>
          <tbody>{d.masters.filter(m => m.code.toLowerCase().includes(search.toLowerCase())).slice(0, 200).map(m => <LinkRow key={m.code + (linkBySku.get(m.code)?.item_id ?? '')} sku={m.code} category={m.category} link={linkBySku.get(m.code)} items={d.items} onSave={saveLink} />)}</tbody>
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

function LinkRow({ sku, category, link, items, onSave }: { sku: string; category: string; link: InvLink | undefined; items: InvItem[]; onSave: (s: string, i: string, q: string) => void }) {
  const [item, setItem] = useState(link?.item_id ?? '');
  const [qty, setQty] = useState(link ? String(link.qty_per_unit) : '');
  const unit = items.find(i => i.id === item)?.unit;
  return (<tr className="border-t"><td className="p-2 font-medium">{sku}</td><td className="p-2">{category}</td>
    <td className="p-2"><select className="h-9 rounded-md border bg-background px-2" value={item} onChange={e => { setItem(e.target.value); const u = items.find(i => i.id === e.target.value)?.unit; if (!qty && (u === 'pcs' || u === 'box')) setQty('1'); }}>
      <option value="">— Not tracked —</option>{items.map(i => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}</select></td>
    <td className="p-2"><div className="flex items-center gap-1"><Input className="w-24" type="number" step="0.001" value={qty} onChange={e => setQty(e.target.value)} disabled={!item} /><span className="text-xs text-muted-foreground">{unit}</span></div></td>
    <td className="p-2"><Button size="sm" variant="outline" onClick={() => onSave(sku, item, qty)}>Save</Button></td></tr>);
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
