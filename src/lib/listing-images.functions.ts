import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { isImageTrialSku } from './listing-images';

const input = z.object({ sku: z.string().max(200).refine(isImageTrialSku, 'Images trial is only available for (S) TRBCH') });
export const listProductImages = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((value) => input.parse(value))
  .handler(async ({ context }) => {
    const { data: staff, error } = await context.supabase.rpc('is_staff', { _user_id: context.userId });
    if (error || !staff) throw new Error('Your account has no access to product images');
    const { trialImages } = await import('./listing-images.server');
    return trialImages();
  });
export const downloadProductImage = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((value) => input.extend({ id: z.string().regex(/^[\w-]+$/).max(200) }).parse(value))
  .handler(async ({ data, context }) => {
    const { data: staff, error } = await context.supabase.rpc('is_staff', { _user_id: context.userId });
    if (error || !staff) throw new Error('Your account has no access to product images');
    const { trialImageDownload } = await import('./listing-images.server');
    return trialImageDownload(data.id);
  });