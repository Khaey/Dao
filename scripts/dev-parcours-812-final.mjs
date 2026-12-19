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
// Constat final distinct du premier constat, réalisé après la situation validée.
await step('prerequisites', ['award','client'], async () => {
  const w = await rpc(client(), 'native_work_situations_v1', { p_project_id: project(), p_situation_id: null,
    p_before_created_at: null, p_before_id: null, p_limit: 50 });
  need(w.items?.some(x => x.status === 'validated_technical'), 'Situation technique validée absente');
  const log = await rpc(client(), 'site_execution_snapshot_v2', { p_project_id: project(),
    p_before_created_at: null, p_before_id: null, p_limit: 50 });
  need(log.events?.some(x => x.kind === 'intervention' || x.event_kind === 'intervention'), 'Intervention absente du carnet');
  const d = one(await rows(client(), 'documents', 'id=eq.b90f040c-13ef-4fc9-b06b-8e62c3010bca&project_id=eq.' +
    project() + '&select=id,status,owner_id,share_scope'));
  need(d?.status === 'approved' && d.owner_id === client().id && d.share_scope === 'project_members',
    'Preuve approuvée du Client indisponible');
  return { document: d.id, evidence: { validatedSituation: true, workRecorded: true, approvedProof: true } };
});
await step('final_inspection', ['prerequisites','award'], async () => {
  const list = await rpc(client(), 'native_technical_inspections_v1', { p_project_id: project(),
    p_award_item_id: state.award.item, p_before_created_at: null, p_before_id: null, p_limit: 50 });
  need(!list.hasMore, 'Liste des constats tronquée');
  const matching = list.items.filter(x => x.requestNote === 'Réception technique finale simulée #812');
  check(matching.length <= 1, 'Plusieurs constats finaux de test');
  let i = matching[0];
  if (!i) i = await rpc(client(), 'request_native_technical_inspection_v1', {
    p_award_item_id: state.award.item, p_note: 'Réception technique finale simulée #812',
    p_document_ids: [state.prerequisites.document], p_idempotency_key: 'test812-final-inspection-' + state.award.item });
  check(i.inspectionId || i.id, 'Constat final absent');
  const id = i.inspectionId || i.id;
  if (i.status === 'requested') {
    i = await rpc(client(), 'record_native_technical_inspection_event_v1', { p_inspection_id: id,
      p_action: 'start', p_note: 'Début du constat final simulé #812', p_document_ids: [],
      p_expected_revision: i.revision, p_idempotency_key: 'test812-final-start-' + id });
  }
  need(['in_progress','technical_check_complete'].includes(i.status), 'État du constat incompatible');
  return { id, revision: i.revision, status: i.status, evidence: { inspectionId: id, status: i.status } };
});
await step('final_reserve', ['final_inspection'], async () => {
  const i = state.final_inspection;
  const list = await rpc(client(), 'native_technical_reserves_v1', { p_project_id: project(),
    p_award_item_id: state.award.item, p_inspection_id: i.id, p_before_created_at: null, p_before_id: null, p_limit: 50 });
  need(!list.hasMore, 'Liste des réserves tronquée');
  const matching = list.items.filter(x => x.title === 'Réserve finale simulée #812');
  check(matching.length <= 1, 'Plusieurs réserves finales de test');
  let r = matching[0];
  if (!r) {
    need(i.status === 'in_progress', 'Constat déjà terminé');
    r = await rpc(client(), 'create_native_technical_reserve_v1', { p_award_item_id: state.award.item,
      p_inspection_id: i.id, p_title: 'Réserve finale simulée #812', p_description: 'Défaut synthétique constaté après travaux',
      p_category: 'workmanship', p_severity: 'minor', p_location: 'Zone de test', p_bid_sub_lot_id: null,
      p_native_activity_id: null, p_due_date: null, p_document_ids: [], p_idempotency_key: 'test812-final-reserve-' + i.id });
  }
  const id = r.reserveId || r.id;
  check(id, 'Réserve finale absente');
  if (r.status === 'open') r = await rpc(artisan(), 'record_native_technical_reserve_event_v1', {
    p_reserve_id: id, p_action: 'declare_correction', p_note: 'Correction finale simulée #812', p_document_ids: [],
    p_expected_revision: r.revision, p_idempotency_key: 'test812-final-correction-' + id });
  if (r.status === 'correction_declared') r = await rpc(client(), 'record_native_technical_reserve_event_v1', {
    p_reserve_id: id, p_action: 'confirm_resolved', p_note: 'Levée de réserve simulée #812', p_document_ids: [],
    p_expected_revision: r.revision, p_idempotency_key: 'test812-final-confirm-' + id });
  check(r.status === 'resolved_confirmed', 'Réserve finale non levée');
  return { id, evidence: { reserveId: id, status: r.status } };
});
await step('final_complete', ['final_inspection','final_reserve'], async () => {
  const i = state.final_inspection;
  if (i.status !== 'technical_check_complete') {
    const r = await rpc(client(), 'record_native_technical_inspection_event_v1', { p_inspection_id: i.id,
      p_action: 'complete', p_note: 'Fin du constat technique final simulé #812', p_document_ids: [],
      p_expected_revision: i.revision, p_idempotency_key: 'test812-final-complete-' + i.id });
    check(r.status === 'technical_check_complete', 'Constat final non terminé');
  }
  const list = await rpc(client(), 'native_technical_inspections_v1', { p_project_id: project(),
    p_award_item_id: state.award.item, p_before_created_at: null, p_before_id: null, p_limit: 50 });
  check(list.items.some(x => x.id === i.id && x.status === 'technical_check_complete'),
    'Constat final absent après relecture');
  return { evidence: { technicalCheckComplete: true, reserveResolved: true, legalReception: false } };
});
await step('budget_final', ['award'], async () => ({ evidence: await budget('après constat final', offer) }));
const output = { sha: env.GITHUB_SHA, sourceRunId: '50546828410', runId, projectId: state.project?.id, report };
console.log('RECIPE_812_REPORT=' + JSON.stringify(output));
if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY,
  '\n### Constat final #812\n\n~~~json\n' + JSON.stringify(output, null, 2) + '\n~~~\n');
if (report.some(r => r.status === 'FAIL' || r.status === 'BLOQUÉ')) process.exitCode = 1;
