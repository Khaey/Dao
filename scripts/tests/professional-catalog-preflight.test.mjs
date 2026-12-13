import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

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

// Exercise the real final-verification function without importing the executable
// provisioner. Every dependency is synthetic; no credentials, fetch or DEV writes.
async function verifySyntheticCatalog(overrides = {}, logs = []) {
  const source = readFileSync(script, 'utf8');
  const start = source.indexOf('async function main() {');
  const end = source.indexOf('\nmain().catch(', start);
  assert.ok(start >= 0 && end > start, 'Review changed provisioner entrypoint');
  const count = 20;
  const make = (n, fields = {}) => Array.from({ length: n }, (_, i) => ({ id: String(i), ...fields }));
  const data = {
    trades: make(3),
    contractor_profiles: make(count, { verification_status: 'verified', public_identity_status: 'approved' }),
    contractor_profile_details: make(count),
    contractor_files: make(count, { status: 'ready' }),
    portfolio_projects: make(count),
    portfolio_assets: make(count * 2, { status: 'ready' }),
    ...overrides,
  };
  const signedIn = [];
  await runInNewContext('(' + source.slice(start, end).trim() + ')()', {
    COUNT: count,
    config: () => ({}),
    rows: async (_c, table, query) => {
      assert.ok(Object.hasOwn(data, table), 'Unexpected mock table: ' + table);
      if (table === 'contractor_files' || table === 'portfolio_assets') {
        assert.match(query, /(?:^|&)status=in\.\(ready,approved\)(?:&|$)/);
        if (table === 'contractor_files') assert.match(query, /purpose=eq\.logo/);
        return data[table].filter(row => ['ready', 'approved'].includes(row.status));
      }
      return data[table];
    },
    request: async (_c, path) => {
      assert.ok(path.startsWith('/rest/v1/delegations?'));
      return make(10);
    },
    provisionOne: async (_c, index) => ({ email: 'synthetic-' + index, userId: 'u' + index, contractorId: 'c' + index }),
    signIn: async (_c, _email, id) => { signedIn.push(id); },
    fail: message => { throw new Error(message); },
    console: { log: message => logs.push(message) },
  }, { timeout: 1000 });
  assert.equal(new Set(signedIn).size, count);
  return logs;
}

test('ready media is not advertised as final approved publication', async () => {
  const logs = await verifySyntheticCatalog();
  assert.equal(logs.length, 1);
  assert.match(logs[0], /accounts=20 logins=PASS profiles=ready_for_final_moderation logos=20 portfolio_projects=20 portfolio_assets=40$/);
});

for (const [table, minimum] of [['contractor_files', 20], ['portfolio_projects', 20], ['portfolio_assets', 40]]) {
  test('catalog rejects insufficient ' + table + ' before reporting success', async () => {
    const logs = [];
    await assert.rejects(verifySyntheticCatalog({ [table]: Array.from({ length: minimum - 1 }, () => ({ status: 'approved' })) }, logs), /Published media verification failed/);
    assert.deepEqual(logs, []);
  });
}

test('pending media cannot satisfy the ready/approved count', async () => {
  const logs = [];
  await assert.rejects(verifySyntheticCatalog({ portfolio_assets: Array.from({ length: 40 }, (_, i) => ({ status: i === 39 ? 'pending' : 'approved' })) }, logs), /Published media verification failed/);
  assert.deepEqual(logs, []);
});

test('an unapproved public identity prevents the successful catalog verdict', async () => {
  const logs = [];
  await assert.rejects(verifySyntheticCatalog({ contractor_profiles: Array.from({ length: 20 }, (_, i) => ({ verification_status: 'verified', public_identity_status: i === 19 ? 'pending' : 'approved' })) }, logs), /Published contractor verification failed/);
  assert.deepEqual(logs, []);
});
