import { describe, it, expect } from 'vitest';
import { packagingCost, packagingMasterList, materialSchema, recipeSchema, type Material } from '@/lib/packaging';

const materials: Material[] = [
  { id: 'loose', kind: 'loose', size: '5*6', rate: 0.9174311927 },
  { id: 'bubble', kind: 'bubble', size: '25*25', rate: 0.53125 },
  { id: 'box', kind: 'box', size: '5*3*3', rate: 2 },
  { id: 'meesho', kind: 'meesho', size: 'M1', rate: 1.05 },
  { id: 'flipkart', kind: 'flipkart', size: 'F0', rate: 1 },
];
describe('manual packaging costs', () => {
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
  it('rejects negative rates and invalid quantities', () => {
    expect(materialSchema.safeParse({ kind: 'box', size: '5*3*3', rate: -2 }).success).toBe(false);
    expect(recipeSchema.safeParse({ sku: 'TEST', items: [{ material_id: '0cba9b4b-f034-47eb-a6a0-9fb0c507c942', quantity: 0 }] }).success).toBe(false);
  });
});