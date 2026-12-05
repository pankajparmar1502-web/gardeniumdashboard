// Browser-side tools of the dashboard assistant. Reads go through the signed-in user's own
// permissions and the shared caches; the order rules mirror the Dashboard so both show the same numbers.
import type { QueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { assistantRange, summarizeOrders, type ToolName } from './assistant';
import { dispatchScope, orderScopeFilter } from './dispatch-scope';
import { readAllPages } from './paged-read';
import { parcelLabelsQuery } from './parcel-labels-query';
import { returnsQuery } from './returns-query';
import { activeOrderIds } from './returns';
import { expandParcels, parcelAwbMap } from './parcels';
import { companyOf, dispatchDate, platformOf } from './dispatch-report';
import { duplicateGroups, duplicateRiskResolver, type ParcelLabel } from './duplicate-orders';
import { ticketRiskResolver } from './suspicious-tickets';
import { inRange, istDate, tally } from './dashboard-stats';
import { createSkuResolver } from './sku-resolution';
import { ecomMasters } from './catalog-listing';
import { listingSkusQuery } from './listing-kit-query';

const FRESH = 60_000;
type Master = { code: string; category: string; shop_only: boolean };
type Order = { id: string; order_number: string; awb: string | null; payment: string | null; amount: number | null; risk_level: string | null; drive_path: string | null; drive_year: string | null; drive_month: string | null; drive_platform: string | null; marketplace: string; firm: string | null; sku: string | null };
const mastersQuery = { queryKey: ['master_skus'], staleTime: 10 * FRESH, queryFn: async () => { const { data, error } = await supabase.from('master_skus').select('code, category, shop_only').order('code'); if (error) throw error; return data as Master[]; } };
const mappingsQuery = { queryKey: ['sku_mappings'], staleTime: 10 * FRESH, queryFn: async () => { const { data, error } = await supabase.from('sku_mappings').select('raw_sku, master_code, flipkart_mapping').order('raw_sku'); if (error) throw error; return data; } };
const ticketRefsQuery = { queryKey: ['assistant', 'ticket-refs'], staleTime: FRESH, queryFn: () => readAllPages<{ order_number: string; seller: string; platform: string }>((a, b) => supabase.from('support_tickets').select('order_number, seller, platform', { count: 'exact' }).eq('ticket_kind', 'SUSPICIOUS').order('id').range(a, b)) };
const skuList = async (table: 'sku_pricing' | 'packaging_recipes') => new Set((await readAllPages<{ sku: string }>((a, b) => supabase.from(table).select('sku', { count: 'exact' }).order('sku').range(a, b))).map(r => r.sku));

async function ordersSummary(qc: QueryClient, from: string, to: string) {
  const scope = dispatchScope(from, to);
  if (!scope) return { error: 'This range cannot be read here.' };
  const [orders, labels, allAwbs, returns, tickets, exclusions, masters, mappings] = await Promise.all([
    readAllPages<Order>((a, b) => supabase.from('orders').select('id, order_number, awb, payment, amount, risk_level, drive_path, drive_year, drive_month, drive_platform, marketplace, firm, sku', { count: 'exact' }).or(orderScopeFilter(scope)).order('id').range(a, b)),
    readAllPages<ParcelLabel>((a, b) => supabase.from('order_parcel_labels').select('id, source_file_id, order_number, awb, platform, firm, sku, customer_name, page_number, drive_path', { count: 'exact' }).filter('drive_path', 'match', scope.datedFolder).order('id').range(a, b)),
    qc.fetchQuery({ ...parcelLabelsQuery, staleTime: FRESH }),
    qc.fetchQuery({ ...returnsQuery, staleTime: FRESH }),
    qc.fetchQuery(ticketRefsQuery),
    // Same read as the Dashboard, so the chat and the Dashboard always agree.
    supabase.from('order_exclusions').select('order_id, created_at').is('restored_at', null),
    qc.fetchQuery(mastersQuery),
    qc.fetchQuery(mappingsQuery),
  ]);
  if (exclusions.error) throw exclusions.error;
  const excluded = activeOrderIds(exclusions.data ?? [], []);
  const resolve = createSkuResolver(masters, mappings);
  const rows = expandParcels(orders, parcelAwbMap(allAwbs), returns)
    .filter(o => !excluded.has(o.id) && inRange(dispatchDate(o), from, to))
    .map(duplicateRiskResolver(duplicateGroups(labels, from, to))).map(ticketRiskResolver(tickets));
  const received = returns.filter(r => inRange(istDate(r.returned_at), from, to));
  return {
    from, to,
    ...summarizeOrders(rows.map(o => ({ firm: companyOf(o), platform: platformOf(o), sku: o.sku?.trim() ? resolve(o.sku).code : 'No SKU', payment: o.payment, amount: o.amount, risk_level: o.risk_level }))),
    returns_received: { total: received.length, by_type: tally(received, r => r.return_type) },
    cancelled_in_these_dates: (exclusions.data ?? []).filter(e => inRange(istDate(e.created_at), from, to)).length,
  };
}

async function pendingWork(qc: QueryClient) {
  const [masters, listed, priced, packed] = await Promise.all([qc.fetchQuery(mastersQuery), qc.fetchQuery({ ...listingSkusQuery, staleTime: FRESH }), skuList('sku_pricing'), skuList('packaging_recipes')]);
  const ecom = ecomMasters(masters);
  const pending = (have: Set<string>) => { const list = ecom.filter(m => !have.has(m.code)).map(m => m.code); return { count: list.length, skus: list.slice(0, 40), ...(list.length > 40 ? { note: 'Only the first 40 names are listed.' } : {}) }; };
  return {
    master_skus: masters.length, ecommerce_skus: ecom.length, shop_b2b_only_skus: masters.length - ecom.length,
    listing_text_pending: pending(listed), pricing_not_saved: pending(priced), packaging_not_set: pending(packed),
  };
}

/** Runs one tool the model asked for and returns its JSON result; failures are reported to the model, never invented. */
export async function runAssistantTool(qc: QueryClient, name: ToolName, args: string): Promise<string> {
  try {
    if (name === 'pending_work') return JSON.stringify(await pendingWork(qc));
    const parsed: unknown = JSON.parse(args || '{}');
    const input = parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {};
    const range = assistantRange(input['from'], input['to']);
    return JSON.stringify('error' in range ? range : await ordersSummary(qc, range.from, range.to));
  } catch (error) {
    return JSON.stringify({ error: `Data could not be read: ${error instanceof Error ? error.message : 'unknown error'}` });
  }
}
