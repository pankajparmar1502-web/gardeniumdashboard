import { expect, it } from 'vitest';
import { materialSchema, materialUnitRate } from '@/lib/packaging';

it('stores marketplace bag dimensions separately from M/F number without altering cost', () => {
  const m = materialSchema.parse({ kind: 'meesho', size: 'M1', bag_size: '10 × 14 inches', rate: 1.05 });
  expect(m.size).toBe('M1');
  expect(m.bag_size).toBe('10 × 14 inches');
  expect(materialUnitRate({ ...m, id: 'm' })).toBe(1.05);
  const f = materialSchema.parse({ kind: 'flipkart', size: 'F0', bag_size: null, rate: 1 });
  expect(f.size).toBe('F0');
  expect(f.bag_size).toBeNull();
});