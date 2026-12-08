import { describe, it, expect } from 'vitest';
import { DEFAULT_BUBBLE_ROLL, materialUsageCost, materialUnitRate, packagingCost, packagingMasterList, materialSchema, recipeSchema, type Material } from '@/lib/packaging';

const materials: Material[] = [
  { id: 'loose', kind: 'loose', size: '5*6', rate: 0.9174311927 },
  { id: 'bubble', kind: 'bubble', size: '25*25', rate: 0.53125 },
  { id: 'box', kind: 'box', size: '5*3*3', rate: 2 },
  { id: 'meesho', kind: 'meesho', size: 'M1', rate: 1.05 },
  { id: 'flipkart', kind: 'flipkart', size: 'F0', rate: 1 },
];
describe('manual packaging costs', () => {
  it('accepts named tapes at an editable per-unit rate', () => {
    expect(materialSchema.safeParse({ kind: 'tape', size: 'Brown Tape', rate: 2, pricing_mode: 'unit' }).success).toBe(true);
    expect(materialSchema.safeParse({ kind: 'tape', size: 'Brown Tape', rate: -1, pricing_mode: 'unit' }).success).toBe(false);
  });
  it('charges only selected tape quantities on both marketplaces', () => {
    const tapes: Material[] = [{ id: 'brown', kind: 'tape', size: 'Brown', rate: 2 }, { id: 'clear', kind: 'tape', size: 'Transparent', rate: 5 }];
    expect(packagingCost([{ material_id: 'brown', quantity: 3 }], tapes, 'meesho')).toBe(6);
    expect(packagingCost([{ material_id: 'brown', quantity: 3 }], tapes, 'flipkart')).toBe(6);
    expect(packagingCost([], tapes, 'flipkart')).toBe(0);
  });
  it('adds multiple loose bag sizes and quantities to combo packaging', () => {
    const bags: Material[] = [{ id: 'a', kind: 'loose', size: '5*6', rate: 1 }, { id: 'b', kind: 'loose', size: '7*10', rate: 2 }];
    expect(packagingCost([{ material_id: 'a', quantity: 2 }, { material_id: 'b', quantity: 3 }], bags, 'meesho')).toBe(8);
    expect(recipeSchema.safeParse({ sku: 'COMBO', items: Array.from({ length: 6 }, (_, i) => ({ material_id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, quantity: 1 })) }).success).toBe(true);
  });
  it('derives the supplied 5*6 bag cost from ₹200 and 218 pieces per KG', () => {
    expect(materialUnitRate({ id: 'kg', kind: 'loose', size: '5*6', rate: 0, pricing_mode: 'kg', purchase_price: 200, pieces_per_kg: 218 })).toBeCloseTo(0.9174311927);
  });
  it('derives the supplied 4*5 bag cost from ₹220 and 393 pieces per KG', () => {
    expect(materialUnitRate({ id: 'kg', kind: 'loose', size: '4*5', rate: 0, pricing_mode: 'kg', purchase_price: 220, pieces_per_kg: 393 })).toBeCloseTo(0.5597964377);
  });
  it('defaults the roll to 100 cm wide and 100 m long', () => {
    expect(DEFAULT_BUBBLE_ROLL).toEqual({ widthCm: 100, lengthM: 100 });
  });
  it('accepts arbitrary bubble variant names with roll pricing', () => {
    expect(materialSchema.safeParse({ kind: 'bubble', size: '5 KG Heavy', rate: 0, pricing_mode: 'roll', purchase_price: 450, roll_width_cm: 100, roll_length_m: 100 }).success).toBe(true);
  });
  it('uses 1,000,000 cm² for a 100m by 1m roll and multiplies layers', () => {
    const roll: Material = { id: 'roll', kind: 'bubble', size: 'Standard', rate: 0, pricing_mode: 'roll', purchase_price: 450, roll_width_cm: DEFAULT_BUBBLE_ROLL.widthCm, roll_length_m: DEFAULT_BUBBLE_ROLL.lengthM };
    expect(materialUnitRate(roll)).toBeCloseTo(0.00045);
    expect(materialUsageCost({ material_id: 'roll', width_cm: 30, length_cm: 40, quantity: 1 }, roll)).toBeCloseTo(0.54);
    expect(packagingCost([{ material_id: 'roll', width_cm: 30, length_cm: 40, quantity: 2 }], [roll], 'meesho')).toBe(1.08);
  });
  it('charges Printing Label plus Review Card plus Thank You Card once each, not again via recipes', () => {
    const printing: Material[] = [{ id: 'label', kind: 'printing', size: 'Printing Label', rate: 0, pricing_mode: 'kg', purchase_price: 165, pieces_per_kg: 500 }, { id: 'review', kind: 'printing', size: 'REVIEW CARD', rate: 0.3 }, { id: 'thanks', kind: 'printing', size: 'Thank You Card', rate: 0.2 }];
    expect(packagingCost([], printing, 'meesho')).toBe(0.83);
    expect(packagingCost([{ material_id: 'review', quantity: 3 }], printing, 'flipkart')).toBe(0.83);
    expect(packagingCost([], printing.slice(0, 2), 'flipkart')).toBe(0.63);
  });
  it('prorates bubble cuts by roll area and cut count', () => {
    const roll: Material = { id: 'roll', kind: 'bubble', size: '3.5', rate: 0, pricing_mode: 'roll', purchase_price: 1000, roll_width_cm: 100, roll_length_m: 100 };
    expect(packagingCost([{ material_id: 'roll', width_cm: 25, length_cm: 40, quantity: 2 }], [roll], 'meesho')).toBe(2);
    expect(packagingCost([{ material_id: 'roll', width_cm: 25, length_cm: 40, quantity: 2 }], [{ ...roll, purchase_price: 1500 }], 'meesho')).toBe(3);
  });
  it('does not invent cut dimensions or accept zero KG count', () => {
    expect(packagingCost([{ material_id: 'roll', quantity: 1 }], [{ id: 'roll', kind: 'bubble', size: '4.5', rate: 0, pricing_mode: 'roll', purchase_price: 500, roll_width_cm: 100, roll_length_m: 50 }], 'meesho')).toBeNull();
    expect(materialSchema.safeParse({ kind: 'loose', size: '5*6', rate: 0, pricing_mode: 'kg', purchase_price: 200, pieces_per_kg: 0 }).success).toBe(false);
  });
  it('lists only master SKUs without introducing raw SKU variants', () => {
    const masters = [{ code: '(T) SICKLE', category: 'Tools' }];
    expect(packagingMasterList(masters)).toEqual([{ sku: '(T) SICKLE', category: 'Tools' }]);
  });
  const items = materials.map(m => ({ material_id: m.id, quantity: 1 }));
  it('calculates Meesho with common materials and M1, not F0', () => {
    expect(packagingCost(items, materials, 'meesho')).toBe(4.5);
  });
  it('calculates Flipkart with common materials and F0, not M1', () => {
    expect(packagingCost(items, materials, 'flipkart')).toBe(4.45);
  });
  it('uses updated rates for existing manual recipes', () => {
    expect(packagingCost(items, materials.map(m => m.kind === 'box' ? { ...m, rate: 4 } : m), 'meesho')).toBe(6.5);
  });
  it('multiplies selected quantities before rounding', () => {
    expect(packagingCost([{ material_id: 'bubble', quantity: 2 }], materials, 'meesho')).toBe(1.06);
  });
  it('does not invent material use for unconfigured SKUs', () => {
    expect(packagingCost([], materials, 'meesho')).toBe(0);
  });
  it('printing label costs roll price ÷ 500 labels and is added once to every order', () => {
    const label: Material = { id: 'label', kind: 'printing', size: 'Printing Label', rate: 0, pricing_mode: 'kg', purchase_price: 250, pieces_per_kg: 500 };
    expect(materialUnitRate(label)).toBe(0.5);
    expect(packagingCost([], [...materials, label], 'meesho')).toBe(0.5);
    expect(packagingCost(items, [...materials, label], 'meesho')).toBe(5);
    expect(packagingCost([...items, { material_id: 'label', quantity: 3 }], [...materials, label], 'flipkart')).toBe(4.95);
    expect(materialSchema.safeParse({ kind: 'printing', size: 'Printing Label', rate: 0, pricing_mode: 'kg', purchase_price: 250, pieces_per_kg: 500 }).success).toBe(true);
  });
  it('rejects negative rates and invalid quantities', () => {
    expect(materialSchema.safeParse({ kind: 'box', size: '5*3*3', rate: -2 }).success).toBe(false);
    expect(recipeSchema.safeParse({ sku: 'TEST', items: [{ material_id: '0cba9b4b-f034-47eb-a6a0-9fb0c507c942', quantity: 0 }] }).success).toBe(false);
  });
});