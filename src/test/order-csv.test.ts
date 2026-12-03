import { describe, expect, it } from 'vitest';
import { csvOrderRows, isDispatchedStatus, parseMeeshoOrderCsv } from '@/lib/order-csv';
import { dispatchDate } from '@/lib/dispatch-report';

const head = 'Reason for Credit Entry,Sub Order No,Catalog ID,Order Date,Order source,Customer State,Product Name,SKU,Size,Quantity,Supplier Listed Price (Incl. GST + Commission),Supplier Discounted Price (Incl GST and Commision),Packet Id';
const csv = [head,
  'DELIVERED,111_1,1,2026-09-01,,West Bengal,"LECA Balls 900g, premium",(M) LEKA 0.9*,Free Size,2,124.0,120.5,NP1',
  'RTO_COMPLETE,222_1,1,2026-09-30,,Gujarat,Seeds,(S) TVR,Free Size,1,45.0,45.0,',
  'CANCELLED,333_1,1,2026-09-02,,Gujarat,Seeds,(S) TVR,Free Size,1,45.0,45.0,',
  'LOST,444_1,1,2026-09-03,,Delhi,Seeds,(S) TVR,Free Size,1,45.0,45.0,NP4',
  'DELIVERED,111_1,1,2026-09-01,,West Bengal,Repeat,(M) LEKA 0.9*,Free Size,2,124.0,120.5,NP1',
].join('\n');
describe('monthly Meesho order CSV', () => {
  it('imports delivered, RTO and lost parcels; cancelled and not-yet-shipped rows are skipped', () => {
    expect(['DELIVERED', 'RTO_COMPLETE', 'LOST', 'DOOR_STEP_EXCHANGED'].every(isDispatchedStatus)).toBe(true);
    expect(['CANCELLED', 'PENDING', 'READY_TO_SHIP', 'HOLD', ''].some(isDispatchedStatus)).toBe(false);
    const p = parseMeeshoOrderCsv(csv);
    expect(p.orders.map(o => o.order_number)).toEqual(['111_1', '222_1', '444_1']);
    expect(p.statusCounts).toEqual({ DELIVERED: 2, RTO_COMPLETE: 1, CANCELLED: 1, LOST: 1 });
    expect(p.duplicates).toBe(1);
    expect([p.from, p.to]).toEqual(['2026-09-01', '2026-09-30']);
    expect(p.orders[0]).toMatchObject({ product: 'LECA Balls 900g, premium', quantity: 2, amount: 241, awb: 'NP1', state: 'West Bengal' });
    expect(p.orders[1]?.awb).toBeNull();
  });
  it('uses the order date as the dispatch date for the chosen firm', () => {
    const [row] = csvOrderRows(parseMeeshoOrderCsv(csv).orders, { firm: 'Baghban Mart', filename: 'sep.csv', source_file_id: 'f' });
    expect(row).toMatchObject({ marketplace: 'Meesho', firm: 'Baghban Mart', seller_gstin: '24DHKPP2245A1ZO', drive_year: '2026', drive_month: 'September', drive_platform: 'Meesho' });
    expect(dispatchDate({ id: '1', ...row! })).toBe('2026-09-01');
  });
  it('rejects a file without the Meesho order columns', () => {
    expect(parseMeeshoOrderCsv('a,b\n1,2').errors[0]).toContain('Sub Order No');
  });
});
