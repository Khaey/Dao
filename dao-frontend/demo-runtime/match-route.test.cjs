const test = require('node:test');
const assert = require('node:assert/strict');
const { matchRoute } = require('./match-route.cjs');
const routes = [
  { key: 'home', names: [], pattern: /^\/app\/?$/ },
  { key: 'project', names: ['id'], pattern: /^\/app\/projects\/([^/]+)\/?$/ },
];
test('home and project routes resolve with their own parameters', () => {
  assert.deepEqual(matchRoute(routes, '/app').params, {});
  assert.deepEqual(matchRoute(routes, '/app/projects/demo-1').params, { id: 'demo-1' });
});
test('unknown routes do not fall back to home', () => {
  assert.equal(matchRoute(routes, '/app/unknown'), null);
  assert.equal(matchRoute(routes, '/app/projects'), null);
});
