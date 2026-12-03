export const SUSPICIOUS_ISSUES = ['Fake / Incomplete Address', 'Suspected Buyer Abuse', 'Multiple Accounts / Repeat Abuse', 'Invalid / Wrong Contact Number', 'High COD Risk', 'Frequent / Serial Returns', 'Duplicate Order', 'Other Suspicious Activity'] as const;
export const DUPLICATE_ISSUE = 'Duplicate Order';
export function matchesTicketReference(ticket: { order_number: string; ticket_id: string | null }, query: string) {
  const search = query.trim().toLowerCase();
  return !search || `${ticket.order_number} ${ticket.ticket_id ?? ''}`.toLowerCase().includes(search);
}

export function groupTicketReferences<T extends { id: string; platform: string; seller: string; ticket_id: string | null }>(tickets: T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const ticket of tickets) {
    const key = ticket.ticket_id?.trim() ? JSON.stringify([ticket.platform, ticket.seller, ticket.ticket_id.trim()]) : ticket.id;
    const group = groups.get(key) ?? [];
    group.push(ticket);
    groups.set(key, group);
  }
  return [...groups.values()];
}
const identity = (value: string | null | undefined) => (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
export function ticketRiskResolver(tickets: { order_number: string; seller: string; platform: string }[]) {
  const key = (order: string, seller: string | null | undefined, platform: string | null | undefined) => JSON.stringify([identity(order), identity(seller), identity(platform)]);
  const references = new Set(tickets.map(t => key(t.order_number, t.seller, t.platform)));
  return <T extends { order_number: string; firm?: string | null; marketplace?: string | null; drive_platform?: string | null; risk_level: string | null }>(order: T): T => references.has(key(order.order_number, order.firm, order.drive_platform || order.marketplace)) && (order.risk_level === 'RED' || order.risk_level === 'YELLOW') ? { ...order, risk_level: 'GREEN' } : order;
}
