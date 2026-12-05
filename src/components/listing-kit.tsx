import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, CheckCircle2, Copy, Pencil, Upload } from 'lucide-react';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { inr } from '@/lib/finance';
import { packagingCost } from '@/lib/packaging';
import { skuPricingQuery } from '@/lib/sku-pricing-query';
import { isSeeds, listedSellingPrice, seedPacketGrams, skuTax } from '@/lib/sku-pricing';
import { emptyListing, formatSize, formatWeight, listingGaps, listingPackage, listingSchema, matchListingRows, type KitCard, type Listing } from '@/lib/listing-kit';
import { listProductImageFolders } from '@/lib/listing-images.functions';
import { skuSources } from '@/lib/listing-images';
import { cn } from '@/lib/utils';
import { importListings, listingQuery, saveListing } from '@/lib/listing-kit-query';
import { ListingImages } from '@/components/listing-images';

type Master = { code: string; category: string; shop_only?: boolean };
// Where each pending value is filled, shown next to what is missing.
const CARDS: [KitCard, string, string][] = [
  ['content', 'Title, description, keywords', '"Edit listing" dabakar bharein'],
  ['tax', 'Tax', 'Finance → SKU Pricing me bharein'],
  ['meesho', 'Meesho', 'Price: Finance → SKU Pricing · Size/Weight: Packaging ya "Edit listing"'],
  ['flipkart', 'Flipkart', 'Price: Finance → SKU Pricing · Size/Weight: Packaging ya "Edit listing"'],
  ['photos', 'Product photos', 'Drive "PRODUCT IMAGE" me is SKU ke naam ka folder banakar photos daalein'],
];
const pendingCard = (items: string[]) => items.length ? 'border-risk-yellow bg-risk-yellow-soft/40' : '';
function Pending({ items, hint }: { items: string[]; hint: string }) {
  return items.length ? <p role="note" className="mt-2 flex items-start gap-1.5 text-xs"><AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-risk-yellow" /><span><span className="font-semibold">Baki hai: {items.join(', ')}</span> <span className="text-muted-foreground">— {hint}</span></span></p> : null;
}
const PLATFORMS = [['Meesho', 'meesho'], ['Flipkart', 'flipkart']] as const;

function CopyButton({ label, value }: { label: string; value: string | null }) {
  const [done, setDone] = useState(false);
  return <Button size="sm" variant="outline" className="shrink-0" disabled={!value} aria-label={`Copy ${label}`} onClick={async () => {
    if (!value) return;
    try { await navigator.clipboard.writeText(value); setDone(true); toast.success(`${label} copied`); window.setTimeout(() => setDone(false), 1500); }
    catch { toast.error('Copy nahi hua'); }
  }}>{done ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}Copy</Button>;
}
function Row({ label, value, copy }: { label: string; value: string; copy: string | null }) {
  return <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b py-2 last:border-0"><div className="min-w-0"><div className="text-xs text-muted-foreground">{label}</div><div className="break-words text-sm font-medium tabular-nums">{value}</div></div><CopyButton label={label} value={copy} /></div>;
}
function TextBlock({ label, value }: { label: string; value: string }) {
  return <section className="space-y-2"><div className="flex items-center justify-between gap-3"><h3 className="text-sm font-semibold">{label}</h3><CopyButton label={label} value={value || null} /></div><p className="whitespace-pre-wrap break-words rounded-md border bg-muted/40 p-3 text-sm">{value || 'Not added yet'}</p></section>;
}

