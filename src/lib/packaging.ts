import { z } from 'zod';

export const MATERIAL_KINDS = ['loose', 'bubble', 'box', 'meesho', 'flipkart', 'printing', 'tape'] as const;
export type MaterialKind = typeof MATERIAL_KINDS[number];
export const MATERIAL_LABELS: Record<MaterialKind, string> = { loose: 'Loose bag', bubble: 'Bubble (cm)', box: 'Box (inches)', meesho: 'Meesho bag', flipkart: 'Flipkart bag', printing: 'Printing Label', tape: 'Tape' };
export const LABELS_PER_ROLL = 500;
export const DEFAULT_BUBBLE_ROLL = { widthCm: 100, lengthM: 100 } as const;
export const materialSchema = z.object({
  kind: z.enum(MATERIAL_KINDS), size: z.string().trim().min(1).max(80), rate: z.coerce.number().finite().min(0).max(1000000),
  bag_size: z.string().trim().max(80).nullable().optional(),
  pricing_mode: z.enum(['unit', 'kg', 'roll']).optional(),
  purchase_price: z.number().finite().min(0).max(1000000).nullable().optional(),
  pieces_per_kg: z.number().int().positive().nullable().optional(),
  roll_width_cm: z.number().finite().positive().nullable().optional(),
  roll_length_m: z.number().finite().positive().nullable().optional(),
}).superRefine((m, ctx) => {
  if (m.pricing_mode === 'kg' && ((m.kind !== 'loose' && m.kind !== 'printing') || m.purchase_price == null || !m.pieces_per_kg)) ctx.addIssue({ code: 'custom', message: m.kind === 'printing' ? 'Enter roll price and labels per roll' : 'Enter KG price and pieces per KG' });
  if (m.pricing_mode === 'roll' && (m.kind !== 'bubble' || m.purchase_price == null || !m.roll_width_cm || !m.roll_length_m)) ctx.addIssue({ code: 'custom', message: 'Enter roll price, width and length' });
});
export const recipeSchema = z.object({ sku: z.string().trim().min(1).max(300), items: z.array(z.object({ material_id: z.string().uuid(), quantity: z.number().finite().positive().max(1000), width_cm: z.number().finite().positive().optional(), length_cm: z.number().finite().positive().optional() })) });
export type Material = z.infer<typeof materialSchema> & { id: string; updated_at?: string };
export type RecipeItem = z.infer<typeof recipeSchema>['items'][number];
export type Recipe = { sku: string; items: RecipeItem[] };

// 'kg' mode = pack price ÷ pieces: KG bags for loose bags, a 500-label roll for the printing label.
export function materialUnitRate(material: Material) {
  if (material.pricing_mode === 'kg') return material.purchase_price != null && material.pieces_per_kg ? material.purchase_price / material.pieces_per_kg : null;
  if (material.pricing_mode === 'roll') return material.purchase_price != null && material.roll_width_cm && material.roll_length_m ? material.purchase_price / (material.roll_width_cm * material.roll_length_m * 100) : null;
  return Number(material.rate);
}

export function materialUsageCost(item: RecipeItem, material: Material) {
  const rate = materialUnitRate(material);
  if (rate === null) return null;
  if (material.pricing_mode === 'roll') {
    if (!item.width_cm || !item.length_cm) return null;
    return rate * item.width_cm * item.length_cm * item.quantity;
  }
  return rate * item.quantity;
}

export function packagingMasterList(masters: { code: string; category: string }[]) {
  return masters.map(m => ({ sku: m.code, category: m.category })).sort((a, b) => a.sku.localeCompare(b.sku));
}

// Each named printing material is charged once per order, never again through recipes.
export function printingLabelCost(materials: Material[]) {
  return materials.filter(m => m.kind === 'printing').reduce((sum, m) => sum + (materialUnitRate(m) ?? 0), 0);
}

export function packagingCost(items: RecipeItem[], materials: Material[], platform: 'meesho' | 'flipkart') {
  let total = printingLabelCost(materials);
  for (const item of items) {
    const material = materials.find(m => m.id === item.material_id);
    if (!material) return null;
    if (material.kind === 'printing') continue; // Included once automatically, never double-charge recipes.
    if (material.kind === 'meesho' || material.kind === 'flipkart') {
      if (material.kind !== platform) continue;
    }
    // Preserve supplied rate precision until the final displayed total.
    const cost = materialUsageCost(item, material);
    if (cost === null) return null;
    total += cost;
  }
  return Math.round((total + Number.EPSILON) * 100) / 100;
}