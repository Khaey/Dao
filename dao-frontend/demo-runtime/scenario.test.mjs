import test from 'node:test';
import assert from 'node:assert/strict';
import { artisan, envelope, gallery, scenario, stages, title } from '../app/demo/chantier.ts';

const site = { base: 0, title, place: 'Sousse', client: 'Inès', type: 'construction', surface: 180, stage: 'in_progress', status: 'published', createdAt: '2026-04-15T09:00:00Z', about: '', envelope, estimate: [315000000, 345000000], stages, gallery };
test('Villa Jasmin: totals and weighted progress are reconciled', () => {
  const { data, budget, rows } = scenario(true, 60, site, []);
  assert.equal(Number(budget.awarded.amountMillimes), 331500000);
  assert.equal(budget.paidMillimes, 227900000);
  assert.equal(budget.balanceMillimes, 103600000);
  assert.equal(Number(budget.awarded.amountMillimes), budget.paidMillimes + budget.balanceMillimes);
  assert.equal(data.global_percent, 76);
  for (const [i, row] of rows.entries()) {
    assert.ok(row[6] <= row[7], row[1]);
    assert.ok(row[5] >= 0 && row[5] <= row[3], row[1]);
    assert.equal(data.lots[i].agreed_millimes, row[3] * 1000);
  }
});
test('Artisan sees only the assigned lot with the same amounts and progress', () => {
  const client = scenario(true, 80, site, []);
  const pro = scenario(false, 80, site, []);
  assert.equal(pro.data.lots.length, 1);
  assert.equal(pro.data.lots[0].contractor_name, artisan);
  assert.deepEqual(pro.data.lots[0], client.data.lots.find(l => l.contractor_name === artisan));
  assert.equal(Number(pro.budget.awarded.amountMillimes), 16200000);
  assert.equal(pro.budget.paidMillimes, 8100000);
  assert.equal(pro.budget.balanceMillimes, 8100000);
});
test('new progress retains the declaration date, including an explicit correction to zero', () => {
  const at = '2026-12-30T14:35:00Z';
  for (const percent of [0, 80, 100]) {
    const client = scenario(true, percent, site, [], at);
    const pro = scenario(false, percent, site, [], at);
    const floor = client.data.lots.find(l => l.contractor_name === artisan);
    assert.equal(floor.percent, percent);
    assert.equal(floor.progress_at, at);
    assert.equal(pro.data.lots[0].progress_at, at);
    assert.equal(pro.budget.paidMillimes, 8100000);
  }
});
