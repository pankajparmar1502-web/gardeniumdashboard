import { describe, expect, it } from 'vitest';
import { csvExclusionFields, csvOrderRows, csvReturnFields, isDispatchedStatus, parseFlipkartOrderCsv, parseMeeshoOrderCsv } from '@/lib/order-csv';
import { returnDatePending } from '@/lib/returns';
import { dispatchDate } from '@/lib/dispatch-report';

function required<T>(value: T | undefined): T { if (value === undefined) throw new Error('Missing fixture'); return value; }

const head = 'Reason for Credit Entry,Sub Order No,Catalog ID,Order Date,Order source,Customer State,Product Name,SKU,Size,Quantity,Supplier Listed Price (Incl. GST + Commission),Supplier Discounted Price (Incl GST and Commision),Packet Id';
const csv = [head,
  'DELIVERED,111_1,1,2026-09-01,,West Bengal,"LECA Balls 900g, premium",(M) LEKA 0.9*,Free Size,2,124.0,120.5,NP1',
  'RTO_COMPLETE,222_1,1,2026-09-30,,Gujarat,Seeds,(S) TVR,Free Size,1,45.0,45.0,',
  'CANCELLED,333_1,1,2026-09-02,,Gujarat,Seeds,(S) TVR,Free Size,1,45.0,45.0,',
  'LOST,444_1,1,2026-09-03,,Delhi,Seeds,(S) TVR,Free Size,1,45.0,45.0,NP4',
  'DELIVERED,111_1,1,2026-09-01,,West Bengal,Repeat,(M) LEKA 0.9*,Free Size,2,124.0,120.5,NP1',
].join('\n');
describe('monthly Meesho order CSV', () => {
  it('imports delivered, RTO and lost parcels; cancelled rows are retained but not counted as dispatched', () => {
    expect(['DELIVERED', 'RTO_COMPLETE', 'LOST', 'DOOR_STEP_EXCHANGED'].every(isDispatchedStatus)).toBe(true);
    expect(['CANCELLED', 'PENDING', 'READY_TO_SHIP', 'HOLD', ''].some(isDispatchedStatus)).toBe(false);
    const p = parseMeeshoOrderCsv(csv);
    expect(p.orders.map(o => o.order_number)).toEqual(['111_1', '222_1', '333_1', '444_1']);
    expect(p.statusCounts).toEqual({ DELIVERED: 2, RTO_COMPLETE: 1, CANCELLED: 1, LOST: 1 });
    expect(p.duplicates).toBe(1);
    expect([p.from, p.to]).toEqual(['2026-09-01', '2026-09-30']);
    expect(p.orders[0]).toMatchObject({ product: 'LECA Balls 900g, premium', quantity: 2, amount: 241, awb: 'NP1', state: 'West Bengal' });
    expect(p.orders[1]?.awb).toBeNull();
  });
  it('uses the order date as the dispatch date for the chosen firm', () => {
    const [row] = csvOrderRows(parseMeeshoOrderCsv(csv).orders, { marketplace: 'Meesho', firm: 'Baghban Mart', filename: 'sep.csv', source_file_id: 'f' });
    if (!row) throw new Error('Order missing');
    expect(row).toMatchObject({ marketplace: 'Meesho', firm: 'Baghban Mart', seller_gstin: '24DHKPP2245A1ZO', drive_year: '2026', drive_month: 'September', drive_platform: 'Meesho' });
    expect(dispatchDate({ id: '1', ...row })).toBe('2026-09-01');
  });
  it('rejects a file without the Meesho order columns', () => {
    expect(parseMeeshoOrderCsv('a,b\n1,2').errors[0]).toContain('Sub Order No');
  });
  it('takes RTO rows as RTO returns held on the dispatch date with the date pending', () => {
    const p = parseMeeshoOrderCsv(csv);
    expect(p.returns).toBe(1);
    expect(p.orders.map(o => o.ret?.type ?? null)).toEqual([null, 'RTO', null, null]);
    const fields = csvReturnFields(required(p.orders[1]));
    expect(fields).toMatchObject({ return_type: 'RTO', returned_at: '2026-09-30T12:00:00+05:30' });
    expect(returnDatePending(fields ?? { remark: null })).toBe(true);
    expect(csvReturnFields(required(p.orders[0]))).toBeNull();
  });
});

