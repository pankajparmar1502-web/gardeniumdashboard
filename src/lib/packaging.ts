import { z } from 'zod';

export const MATERIAL_KINDS = ['loose', 'bubble', 'box', 'meesho', 'flipkart'] as const;
export type MaterialKind = typeof MATERIAL_KINDS[number];
export const MATERIAL_LABELS: Record<MaterialKind, string> = { loose: 'Loose bag', bubble: 'Bubble (cm)', box: 'Box (inches)', meesho: 'Meesho bag', flipkart: 'Flipkart bag' };
export const materialSchema = z.object({ kind: z.enum(MATERIAL_KINDS), size: z.string().trim().min(1).max(80), rate: z.coerce.number().finite().min(0).max(1000000) });
export const recipeSchema = z.object({ sku: z.string().trim().min(1).max(300), items: z.array(z.object({ material_id: z.string().uuid(), quantity: z.number().finite().positive().max(1000) })).max(5) });
export type Material = z.infer<typeof materialSchema> & { id: string; updated_at?: string };
export type RecipeItem = z.infer<typeof recipeSchema>['items'][number];
export type Recipe = { sku: string; items: RecipeItem[] };

export function packagingMasterList(masters: { code: string; category: string }[]) {
  return masters.map(m => ({ sku: m.code, category: m.category })).sort((a, b) => a.sku.localeCompare(b.sku));
}

export function packagingCost(items: RecipeItem[], materials: Material[], platform: 'meesho' | 'flipkart') {
  let total = 0;
  for (const item of items) {
    const material = materials.find(m => m.id === item.material_id);
    if (!material) return null;
    if (material.kind === 'meesho' || material.kind === 'flipkart') {
      if (material.kind !== platform) continue;
    }
    // Preserve supplied rate precision until the final displayed total.
    total += Number(material.rate) * item.quantity;
  }
  return Math.round((total + Number.EPSILON) * 100) / 100;
}