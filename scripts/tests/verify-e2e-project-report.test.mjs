import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyProjectReport, verifyPartition } from '../../.github/scripts/verify-e2e-project-report.mjs';

function valid(project = 'desktop') {
  return {
    stats: {expected: 97, unexpected: 0, flaky: 0, skipped: 0},
    suites: [{suites: [{specs: Array.from({length: 97}, () => ({
      tests: [{projectName: project, status: 'expected', results: [{status: 'passed'}]}],
    }))}]}],
  };
}
test('both browser reports require exact project and 97 actual passes', () => {
  for (const project of ['desktop', 'mobile']) assert.equal(verifyProjectReport(valid(project), project), 97);
  assert.throws(() => verifyProjectReport(valid('desktop'), 'mobile'));
  assert.throws(() => verifyProjectReport(valid(), 'other'));
});
test('refuses incomplete, skipped, flaky or retried tests', () => {
  for (const key of ['unexpected', 'flaky', 'skipped']) {
    const report = valid(); report.stats[key] = 1;
    assert.throws(() => verifyProjectReport(report, 'desktop'));
  }
  const incomplete = valid(); incomplete.suites[0].suites[0].specs.pop();
  assert.throws(() => verifyProjectReport(incomplete, 'desktop'));
  const retried = valid(); retried.suites[0].suites[0].specs[0].tests[0].results.push({status:'passed'});
  assert.throws(() => verifyProjectReport(retried, 'desktop'));
  const failed = valid(); failed.suites[0].suites[0].specs[0].tests[0].results[0].status = 'failed';
  assert.throws(() => verifyProjectReport(failed, 'desktop'));
});

test('native shard inventories must partition the project exactly, with no overlap', () => {
  const lines = Array.from({length: 97}, (_, i) => '  [desktop] › x.spec.ts:' + i + ':1 › test ' + i);
  const full = lines.join('\n');
  const first = lines.slice(0, 43).join('\n');
  const second = lines.slice(43).join('\n');
  assert.equal(verifyPartition(full, first, second, 'desktop', 1), 43);
  assert.equal(verifyPartition(full, first, second, 'desktop', 2), 53);
  assert.throws(() => verifyPartition(full, first, lines.slice(42,95).join('\n'), 'desktop', 1));
  assert.throws(() => verifyPartition(full, first, lines.slice(44).join('\n'), 'desktop', 1));
  assert.throws(() => verifyPartition(full, '', full, 'desktop', 1));
});
test('a shard report must match its discovered count', () => {
  const report = valid();
  report.stats.expected = 43;
  report.suites[0].suites[0].specs.length = 43;
  assert.equal(verifyProjectReport(report, 'desktop', 43), 43);
  assert.throws(() => verifyProjectReport(report, 'desktop', 44));
  assert.throws(() => verifyProjectReport(report, 'desktop', 0));
});
