import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// The mandatory aggregate check is only green when both independent browser
// projects actually ran the complete 96-test inventory with no omissions.
export function verifyProjectReport(report, project) {
  if (!['desktop', 'mobile'].includes(project)) throw Error('Unknown browser project');
  const stats = report?.stats;
  if (!stats || stats.expected !== 96 || stats.unexpected !== 0 ||
      stats.flaky !== 0 || stats.skipped !== 0) {
    throw Error('Expected exactly 96 successful tests, zero failures, flaky or skipped tests');
  }
  const tests = [];
  function visit(suite) {
    for (const spec of suite.specs || []) {
      for (const test of spec.tests || []) tests.push(test);
    }
    for (const child of suite.suites || []) visit(child);
  }
  for (const suite of report.suites || []) visit(suite);
  if (tests.length !== 96 || tests.some(test =>
    test.projectName !== project || test.status !== 'expected' ||
    !Array.isArray(test.results) || test.results.length !== 1 ||
    test.results[0].status !== 'passed')) {
    throw Error('Browser project report is incomplete, mixed, retried or not fully passing');
  }
  return tests.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const count = verifyProjectReport(JSON.parse(readFileSync(process.argv[2], 'utf8')), process.argv[3]);
  console.log(process.argv[3] + ': ' + count + '/96 PASS');
}
