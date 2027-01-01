const test = require('node:test');
const assert = require('node:assert/strict');
const { selectSite, ownedTicket } = require('./access.cjs');
const sites = [{ id: 'a', award: 'x' }, { id: 'b', award: 'y' }];
const select = (p, a) => selectSite(sites, p, a, s => s.id, (s, id) => s.award === id);
test('explicit unknown or conflicting identifiers never select a default', () => {
  assert.equal(select('missing', null), undefined);
  assert.equal(select(null, 'missing'), undefined);
  assert.equal(select('a', 'y'), undefined);
  assert.equal(select('b', 'y'), sites[1]);
  assert.equal(select(null, null), sites[0]);
});
test('support tickets are scoped to the current role and exact id', () => {
  const tickets = [{ id: '123', role: 'client' }, { id: '1234', role: 'contractor' }];
  assert.equal(ownedTicket(tickets, 'contractor', '/api/support/tickets/123/reply'), undefined);
  assert.equal(ownedTicket(tickets, 'client', '/api/support/tickets/1234/reply'), undefined);
  assert.equal(ownedTicket(tickets, 'client', '/api/support/tickets/123/reply'), tickets[0]);
});
