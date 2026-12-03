import { describe, expect, it } from 'vitest';
import { sortSkuRows } from '@/lib/sku-sort';
import { skuTax } from '@/lib/sku-pricing';

const rows = [{ sku: 'B', orders: 5, avg: 90 }, { sku: 'A', orders: 20, avg: 40 }, { sku: 'C', orders: 5, avg: 120 }];
const sorted = (sort: Parameters<typeof sortSkuRows>[1]) => sortSkuRows(rows, sort, r => r.orders, r => r.avg, r => r.sku).map(r => r.sku);
describe('SKU table sorting', () => {
  it('orders by number of orders, high to low and low to high', () => {
    expect(sorted('orders-high')).toEqual(['A', 'B', 'C']);
    expect(sorted('orders-low')).toEqual(['B', 'C', 'A']);
  });
  it('orders by the table value, high to low and low to high', () => {
    expect(sorted('value-high')).toEqual(['C', 'B', 'A']);
    expect(sorted('value-low')).toEqual(['A', 'B', 'C']);
  });
});
describe('Listing Kit tax', () => {
  it('uses the category rule until pricing is saved', () => {
    expect(skuTax(undefined, 'Plants')).toEqual({ hsn: '0602', gst: 0 });
    expect(skuTax(undefined, 'Seeds')).toEqual({ hsn: '1209', gst: 0 });
    expect(skuTax(undefined, 'Tools')).toEqual({ hsn: null, gst: null });
  });
  it('uses the HSN code and GST % saved in Finance pricing', () => {
    expect(skuTax({ sku: '(C) PROGAN', purchase_cost: 55, hsn_code: '38089390', gst_percent: 18, fixed_cost: 10, transport_cost: 1 }, 'Chemicals')).toEqual({ hsn: '38089390', gst: 18 });
  });
});
