import { expect, it } from 'vitest';
import { groupTicketReferences, matchesTicketReference, SUSPICIOUS_ISSUES } from '@/lib/suspicious-tickets';
it('offers suspicious issues only', () => {
  expect(SUSPICIOUS_ISSUES).toContain('Fake / Incomplete Address');
  expect(SUSPICIOUS_ISSUES).not.toContain('Not pickup');
  expect(SUSPICIOUS_ISSUES).not.toContain('Wrong product');
});
it('merges the same ticket only within its seller and platform, preserving blank IDs separately', () => {
  const base = { platform: 'Meesho', seller: 'Krishivanta', ticket_id: 'T-123' };
  const groups = groupTicketReferences([
    { ...base, id: '1' }, { ...base, id: '2' },
    { ...base, id: '3', seller: 'Vrikshaaa' },
    { ...base, id: '4', platform: 'Flipkart' },
    { ...base, id: '5', ticket_id: null }, { ...base, id: '6', ticket_id: null },
  ]);
  expect(groups.map((group) => group.map((ticket) => ticket.id))).toEqual([['1', '2'], ['3'], ['4'], ['5'], ['6']]);
});
it('finds old references by either order or ticket ID', () => {
  const ticket = { order_number: 'ORDER-123', ticket_id: 'CLAIM-987' };
  expect(matchesTicketReference(ticket, ' claim-987 ')).toBe(true);
  expect(matchesTicketReference(ticket, 'ORDER-123')).toBe(true);
  expect(matchesTicketReference(ticket, 'MISSING')).toBe(false);
});