export function ListingKitDialog({ master, onClose }: { master: Master; onClose: () => void }) {
  const qc = useQueryClient();
  const listing = useQuery(listingQuery(master.code));
  const pricing = useQuery(skuPricingQuery);
  const [draft, setDraft] = useState<Record<keyof Omit<Listing, 'sku'>, string> | null>(null);
  const [busy, setBusy] = useState(false);
  const saved = listing.data ?? null;
  const recipe = pricing.data?.recipes.get(master.code) ?? null;
  const materials = pricing.data?.materials ?? [];
  // Same shared Drive folder list the photo section reads, so this costs no extra request.
  const listFolders = useServerFn(listProductImageFolders);
  const folders = useQuery({ queryKey: ['listing-product-image-folders'], queryFn: () => listFolders(), staleTime: 5 * 60_000, retry: false, refetchOnWindowFocus: false });
  const photoSource = folders.data ? skuSources(folders.data, master.code) : null;
  const input = pricing.data?.inputs.get(master.code);
  const tax = pricing.data ? skuTax(input, master.category) : null;
  const priced = pricing.data;
  const platforms = priced ? PLATFORMS.map(([name, key]) => {
    const pack = listingPackage(master, saved, recipe?.items ?? null, materials, key);
    const price = listedSellingPrice(input, master.category, recipe ? packagingCost(recipe.items, materials, key) : null, priced.sources, name);
    return { name, key, pack, price, complete: pack.length_cm !== null && pack.width_cm !== null && pack.height_cm !== null };
  }) : [];
  const gaps = listingGaps({
    shopOnly: master.shop_only === true, listing: listing.isSuccess ? saved : { product_title: '-', description: '-', keywords: '-' },
    ...(tax ? { tax } : {}),
    platforms: platforms.map(p => ({ card: p.key, price: p.price, sizeComplete: p.complete, weight_g: p.pack.listing_g })),
    ...(photoSource ? { hasPhotos: photoSource.firms.length > 0 || Boolean(photoSource.commonSkuFolderId) } : {}),
  });
  const pendingCards = CARDS.filter(([card]) => gaps[card].length);
  const checked = listing.isSuccess && Boolean(pricing.data) && Boolean(photoSource);
  const hint = (card: KitCard) => CARDS.find(c => c[0] === card)?.[2] ?? '';
  // A SKU with no listing yet opens straight on the form, so the text can be typed in.
  const autoOpened = useRef(false);
  useEffect(() => { if (listing.isSuccess && !listing.data && !autoOpened.current) { autoOpened.current = true; edit(); } });
  const edit = () => { const l = saved ?? emptyListing(master.code); setDraft({ product_title: l.product_title, description: l.description, keywords: l.keywords, listing_category: l.listing_category, length_cm: String(l.length_cm ?? ''), width_cm: String(l.width_cm ?? ''), height_cm: String(l.height_cm ?? ''), weight_g: String(l.weight_g ?? '') }); };
  async function save() {
    if (!draft) return;
    const n = (v: string) => v.trim() === '' ? null : Number(v);
    const parsed = listingSchema.safeParse({ sku: master.code, product_title: draft.product_title, description: draft.description, keywords: draft.keywords, listing_category: draft.listing_category, length_cm: n(draft.length_cm), width_cm: n(draft.width_cm), height_cm: n(draft.height_cm), weight_g: n(draft.weight_g) });
    if (!parsed.success) { toast.error('Size aur weight sahi number me bharein'); return; }
    setBusy(true);
    try { await saveListing(parsed.data); await qc.invalidateQueries({ queryKey: ['sku-listings'] }); setDraft(null); toast.success('Listing saved'); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Save failed'); } finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={v => { if (!v && !busy) onClose(); }}><DialogContent className="max-h-[90vh] max-w-[calc(100%-2rem)] overflow-y-auto sm:max-w-2xl">
    <DialogHeader><DialogTitle>Listing Kit</DialogTitle><DialogDescription className="break-words font-mono">{master.code} · {master.category}</DialogDescription></DialogHeader>
    {listing.isSuccess && !master.shop_only && (pendingCards.length ? <div role="status" aria-label="Pending data" className="rounded-md border border-risk-yellow bg-risk-yellow-soft p-3 text-sm">
      <p className="flex items-center gap-2 font-semibold"><AlertTriangle className="size-4 shrink-0 text-risk-yellow" />Data baki hai — {pendingCards.reduce((n, [card]) => n + gaps[card].length, 0)} cheezein{checked ? '' : ' (baki check ho raha hai…)'}</p>
      <ul className="mt-1.5 space-y-0.5 text-xs">{pendingCards.map(([card, label]) => <li key={card} className="break-words"><span className="font-medium">{label}:</span> {gaps[card].join(', ')}</li>)}</ul>
    </div> : checked ? <p role="status" aria-label="Pending data" className="flex items-center gap-2 rounded-md border border-risk-green bg-risk-green-soft p-3 text-sm font-semibold"><CheckCircle2 className="size-4 shrink-0 text-risk-green" />Is SKU ka sara data bhar gaya hai</p> : null)}
    {listing.isError && <p role="alert" className="text-sm text-destructive">{listing.error.message}</p>}
    {listing.isLoading ? <p className="py-8 text-sm text-muted-foreground">Loading listing…</p> : draft ? <div className="space-y-4">
      <label className="block space-y-1 text-sm font-medium">Product title<Textarea aria-label="Product title" rows={3} maxLength={1000} value={draft.product_title} onChange={e => setDraft({ ...draft, product_title: e.target.value })} /></label>
      <label className="block space-y-1 text-sm font-medium">Description<Textarea aria-label="Description" rows={8} maxLength={10000} value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} /></label>
      <label className="block space-y-1 text-sm font-medium">Keywords<Textarea aria-label="Keywords" rows={3} maxLength={3000} value={draft.keywords} onChange={e => setDraft({ ...draft, keywords: e.target.value })} /></label>
      <div><p className="text-sm font-medium">Parcel size and weight</p><p className="text-xs text-muted-foreground">Khaali chhodne par Packaging aur SKU ke naam se liya jayega; bag wale parcel ki height 5 cm maani jati hai.</p>
        <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">{([['length_cm', 'Length (cm)'], ['width_cm', 'Width (cm)'], ['height_cm', 'Height (cm)'], ['weight_g', 'Weight (g)']] as const).map(([k, l]) => <label key={k} className="space-y-1 text-xs">{l}<Input aria-label={l} type="number" min="0.1" step="any" value={draft[k]} onChange={e => setDraft({ ...draft, [k]: e.target.value })} /></label>)}</div></div>
      <DialogFooter><Button variant="outline" disabled={busy} onClick={() => setDraft(null)}>Cancel</Button><Button disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save listing'}</Button></DialogFooter>
    </div> : <div className="space-y-5">
      <div className="flex justify-end"><Button size="sm" onClick={edit}><Pencil className="size-4" />{saved ? 'Edit title, description, keywords' : 'Add title, description, keywords'}</Button></div>
      <section aria-label="Listing text" className={cn('space-y-5 rounded-md border p-3', pendingCard(gaps.content))}>
        <TextBlock label="Product title" value={saved?.product_title ?? ''} />
        <TextBlock label="Description" value={saved?.description ?? ''} />
        <TextBlock label="Keywords" value={saved?.keywords ?? ''} />
        <Pending items={gaps.content} hint={hint('content')} />
      </section>
      {pricing.isLoading ? <p className="text-sm text-muted-foreground">Loading size, weight and price…</p> : pricing.isError ? <p role="alert" className="text-sm text-destructive">{pricing.error.message}</p> : <><section aria-label="Tax" className={cn('rounded-md border p-3', pendingCard(gaps.tax))}><h3 className="text-sm font-semibold">Tax</h3>
        <Row label="HSN code" value={tax?.hsn ?? 'Finance pricing me bharein'} copy={tax?.hsn ?? null} />
        <Row label="GST %" value={!tax || tax.gst === null ? 'Finance pricing me bharein' : `${tax.gst}%`} copy={!tax || tax.gst === null ? null : String(tax.gst)} />
        {(() => { const grams = input && isSeeds(master.category) ? seedPacketGrams(input.purchase_cost, input.purchase_rate_per_kg) : null; return grams === null ? null : <Row label="Seeds per packet" value={`${grams} gm`} copy={String(grams)} />; })()}
        <Pending items={gaps.tax} hint={hint('tax')} />
      </section><div className="grid gap-4 sm:grid-cols-2">{platforms.map(({ name, key, pack, price, complete }) => <section key={key} aria-label={name} className={cn('rounded-md border p-3', pendingCard(gaps[key]))}><h3 className="text-sm font-semibold">{name}</h3>
          <Row label={`${name} selling price`} value={price === null ? 'Pricing pending' : inr(price)} copy={price === null ? null : String(price)} />
          <Row label={`${name} parcel size (L × W × H)`} value={`${formatSize(pack)}${pack.source ? ` · ${pack.source}` : ''}`} copy={complete ? `${pack.length_cm} x ${pack.width_cm} x ${pack.height_cm}` : null} />
          <Row label={`${name} listing weight`} value={formatWeight(pack.listing_g)} copy={pack.listing_g === null ? null : String(pack.listing_g)} />
          <p className="pt-2 text-xs text-muted-foreground">Actual {formatWeight(pack.actual_g)} · Volumetric {formatWeight(pack.volumetric_g)}{pack.height_cm === null ? ' · Height bharein' : ''}</p>
          <Pending items={gaps[key]} hint={hint(key)} />
        </section>)}</div></>}
      <DialogFooter><Button variant="outline" onClick={onClose}>Close</Button><Button onClick={edit}><Pencil className="size-4" />{saved ? 'Edit listing' : 'Add listing'}</Button></DialogFooter>
    </div>}
    <div className={cn(gaps.photos.length > 0 && 'rounded-md border p-3', pendingCard(gaps.photos))}>
      <ListingImages sku={master.code} />
      <Pending items={gaps.photos} hint={hint('photos')} />
    </div>
  </DialogContent></Dialog>;
}

export function ListingImportDialog({ masters, onClose }: { masters: Master[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [result, setResult] = useState<ReturnType<typeof matchListingRows> | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  async function read(file: File | undefined) {
    if (!file) return;
    try {
      const XLSX = await import('xlsx');
      // CSV bytes are UTF-8; reading them as a workbook buffer would garble bullets and ₹.
      const wb = /\.csv$/i.test(file.name) ? XLSX.read(await file.text(), { type: 'string' }) : XLSX.read(await file.arrayBuffer());
      const sheet = wb.Sheets[wb.SheetNames[0] ?? ''];
      if (!sheet) throw new Error('File me koi sheet nahi mili');
      setResult(matchListingRows(XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' }), masters)); setName(file.name);
    } catch (e) { toast.error(e instanceof Error ? e.message : 'File read nahi hui'); }
  }
  async function save() {
    if (!result?.matched.length) return;
    setBusy(true);
    try { await importListings(result.matched); await qc.invalidateQueries({ queryKey: ['sku-listings'] }); toast.success(`${result.matched.length} SKU listings saved`); onClose(); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Import failed'); } finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={v => { if (!v && !busy) onClose(); }}><DialogContent className="max-h-[90vh] max-w-[calc(100%-2rem)] overflow-y-auto sm:max-w-lg">
    <DialogHeader><DialogTitle>Import listing content</DialogTitle><DialogDescription>Excel ya CSV: Product SKU, Product Title, Product Description, Keywords.</DialogDescription></DialogHeader>
    <Input aria-label="Listing file" type="file" accept=".csv,.xlsx,.xls" disabled={busy} onChange={e => void read(e.target.files?.[0])} />
    {result && <div className="space-y-2 text-sm">
      <p className="break-words text-muted-foreground">{name}</p>
      {result.missing.length > 0 ? <p role="alert" className="text-destructive">Ye column nahi mile: {result.missing.join(', ')}</p> : <>
        <p><span className="font-semibold tabular-nums">{result.matched.length}</span> SKU Master SKU se match hue aur save honge.</p>
        {result.unmatched.length > 0 && <p className="break-words text-destructive">{result.unmatched.length} SKU match nahi hue (save nahi honge): {result.unmatched.join(', ')}</p>}
        {result.invalid.length > 0 && <p className="break-words text-destructive">{result.invalid.length} SKU ka text bahut lamba hai: {result.invalid.join(', ')}</p>}
      </>}
    </div>}
    <DialogFooter><Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button><Button disabled={busy || !result?.matched.length} onClick={save}><Upload className="size-4" />{busy ? 'Saving…' : 'Save listings'}</Button></DialogFooter>
  </DialogContent></Dialog>;
}
