#!/usr/bin/env node
// Read-only, secrets-free classification of a GitHub Actions run.
// The category is a diagnostic hint, NEVER a claim of root cause.
import { readFileSync, appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function classifyActionsRun(run, jobs) {
  const list = Array.isArray(jobs?.jobs) ? jobs.jobs : Array.isArray(jobs) ? jobs : [];
  const failed = list.filter(j => ['failure', 'timed_out', 'startup_failure'].includes(j.conclusion));
  if (run?.conclusion === 'startup_failure' || (run?.conclusion === 'failure' && list.length === 0))
    return { category: 'INFRA_BEFORE_JOB', explanation: 'Exécution arrêtée avant les jobs : aucune défaillance applicative démontrée.' };
  if (run?.conclusion === 'cancelled')
    return { category: 'CANCELLED', explanation: 'Exécution annulée, ne prouve pas une régression.' };
  // Un workflow vert avec la recette authentifiée SKIPPED n'est PAS
  // une preuve de recette PASS : le garde SHA peut écarter un run dépassé.
  if (run?.name === 'DAO DEV recette navigateur' &&
      run?.conclusion === 'success' &&
      list.some(job => job.name === 'Recette navigateur DEV' && job.conclusion === 'skipped'))
    return { category: 'RECETTE_SKIPPED', explanation: 'Workflow terminé mais job navigateur ignoré : aucun verdict métier PASS attesté.' };
  if (run?.name === 'DAO CI and DEV deploy' && run?.event === 'push' && run?.conclusion === 'success') {
    const confirmed = (jobName, stepName) => list.some(j => j.name === jobName && j.conclusion === 'success' && j.steps?.some(s => s.name === stepName && s.conclusion === 'success'));
    if (confirmed('CI timing summary', 'Record superseded candidate before deployment'))
      return { category: 'SUPERSEDED_NOT_RUN', explanation: 'Candidat dépassé avant déploiement ; aucune livraison ni successeur attesté.' };
    if (confirmed('deploy-dev', 'Record obsolete deployment'))
      return { category: 'OBSOLETE_MAIN', explanation: 'SHA dépassé explicitement confirmé ; aucune livraison DEV attestée.' };
    if (list.some(j => j.name === 'deploy-dev' && j.conclusion === 'skipped'))
      return { category: 'DEPLOY_NOT_RUN', explanation: 'Déploiement ignoré sans preuve explicite du motif ; aucune livraison DEV attestée.' };
  }
  if (run?.conclusion === 'success')
    return { category: 'PASS', explanation: 'Workflow terminé avec succès (ne prouve pas à lui seul une recette DEV).' };
  if (failed.some(j => j.name === 'deploy-dev'))
    return { category: 'DEPLOY_DEV', explanation: 'Job de déploiement DEV en échec ; consulter son étape et le SHA.' };
  if (failed.some(j => /Recette navigateur DEV/i.test(j.name)))
    return { category: 'RECETTE_DEV', explanation: 'Recette navigateur en échec : distinguer application, fixture et sélecteur avec le rapport JSON.' };
  if (failed.some(j => /FULL E2E|backend-verify|frontend-build/i.test(j.name)))
    return { category: 'CI_GATE', explanation: 'Contrôle CI échoué, diagnostiquer l’étape exacte sur la pile jetable.' };
  if (failed.length)
    return { category: 'WORKFLOW_JOB', explanation: 'Au moins un job est rouge ; rechercher la première étape défaillante.' };
  return { category: 'INDETERMINE', explanation: 'Les métadonnées ne suffisent pas à établir une cause.' };
}

function safe(value) {
  return String(value ?? '').replace(/[\r\n|]/g, ' ').slice(0, 200);
}
function report(run, jobs) {
  const { category, explanation } = classifyActionsRun(run, jobs);
  const items = Array.isArray(jobs?.jobs) ? jobs.jobs : Array.isArray(jobs) ? jobs : [];
  const failed = items.filter(j => ['failure', 'timed_out', 'startup_failure'].includes(j.conclusion));
  const sha = safe(run.head_sha);
  const url = 'https://github.com/' + safe(run.repository?.full_name || process.env.GITHUB_REPOSITORY || 'Khaey/Dao') +
    '/actions/runs/' + safe(run.id);
  const lines = [
    '### Diagnostic read-only : ' + category,
    '',
    '- Workflow : ' + safe(run.name),
    '- Run : ' + url,
    '- Conclusion : ' + safe(run.conclusion),
    '- Evènement : ' + safe(run.event),
    '- SHA source : ' + sha,
    '- Nombre de jobs : ' + items.length,
    '- Analyse : ' + explanation,
    '',
    '| Job en échec | Conclusion |',
    '|---|---|',
    ...failed.map(j => '| ' + safe(j.name) + ' | ' + safe(j.conclusion) + ' |'),
    '',
    'Le diagnostic ne déduit jamais une cause de permissions, de facturation ou de RLS sans logs supplémentaires.',
  ];
  return { category, markdown: lines.join('\n') };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [runPath, jobsPath] = process.argv.slice(2);
  if (!runPath || !jobsPath) {
    console.error('Usage: classify-actions-run.mjs run.json jobs.json');
    process.exitCode = 2;
  } else {
    try {
      const result = report(JSON.parse(readFileSync(runPath, 'utf8')), JSON.parse(readFileSync(jobsPath, 'utf8')));
      console.log(result.markdown);
      if (process.env.GITHUB_STEP_SUMMARY)
        appendFileSync(process.env.GITHUB_STEP_SUMMARY, result.markdown + '\n');
      if (process.env.GITHUB_ACTIONS === 'true' && result.category !== 'PASS')
        console.log('::warning::DAO Actions diagnostic: ' + result.category);
    } catch {
      console.error('Cannot classify: source run metadata missing or malformed.');
      process.exitCode = 2;
    }
  }
}
