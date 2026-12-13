import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requiredNames, validateInventory } from '../dev-recette-inventory.mjs';

const listing = (mutate = rows => rows) => {
  const rows = ['desktop', 'mobile'].flatMap(device =>
    requiredNames.map((name, index) =>
      '  [' + device + '] › tests/dev-recette/' +
      (index >= 10 ? 'referentiel-599' : 'smoke') +
      '.spec.ts:' + (index + 10) + ':3 › ' + name));
  const result = mutate(rows);
  return 'Listing tests:\n' + result.join('\n') +
    '\nTotal: ' + result.length + ' tests in 2 files\n';
};
test('exact 26 cases: 13 distinct scenarios on desktop and mobile', () => {
  assert.equal(validateInventory(listing()), 26);
});
test('a replaced/renamed case never passes by count alone', () => {
  assert.throws(() => validateInventory(listing(rows => rows.map((row, i) =>
    i === 0 ? row.replace('Admin : tableau de bord', 'Different admin case') : row))), /mismatch/);
});
test('an absent case is not PASS', () => {
  assert.throws(() => validateInventory(listing(rows => rows.slice(1))), /mismatch/);
});
test('a duplicated case is not PASS', () => {
  assert.throws(() => validateInventory(listing(rows => [...rows, rows[0]])), /mismatch/);
});
test('missing Playwright inventory fails closed', () => {
  assert.throws(() => validateInventory('no tests'), /total absent/);
});
