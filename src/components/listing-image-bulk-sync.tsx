import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { CloudDownload, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { allProductImageSyncStatus, finishAllProductImageSync, startAllProductImageSync, syncAllProductImagePage } from '@/lib/listing-images.functions';
import type { BulkFinish, BulkTotals, SyncChange, SyncFailure, SyncItem, UnmatchedFolder } from '@/lib/listing-image-sync';

const when = (value: string) => new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
const CHANGE: Record<SyncChange, string> = { new: 'New', renamed: 'Renamed', moved: 'Moved', changed: 'Changed', restored: 'Found again', missing: 'Missing' };
const SHOWN = 200;
type Summary = { status: BulkFinish['status'] | 'busy'; totals: BulkTotals; items: SyncItem[]; failures: SyncFailure[]; unmatched: UnmatchedFolder[]; durationMs: number };
const zero = (): BulkTotals => ({ skuFolders: 0, added: 0, updated: 0, unchanged: 0, missing: 0, failed: 0, apiRequests: 0 });

/** Manual only: one click walks every firm folder in Drive "PRODUCT IMAGE" page by page and registers every SKU's photos. */
export function ListingImageBulkSync() {
  const client = useQueryClient();
  const start = useServerFn(startAllProductImageSync), page = useServerFn(syncAllProductImagePage), finish = useServerFn(finishAllProductImageSync), readStatus = useServerFn(allProductImageSyncStatus);
  const [open, setOpen] = useState(false);
  const [progress, setProgress] = useState('');
  const [summary, setSummary] = useState<Summary | null>(null);
  const stop = useRef(false);
  const status = useQuery({ queryKey: ['listing-image-sync-all'], queryFn: () => readStatus(), enabled: open, staleTime: 60_000, retry: false, refetchOnWindowFocus: false });
  const run = useMutation({
    mutationFn: async (): Promise<Summary> => {
      const began = Date.now(), totals = zero(), items: SyncItem[] = [], failures: SyncFailure[] = [], unmatched: UnmatchedFolder[] = [];
      const done = (state: Summary['status']): Summary => ({ status: state, totals, items, failures, unmatched, durationMs: Date.now() - began });
      stop.current = false;
      setProgress('Reading firm folders…');
      const started = await start();
      if (started.status === 'busy') return done('busy');
      totals.apiRequests += started.apiRequests;
      let outcome: 'complete' | 'cancelled' | 'failed' = 'complete';
      try {
        for (const firm of started.firms) {
          let token: string | null = null;
          do {
            if (stop.current) { outcome = 'cancelled'; break; }
            setProgress(`${firm.firm} · ${totals.skuFolders} SKU folders read so far`);
            const result = await page({ data: { runId: started.runId, firmFolderId: firm.folderId, pageToken: token } });
            totals.apiRequests += result.apiRequests;
            if (result.status === 'stopped') { outcome = 'cancelled'; break; }
            totals.skuFolders += result.skuFolders; totals.added += result.counts.added; totals.updated += result.counts.updated;
            totals.unchanged += result.counts.unchanged; totals.missing += result.counts.missing; totals.failed += result.failures.length;
            items.push(...result.items); failures.push(...result.failures); unmatched.push(...result.unmatched);
            token = result.nextPageToken;
          } while (token);
          if (outcome !== 'complete') break;
        }
      } catch (error) {
        outcome = 'failed'; totals.failed += 1;
        failures.push({ scope: 'Sync', message: error instanceof Error ? error.message : 'Sync stopped' });
      }
      setProgress('Finishing…');
      const closed = await finish({ data: { runId: started.runId, outcome, totals, durationMs: Date.now() - began } });
      totals.missing += closed.missing; totals.failed += closed.failures.length; totals.apiRequests += closed.apiRequests;
      items.push(...closed.items); failures.push(...closed.failures);
      return done(closed.status);
    },
    onSuccess: (data) => {
      setSummary(data);
      if (data.status === 'busy') toast.info('A sync of all SKUs is already running');
      else if (data.status === 'cancelled') toast.info('Sync stopped; photos read so far are saved');
      else if (data.status === 'failed') toast.error('Sync finished with failed items');
      else toast.success(`Sync complete: ${data.totals.added} new photos`);
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Sync failed'),
    onSettled: () => {
      setProgress('');
      void client.invalidateQueries({ predicate: query => typeof query.queryKey[0] === 'string' && (query.queryKey[0].startsWith('listing-product-image') || query.queryKey[0].startsWith('listing-image-sync')) });
    },
  });
  const begin = () => { setOpen(true); if (!run.isPending) { setSummary(null); run.mutate(); } };
  const cards = summary && summary.status !== 'busy' ? [
    ['SKU folders read', summary.totals.skuFolders], ['New images', summary.totals.added], ['Updated', summary.totals.updated], ['Existing skipped', summary.totals.unchanged],
    ['Missing / inaccessible', summary.totals.missing], ['Failed', summary.totals.failed],
  ] as const : null;
  const changed = summary?.items ?? [];
  return <>
    <Button variant="outline" onClick={begin}><CloudDownload className="mr-2 h-4 w-4" />{run.isPending ? 'Syncing photos…' : 'Sync all photos from Drive'}</Button>
    <Dialog open={open} onOpenChange={setOpen}><DialogContent className="max-h-[90vh] max-w-[calc(100%-2rem)] overflow-y-auto sm:max-w-2xl">
      <DialogHeader><DialogTitle>Sync all photos from Google Drive</DialogTitle><DialogDescription>Reads every firm folder and COMMON in Drive "PRODUCT IMAGE" and registers the photos of every SKU folder. Nothing is deleted.</DialogDescription></DialogHeader>
      <p className="text-xs text-muted-foreground">{status.isError ? 'Sync status unavailable' : status.data?.lastSuccessAt ? `Last successful sync of all SKUs: ${when(status.data.lastSuccessAt)} · ${status.data.registered} photos registered${status.data.missing ? ` · ${status.data.missing} missing` : ''}` : status.isPending ? 'Checking last sync…' : `All SKUs not synced yet · ${status.data.registered} photos registered`}</p>
      {run.isPending && <p role="status" aria-label="Sync progress" className="rounded-md border bg-muted/30 p-3 text-sm">{progress || 'Syncing…'}</p>}
      {summary?.status === 'busy' && <p role="status" className="text-sm">A sync of all SKUs is already running. Try again when it has finished.</p>}
      {cards && summary && <div role="status" aria-label="Sync summary" className="space-y-2">
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {cards.map(([label, value]) => <div key={label} className="rounded-md border bg-card p-2"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="text-lg font-semibold tabular-nums">{value}</dd></div>)}
        </dl>
        <p className="text-xs text-muted-foreground">{summary.status === 'cancelled' ? 'Stopped before the end · ' : ''}{summary.totals.apiRequests} Google Drive requests · {(summary.durationMs / 1000).toFixed(1)} s</p>
        {summary.unmatched.length > 0 && <div className="space-y-1">
          <p className="text-xs font-medium">Folders skipped: name is not a Master SKU ({summary.unmatched.length})</p>
          <ul aria-label="Folders without a Master SKU" className="max-h-32 space-y-1 overflow-y-auto text-xs text-muted-foreground">
            {summary.unmatched.slice(0, SHOWN).map((item, index) => <li key={index} className="break-words">{item.firm} / {item.name}</li>)}
          </ul>
        </div>}
        {changed.length > 0 && <div className="space-y-1">
          <p className="text-xs font-medium">Changed photos ({changed.length}){changed.length > SHOWN ? ` · first ${SHOWN} shown` : ''}</p>
          <ul aria-label="Changed photos" className="max-h-48 space-y-1 overflow-y-auto text-xs">
            {changed.slice(0, SHOWN).map(item => <li key={`${item.id}-${item.change}`} className="break-words"><span className={`font-medium ${item.change === 'missing' ? 'text-destructive' : ''}`}>{CHANGE[item.change]}</span> · {item.firm} / {item.catalog} · {item.name}{item.detail ? ` (${item.detail})` : ''}</li>)}
          </ul>
        </div>}
        {summary.failures.length > 0 && <ul aria-label="Failed items" className="space-y-1 text-xs text-destructive">
          {summary.failures.map((item, index) => <li key={index} className="break-words">{item.scope}: {item.message}</li>)}
        </ul>}
        {summary.totals.missing > 0 && <p className="text-xs text-muted-foreground">Missing photos stay in the register; nothing is removed automatically.</p>}
      </div>}
      <DialogFooter>
        {run.isPending ? <Button variant="outline" onClick={() => { stop.current = true; setProgress('Stopping…'); }}><X className="size-4" />Cancel sync</Button> : <Button variant="outline" onClick={() => setOpen(false)}>Close</Button>}
        {!run.isPending && <Button onClick={begin}><CloudDownload className="size-4" />Sync again</Button>}
      </DialogFooter>
    </DialogContent></Dialog>
  </>;
}
