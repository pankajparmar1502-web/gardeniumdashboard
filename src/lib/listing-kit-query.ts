import { queryOptions } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { listingSchema, type Listing } from './listing-kit';

const num = (v: unknown) => v === null || v === undefined ? null : Number(v);
export const listingSkusQuery = queryOptions({
  queryKey: ['sku-listings', 'skus'],
  queryFn: async () => {
    const { data, error } = await supabase.from('sku_listings').select('sku').order('sku').limit(5000);
    if (error) throw new Error(error.message);
    return new Set((data ?? []).map(r => r.sku));
  },
});
const parseListing = (data: Record<string, unknown>) => listingSchema.parse({ ...data, length_cm: num(data['length_cm']), width_cm: num(data['width_cm']), height_cm: num(data['height_cm']), weight_g: num(data['weight_g']) });
/** Every saved listing, for the pending-data column of the SKU's table; saving a listing refreshes it. */
export const allListingsQuery = queryOptions({
  queryKey: ['sku-listings', 'all'],
  queryFn: async () => {
    const out = new Map<string, Listing>();
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from('sku_listings').select('sku,product_title,description,keywords,listing_category,length_cm,width_cm,height_cm,weight_g').order('sku').range(from, from + 999);
      if (error) throw new Error(error.message);
      for (const row of data ?? []) out.set(row.sku, parseListing(row));
      if (!data || data.length < 1000) return out;
    }
  },
});
export const listingQuery = (sku: string) => queryOptions({
  queryKey: ['sku-listings', 'one', sku],
  queryFn: async (): Promise<Listing | null> => {
    const { data, error } = await supabase.from('sku_listings').select('*').eq('sku', sku).maybeSingle();
    if (error) throw new Error(error.message);
    return data ? listingSchema.parse({ ...data, length_cm: num(data.length_cm), width_cm: num(data.width_cm), height_cm: num(data.height_cm), weight_g: num(data.weight_g) }) : null;
  },
});
export async function saveListing(listing: Listing) {
  const { error } = await supabase.from('sku_listings').upsert({ ...listingSchema.parse(listing), updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}
/** Sheet imports replace only the text fields; size and weight entered by staff stay. */
export async function importListings(rows: Pick<Listing, 'sku' | 'product_title' | 'description' | 'keywords' | 'listing_category'>[]) {
  for (let i = 0; i < rows.length; i += 50) {
    const { error } = await supabase.from('sku_listings').upsert(rows.slice(i, i + 50).map(r => ({ ...r, updated_at: new Date().toISOString() })), { onConflict: 'sku' });
    if (error) throw new Error(error.message);
  }
}
