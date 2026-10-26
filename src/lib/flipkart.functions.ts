import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const saveFlipkartAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    firm_name: z.string().trim().min(1).max(100), seller_id: z.string().trim().max(100).optional(),
    app_id: z.string().trim().min(4).max(200), app_secret: z.string().trim().min(4).max(500),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (!isAdmin) throw new Error("Only administrators can save Flipkart credentials.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("flipkart_accounts").upsert({
      firm_name: data.firm_name, seller_id: data.seller_id || null, app_id: data.app_id, app_secret: data.app_secret,
      updated_at: new Date().toISOString(),
    }, { onConflict: "firm_name" });
    if (error) throw new Error("Could not save credentials.");
    return { ok: true };
  });

export const syncFlipkartCatalog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ account_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: staff } = await context.supabase.rpc("is_staff", { _user_id: context.userId });
    if (!staff) throw new Error("Only staff can sync the catalog.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getToken, fetchAllListings, FlipkartError } = await import("./flipkart.server");
    const { data: acc } = await supabaseAdmin.from("flipkart_accounts").select("id, app_id, app_secret").eq("id", data.account_id).maybeSingle();
    if (!acc) throw new Error("Account not found.");
    const mark = (patch: { last_synced_at?: string; last_sync_status: string; last_sync_error: string | null; last_sync_count?: number }) =>
      supabaseAdmin.from("flipkart_accounts").update(patch).eq("id", acc.id);
    try {
      const token = await getToken(acc.app_id, acc.app_secret);
      const listings = await fetchAllListings(token);
      // Only write after every page succeeded, so a failed sync never touches existing rows.
      const now = new Date().toISOString();
      for (let i = 0; i < listings.length; i += 500) {
        const { error } = await supabaseAdmin.from("flipkart_catalog_items")
          .upsert(listings.slice(i, i + 500).map((l) => ({ ...l, account_id: acc.id, synced_at: now })), { onConflict: "account_id,listing_id" });
        if (error) throw new Error("Saving listings failed.");
      }
      await mark({ last_synced_at: now, last_sync_status: "SUCCESS", last_sync_error: null, last_sync_count: listings.length });
      return { ok: true, count: listings.length, status: 200 };
    } catch (e) {
      const msg = (e as Error).message.slice(0, 300);
      await mark({ last_sync_status: "FAILED", last_sync_error: msg });
      return { ok: false, count: 0, status: e instanceof FlipkartError ? e.status : 500, error: msg };
    }
  });
