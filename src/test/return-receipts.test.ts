import { describe, expect, it } from 'vitest';
import { receivedInRange, receiptSkuStats, receiptTimestamp } from '@/lib/return-receipts';
const orders = [{ id: 'old', sku: 'MASTER', marketplace: 'Meesho', day: '2026-11-10' }];
describe('physical parcel receipt dates', () => {
  it('counts todays received parcel despite an older dispatch', () => {
    const rows = receiptSkuStats(orders, [{ order_id: 'old', returned_at: '2026-11-21T04:00:00Z' }], s => s, '2026-11-21', '2026-11-21');
    expect(rows[0]?.r['All']).toEqual([0, 1]);
    expect(rows[0]?.r['Meesho']).toEqual([0, 1]);
  });
  it('keeps yesterday received parcels out of today', () => {
    expect(receiptSkuStats(orders, [{ order_id: 'old', returned_at: '2026-11-20T04:00:00Z' }], s => s, '2026-11-21', '2026-11-21')).toEqual([]);
    expect(receivedInRange({ returned_at: '2026-11-20T04:00:00Z' }, '2026-11-20', '2026-11-20')).toBe(true);
  });
  it('uses IST at the midnight boundary', () => {
    expect(receivedInRange({ returned_at: '2026-11-20T19:00:00Z' }, '2026-11-21', '2026-11-21')).toBe(true);
  });
  it('excludes undone returns', () => {
    expect(receivedInRange({ returned_at: '2026-11-21T04:00:00Z', restored_at: '2026-11-21T05:00:00Z' }, '2026-11-21', '2026-11-21')).toBe(false);
  });
  it('stores the chosen physical receipt date and rejects future or invalid dates', () => {
    const now = new Date('2026-11-21T04:00:00Z');
    expect(receiptTimestamp('2026-11-20', now)).toBe('2026-11-20T06:30:00.000Z');
    expect(receiptTimestamp('2026-11-21', now)).toBe(now.toISOString());
    expect(() => receiptTimestamp('2026-11-22', now)).toThrow();
    expect(() => receiptTimestamp('2026-02-30', now)).toThrow();
  });
});