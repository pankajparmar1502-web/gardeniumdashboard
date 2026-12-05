import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { assistantInputSchema } from './assistant';
import { istDate } from './dashboard-stats';
import { runAssistantStep } from './assistant.server';

/** Staff only. The model gets only what the caller's own browser read under their permissions. */
export const assistantStep = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => assistantInputSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { data: staff, error } = await context.supabase.rpc('is_staff', { _user_id: context.userId });
    if (error || !staff) throw new Error('Your account has no access to the assistant');
    return runAssistantStep(data.items, istDate(new Date().toISOString()) ?? '');
  });
