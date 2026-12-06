import { queryOptions } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { recipeSchema, type Material } from './packaging';
import { categoryMarginSchema, categoryMargins, pricingInputSchema, pricingSources, type PricingInput } from './sku-pricing';

async function pages<T>(read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await read(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

export const skuPricingQuery = queryOptions({
  queryKey: ['sku-pricing'],
  queryFn: async () => {
    const [masters, inputs, recipes, materials, mappings, orders, labels, returns, exclusions, settlements, margins] = await Promise.all([
      pages((a, b) => supabase.from('master_skus').select('code,category,shop_only').order('code').range(a, b)),
      pages((a, b) => supabase.from('sku_pricing').select('*').order('sku').range(a, b)),
      pages((a, b) => supabase.from('packaging_recipes').select('sku,items').order('sku').range(a, b)),
      pages((a, b) => supabase.from('packaging_materials').select('*').order('id').range(a, b)),
      pages((a, b) => supabase.from('sku_mappings').select('raw_sku,master_code').order('raw_sku').range(a, b)),
      pages((a, b) => supabase.from('orders').select('id,order_number,awb,marketplace,firm,sku,drive_path,drive_year,drive_month,drive_platform').order('id').range(a, b)),
      pages((a, b) => supabase.from('order_parcel_labels').select('order_number,awb,platform,firm,sku').order('id').range(a, b)),
      pages((a, b) => supabase.from('order_returns').select('order_id,awb,return_type,restored_at').is('restored_at', null).order('id').range(a, b)),
      pages((a, b) => supabase.from('order_exclusions').select('order_id').is('restored_at', null).order('id').range(a, b)),
      pages((a, b) => supabase.from('settlement_lines').select('id,ref,sku,platform,firm,return_charges,settlement,status').eq('kind', 'order').order('id').range(a, b)),
      pages((a, b) => supabase.from('category_margins').select('category,margin_percent,mapping_margin_percent').order('category').range(a, b)),
    ]);
    return {
      masters,
      inputs: new Map(inputs.map(r => [r.sku, pricingInputSchema.parse({ ...r, purchase_cost: Number(r.purchase_cost), gst_percent: Number(r.gst_percent), fixed_cost: Number(r.fixed_cost), transport_cost: Number(r.transport_cost), purchase_rate_per_kg: r.purchase_rate_per_kg === null ? null : Number(r.purchase_rate_per_kg) })])),
      recipes: new Map(recipes.map(r => [r.sku, recipeSchema.parse(r)])),
      materials: materials as Material[],
      categoryMargins: categoryMargins(margins),
      sources: pricingSources(masters, mappings, orders, labels, returns, new Set(exclusions.flatMap(r => r.order_id ? [r.order_id] : [])), settlements),
    };
  },
});

/** Saves one pack together with the other packs of the same product in a single write, so a product never ends up half updated. */
export async function saveSkuPricingAll(inputs: PricingInput[]) {
  const validated = inputs.map(i => pricingInputSchema.parse(i));
  const { error } = await supabase.from('sku_pricing').upsert(validated);
  if (error) throw new Error(error.message);
}
export async function saveDefaultSkuPricing(inputs: PricingInput[]) {
  const validated = inputs.map(i => pricingInputSchema.parse(i));
  // Never overwrite a row someone saved meanwhile.
  const { error } = await supabase.from('sku_pricing').upsert(validated, { onConflict: 'sku', ignoreDuplicates: true });
  if (error) throw new Error(error.message);
}
/** Saves a category's margins and puts the business margin on every priced SKU of that category in one database step; returns how many SKUs changed. */
export async function applyCategoryMargin(input: { category: string; margin_percent: number; mapping_margin_percent: number }) {
  const v = categoryMarginSchema.parse(input);
  const { data, error } = await supabase.rpc('apply_category_margin', { _category: v.category, _margin: v.margin_percent, _mapping_margin: v.mapping_margin_percent });
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}
