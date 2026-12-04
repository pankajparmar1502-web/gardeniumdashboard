import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Pencil, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { inr } from '@/lib/finance';
import { packagingCost } from '@/lib/packaging';
import { skuPricingQuery } from '@/lib/sku-pricing-query';
import { isSeeds, listedSellingPrice, seedPacketGrams, skuTax } from '@/lib/sku-pricing';
import { emptyListing, formatSize, formatWeight, listingPackage, listingSchema, matchListingRows, type Listing } from '@/lib/listing-kit';
import { importListings, listingQuery, saveListing } from '@/lib/listing-kit-query';
import { ListingImages } from '@/components/listing-images';
import { isImageTrialSku } from '@/lib/listing-images';

type Master = { code: string; category: string };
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
      <TextBlock label="Product title" value={saved?.product_title ?? ''} />
      <TextBlock label="Description" value={saved?.description ?? ''} />
      <TextBlock label="Keywords" value={saved?.keywords ?? ''} />
      {pricing.isLoading ? <p className="text-sm text-muted-foreground">Loading size, weight and price…</p> : pricing.isError ? <p role="alert" className="text-sm text-destructive">{pricing.error.message}</p> : <>{(() => { const tax = skuTax(pricing.data?.inputs.get(master.code), master.category); return <section className="rounded-md border p-3"><h3 className="text-sm font-semibold">Tax</h3>
        <Row label="HSN code" value={tax.hsn ?? 'Finance pricing me bharein'} copy={tax.hsn} />
        <Row label="GST %" value={tax.gst === null ? 'Finance pricing me bharein' : `${tax.gst}%`} copy={tax.gst === null ? null : String(tax.gst)} />
        {(() => { const input = pricing.data?.inputs.get(master.code); const grams = input && isSeeds(master.category) ? seedPacketGrams(input.purchase_cost, input.purchase_rate_per_kg) : null; return grams === null ? null : <Row label="Seeds per packet" value={`${grams} gm`} copy={String(grams)} />; })()}
      </section>; })()}<div className="grid gap-4 sm:grid-cols-2">{PLATFORMS.map(([name, key]) => {
        const pack = listingPackage(master, saved, recipe?.items ?? null, materials, key);
        const price = listedSellingPrice(pricing.data?.inputs.get(master.code), master.category, recipe ? packagingCost(recipe.items, materials, key) : null, pricing.data?.sources ?? new Map(), name);
        const complete = pack.length_cm !== null && pack.width_cm !== null && pack.height_cm !== null;
        return <section key={key} className="rounded-md border p-3"><h3 className="text-sm font-semibold">{name}</h3>
          <Row label={`${name} selling price`} value={price === null ? 'Pricing pending' : inr(price)} copy={price === null ? null : String(price)} />
          <Row label={`${name} parcel size (L × W × H)`} value={`${formatSize(pack)}${pack.source ? ` · ${pack.source}` : ''}`} copy={complete ? `${pack.length_cm} x ${pack.width_cm} x ${pack.height_cm}` : null} />
          <Row label={`${name} listing weight`} value={formatWeight(pack.listing_g)} copy={pack.listing_g === null ? null : String(pack.listing_g)} />
          <p className="pt-2 text-xs text-muted-foreground">Actual {formatWeight(pack.actual_g)} · Volumetric {formatWeight(pack.volumetric_g)}{pack.height_cm === null ? ' · Height bharein' : ''}</p>
        </section>;
      })}</div></>}
      <DialogFooter><Button variant="outline" onClick={onClose}>Close</Button><Button onClick={edit}><Pencil className="size-4" />{saved ? 'Edit listing' : 'Add listing'}</Button></DialogFooter>
    </div>}
    {isImageTrialSku(master.code) && <ListingImages sku={master.code} />}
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