const fkHead = 'order_item_id,order_id,order_date,order_item_status,sku,product_title,quantity,delivery_tracking_id,order_return_approval_date,return_reason,return_sub_reason,dispatched_date,order_delivery_date';
const fk = [fkHead,
  'OI:1,OD1,2026-09-05 18:00:04,DELIVERED,"""SKU:foam sprayer""","""Sprayer 2 L""",1,DTr:FMPC1,,,,2026-09-06,2026-09-10',
  'OI:2,OD2,2026-09-05 12:06:16,RETURNED,"""SKU:1.5 LTR """,Bottle,2,DTr:FMPC2,2026-09-17 07:46:07,CUSTOMER_REMORSE,CUSTOMER_DOES_NOT_WANT,2026-09-06,2026-09-13',
  'OI:3,OD3,2026-09-08 10:00:00,RETURNED,"""SKU:TVR""",Seeds,1,DTr:FMPC3,2026-09-11 22:08:15,Uncontrollable Factors,Uncontrollable Factors,2026-09-09,',
  'OI:4,OD4,2026-09-06 11:15:14,CANCELLED,"""SKU:TVR""",Seeds,1,,,,,,',
  'OI:5,OD1,2026-09-05 18:00:04,DELIVERED,"""SKU:TVR""",Seeds,1,DTr:FMPC1,,,,2026-09-06,2026-09-10',
].join('\n');
describe('monthly Flipkart order file', () => {
  it('imports dispatched rows on their dispatched date with clean SKU and tracking ID; cancelled rows are retained without a dispatch date', () => {
    const p = parseFlipkartOrderCsv(fk);
    expect(p.errors).toEqual([]);
    expect(p.orders.map(o => [o.order_number, o.sku, o.awb, o.quantity, o.dispatch_date])).toEqual([['OD1', 'foam sprayer', 'FMPC1', 1, '2026-09-06'], ['OD2', '1.5 LTR', 'FMPC2', 2, '2026-09-06'], ['OD3', 'TVR', 'FMPC3', 1, '2026-09-09'], ['OD4', 'TVR', null, 1, '']]);
    expect(p.statusCounts).toEqual({ DELIVERED: 2, RETURNED: 2, CANCELLED: 1 });
    expect(p.importedCounts).toEqual({ DELIVERED: 1, RETURNED: 2, CANCELLED: 1 });
    expect(p.duplicates).toBe(1);
    const [row] = csvOrderRows(p.orders, { marketplace: 'Flipkart', firm: 'Krishivanta', filename: 'sep.xlsx', source_file_id: 'f' });
    if (!row) throw new Error('Order missing');
    expect(row).toMatchObject({ marketplace: 'Flipkart', drive_platform: 'Flipkart', firm: 'Krishivanta', amount: null });
    expect(dispatchDate({ id: '1', ...row })).toBe('2026-09-06');
  });
  it('delivered-then-returned is a customer return, never-delivered is RTO, both on the file return date', () => {
    const p = parseFlipkartOrderCsv(fk);
    expect(csvReturnFields(required(p.orders[0]))).toBeNull();
    expect(csvReturnFields(required(p.orders[1]))).toEqual({ return_type: 'CUSTOMER_RETURN', reason: 'None', condition: null, remark: 'CUSTOMER_REMORSE / CUSTOMER_DOES_NOT_WANT', returned_at: '2026-09-17T12:00:00+05:30' });
    expect(csvReturnFields(required(p.orders[2]))).toMatchObject({ return_type: 'RTO', remark: 'Uncontrollable Factors', returned_at: '2026-09-11T12:00:00+05:30' });
  });
  it('rejects a file without the Flipkart order columns', () => {
    expect(parseFlipkartOrderCsv(csv).errors[0]).toContain('order_item_status');
  });
});

 describe('monthly cancelled orders', () => {
  for (const [platform, text, parse] of [['Meesho', csv, parseMeeshoOrderCsv], ['Flipkart', fk, parseFlipkartOrderCsv]] as const) {
    it(`${platform} imports cancellation into exclusions without dispatch provenance or returns`, () => {
      const parsed = parse(text);
      expect(parsed.cancelled).toBe(1);
      expect(parsed.dispatched).toBe(3);
      const cancelled = parsed.orders.find(o => o.status === 'CANCELLED');
      if (!cancelled) throw new Error('Cancelled order missing');
      expect(csvExclusionFields(cancelled)).toEqual({ reason: 'Cancelled by customer / marketplace', remark: 'Monthly order file: CANCELLED', created_at: `${cancelled.order_date}T12:00:00+05:30` });
      expect(csvReturnFields(cancelled)).toBeNull();
      const [row] = csvOrderRows([cancelled], { marketplace: platform, firm: 'Krishivanta', filename: 'month.csv', source_file_id: 'f' });
      if (!row) throw new Error('Order missing');
      expect(row.drive_path).toBeNull();
      expect(dispatchDate({ id: 'cancelled', ...row })).toBeNull();
    });
    it(`${platform} accepts a cancellation-only file`, () => {
      const lines = text.split('\n');
      const parsed = parse([lines[0], ...lines.slice(1).filter(l => l.includes('CANCELLED'))].join('\n'));
      expect(parsed.errors).toEqual([]);
      expect(parsed.orders).toHaveLength(1);
      expect(parsed.cancelled).toBe(1);
      expect(parsed.dispatched).toBe(0);
      expect(parsed.from).toBeNull();
    });
  }
});
