import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import type { Database } from '@/integrations/supabase/types';
import { ALL_SKUS } from './listing-image-sync';

const folderId = z.string().regex(/^[\w-]+$/).max(200);
const sku = z.string().trim().min(1).max(200);
const input = z.object({
  sku,
  // No firm: a SKU that only has common photos so far.
  firm: z.object({ firm: z.string().trim().min(1).max(100), firmFolderId: folderId, skuFolderId: folderId }).nullable(),
  commonSkuFolderId: folderId.nullable(),
});
async function staffOnly(context: { supabase: SupabaseClient<Database>; userId: string }) {
  const { data: staff, error } = await context.supabase.rpc('is_staff', { _user_id: context.userId });
  if (error || !staff) throw new Error('Your account has no access to product images');
}
const emailOf = (claims: { email?: unknown }) => typeof claims.email === 'string' ? claims.email : null;
/** Firm folders and SKU folder names under Drive "PRODUCT IMAGE"; the Listing Kit picks its SKU's folders from it. */
export const listProductImageFolders = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await staffOnly(context);
    const { imageFolderIndex } = await import('./listing-images.server');
    return imageFolderIndex();
  });
export const listProductImages = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((value) => input.parse(value))
  .handler(async ({ data, context }) => {
    await staffOnly(context);
    const { imageSets } = await import('./listing-images.server');
    return imageSets(data.sku, data.firm, data.commonSkuFolderId);
  });
export const downloadProductImage = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((value) => input.extend({ id: z.string().regex(/^[\w-]+$/).max(200) }).parse(value))
  .handler(async ({ data, context }) => {
    await staffOnly(context);
    const { imageDownload } = await import('./listing-images.server');
    return imageDownload(data.sku, data.firm, data.commonSkuFolderId, data.id);
  });
// Manual sync of one SKU's Drive photo register, from its Listing Kit.
const skuOnly = z.object({ sku });
export const syncProductImages = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((value) => skuOnly.parse(value))
  .handler(async ({ data, context }) => {
    await staffOnly(context);
    const { syncSkuImages } = await import('./listing-image-sync.server');
    return syncSkuImages(context.supabase, emailOf(context.claims), data.sku);
  });
export const cancelProductImageSync = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((value) => skuOnly.parse(value))
  .handler(async ({ data, context }) => {
    await staffOnly(context);
    const { cancelSkuSync } = await import('./listing-image-sync.server');
    return cancelSkuSync(context.supabase, data.sku);
  });
export const productImageSyncStatus = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((value) => skuOnly.parse(value))
  .handler(async ({ data, context }) => {
    await staffOnly(context);
    const { syncStatus } = await import('./listing-image-sync.server');
    return syncStatus(context.supabase, data.sku);
  });
// Manual "Sync all" from the SKU's page: start, then one firm page per request, then finish.
const count = z.number().int().min(0).max(10_000_000);
export const allProductImageSyncStatus = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await staffOnly(context);
    const { syncStatus } = await import('./listing-image-sync.server');
    return syncStatus(context.supabase, ALL_SKUS);
  });
export const startAllProductImageSync = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await staffOnly(context);
    const { startBulkSync } = await import('./listing-image-sync.server');
    return startBulkSync(context.supabase, emailOf(context.claims));
  });
export const syncAllProductImagePage = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((value) => z.object({ runId: z.string().uuid(), firmFolderId: folderId, pageToken: z.string().max(4000).nullable() }).parse(value))
  .handler(async ({ data, context }) => {
    await staffOnly(context);
    const { syncBulkPage } = await import('./listing-image-sync.server');
    return syncBulkPage(context.supabase, data);
  });
export const finishAllProductImageSync = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((value) => z.object({
    runId: z.string().uuid(), outcome: z.enum(['complete', 'cancelled', 'failed']), durationMs: count,
    totals: z.object({ skuFolders: count, added: count, updated: count, unchanged: count, missing: count, failed: count, apiRequests: count }),
  }).parse(value))
  .handler(async ({ data, context }) => {
    await staffOnly(context);
    const { finishBulkSync } = await import('./listing-image-sync.server');
    return finishBulkSync(context.supabase, data);
  });
