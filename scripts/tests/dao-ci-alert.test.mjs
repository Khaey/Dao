import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareAlert } from '../dao-ci-alert.mjs';

const SHA = 'f'.repeat(40);
const dt = new Date('2026-12-13T04:05:00Z');
const mk = (name, conclusion, event = 'push') =>
  ({ id: 1234, name, conclusion, event, head_sha: SHA });
const jobs = (...items) =>
  ({ jobs: items.map(([name, conclusion]) => ({ name, conclusion })) });

test('failed main gate creates a single issue alert per category/day', () => {
  const run = mk('DAO CI and DEV deploy', 'failure');
  const j = jobs(['frontend-build', 'failure']);
  const result = prepareAlert(run, j, [], dt);
  assert.equal(result.post, true);
  assert.equal(result.issue, 605);
  assert.equal(result.category, 'CI_GATE');
  assert.match(result.body, /actions\/runs\/1234/);
  assert.equal(prepareAlert(run, j, [{ body: result.body }], dt).reason, 'duplicate');
  assert.equal(prepareAlert(run, j, [{ body: result.body }], new Date('2026-12-14T01:00:00Z')).post, true);
});

test('pre-job infrastructure failures go to issue #186 without claiming app regression', () => {
  const result = prepareAlert(mk('DAO Projects Sync', 'startup_failure', 'pull_request_target'),
    jobs(), [], dt);
  assert.equal(result.post, true);
  assert.equal(result.issue, 186);
  assert.equal(result.category, 'INFRA_BEFORE_JOB');
  assert.match(result.body, /aucune défaillance applicative démontrée/);
});

test('no alert for success, cancelled or unsupported PR CI', () => {
  assert.equal(prepareAlert(mk('DAO CI and DEV deploy', 'success'), jobs(), [], dt).reason, 'PASS');
  assert.equal(prepareAlert(mk('DAO CI and DEV deploy', 'cancelled'), jobs(), [], dt).reason, 'CANCELLED');
  assert.equal(prepareAlert(mk('DAO CI and DEV deploy', 'failure', 'pull_request'),
    jobs(['frontend-build', 'failure']), [], dt).reason, 'unwatched');
});

test('a recipe browser failure signals investigation, not a proven application bug', () => {
  const plan = prepareAlert(mk('DAO DEV recette navigateur', 'failure', 'workflow_run'),
    jobs(['Recette navigateur DEV', 'failure']), [], dt);
  assert.equal(plan.post, true);
  assert.equal(plan.issue, 605);
  assert.equal(plan.category, 'RECETTE_DEV');
  assert.match(plan.body, /pas.*régression applicative établie/);
});

test('untrusted metadata cannot create alerts', () => {
  const run = mk('DAO CI and DEV deploy', 'failure');
  assert.equal(prepareAlert({ ...run, head_sha: 'not-sha' },
    jobs(['backend-verify', 'failure']), [], dt).post, false);
  assert.equal(prepareAlert({ ...run, id: -1 },
    jobs(['backend-verify', 'failure']), [], dt).post, false);
});
