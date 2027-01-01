import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyProjectReport, verifyPartition } from '../../.github/scripts/verify-e2e-project-report.mjs';

function valid(project = 'desktop', count = 98) {
  return {
    stats: {expected: count, unexpected: 0, flaky: 0, skipped: 0},
    suites: [{suites: [{specs: Array.from({length: count}, () => ({
      tests: [{projectName: project, status: 'expected', results: [{status: 'passed'}]}],
    }))}]}],
  };
}
test('both browser reports require the exact project inventory and all passes', () => {
  for (const project of ['desktop', 'mobile']) assert.equal(verifyProjectReport(valid(project), project), 98);
  assert.throws(() => verifyProjectReport(valid('desktop'), 'mobile'));
  assert.throws(() => verifyProjectReport(valid(), 'other'));
  assert.equal(verifyProjectReport(valid('desktop', 106), 'desktop', 106), 106);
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
  const lines = Array.from({length: 98}, (_, i) => '  [desktop] › x.spec.ts:' + i + ':1 › test ' + i);
  const full = lines.join('\n');
  const first = lines.slice(0, 43).join('\n');
  const second = lines.slice(43).join('\n');
  assert.equal(verifyPartition(full, first, second, 'desktop', 1), 43);
  assert.equal(verifyPartition(full, first, second, 'desktop', 2), 55);
  assert.throws(() => verifyPartition(full, first, lines.slice(42,95).join('\n'), 'desktop', 1));
  assert.throws(() => verifyPartition(full, first, lines.slice(44).join('\n'), 'desktop', 1));
  assert.throws(() => verifyPartition(full, '', full, 'desktop', 1));
  const current = Array.from({length: 106}, (_, i) => '  [desktop] › new.spec.ts:' + i + ':1 › test ' + i);
  assert.equal(verifyPartition(current.join('\\n'), current.slice(0, 53).join('\\n'), current.slice(53).join('\\n'), 'desktop', 1), 53);
});
test('a shard report must match its discovered count', () => {
  const report = valid();
  report.stats.expected = 43;
  report.suites[0].suites[0].specs.length = 43;
  assert.equal(verifyProjectReport(report, 'desktop', 43), 43);
  assert.throws(() => verifyProjectReport(report, 'desktop', 44));
  assert.throws(() => verifyProjectReport(report, 'desktop', 0));
});
