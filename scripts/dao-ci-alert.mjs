#!/usr/bin/env node
// #605 T4 — GitHub-native, deduplicated diagnosis alerts (no Telegram, no DEV secrets).
// This script only executes trusted main checkout code against GitHub metadata.
import { readFileSync, appendFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { classifyActionsRun } from './classify-actions-run.mjs';

const WATCHED = new Map([
  ['DAO CI and DEV deploy', { issue: 605, events: ['push'] }],
  ['DAO DEV recette navigateur', { issue: 605, events: ['workflow_run', 'workflow_dispatch', 'workflow_call'] }],
  ['DAO Projects Sync', { issue: 186, events: ['pull_request_target', 'push', 'workflow_dispatch'] }],
]);
const NO_ALERT = new Set(['PASS', 'CANCELLED', 'RECETTE_SKIPPED', 'OBSOLETE_MAIN', 'SUPERSEDED_NOT_RUN']);

function safeName(value) {
  return String(value || '').replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 60);
}

export function prepareAlert(run, jobs, comments = [], date = new Date()) {
  const config = WATCHED.get(run?.name);
  if (!config || !config.events.includes(run?.event)) return { post: false, reason: 'unwatched' };
  const { category, explanation } = classifyActionsRun(run, jobs);
  if (NO_ALERT.has(category)) return { post: false, reason: category };
  if (!Number.isSafeInteger(run?.id) || run.id <= 0 ||
      !/^[a-f0-9]{40}$/.test(String(run.head_sha))) return { post: false, reason: 'untrusted-run' };
  if (!Number.isFinite(date.getTime())) return { post: false, reason: 'invalid-date' };
  const dateKey = date.toISOString().slice(0, 10);
  // One alert per source workflow, failure family, UTC calendar day. Source
  // SHA/run details remain visible in the first report, not repeated in a flood.
  const key = safeName(run.name) + ':' + safeName(category) + ':' + dateKey;
  const marker = '<!-- dao-ci-alert:' + key + ' -->';
  if (comments.some(c => typeof c?.body === 'string' && c.body.includes(marker)))
    return { post: false, reason: 'duplicate', issue: config.issue, marker };
  const repo = 'Khaey/Dao';
  const url = 'https://github.com/' + repo + '/actions/runs/' + run.id;
  const body = [
    marker,
    '### Alerte D.A.O. — ' + category + ' (' + dateKey + ')',
    '',
    '- Workflow : **' + run.name + '**',
    '- Famille : **' + category + '**',
    '- Run : ' + url,
    '- SHA source : `' + run.head_sha + '`',
    '- Origine : `' + run.event + '`',
    '- Diagnostic : ' + explanation,
    '',
    'Notification GitHub dédupliquée pour cette famille/journée. Elle signale',
    'un contrôle à analyser, **pas** une régression applicative établie.',
    'Aucun changement des rôles, secrets, quotas ou workflows en pause.',
  ].join('\n');
  return { post: true, issue: config.issue, marker, body, category };
}

function gh(...args) {
  return execFileSync('gh', ['api', ...args], { encoding: 'utf8', timeout: 30000, maxBuffer: 8 * 1024 * 1024 });
}
function runCli() {
  const [runFile, jobsFile] = process.argv.slice(2);
  if (!runFile || !jobsFile) throw Error('Usage: dao-ci-alert.mjs run.json jobs.json');
  if (process.env.GITHUB_REPOSITORY !== 'Khaey/Dao' || !process.env.GH_TOKEN)
    throw Error('Trusted GitHub repository and token required');
  const run = JSON.parse(readFileSync(runFile, 'utf8'));
  const jobs = JSON.parse(readFileSync(jobsFile, 'utf8'));
  const preliminary = prepareAlert(run, jobs);
  if (!preliminary.post) {
    console.log('Alert not required: ' + preliminary.reason);
    return;
  }
  // Paginate so a marker from an earlier comment page remains effective.
  const response = gh('--paginate', '--slurp',
    `repos/Khaey/Dao/issues/${preliminary.issue}/comments?per_page=100`);
  const pages = JSON.parse(response);
  const comments = pages.flat();
  const plan = prepareAlert(run, jobs, comments);
  if (!plan.post) {
    console.log('Alert not repeated: ' + plan.reason);
    return;
  }
  gh('-X', 'POST', `repos/Khaey/Dao/issues/${plan.issue}/comments`,
    '-f', `body=${plan.body}`);
  const message = 'Posted one GitHub alert to #' + plan.issue +
    ' for ' + plan.category + ', source run ' + run.id;
  console.log(message);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, message + '\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { runCli(); }
  catch (error) {
    console.error('Cannot emit trusted GitHub alert: ' + String(error.message || error).slice(0, 180));
    process.exitCode = 1;
  }
}
