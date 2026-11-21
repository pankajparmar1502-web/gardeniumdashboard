export const SUSPICIOUS_ISSUES = ['Fake / Incomplete Address', 'Suspected Buyer Abuse', 'Multiple Accounts / Repeat Abuse', 'Invalid / Wrong Contact Number', 'High COD Risk', 'Frequent / Serial Returns', 'Other Suspicious Activity'] as const;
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