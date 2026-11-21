import { expect, it } from 'vitest';
import { matchesTicketReference, SUSPICIOUS_ISSUES } from '@/lib/suspicious-tickets';
it('offers suspicious issues only', () => {
  expect(SUSPICIOUS_ISSUES).toContain('Fake / Incomplete Address');
  expect(SUSPICIOUS_ISSUES).not.toContain('Not pickup');
  expect(SUSPICIOUS_ISSUES).not.toContain('Wrong product');
});
it('finds old references by either order or ticket ID', () => {
  const ticket = { order_number: 'ORDER-123', ticket_id: 'CLAIM-987' };
  expect(matchesTicketReference(ticket, ' claim-987 ')).toBe(true);
  expect(matchesTicketReference(ticket, 'ORDER-123')).toBe(true);
  expect(matchesTicketReference(ticket, 'MISSING')).toBe(false);
});