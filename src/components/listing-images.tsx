import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Download, ExternalLink, ImageOff, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { downloadProductImage, listProductImages } from '@/lib/listing-images.functions';
import { IMAGE_TRIAL, safeImageName, type ProductImage } from '@/lib/listing-images';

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
  const images = useQuery({ queryKey: ['listing-product-images', IMAGE_TRIAL.firm, sku], queryFn: () => list({ data: { sku } }), staleTime: 60_000, retry: false, refetchOnWindowFocus: false });
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState('');
  async function bytes(image: ProductImage) {
    const file = await download({ data: { sku, id: image.id } });
    return { ...file, bytes: Uint8Array.from(atob(file.base64), char => char.charCodeAt(0)) };
  }
  async function single(image: ProductImage) {
    setBusy(image.id);
    try { const file = await bytes(image); saveFile(file.bytes, file.mimeType, file.name); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Download failed'); }
    finally { setBusy(null); }
  }
  async function all() {
    if (!images.data?.length) return;
    setBusy('all');
    try {
      const { zipSync } = await import('fflate');
      const files: Record<string, Uint8Array> = {};
      for (const [index, image] of images.data.entries()) {
        setProgress(`${index + 1}/${images.data.length}`);
        const file = await bytes(image);
        files[`${String(index + 1).padStart(2, '0')}-${safeImageName(file.name)}`] = file.bytes;
      }
      saveFile(zipSync(files, { level: 0 }), 'application/zip', `${IMAGE_TRIAL.firm}-${sku}-images.zip`);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Images download failed'); }
    finally { setBusy(null); setProgress(''); }
  }
  return <section aria-label="Product Images" className="space-y-3 border-t pt-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h3 className="text-sm font-semibold">Product Images</h3><p className="text-xs text-muted-foreground">{IMAGE_TRIAL.firm} · {images.data?.length ?? '—'} photos</p></div>
      <div className="flex flex-wrap gap-2">
        <Button size="icon" variant="outline" title="Refresh images" aria-label="Refresh images" disabled={images.isFetching || busy !== null} onClick={() => void images.refetch()}><RefreshCw className="size-4" /></Button>
        <Button size="sm" variant="outline" asChild><a href={`https://drive.google.com/drive/folders/${IMAGE_TRIAL.skuFolderId}`} target="_blank" rel="noopener noreferrer"><ExternalLink className="size-4" />Open in Drive</a></Button>
        <Button size="sm" disabled={!images.data?.length || busy !== null} onClick={() => void all()}><Download className="size-4" />{busy === 'all' ? `Downloading ${progress}` : 'Download all (ZIP)'}</Button>
      </div>
    </div>
    {images.isPending ? <p role="status" className="text-sm text-muted-foreground">Loading photos…</p> : images.isError ? <p role="alert" className="break-words text-sm text-destructive">{images.error.message}</p> : !images.data.length ? <p className="text-sm text-muted-foreground">No images in this SKU folder.</p> : <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {images.data.map(image => <article key={image.id} className="min-w-0 overflow-hidden rounded-md border">
        <Thumbnail image={image} />
        <div className="space-y-2 p-2"><p className="min-h-10 break-words text-xs">{image.name}</p><div className="flex gap-2">
          <Button size="sm" variant="outline" asChild><a href={image.viewUrl} target="_blank" rel="noopener noreferrer" aria-label={`View ${image.name}`}><ExternalLink className="size-3.5" />View</a></Button>
          <Button size="icon" variant="outline" title={`Download ${image.name}`} aria-label={`Download ${image.name}`} disabled={busy !== null} onClick={() => void single(image)}><Download className="size-4" /></Button>
        </div></div>
      </article>)}
    </div>}
  </section>;
}