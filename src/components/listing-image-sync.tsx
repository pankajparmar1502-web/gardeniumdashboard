import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { CloudDownload, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { cancelProductImageSync, productImageSyncStatus, syncProductImages } from '@/lib/listing-images.functions';
import type { SyncChange, SyncResult } from '@/lib/listing-image-sync';

const when = (value: string) => new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
const CHANGE: Record<SyncChange, string> = { new: 'New', renamed: 'Renamed', moved: 'Moved', changed: 'Changed', restored: 'Found again', missing: 'Missing' };

/** Manual only: nothing syncs until staff press the button, and only this SKU's photo data is refreshed afterwards. */
export function ListingImageSync({ sku }: { sku: string }) {
  const client = useQueryClient();
  const sync = useServerFn(syncProductImages);
  const cancel = useServerFn(cancelProductImageSync);
  const readStatus = useServerFn(productImageSyncStatus);
  const [result, setResult] = useState<SyncResult | null>(null);
  const status = useQuery({ queryKey: ['listing-image-sync', sku], queryFn: () => readStatus({ data: { sku } }), staleTime: 60_000, retry: false, refetchOnWindowFocus: false });
  const run = useMutation({
    mutationFn: () => sync({ data: { sku } }),
    onSuccess: (data) => {
      setResult(data);
      if (data.status === 'busy') toast.info('A sync is already running for this SKU');
      else if (data.status === 'cancelled') toast.info('Sync cancelled');
      else if (data.status === 'failed') toast.error('Sync finished with failed items');
      else toast.success(`Sync complete: ${data.counts.added} new`);
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Sync failed'),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ['listing-image-sync', sku] });
      void client.invalidateQueries({ queryKey: ['listing-image-sync-all'] });
      // Newly made folders must show too, so the shared folder list is read again along with this SKU's photos.
      void client.invalidateQueries({ queryKey: ['listing-product-image-folders'] });
      void client.invalidateQueries({ predicate: query => query.queryKey[0] === 'listing-product-images' && query.queryKey.includes(sku) });
    },
  });
  const stop = useMutation({ mutationFn: () => cancel({ data: { sku } }), onError: (error) => toast.error(error instanceof Error ? error.message : 'Cancel failed') });
  const busy = run.isPending || Boolean(status.data?.running);
  const counts = result && result.status !== 'busy' ? [
    ['New images', result.counts.added], ['Updated', result.counts.updated], ['Existing skipped', result.counts.unchanged],
    ['Missing / inaccessible', result.counts.missing], ['Failed', result.failures.length],
  ] as const : null;
  return <section aria-label="Google Drive sync" className="space-y-2 rounded-md border bg-muted/30 p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs text-muted-foreground">
        {status.isError ? 'Sync status unavailable' : status.data?.lastSuccessAt ? `Last successful sync: ${when(status.data.lastSuccessAt)} · ${status.data.registered} photos registered${status.data.missing ? ` · ${status.data.missing} missing` : ''}` : status.isPending ? 'Checking last sync…' : 'Not synced yet'}
      </p>
      <div className="flex flex-wrap gap-2">
        {run.isPending && <Button size="sm" variant="outline" disabled={stop.isPending} onClick={() => stop.mutate()}><X className="size-4" />Cancel sync</Button>}
        <Button size="sm" disabled={busy} onClick={() => run.mutate()}><CloudDownload className="size-4" />{busy ? 'Syncing…' : 'Sync from Google Drive'}</Button>
      </div>
    </div>
    {counts && result && <div role="status" aria-label="Sync summary" className="space-y-2 border-t pt-2">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {counts.map(([label, value]) => <div key={label} className="rounded-md border bg-card p-2"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="text-lg font-semibold tabular-nums">{value}</dd></div>)}
      </dl>
      <p className="text-xs text-muted-foreground">{result.status === 'cancelled' ? 'Cancelled before any change was saved · ' : ''}{result.apiRequests} Google Drive requests · {(result.durationMs / 1000).toFixed(1)} s</p>
      {result.items.length > 0 && <ul aria-label="Changed photos" className="max-h-40 space-y-1 overflow-y-auto text-xs">
        {result.items.map(item => <li key={`${item.id}-${item.change}`} className="break-words"><span className={`font-medium ${item.change === 'missing' ? 'text-destructive' : ''}`}>{CHANGE[item.change]}</span> · {item.firm} / {item.catalog} · {item.name}{item.detail ? ` (${item.detail})` : ''}</li>)}
      </ul>}
      {result.failures.length > 0 && <ul aria-label="Failed items" className="space-y-1 text-xs text-destructive">
        {result.failures.map((item, index) => <li key={index} className="break-words">{item.scope}: {item.message}</li>)}
      </ul>}
      {result.counts.missing > 0 && <p className="text-xs text-muted-foreground">Missing photos stay in the register; nothing is removed automatically.</p>}
    </div>}
  </section>;
}
