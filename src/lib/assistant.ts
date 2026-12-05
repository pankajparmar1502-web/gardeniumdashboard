// Dashboard assistant: client-safe contract and pure helpers. The model never reads the database;
// the signed-in browser runs each tool with the same shared rules the screens use and sends back the result.
import { z } from 'zod';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const ASSISTANT_MAX_DAYS = 62;
export const TOOL_NAMES = ['orders_summary', 'pending_work'] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

export const ASSISTANT_TOOLS = [
  {
    type: 'function' as const, name: 'orders_summary', strict: true,
    description: `Dispatched orders for a dispatch-date range (IST, inclusive, at most ${ASSISTANT_MAX_DAYS} days): totals, risk levels, COD/prepaid, order value, per platform, per firm, top SKUs, returns received and cancellations in the same dates. For one day pass the same date twice.`,
    parameters: { type: 'object', additionalProperties: false, required: ['from', 'to'], properties: { from: { type: 'string', description: 'YYYY-MM-DD' }, to: { type: 'string', description: 'YYYY-MM-DD' } } },
  },
  {
    type: 'function' as const, name: 'pending_work', strict: true,
    description: 'E-commerce Master SKUs whose listing text, pricing or packaging is still not filled, with counts and SKU names.',
    parameters: { type: 'object', additionalProperties: false, required: [], properties: {} },
  },
];

const item = z.discriminatedUnion('type', [
  z.object({ type: z.literal('message'), role: z.enum(['user', 'assistant']), content: z.string().trim().min(1).max(4000) }),
  z.object({ type: z.literal('function_call'), call_id: z.string().min(1).max(200), name: z.enum(TOOL_NAMES), arguments: z.string().max(2000) }),
  z.object({ type: z.literal('function_call_output'), call_id: z.string().min(1).max(200), output: z.string().max(40000) }),
]);
export type AssistantItem = z.infer<typeof item>;
export const assistantInputSchema = z.object({ items: z.array(item).min(1).max(60) });
export type AssistantStep = { text: string; calls: { call_id: string; name: ToolName; arguments: string }[]; error?: string };

/** A valid tool date range, or the reason it cannot be read. */
export function assistantRange(from: unknown, to: unknown): { from: string; to: string } | { error: string } {
  if (typeof from !== 'string' || typeof to !== 'string' || !DATE.test(from) || !DATE.test(to)) return { error: 'Dates must be YYYY-MM-DD.' };
  const a = Date.parse(`${from}T00:00:00Z`), b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return { error: 'The end date must not be before the start date.' };
  if ((b - a) / 864e5 + 1 > ASSISTANT_MAX_DAYS) return { error: `The chat reads at most ${ASSISTANT_MAX_DAYS} days at a time. Ask for a shorter range, or use Reports → Till date for the full history.` };
  return { from, to };
}

export type SummaryRow = { firm: string; platform: string; sku: string; payment: string | null; amount: number | null; risk_level: string | null };
const round2 = (v: number) => Math.round(v * 100) / 100;
/** Totals of already date-filtered, active dispatched parcels — the same rows the Dashboard counts. */
export function summarizeOrders(rows: SummaryRow[], top = 15) {
  const level = (l: string) => rows.filter(r => r.risk_level === l).length;
  const group = (key: (r: SummaryRow) => string) => {
    const map = new Map<string, { orders: number; amount: number }>();
    for (const r of rows) { const k = key(r); const g = map.get(k) ?? { orders: 0, amount: 0 }; g.orders += 1; g.amount += Number(r.amount ?? 0); map.set(k, g); }
    return [...map.entries()].map(([name, g]) => ({ name, orders: g.orders, amount: round2(g.amount) })).sort((x, y) => y.orders - x.orders || y.amount - x.amount || x.name.localeCompare(y.name));
  };
  const cod = rows.filter(r => /cod/i.test(r.payment ?? '')).length;
  const skus = group(r => r.sku);
  return {
    dispatched_orders: rows.length,
    high_risk_manual_review: level('RED'), needs_review: level('YELLOW'), normal: level('GREEN'),
    cod_orders: cod, prepaid_orders: rows.length - cod,
    order_value_inr: round2(rows.reduce((a, r) => a + Number(r.amount ?? 0), 0)),
    by_platform: group(r => r.platform), by_firm: group(r => r.firm),
    sku_count: skus.length, top_skus: skus.slice(0, top),
  };
}
