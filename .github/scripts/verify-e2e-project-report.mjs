import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// The mandatory aggregate check is only green when both independent browser
// projects actually ran the complete 106-test inventory with no omissions.
export function verifyProjectReport(report, project, expected = 98) {
  if (!Number.isInteger(expected) || expected < 1 || expected > 106) throw Error('Invalid expected test count');
  if (!['desktop', 'mobile'].includes(project)) throw Error('Unknown browser project');
  const stats = report?.stats;
  if (!stats || stats.expected !== expected || stats.unexpected !== 0 ||
      stats.flaky !== 0 || stats.skipped !== 0) {
    throw Error('Unexpected number of successful tests, or failures/flaky/skipped tests');
  }
  const tests = [];
  function visit(suite) {
    for (const spec of suite.specs || []) {
      for (const test of spec.tests || []) tests.push(test);
    }
    for (const child of suite.suites || []) visit(child);
  }
  for (const suite of report.suites || []) visit(suite);
  if (tests.length !== expected || tests.some(test =>
    test.projectName !== project || test.status !== 'expected' ||
    !Array.isArray(test.results) || test.results.length !== 1 ||
    test.results[0].status !== 'passed')) {
    throw Error('Browser project report is incomplete, mixed, retried or not fully passing');
  }
  return tests.length;
}

// Playwright --list emits one line per test with its project, file, line
// and full title. Preserve those identities, not an assumed 48/48 split.
export function verifyPartition(full, first, second, project, shard) {
  if (!['desktop', 'mobile'].includes(project) || ![1, 2].includes(shard)) {
    throw Error('Invalid project/shard');
  }
  function inventory(text) {
    const lines = text.split(/\r?\n/).map(line => line.trim())
      .filter(line => line.startsWith('[' + project + '] › '));
    if (!lines.length || new Set(lines).size !== lines.length) throw Error('Empty or duplicate test inventory');
    return lines.sort();
  }
  const all = inventory(full);
  const a = inventory(first);
  const b = inventory(second);
  const combined = [...a, ...b].sort();
  if (![98, 104, 106].includes(all.length) || combined.length !== all.length ||
      all.some((line, index) => line !== combined[index])) {
    throw Error('Shard inventories overlap or omit tests from the project');
  }
  return (shard === 1 ? a : b).length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === 'inventory') {
    const [, , , project, shard, full, first, second] = process.argv;
    const count = verifyPartition(...[full, first, second].map(file => readFileSync(file, 'utf8')), project, Number(shard));
    console.log('DAO_E2E_EXPECTED=' + count);
  } else {
    const expected = process.argv[4] === undefined ? 98 : Number(process.argv[4]);
    const count = verifyProjectReport(JSON.parse(readFileSync(process.argv[2], 'utf8')), process.argv[3], expected);
    console.log(process.argv[3] + ': ' + count + '/' + expected + ' PASS');
  }
}
