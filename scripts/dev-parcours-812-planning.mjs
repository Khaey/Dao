// Recette métier #812. Les écritures sont limitées au dossier synthétique créé ici.
import { randomUUID } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const require = createRequire(resolve('dao-frontend/package.json'));
const { createClient } = require('@supabase/supabase-js');
const target = 'https://nmbpjdltirotoifwuzat.supabase.co';
const env = process.env;
const report = [], state = {};
const runId = env.GITHUB_RUN_ID || 'local';
const key = () => 'test812-' + randomUUID();
const day = (offset = 0) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const initial = 100000000, lotBudget = 30000000, offer = 25000000;
function fail(message, code = 'ASSERT') { const e = Error(message); e.code = code; throw e; }
function check(value, message) { if (!value) fail(message); }
function need(value, message) { if (!value) fail(message, 'BLOCKED'); return value; }
function one(value) { return Array.isArray(value) ? value[0] : value; }
function safe(e) {
  let message = String(e?.message || 'Request failed');
  for (const [name, value] of Object.entries(env)) {
    if (/^(DAO_RECETTE_|DAO_SUPABASE_)/.test(name) && value && value.length >= 4) message = message.split(value).join('[masqué]');
  }
  return message.replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]+/g, '[anonymisé]')
    .replace(/Bearer\s+\S+/gi, '[masqué]').slice(0, 350);
}
async function step(name, deps, fn) {
  const absent = deps.filter(d => !state[d]);
  if (absent.length) {
    report.push({ stage: name, status: 'BLOQUÉ', reason: 'Prérequis indisponible', dependencies: absent });
    return;
  }
  try {
    const result = await fn();
    state[name] = result ?? true;
    report.push({ stage: name, status: 'PASS', evidence: result?.evidence ?? undefined });
  } catch (e) {
    report.push({ stage: name, status: e?.code === 'BLOCKED' ? 'BLOQUÉ' : 'FAIL',
      code: String(e?.code || 'ERROR'), reason: safe(e) });
  }
}
function config() {
  need(env.DAO_FIXTURE_TARGET === 'dev' && env.DAO_SUPABASE_URL?.replace(/\/$/, '') === target,
    'Cible DEV protégée absente ou différente');
  need(env.DAO_SUPABASE_PUBLISHABLE_KEY, 'Clé publique DEV absente');
}
async function req(path, { user, method = 'GET', body, app = false } = {}) {
  const base = app ? 'https://dao-dev.logiclab.fr' : target;
  const response = await fetch(base + path, { method, redirect: 'error',
    headers: { ...(app ? {} : { apikey: env.DAO_SUPABASE_PUBLISHABLE_KEY }),
      Authorization: 'Bearer ' + (user?.token || env.DAO_SUPABASE_PUBLISHABLE_KEY),
      'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  let data;
  try { const t = await response.text(); data = t ? JSON.parse(t) : null; }
  catch { fail('Réponse non JSON pour ' + path.split('?')[0], 'HTTP_' + response.status); }
  if (!response.ok) fail(path.split('?')[0] + ' ' + (data?.message || data?.error || 'HTTP ' + response.status),
    data?.code || 'HTTP_' + response.status);
  return data;
}
const rpc = (user, name, body) => req('/rest/v1/rpc/' + name, { user, method: 'POST', body });
const rows = (user, table, query) => req('/rest/v1/' + table + '?' + query, { user });
async function login(role) {
  config();
  const email = env['DAO_RECETTE_' + role + '_EMAIL'];
  const password = env['DAO_RECETTE_' + role + '_PASSWORD'] || env.DAO_RECETTE_PASSWORD;
  need(email && password, 'Compte de recette protégé indisponible pour ' + role);
  let data;
  try { data = await req('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } }); }
  catch { fail('Connexion du rôle ' + role + ' refusée', 'BLOCKED'); }
  need(data?.access_token && data?.user?.id, 'Session de recette incomplète pour ' + role);
  return { token: data.access_token, id: data.user.id, email, password };
}
const client = () => state.client;
const artisan = () => state.artisan;
const manager = () => state.manager;
const project = () => state.project.id;
async function budget(label, expectedAward) {
  const a = await rpc(client(), 'project_budget_v1', { p_project_id: project() });
  const b = await rpc(client(), 'project_budget_v1', { p_project_id: project() });
  check(a.projectId === project(), 'Budget rattaché à un autre projet');
  check(String(a.awarded?.amountMillimes) === String(expectedAward), 'Montant attribué inattendu ' + JSON.stringify(a.awarded));
  check(String(a.revisedAwardedMillimes) === String(expectedAward), 'Montant révisé inattendu');
  check(JSON.stringify(a) === JSON.stringify(b), 'Deux lectures du budget diffèrent');
  const p = one(await rows(client(), 'projects', 'id=eq.' + project() + '&select=indicative_budget_millimes'));
  check(Number(p?.indicative_budget_millimes) === initial, 'Budget initial modifié');
  return { checkpoint: label, initialMillimes: Number(p.indicative_budget_millimes),
    awardedMillimes: Number(a.awarded.amountMillimes), revisedMillimes: Number(a.revisedAwardedMillimes),
    expectedUncommittedMillimes: initial - expectedAward, situations: a.situations?.byStatus,
    paidInBudgetResponse: Object.hasOwn(a, 'paidMillimes'), balanceInBudgetResponse: Object.hasOwn(a, 'balanceMillimes'),
    repeatedReadStable: true };
}
await step('client', [], () => login('CLIENT_A'));
await step('manager', [], () => login('GESTIONNAIRE'));
await step('artisan', [], async () => {
  const u = await login('ARTISAN_A');
  const p = one(await rows(u, 'contractor_profiles', 'user_id=eq.' + u.id + '&select=id,verification_status'));
  need(p?.id && p.verification_status === 'verified', 'Artisan de recette non vérifié ou profil inaccessible');
  return { ...u, profile: p.id };
});
// Reprise ciblée du seul dossier créé par le run initial #812.
const fixtureId = 'd18fd57f-7060-46b8-8c44-07b04fc6313b';
await step('project', ['client'], async () => {
  const p = one(await rows(client(), 'projects', 'id=eq.' + fixtureId + '&select=id,client_id,indicative_budget_millimes'));
  const v = one(await rows(client(), 'project_versions', 'project_id=eq.' + fixtureId + '&select=title&order=version_no.desc&limit=1'));
  check(p?.id === fixtureId && p.client_id === client().id && Number(p.indicative_budget_millimes) === initial
    && v?.title === 'TEST DEV — #812 Parcours budget 50543464744', 'Dossier de reprise non conforme');
  return { id: p.id, evidence: { projectId: p.id, initialMillimes: initial, ownerVerified: true } };
});
await step('award', ['project','artisan'], async () => {
  const a = one(await rows(client(), 'award_items', 'project_id=eq.' + project() + '&active=eq.true&select=id,award_id,contractor_id,agreed_millimes'));
  check(a?.id && a.contractor_id === artisan().profile && Number(a.agreed_millimes) === offer,
    'Attribution de reprise non conforme');
  return { id: a.award_id, item: a.id, evidence: { awardItemId: a.id, amountMillimes: Number(a.agreed_millimes) } };
});
await step('budget_reprise', ['award'], async () => ({ evidence: await budget('reprise', offer) }));
await step('planning', ['award','manager','artisan'], async () => {
  const view = await req('/api/projects/native-execution?project_id=' + project() + '&limit=50', { app: true, user: manager() });
  need(Array.isArray(view.data?.changeProposals) && !view.data.changeProposalsTruncated,
    'Propositions de planning indisponibles ou tronquées');
  const matches = view.data.changeProposals.filter(p => p.awardItemId === state.award.item && p.title === 'Activité test #812');
  check(matches.length <= 1, 'Plusieurs propositions de test existent');
  let proposal = matches[0];
  if (!proposal) {
    const other = view.data.changeProposals.filter(p => p.awardItemId === state.award.item);
    const activities = (view.data.activities?.items || []).filter(p => p.awardItemId === state.award.item);
    need(!other.length && !activities.length, 'Planning déjà renseigné, aucune création supplémentaire');
    const p = await rpc(manager(), 'native_execution_prepare_activity_change', {
      p_award_item_id: state.award.item, p_action: 'create', p_activity_id: null, p_parent_activity_id: null,
      p_kind: 'activity', p_title: 'Activité test #812', p_scope: 'Planning synthétique', p_position: 0,
      p_planned_start: day(-1), p_planned_end: day(9), p_duration_days: 10, p_expected_revision: null,
      p_idempotency_key: 'test812-plan-' + state.award.item });
    check(p?.proposalId && p.activityId, 'Proposition de planning absente');
    proposal = p;
  }
  need(['pending_acceptance','accepted'].includes(proposal.state), 'Proposition existante non utilisable');
  if (proposal.state !== 'accepted') {
    for (const [user, role] of [[client(),'client'], [artisan(),'contractor']]) {
      if ((proposal.acceptedBy || []).includes(role)) continue;
      const a = await rpc(user, 'native_execution_accept_activity_change', {
        p_proposal_id: proposal.proposalId, p_decision: 'accepted', p_idempotency_key: 'test812-' + role + '-' + proposal.proposalId });
      check(a.state === 'pending_acceptance' || a.state === 'accepted', 'Proposition refusée ou périmée');
    }
  }
  return { id: proposal.activityId, evidence: { proposalId: proposal.proposalId, activityId: proposal.activityId } };
});
await step('planning_projection', ['planning'], async () => {
  for (const [user, role] of [[client(),'client'], [artisan(),'contractor'], [manager(),'dao_manager']]) {
    const v = await req('/api/projects/native-execution?project_id=' + project() + '&limit=50', { app: true, user });
    const a = v.data?.activities?.items?.find(a => a.id === state.planning.id);
    check(v.data?.viewer?.workspace === role && a?.plannedDates?.start && a?.plannedDates?.end,
      'Activité absente de la projection ' + role);
    check(a.plannedDates.durationDays === 10, 'Durée du planning inattendue');
  }
  return { evidence: { roles: ['client','contractor','dao_manager'], activityVisible: true, durationDays: 10 } };
});
await step('budget_final', ['award'], async () => ({ evidence: await budget('fin planning', offer) }));
const output = { sha: env.GITHUB_SHA, sourceRunId: '50546828410', runId, projectId: state.project?.id, report };
console.log('RECIPE_812_REPORT=' + JSON.stringify(output));
if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY,
  '\n### Résultats planning #812\n\n~~~json\n' + JSON.stringify(output, null, 2) + '\n~~~\n');
if (report.some(r => r.status === 'FAIL' || r.status === 'BLOQUÉ')) process.exitCode = 1;
