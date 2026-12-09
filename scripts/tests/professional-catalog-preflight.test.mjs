import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../dev-professional-catalog.mjs', import.meta.url));
const mock = fileURLToPath(new URL('./helpers/mock-professional-catalog.mjs', import.meta.url));

function execute(mockMode, status = 403, overrides = {}) {
  const proc = spawnSync(process.execPath, ['--import', mock, script], {
    encoding: 'utf8',
    timeout: 5000,
    env: {
      ...process.env,
      DAO_FIXTURE_TARGET: 'dev',
      DAO_SUPABASE_URL: 'https://nmbpjdltirotoifwuzat.supabase.co',
      DAO_SUPABASE_PUBLISHABLE_KEY: 'mock-publishable',
      DAO_SUPABASE_SECRET_KEY: 'mock-secret',
      DAO_PROFESSIONAL_FIXTURE_PASSWORD: 'mock-password-long-enough',
      DAO_MOCK_MODE: mockMode,
      DAO_MOCK_STATUS: String(status),
      ...overrides,
    },
  });
  assert.equal(proc.error, undefined, proc.error?.message);
  assert.equal(proc.status, 1, 'Expected fail-closed in mock scenario');
  assert.equal(proc.stdout.includes('mock-secret'), false);
  assert.equal(proc.stderr.includes('mock-secret'), false);
  return proc.stderr;
}

test('fixture script rejects unexpected targets before network', () => {
  assert.match(execute('deny-trades', 403, { DAO_FIXTURE_TARGET: 'ci' }), /DAO_FIXTURE_TARGET must be dev/);
  assert.match(execute('deny-trades', 403, { DAO_SUPABASE_URL: 'https://other.invalid' }), /unexpected Supabase target/);
});

for (const status of [401, 403, 409]) {
  test('HTTP denial ' + status + ' propagates without accessing DEV', () => {
    const stderr = execute('deny-trades', status);
    assert.ok(stderr.includes('DEV catalog request failed: GET'));
    assert.ok(stderr.includes('(' + status + ')'));
  });
}

test('403 on protected Auth mutation is visible before a costly E2E', () => {
  assert.match(execute('deny-auth-write', 403), /DEV catalog request failed: POST/);
});

test('duplicate identities stop provisioning', () => {
  assert.match(execute('duplicate-auth'), /Duplicate Auth identity/);
});

test('existing identity is reused instead of creating a new Auth user', () => {
  const stderr = execute('existing-auth');
  assert.ok(stderr.includes('DEV catalog request failed: PATCH /rest/v1/profiles'));
});

test('professional details use owner RPC and deduplication guards', () => {
  const source = readFileSync(script, 'utf8');
  assert.ok(source.includes("actorRpc(c, token, 'details', input)"));
  assert.ok(source.includes('/rest/v1/rpc/professional_command'));
  assert.ok(!source.includes("method: 'POST', ...json({ contractor_id:"));
  assert.ok(source.includes("Duplicate fixture row"));
  assert.ok(source.includes("Duplicate portfolio fixture"));
});
