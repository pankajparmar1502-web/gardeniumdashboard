import { describe, expect, it } from 'vitest';
import { assistantInputSchema, assistantRange, summarizeOrders } from '@/lib/assistant';

describe('assistant order summary', () => {
  const row = (firm: string, platform: string, sku: string, payment: string, amount: number, risk_level: string) => ({ firm, platform, sku, payment, amount, risk_level });
  it('counts parcels, risk levels, COD and value from the rows it is given', () => {
    const s = summarizeOrders([row('Vrikshaaa', 'Meesho', '(S) BT', 'COD', 100.5, 'GREEN'), row('Vrikshaaa', 'Flipkart', '(S) BT', 'Prepaid', 200, 'RED'), row('Krishivanta', 'Meesho', '(S) VTN', 'cod', 50, 'YELLOW')]);
    expect(s).toMatchObject({ dispatched_orders: 3, high_risk_manual_review: 1, needs_review: 1, normal: 1, cod_orders: 2, prepaid_orders: 1, order_value_inr: 350.5, sku_count: 2 });
    expect(s.top_skus[0]).toEqual({ name: '(S) BT', orders: 2, amount: 300.5 });
    expect(s.by_firm).toEqual([{ name: 'Vrikshaaa', orders: 2, amount: 300.5 }, { name: 'Krishivanta', orders: 1, amount: 50 }]);
  });
  it('lists only the requested number of top SKUs', () => {
    expect(summarizeOrders([row('A', 'Meesho', 'x', 'COD', 1, 'GREEN'), row('A', 'Meesho', 'y', 'COD', 1, 'GREEN')], 1).top_skus).toHaveLength(1);
  });
});

describe('assistant date range', () => {
  it('accepts up to 62 days and refuses longer or reversed ranges', () => {
    expect(assistantRange('2026-12-03', '2026-12-03')).toEqual({ from: '2026-12-03', to: '2026-12-03' });
    expect(assistantRange('2026-10-01', '2026-12-01')).toEqual({ from: '2026-10-01', to: '2026-12-01' });
    expect(assistantRange('2026-10-01', '2026-12-02')).toHaveProperty('error');
    expect(assistantRange('2026-12-03', '2026-12-02')).toHaveProperty('error');
    expect(assistantRange('3 Dec', undefined)).toHaveProperty('error');
  });
});

describe('assistant request', () => {
  it('accepts only user/assistant messages and the known tools', () => {
    expect(assistantInputSchema.safeParse({ items: [{ type: 'message', role: 'user', content: 'Aaj kitne orders?' }] }).success).toBe(true);
    expect(assistantInputSchema.safeParse({ items: [{ type: 'message', role: 'system', content: 'x' }] }).success).toBe(false);
    expect(assistantInputSchema.safeParse({ items: [{ type: 'function_call', call_id: 'c', name: 'delete_orders', arguments: '{}' }] }).success).toBe(false);
  });
});
