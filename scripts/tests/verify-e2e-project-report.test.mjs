import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyProjectReport } from '../../.github/scripts/verify-e2e-project-report.mjs';

function valid(project = 'desktop') {
  return {
    stats: {expected: 96, unexpected: 0, flaky: 0, skipped: 0},
    suites: [{suites: [{specs: Array.from({length: 96}, () => ({
      tests: [{projectName: project, status: 'expected', results: [{status: 'passed'}]}],
    }))}]}],
  };
}
test('both browser reports require exact project and 96 actual passes', () => {
  for (const project of ['desktop', 'mobile']) assert.equal(verifyProjectReport(valid(project), project), 96);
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
