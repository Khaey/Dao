import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../dev-recette-summary.mjs', import.meta.url));

function run(status, error = '', missing = false, overrides = {}) {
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
      DAO_RECETTE_SOURCE_RUN_ID: '12345',
      DAO_RECETTE_SHA_VERIFIED: '1', DAO_RECETTE_PARITY_BEFORE: '1', DAO_RECETTE_PARITY_AFTER: '1',
      DAO_RECETTE_EXPECTED_TESTS: '1',
      ...overrides },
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

test('role and duration metadata come from test fixture annotations, without emails', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'dao-recette-roles-'));
  const report = path.join(dir, 'resultats.json');
  writeFileSync(report, JSON.stringify({
    stats: { duration: 1234 },
    suites: [{ title: 'smoke.spec.ts', file: 'smoke.spec.ts', specs: [{
      title: 'Client B refusal', file: 'smoke.spec.ts', tests: [{
        projectName: 'mobile', status: 'expected',
        annotations: [{ type: 'dao.role', description: 'clientB' },
          { type: 'ticket', description: 'private@example.tn' }],
        results: [{ duration: 281, status: 'passed' }],
      }],
    }] }],
    errors: [],
  }));
  const proc = spawnSync(process.execPath, [script, report], {
    encoding: 'utf8',
    env: { ...process.env, DAO_RECETTE_AUTO: '1',
      DAO_RECETTE_EXPECTED_SHA: '0123456789abcdef0123456789abcdef01234567',
      DAO_RECETTE_SHA_VERIFIED: '1', DAO_RECETTE_PARITY_BEFORE: '1', DAO_RECETTE_PARITY_AFTER: '1', DAO_RECETTE_EXPECTED_TESTS: '1' },
  });
  const result = JSON.parse(readFileSync(path.join(dir, 'recette-verdict.json'), 'utf8'));
  rmSync(dir, { recursive: true, force: true });
  assert.equal(proc.status, 0);
  assert.deepEqual(result.scenarios[0].roles, ['clientB']);
  assert.equal(result.scenarios[0].duration_ms, 281);
  assert.equal(result.test_wall_duration_ms, 1234);
  assert.equal(result.observed_attempt_duration_ms, 281);
  assert.equal(JSON.stringify(result).includes('private@example.tn'), false);
  assert.match(proc.stdout, /Client B refusal/);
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

test('SHA verification failure cannot emit a PASS artifact', () => {
  const { proc, result } = run('expected', '', false, { DAO_RECETTE_SHA_VERIFIED: '' });
  assert.equal(proc.status, 1);
  assert.equal(result.verdict, 'FAIL');
  assert.equal(result.sha_verified, false);
  assert.match(result.global_failures.join(' '), /Revision non attestee/);
});

test('partial JSON report cannot emit PASS for discovered tests', () => {
  const { proc, result } = run('expected', '', false, { DAO_RECETTE_EXPECTED_TESTS: '2' });
  assert.equal(proc.status, 1);
  assert.equal(result.verdict, 'FAIL');
  assert.equal(result.observed_test_count, 1);
  assert.equal(result.expected_test_count, 2);
});

test('automatic recipe requires the Playwright discovery inventory', () => {
  const { proc, result } = run('expected', '', false, { DAO_RECETTE_EXPECTED_TESTS: '' });
  assert.equal(proc.status, 1);
  assert.equal(result.verdict, 'FAIL');
  assert.match(result.global_failures.join(' '), /Inventaire Playwright/);
});

test('missing report fails rather than declaring success', () => {
  const { proc, result } = run('expected', '', true);
  assert.equal(proc.status, 1);
  assert.equal(result.verdict, 'FAIL');
  assert.ok(result.global_failures.length >= 1);
  assert.match(result.global_failures.join(' '), /Rapport JSON absent/);
});

test('error summaries mask PII and bearer tokens', () => {
  const { proc, result } = run('unexpected', 'user@domain.tn Bearer abcsecret987');
  assert.equal(proc.status, 1);
  assert.equal(proc.stdout.includes('user@domain.tn'), false);
  assert.equal(proc.stdout.includes('abcsecret987'), false);
  assert.equal(JSON.stringify(result).includes('user@domain.tn'), false);
  assert.equal(JSON.stringify(result).includes('abcsecret987'), false);
});

test('missing either parity attestation prevents PASS',()=>{for(const key of ['DAO_RECETTE_PARITY_BEFORE','DAO_RECETTE_PARITY_AFTER']){const {proc,result}=run('expected','',false,{[key]:''});assert.equal(proc.status,1);assert.equal(result.verdict,'FAIL');assert.equal(result.migration_parity_verified,false);}});
