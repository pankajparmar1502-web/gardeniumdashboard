import { useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Download, ExternalLink, ImageOff, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { downloadProductImage, listProductImages } from '@/lib/listing-images.functions';
import { IMAGE_TRIAL, imageCount, safeImageName, type ImageSet, type ProductImage } from '@/lib/listing-images';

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
  const [firm, setFirm] = useState<string>(IMAGE_TRIAL.firms[0].firm);
  const queries = useQueries({ queries: IMAGE_TRIAL.firms.map(item => ({ queryKey: ['listing-product-images', item.firm, sku], queryFn: () => list({ data: { sku, firm: item.firm } }), staleTime: 60_000, retry: false, refetchOnWindowFocus: false })) });
  const current = queries[IMAGE_TRIAL.firms.findIndex(item => item.firm === firm)];
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState('');
  async function bytes(image: ProductImage) {
    const file = await download({ data: { sku, firm, id: image.id } });
    return { ...file, bytes: Uint8Array.from(atob(file.base64), char => char.charCodeAt(0)) };
  }
  async function single(image: ProductImage) {
    setBusy(image.id);
    try { const file = await bytes(image); saveFile(file.bytes, file.mimeType, file.name); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Download failed'); }
    finally { setBusy(null); }
  }
  async function all(set: ImageSet) {
    setBusy(set.folderId);
    try {
      const { zipSync } = await import('fflate');
      const files: Record<string, Uint8Array> = {};
      for (const [index, image] of set.images.entries()) {
        setProgress(`${index + 1}/${set.images.length}`);
        const file = await bytes(image);
        files[`${String(index + 1).padStart(2, '0')}-${safeImageName(file.name)}`] = file.bytes;
      }
      saveFile(zipSync(files, { level: 0 }), 'application/zip', `${firm}-${sku}-${set.name}.zip`);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Images download failed'); }
    finally { setBusy(null); setProgress(''); }
  }
  return <section aria-label="Product Images" className="space-y-3 border-t pt-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-semibold">Product Images</h3>
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Firm" className="flex flex-wrap gap-2">
          {IMAGE_TRIAL.firms.map((item, index) => <Button key={item.firm} size="sm" variant={item.firm === firm ? 'default' : 'outline'} aria-pressed={item.firm === firm} disabled={busy !== null} onClick={() => setFirm(item.firm)}>{item.firm} ({imageCount(queries[index]?.data) ?? '—'})</Button>)}
        </div>
        <Button size="icon" variant="outline" title="Refresh images" aria-label="Refresh images" disabled={!current || current.isFetching || busy !== null} onClick={() => void current?.refetch()}><RefreshCw className="size-4" /></Button>
      </div>
    </div>
    {!current || current.isPending ? <p role="status" className="text-sm text-muted-foreground">Loading photos…</p> : current.isError ? <p role="alert" className="break-words text-sm text-destructive">{current.error.message}</p> : !current.data.length ? <p className="text-sm text-muted-foreground">No images in this SKU folder.</p> : current.data.map(set => <section key={set.folderId} aria-label={`${firm} ${set.name}`} className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">{set.name} <span className="text-xs font-normal text-muted-foreground">· {set.images.length} photos</span></p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" asChild><a href={`https://drive.google.com/drive/folders/${set.folderId}`} target="_blank" rel="noopener noreferrer"><ExternalLink className="size-4" />Open in Drive</a></Button>
          <Button size="sm" disabled={busy !== null} onClick={() => void all(set)}><Download className="size-4" />{busy === set.folderId ? `Downloading ${progress}` : 'Download all (ZIP)'}</Button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {set.images.map(image => <article key={image.id} aria-label={image.name} className="min-w-0 overflow-hidden rounded-md border">
          <Thumbnail image={image} />
          <div className="space-y-2 p-2"><p className="min-h-10 break-words text-xs">{image.name}{image.common && <span className="ml-1 text-muted-foreground">· Common</span>}</p><div className="flex gap-2">
            <Button size="sm" variant="outline" asChild><a href={image.viewUrl} target="_blank" rel="noopener noreferrer" aria-label={`View ${image.name}`}><ExternalLink className="size-3.5" />View</a></Button>
            <Button size="icon" variant="outline" title={`Download ${image.name}`} aria-label={`Download ${image.name}`} disabled={busy !== null} onClick={() => void single(image)}><Download className="size-4" /></Button>
          </div></div>
        </article>)}
      </div>
    </section>)}
  </section>;
}
