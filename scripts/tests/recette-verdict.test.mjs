import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../dev-recette-summary.mjs', import.meta.url));

function run(status, error = '', missing = false) {
  const dir = mkdtempSync(path.join(tmpdir(), 'dao-recette-verdict-'));
  const report = path.join(dir, 'resultats.json');
  if (!missing) {
    writeFileSync(report, JSON.stringify({
      suites: [{
        title: 'smoke.spec.ts', file: 'tests/dev-recette/smoke.spec.ts',
        specs: [{ title: 'scenario', file: 'tests/dev-recette/smoke.spec.ts',
          tests: [{ projectName: 'desktop', status,
            results: [{ status: status === 'expected' ? 'passed' : 'failed', error: { message: error } }] }] }],
      }],
      errors: [],
    }));
  }
  const proc = spawnSync(process.execPath, [script, report], {
    encoding: 'utf8',
    env: { ...process.env, DAO_RECETTE_AUTO: '1',
      DAO_RECETTE_EXPECTED_SHA: '0123456789abcdef0123456789abcdef01234567',
      DAO_RECETTE_SOURCE_RUN_ID: '12345' },
  });
  const result = JSON.parse(readFileSync(path.join(dir, 'recette-verdict.json'), 'utf8'));
  rmSync(dir, { recursive: true, force: true });
  return { proc, result };
}

test('PASS requires all scenarios actually tested', () => {
  const { proc, result } = run('expected');
  assert.equal(proc.status, 0);
  assert.equal(result.verdict, 'PASS');
  assert.deepEqual(result.counts, { PASS: 1, FAIL: 0, FLAKY: 0, UNTESTED: 0 });
  assert.equal(result.source_ci_run_id, '12345');
  assert.equal(result.mode, 'automatic-smoke');
});

test('unexpected Playwright result is a failing verdict', () => {
  const { proc, result } = run('unexpected', 'Test failed');
  assert.equal(proc.status, 1);
  assert.equal(result.verdict, 'FAIL');
  assert.equal(result.counts.FAIL, 1);
});

test('flaky is never silently counted as PASS', () => {
  const { proc, result } = run('flaky');
  assert.equal(proc.status, 1);
  assert.equal(result.verdict, 'FLAKY');
  assert.equal(result.counts.FLAKY, 1);
});

test('skipped is explicitly INCOMPLETE (not a green check)', () => {
  const { proc, result } = run('skipped');
  assert.equal(proc.status, 1);
  assert.equal(result.verdict, 'INCOMPLETE');
  assert.equal(result.counts.UNTESTED, 1);
});

test('missing report fails rather than declaring success', () => {
  const { proc, result } = run('expected', '', true);
  assert.equal(proc.status, 1);
  assert.equal(result.verdict, 'FAIL');
  assert.equal(result.global_failures.length, 1);
});

test('error summaries mask PII and bearer tokens', () => {
  const { proc, result } = run('unexpected', 'user@domain.tn Bearer abcsecret987');
  assert.equal(proc.status, 1);
  assert.equal(proc.stdout.includes('user@domain.tn'), false);
  assert.equal(proc.stdout.includes('abcsecret987'), false);
  assert.equal(JSON.stringify(result).includes('user@domain.tn'), false);
  assert.equal(JSON.stringify(result).includes('abcsecret987'), false);
});
