import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyActionsRun } from '../classify-actions-run.mjs';

const run = (conclusion, name = 'DAO CI and DEV deploy') => ({
  id: 123, name, conclusion, event: 'push', head_sha: 'abc',
});
const jobs = (...items) => ({ jobs: items.map(([name, conclusion]) => ({ name, conclusion })) });

test('startup_failure with no jobs is infrastructure, not an app bug', () => {
  assert.equal(classifyActionsRun(run('startup_failure', 'DAO Projects Sync'), jobs()).category, 'INFRA_BEFORE_JOB');
  assert.equal(classifyActionsRun(run('failure'), jobs()).category, 'INFRA_BEFORE_JOB');
});

test('failed deploy is distinct from green CI checks', () => {
  const x = classifyActionsRun(run('failure'), jobs(['backend-verify', 'success'], ['deploy-dev', 'failure']));
  assert.equal(x.category, 'DEPLOY_DEV');
});

test('authenticated recipe failure stays inconclusive about root cause', () => {
  const x = classifyActionsRun(run('failure', 'DAO DEV recette navigateur'), jobs(['Recette navigateur DEV', 'failure']));
  assert.equal(x.category, 'RECETTE_DEV');
  assert.ok(x.explanation.includes('distinguer'));
});

test('failing full E2E is a CI gate failure', () => {
  assert.equal(classifyActionsRun(run('failure'), jobs(['Fresh schema, real Supabase integration, and FULL E2E', 'failure'])).category, 'CI_GATE');
});

test('cancelled is not classified as an app regression', () => {
  assert.equal(classifyActionsRun(run('cancelled'), jobs()).category, 'CANCELLED');
});

test('a green workflow with skipped browser recipe is not a PASS of authenticated tests', () => {
  const x = classifyActionsRun(
    run('success', 'DAO DEV recette navigateur'),
    jobs(['Vérifier la provenance et le SHA (sans secrets)', 'success'],
      ['Recette navigateur DEV', 'skipped']),
  );
  assert.equal(x.category, 'RECETTE_SKIPPED');
  assert.match(x.explanation, /ignoré/);
});

test('success does not claim DEV browser testing', () => {
  const x = classifyActionsRun(run('success'), jobs(['backend-verify', 'success']));
  assert.equal(x.category, 'PASS');
  assert.ok(x.explanation.includes('ne prouve pas'));
});

test('explicit obsolete deployment is not a failure or a release', () => {
  const marker = { name: 'Record obsolete deployment', conclusion: 'success' };
  const j = { jobs: [{ name: 'deploy-dev', conclusion: 'success', steps: [marker] }] };
  assert.equal(classifyActionsRun(run('success'), j).category, 'OBSOLETE_MAIN');
  assert.equal(classifyActionsRun(run('failure'), { jobs: [...j.jobs, { name: 'frontend-build', conclusion: 'failure' }] }).category, 'CI_GATE');
  assert.equal(classifyActionsRun(run('success'), jobs(['deploy-dev', 'skipped'])).category, 'DEPLOY_NOT_RUN');
});

test('skipped obsolete candidate before deployment is not an attested successor', () => {
  const j = { jobs: [{ name: 'CI timing summary', conclusion: 'success', steps: [{ name: 'Record superseded candidate before deployment', conclusion: 'success' }] }] };
  assert.equal(classifyActionsRun(run('success'), j).category, 'SUPERSEDED_NOT_RUN');
});
