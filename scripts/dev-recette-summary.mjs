#!/usr/bin/env node
// Reliable DEV recipe verdict. Produces a step summary AND a machine-readable
// artifact; a missing/partial/flaky report can never be declared successful.
import fs from 'node:fs';
import path from 'node:path';

const reportPath = process.argv[2];
const expectedCountRaw = process.env.DAO_RECETTE_EXPECTED_TESTS || '';
const expectedTestCount = /^[1-9][0-9]*$/.test(expectedCountRaw)
  ? Number(expectedCountRaw) : null;
const shaVerified = process.env.DAO_RECETTE_SHA_VERIFIED === '1';
const parityVerified = process.env.DAO_RECETTE_PARITY_BEFORE === '1' && process.env.DAO_RECETTE_PARITY_AFTER === '1';
const outputPath = reportPath ? path.join(path.dirname(reportPath), 'recette-verdict.json') : null;
const metadata = {
  source_sha: process.env.DAO_RECETTE_EXPECTED_SHA || null,
  sha_verified: shaVerified,
  migration_parity_verified: parityVerified,
  expected_test_count: expectedTestCount,
  source_ci_run_id: process.env.DAO_RECETTE_SOURCE_RUN_ID || null,
  recipe_run_id: process.env.GITHUB_RUN_ID || null,
  recipe_run_attempt: process.env.GITHUB_RUN_ATTEMPT || null,
  mode: process.env.DAO_RECETTE_AUTO === '1' ? 'automatic-smoke' : 'manual',
  environment: 'dev',
  url: 'https://dao-dev.logiclab.fr',
};
const clean = value => String(value ?? '')
  .replace(/\u001b\[[0-9;]*m/g, '')
  .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[email]')
  .replace(/\beyJ[A-Za-z0-9_.-]{30,}\b/g, '[token]')
  .replace(/\bBearer\s+\S+/gi, 'Bearer [redacted]')
  .replace(/[\r\n]+/g, ' ')
  .trim();
const cell = value => clean(value).replace(/\|/g, '\\|');
const results = [];
let globalFailures = [];
let testWallDurationMs = null;

if (!reportPath || !fs.existsSync(reportPath)) {
  globalFailures.push('Rapport JSON absent : tests non executés ou echec avant la recette.');
} else {
  try {
    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
    if (!Array.isArray(report.suites)) throw new Error('Tableau suites manquant');
    // La durée de Playwright n'inclut ni l'installation ni le déploiement.
    if (Number.isFinite(report.stats?.duration) && report.stats.duration >= 0)
      testWallDurationMs = report.stats.duration;
    const walk = (suite, titles) => {
      const current = suite.title && !suite.title.endsWith('.ts') ? [...titles, suite.title] : titles;
      for (const spec of suite.specs || []) {
        for (const test of spec.tests || []) {
          const attempts = test.results || [];
          const last = attempts.at(-1) || {};
          // Compte de recette réellement ouvert par la fixture as(role).
          // Aucun identifiant personnel, mail ou secret n'est extrait.
          const roles = [...new Set((test.annotations || [])
            .filter(annotation => annotation.type === 'dao.role')
            .map(annotation => clean(annotation.description).slice(0, 40))
            .filter(Boolean))].sort();
          const durationMs = attempts.reduce((sum, attempt) => sum +
            (Number.isFinite(attempt.duration) && attempt.duration >= 0 ? attempt.duration : 0), 0);
          const verdict = test.status === 'expected' || test.status === 'passed' ? 'PASS'
            : test.status === 'flaky' ? 'FLAKY'
            : test.status === 'skipped' ? 'UNTESTED' : 'FAIL';
          results.push({
            file: spec.file ?? suite.file ?? 'unknown',
            title: [...current, spec.title].join(' › '),
            project: test.projectName ?? 'unknown',
            roles,
            duration_ms: durationMs,
            verdict,
            error: verdict === 'FAIL' || verdict === 'FLAKY'
              ? clean(last.error?.message || last.status || test.status).slice(0, 180) : '',
          });
        }
      }
      for (const child of suite.suites || []) walk(child, current);
    };
    for (const suite of report.suites) walk(suite, []);
    if (!results.length) globalFailures.push('Rapport valide mais aucun scénario mesuré.');
    globalFailures = globalFailures.concat((report.errors || []).map(x => clean(x.message ?? x)).filter(Boolean));
  } catch {
    // Never echo raw JSON; malformed reports could contain credentials.
    globalFailures.push('Rapport JSON mal formé : aucun verdict fiable.');
  }
}
// The report itself cannot attest that the source/deployed revision still
// matches main. The post-test GitHub API guard sets this only on success.
if (process.env.DAO_RECETTE_EXPECTED_SHA && !shaVerified) {
  globalFailures.push('Revision non attestee apres la recette : SHA modifie ou controle non execute.');
}
if (!parityVerified) globalFailures.push('Parite migrations DEV non attestee avant et apres la recette.');
if (process.env.DAO_RECETTE_AUTO === '1' && expectedTestCount === null) {
  globalFailures.push('Inventaire Playwright attendu absent pour la recette automatique.');
}
if (expectedTestCount !== null && results.length !== expectedTestCount) {
  globalFailures.push('Rapport partiel : ' + results.length +
    ' scenarios mesures sur ' + expectedTestCount + ' attendus.');
}
const counts = {
  PASS: results.filter(x => x.verdict === 'PASS').length,
  FAIL: results.filter(x => x.verdict === 'FAIL').length,
  FLAKY: results.filter(x => x.verdict === 'FLAKY').length,
  UNTESTED: results.filter(x => x.verdict === 'UNTESTED').length,
};
const verdict = globalFailures.length || counts.FAIL ? 'FAIL'
  : counts.UNTESTED ? 'INCOMPLETE'
  : counts.FLAKY ? 'FLAKY'
  : 'PASS';
const summary = {
  ...metadata, verdict, observed_test_count: results.length,
  test_wall_duration_ms: testWallDurationMs,
  observed_attempt_duration_ms: results.reduce((sum, scenario) => sum + scenario.duration_ms, 0),
  counts, global_failures: globalFailures, scenarios: results,
};
if (outputPath) {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, JSON.stringify(summary, null, 2) + '\n', { mode: 0o600 });
}
const lines = [
  '## Recette DEV — ' + metadata.url,
  '',
  '**Verdict ' + verdict + ' : PASS ' + counts.PASS +
    ' · FAIL ' + counts.FAIL + ' · FLAKY ' + counts.FLAKY + ' · UNTESTED ' + counts.UNTESTED + '**',
  '',
  'Mode : ' + metadata.mode + ' · SHA : ' + (metadata.source_sha || 'non attesté') +
    ' · CI source : ' + (metadata.source_ci_run_id || 'manuel') +
    ' · SHA vérifié : ' + (shaVerified ? 'oui' : 'non') +
    ' · Scénarios attendus : ' + (expectedTestCount ?? 'non attesté'),
  '',
  'Durée Playwright : ' + (testWallDurationMs === null ? 'non attestée' : testWallDurationMs + ' ms') +
    ' · Somme des tentatives : ' + summary.observed_attempt_duration_ms + ' ms',
  '',
  '| Résultat | Appareil | Comptes de recette | Durée (ms) | Scénario | Fichier | Détail |',
  '|---|---|---|---:|---|---|---|',
  ...results.map(x => '| ' + x.verdict + ' | ' + cell(x.project) + ' | ' +
    cell(x.roles.length ? x.roles.join(', ') : 'non renseigné') + ' | ' + x.duration_ms + ' | ' +
    cell(x.title) + ' | ' + cell(x.file) + ' | ' + cell(x.error) + ' |'),
  '',
  'Rapport HTML et captures d’échecs : artefact du run. Verdict JSON : recette-verdict.json.',
];
for (const error of globalFailures) lines.push('', 'Erreur globale : ' + clean(error).slice(0, 220));
console.log(lines.join('\n'));
if (verdict !== 'PASS') process.exitCode = 1;
