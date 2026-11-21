export const SUSPICIOUS_ISSUES = ['Fake / Incomplete Address', 'Suspected Buyer Abuse', 'Multiple Accounts / Repeat Abuse', 'Invalid / Wrong Contact Number', 'High COD Risk', 'Frequent / Serial Returns', 'Other Suspicious Activity'] as const;
export function matchesTicketReference(ticket: { order_number: string; ticket_id: string | null }, query: string) {
  const search = query.trim().toLowerCase();
  return !search || `${ticket.order_number} ${ticket.ticket_id ?? ''}`.toLowerCase().includes(search);
}