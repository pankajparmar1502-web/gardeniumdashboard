import { useMemo, useState } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Download, ExternalLink, Folder, ImageOff, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { downloadProductImage, listProductImageFolders, listProductImages } from '@/lib/listing-images.functions';
import { ListingImageSync } from '@/components/listing-image-sync';
import { catalogPhotos, imageCount, safeImageName, skuSources, type ImageSet, type ProductImage } from '@/lib/listing-images';

function saveFile(bytes: Uint8Array, mime: string, name: string) {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes).buffer], { type: mime }));
  const link = document.createElement('a');
  link.href = url; link.download = safeImageName(name); link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
function Thumbnail({ image }: { image: ProductImage }) {
  const [failed, setFailed] = useState(false);
  return <div className="flex aspect-square items-center justify-center overflow-hidden border-b bg-muted/30">
    {image.thumbnail && !failed ? <img src={image.thumbnail} alt={image.name} loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-contain" onError={() => setFailed(true)} /> : <ImageOff className="size-8 text-muted-foreground" aria-label="Preview unavailable" />}
  </div>;
}
export function ListingImages({ sku }: { sku: string }) {
  const list = useServerFn(listProductImages);
  const download = useServerFn(downloadProductImage);
  const listFolders = useServerFn(listProductImageFolders);
  // Firms come from Drive: any firm folder that holds a folder named after this SKU. The folder list is shared by every Listing Kit.
  const firmList = useQuery({ queryKey: ['listing-product-image-folders'], queryFn: () => listFolders(), staleTime: 5 * 60_000, retry: false, refetchOnWindowFocus: false });
  const source = useMemo(() => firmList.data ? skuSources(firmList.data, sku) : null, [firmList.data, sku]);
  const firms = source?.firms ?? [];
  const commonSkuFolderId = source?.commonSkuFolderId ?? null;
  const [picked, setFirm] = useState<string | null>(null);
  const active = firms.find(item => item.firm === picked) ?? firms[0];
  const firm = active?.firm ?? '';
  const queries = useQueries({ queries: firms.map(item => ({ queryKey: ['listing-product-images', item.firm, sku, item.skuFolderId, commonSkuFolderId], queryFn: () => list({ data: { sku, firm: item, commonSkuFolderId } }), staleTime: 60_000, retry: false, refetchOnWindowFocus: false })) });
  // A SKU with common photos but no firm folder yet still shows its common photos.
  const commonOnly = useQuery({ queryKey: ['listing-product-images', 'COMMON', sku, commonSkuFolderId], queryFn: () => list({ data: { sku, firm: null, commonSkuFolderId } }), enabled: Boolean(source) && !firms.length && Boolean(commonSkuFolderId), staleTime: 60_000, retry: false, refetchOnWindowFocus: false });
  const current = active ? queries[firms.indexOf(active)] : commonSkuFolderId ? commonOnly : undefined;
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState('');
  async function bytes(image: ProductImage) {
    const file = await download({ data: { sku, firm: active ?? null, commonSkuFolderId, id: image.id } });
    return { ...file, bytes: Uint8Array.from(atob(file.base64), char => char.charCodeAt(0)) };
  }
  async function single(image: ProductImage) {
    setBusy(image.id);
    try { const file = await bytes(image); saveFile(file.bytes, file.mimeType, file.name); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Download failed'); }
    finally { setBusy(null); }
  }
  async function all(set: ImageSet, common: ProductImage[]) {
    setBusy(set.folderId);
    try {
      const { zipSync } = await import('fflate');
      const files: Record<string, Uint8Array> = {};
      const photos = catalogPhotos(set, common);
      for (const [index, image] of photos.entries()) {
        setProgress(`${index + 1}/${photos.length}`);
        const file = await bytes(image);
        files[`${String(index + 1).padStart(2, '0')}-${safeImageName(file.name)}`] = file.bytes;
      }
      saveFile(zipSync(files, { level: 0 }), 'application/zip', `${firm}-${sku}-${set.name}.zip`);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Images download failed'); }
    finally { setBusy(null); setProgress(''); }
  }
  const photoButtons = (image: ProductImage) => <>
    <Button size="sm" variant="outline" asChild><a href={image.viewUrl} target="_blank" rel="noopener noreferrer" aria-label={`View ${image.name}`}><ExternalLink className="size-3.5" />View</a></Button>
    <Button size="icon" variant="outline" title={`Download ${image.name}`} aria-label={`Download ${image.name}`} disabled={busy !== null} onClick={() => void single(image)}><Download className="size-4" /></Button>
  </>;
  const folderLink = (folderId: string, label: string) => <Button size="icon" variant="outline" asChild><a href={`https://drive.google.com/drive/folders/${folderId}`} target="_blank" rel="noopener noreferrer" title={label} aria-label={label}><Folder className="size-4" /></a></Button>;
  return <section aria-label="Product Images" className="space-y-3 border-t pt-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-semibold">Product Images</h3>
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Firm" className="flex flex-wrap gap-2">
          {firms.map((item, index) => <Button key={item.firm} size="sm" variant={item.firm === firm ? 'default' : 'outline'} aria-pressed={item.firm === firm} disabled={busy !== null} onClick={() => setFirm(item.firm)}>{item.firm} ({imageCount(queries[index]?.data) ?? '—'})</Button>)}
        </div>
        <Button size="icon" variant="outline" title="Refresh images" aria-label="Refresh images" disabled={firmList.isFetching || Boolean(current?.isFetching) || busy !== null} onClick={() => { void firmList.refetch(); void current?.refetch(); }}><RefreshCw className="size-4" /></Button>
      </div>
    </div>
    <ListingImageSync sku={sku} />
    {firms.length > 0 && Boolean(source?.withoutFolder.length) && <p role="note" className="break-words text-xs text-muted-foreground">No "{sku}" folder in Drive yet for: {source?.withoutFolder.join(', ')}. Photos must be inside a folder named {sku} in the firm's folder.</p>}
    {firmList.isSuccess && !firms.length && <p role="note" className="break-words text-sm text-muted-foreground">No firm folder has a "{sku}" folder yet. Photos must be inside a folder named {sku} in the firm's folder in Drive "PRODUCT IMAGE".</p>}
    {firmList.isError ? <p role="alert" className="break-words text-sm text-destructive">{firmList.error.message}</p> : firmList.isSuccess && !current ? null : !current || current.isPending ? <p role="status" className="text-sm text-muted-foreground">Loading photos…</p> : current.isError ? <p role="alert" className="break-words text-sm text-destructive">{current.error.message}</p> : <>
      {active && <section aria-label={`${firm} 1st photos`} className="space-y-2">
        <p className="text-sm font-medium">1st photo of each catalog <span className="text-xs font-normal text-muted-foreground">· {firm}</span></p>
        {!current.data.sets.length ? <p className="text-sm text-muted-foreground">No 1st photo in this firm's SKU folder yet.</p> : <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {current.data.sets.flatMap(set => set.images.map(image => <article key={image.id} aria-label={`${set.name}: ${image.name}`} className="min-w-0 overflow-hidden rounded-md border">
            <Thumbnail image={image} />
            <div className="space-y-2 p-2">
              <div><p className="text-xs font-semibold">{set.name}</p><p className="min-h-8 break-words text-xs text-muted-foreground">{image.name}</p></div>
              <div className="flex flex-wrap gap-2">{photoButtons(image)}{folderLink(set.folderId, `Open ${set.name} in Drive`)}</div>
              <Button size="sm" className="w-full" disabled={busy !== null} title="This photo first, then the common photos" onClick={() => void all(set, current.data.common)}><Download className="size-4" />{busy === set.folderId ? `Downloading ${progress}` : `ZIP · ${set.images.length + current.data.common.length} photos`}</Button>
            </div>
          </article>))}
        </div>}
      </section>}
      {current.data.common.length > 0 && <section aria-label="Common photos" className={`space-y-2 ${active ? 'border-t pt-3' : ''}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium">Common photos <span className="text-xs font-normal text-muted-foreground">· {current.data.common.length} · same for every firm and catalog</span></p>
          {commonSkuFolderId && folderLink(commonSkuFolderId, 'Open common photos in Drive')}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {current.data.common.map(image => <article key={image.id} aria-label={image.name} className="min-w-0 overflow-hidden rounded-md border">
            <Thumbnail image={image} />
            <div className="space-y-2 p-2"><p className="break-words text-xs text-muted-foreground">{image.name}</p><div className="flex flex-wrap gap-2">{photoButtons(image)}</div></div>
          </article>)}
        </div>
      </section>}
    </>}
  </section>;
}
