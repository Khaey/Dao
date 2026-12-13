import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const file = rel => readFileSync(new URL(rel, 'file://' + root), 'utf8');

test('auto recipe is activated after a completed DAO CI workflow on main', () => {
  const yaml = file('.github/workflows/dev-recette.yml');
  assert.match(yaml, /workflow_run:\s*\n\s*workflows: \["DAO CI and DEV deploy"\]/);
  assert.match(yaml, /types: \[completed\]\s*\n\s*branches: \[main\]/);
  assert.match(yaml, /SOURCE_EVENT.*github\.event\.workflow_run\.event/);
  assert.match(yaml, /SOURCE_CONCLUSION.*github\.event\.workflow_run\.conclusion/);
  assert.match(yaml, /deploy_status.*deploy-dev/);
  assert.match(yaml, /ref: \$\{\{ needs\.branch-main-check\.outputs\.expected_sha \}\}/);
});

test('the secret-bearing job cannot run without the no-secret provenance gate', () => {
  const yaml = file('.github/workflows/dev-recette.yml');
  assert.match(yaml, /recette:\s*\n\s*needs: branch-main-check\s*\n\s*if: needs\.branch-main-check\.outputs\.should_run == 'true'/);
  assert.match(yaml, /mode == 'auto' && 'tests\/dev-recette\/smoke\.spec\.ts tests\/dev-recette\/referentiel-599\.spec\.ts'/);
  assert.match(yaml, /environment: dev/);
});

test('manual and callable recipes refuse an undeployed main SHA', () => {
  const yaml = file('.github/workflows/dev-recette.yml');
  assert.match(yaml, /EVENT_KIND.*workflow_dispatch.*EVENT_KIND.*workflow_call/);
  assert.match(yaml, /last_deploy_run=.*actions\/workflows\/ci\.yml\/runs/);
  assert.match(yaml, /manual_deploy_status.*deploy-dev/);
  assert.match(yaml, /Aucune CI main avec deploy-dev SUCCESS/);
});

test('verdict is tied to actual test discovery and post-test SHA check', () => {
  const yaml = file('.github/workflows/dev-recette.yml');
  assert.match(yaml, /npx playwright test.*--list/);
  assert.match(yaml, /DAO_RECETTE_EXPECTED_TESTS=\$expected_count/);
  assert.match(yaml, /DAO_RECETTE_SHA_VERIFIED=1/);
  assert.match(yaml, /dev-recette-inventory\\.mjs/);
  assert.match(file('scripts/dev-recette-inventory.mjs'), /requiredNames = required/);
});

test('automatic smoke suite remains read-only in DEV', () => {
  const source = file('dao-frontend/tests/dev-recette/smoke.spec.ts');
  assert.doesNotMatch(source, /\.(?:click|fill|press|check|uncheck)\s*\(/);
  assert.doesNotMatch(source, /\brequest\.(?:post|put|delete|patch)\s*\(/);
  assert.doesNotMatch(source, /\bfetch\s*\(/);
});

test('Client B and Artisan refusals assert server-side HTTP 403, not a stale staff label', () => {
  const smoke = file('dao-frontend/tests/dev-recette/smoke.spec.ts');
  assert.match(smoke, /for \(const role of \["clientB", "artisanA"\] as const\)/);
  assert.match(smoke, /expect\(\(await deniedResponse\)\.status\(\)\)\.toBe\(403\)/);
  assert.match(smoke, /hasText: "Accès réservé au back-office"/);
  assert.doesNotMatch(smoke, /clientB:\s*"Administration réservée"/);
});

test('existing mandatory CI gates are preserved', () => {
  const yaml = file('.github/workflows/ci.yml');
  for (const name of ['backend-verify:', 'frontend-build:', 'full-e2e:', 'deploy-dev:']) {
    assert.ok(yaml.includes(name));
  }
  assert.ok(yaml.includes('needs: [backend-verify, frontend-build, full-e2e]'));
});
