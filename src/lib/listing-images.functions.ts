import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { isImageTrialSku, trialFirm } from './listing-images';

const input = z.object({
  sku: z.string().max(200).refine(isImageTrialSku, 'Images trial is only available for (S) TRBCH'),
  firm: z.string().max(100).refine(value => Boolean(trialFirm(value)), 'Images trial is not set up for this firm'),
});
export const listProductImages = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((value) => input.parse(value))
  .handler(async ({ data, context }) => {
    const { data: staff, error } = await context.supabase.rpc('is_staff', { _user_id: context.userId });
    if (error || !staff) throw new Error('Your account has no access to product images');
    const { trialImageSets } = await import('./listing-images.server');
    return trialImageSets(data.firm);
  });
export const downloadProductImage = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((value) => input.extend({ id: z.string().regex(/^[\w-]+$/).max(200) }).parse(value))
  .handler(async ({ data, context }) => {
    const { data: staff, error } = await context.supabase.rpc('is_staff', { _user_id: context.userId });
    if (error || !staff) throw new Error('Your account has no access to product images');
    const { trialImageDownload } = await import('./listing-images.server');
    return trialImageDownload(data.firm, data.id);
  });
