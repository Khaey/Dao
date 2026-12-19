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
await step('outsider', [], () => login('ARTISAN_B'));
await step('project', ['client'], async () => {
  const gov = one(await rows(client(), 'governorates', 'name_fr=eq.Sousse&select=id'));
  need(gov?.id, 'Gouvernorat Sousse indisponible');
  const title = 'TEST DEV — #812 Parcours budget ' + runId;
  const existing = await rows(client(), 'project_versions', 'title=eq.' + encodeURIComponent(title) + '&select=project_id');
  need(!existing?.length, 'Dossier de ce run déjà créé, ne pas dupliquer');
  const p = one(await rpc(client(), 'create_project_draft', { p_project_type: 'renovation', p_surface_m2: 180,
    p_desired_start_date: day(-1), p_desired_end_date: day(14), p_indicative_budget_millimes: initial,
    p_governorate_id: gov.id, p_delegation_id: null, p_locality_id: null }));
  check(p?.id && p.client_id === client().id, 'Propriété du dossier non confirmée');
  console.log('TEST_PROJECT_ID=' + p.id);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, '\nDossier de test #812 : ' + p.id + '\n');
  await rpc(client(), 'update_project_draft', { p_project_id: p.id, p_title: title,
    p_description: 'Dossier synthétique de recette #812. Aucun engagement réel.',
    p_project_type: 'renovation', p_surface_m2: 180, p_desired_start_date: day(-1),
    p_desired_end_date: day(14), p_indicative_budget_millimes: initial, p_governorate_id: gov.id,
    p_delegation_id: null, p_locality_id: null });
  return { id: p.id, evidence: { projectId: p.id, initialMillimes: Number(p.indicative_budget_millimes), expectedMillimes: initial } };
});
await step('budget_initial', ['project'], async () => ({ evidence: await budget('initial', 0) }));
await step('lot', ['project'], async () => {
  const trade = one(await rows(client(), 'trades', 'code=eq.general_contractor&select=id'));
  need(trade?.id, 'Métier général indisponible');
  const r = one(await rpc(client(), 'add_project_request', { p_project_id: project(), p_trade_id: trade.id,
    p_title: 'Lot test rénovation', p_scope: 'Travaux synthétiques de recette #812', p_budget_millimes: lotBudget }));
  check(r?.id, 'Lot non créé'); return { id: r.id, evidence: { lotId: r.id, expectedBudgetMillimes: lotBudget } };
});
await step('estimate', ['project'], async () => {
  const v = one(await rows(client(), 'btp_catalog_versions', 'country_code=eq.TN&status=eq.published&select=id'));
  need(v?.id, 'Catalogue tunisien publié inaccessible');
  const w = one(await rows(client(), 'btp_works', 'catalog_version_id=eq.' + v.id + '&active=eq.true&select=id,unit_code&limit=1'));
  need(w?.id, 'Ouvrage actif inaccessible');
  const result = await rpc(client(), 'btp_estimate_command_v1', { p_action: 'calculate', p_idempotency_key: key(),
    p_input: { projectId: project(), label: 'TEST DEV #812 estimation', mode: 'reference',
      referenceDate: day(), includeAssistantScope: false, includeValidatedTakeoffs: false,
      lines: [{ workId: w.id, scopeKey: 'test-812', quantity: { value: '12.5', unit: w.unit_code },
        source: { kind: 'declared', reference: 'Quantité synthétique #812' } }] } });
  check(result?.id && result?.current?.result, 'Estimation enregistrée non confirmée');
  const computed = result.current.result;
  return { id: result.id, evidence: { estimateId: result.id, coverage: computed.coverage, totals: computed.totals } };
});
await step('submitted', ['project', 'lot'], async () => {
  const r = one(await rpc(client(), 'submit_project_for_review', { p_project_id: project() }));
  check(r?.status === 'client_review', 'Statut de soumission inattendu ' + r?.status);
  return { evidence: { status: r.status } };
});
await step('review', ['submitted', 'manager'], async () => {
  const body = { p_project_id: project(), p_approve: true, p_comment: 'Revue du dossier synthétique #812' };
  let r = one(await rpc(manager(), 'review_project', body));
  if (r?.status === 'dao_review') r = one(await rpc(manager(), 'review_project', body));
  check(r?.status === 'approved', 'Revue non approuvée ' + r?.status);
  return { evidence: { status: r.status, managerAuthorized: true } };
});
await step('publication', ['review', 'artisan', 'lot'], async () => {
  const p = one(await rpc(manager(), 'publish_project', { p_project_id: project(), p_visibility: 'invite_only',
    p_request_ids: [state.lot.id], p_contractor_ids: [artisan().profile], p_submission_deadline: null }));
  check(p?.id && p.visibility === 'invite_only', 'Consultation privée non confirmée');
  const pr = one(await rows(artisan(), 'publication_requests', 'publication_id=eq.' + p.id + '&select=id'));
  check(pr?.id, 'Lot de consultation inaccessible à l’artisan invité');
  return { id: p.id, request: pr.id, evidence: { publicationId: p.id, visibility: p.visibility } };
});
await step('quote', ['publication', 'artisan'], async () => {
  const v = one(await rpc(artisan(), 'create_bid_draft', { p_publication_id: state.publication.id }));
  check(v?.id, 'Brouillon de devis absent');
  const b = one(await rpc(artisan(), 'upsert_bid_item', { p_publication_id: state.publication.id,
    p_version_id: v.id, p_publication_request_id: state.publication.request,
    p_price_millimes: offer, p_duration_days: 10, p_inclusions: 'Périmètre synthétique #812', p_exclusions: null }));
  check(b?.id && Number(b.price_millimes) === offer, 'Montant du devis incorrect');
  const submitted = one(await rpc(artisan(), 'submit_bid_version', { p_version_id: v.id }));
  check(submitted?.status === 'submitted', 'Devis non soumis');
  return { id: b.id, evidence: { bidItemId: b.id, expectedMillimes: offer, observedMillimes: Number(b.price_millimes) } };
});
await step('award', ['quote'], async () => {
  const command = { p_idempotency_key: key(), p_bid_item_id: state.quote.id };
  const a = await rpc(client(), 'award_bid_item_atomic', command);
  const retry = await rpc(client(), 'award_bid_item_atomic', command);
  check(a?.award_item_id && a.award_id === retry.award_id, 'Attribution non idempotente');
  check(Number(a.items?.[0]?.agreed_millimes) === offer, 'Montant attribué différent du devis');
  return { id: a.award_id, item: a.award_item_id, evidence: { awardId: a.award_id, awardItemId: a.award_item_id, retryStable: true } };
});
await step('budget_award', ['award'], async () => ({ evidence: await budget('attribution', offer) }));
await step('rights', ['award', 'outsider', 'manager', 'artisan'], async () => {
  check(new Set([client().id, manager().id, artisan().id, state.outsider.id]).size === 4, 'Identités de recette non distinctes');
  const m = await rpc(manager(), 'native_execution_plan_v1', { p_project_id: project(), p_after_request_id: null, p_limit: 50 });
  const a = await rpc(artisan(), 'native_execution_plan_v1', { p_project_id: project(), p_after_request_id: null, p_limit: 50 });
  check(m?.viewer?.workspace === 'dao_manager' && a?.viewer?.workspace === 'contractor', 'Espaces de travail inattendus');
  let denied = false;
  try { await rpc(state.outsider, 'project_budget_v1', { p_project_id: project() }); }
  catch (e) { if (['42501','PGRST116','403'].includes(String(e.code))) denied = true; else throw e; }
  check(denied, 'Budget lisible par l’artisan non invité');
  return { evidence: { manager: m.viewer.workspace, artisan: a.viewer.workspace, outsiderDenied: true } };
});
await step('agreement', ['award', 'artisan'], async () => {
  const p = await rpc(client(), 'propose_precontract_agreement', { p_award_id: state.award.id,
    p_base_version_id: null, p_idempotency_key: randomUUID(), p_terms: { planned_start_date: day(-1),
      duration_days: 10, execution_terms: 'Modalités simulées #812', payment_mode: 'lot_end',
      installments: [{ label: 'Échéance simulée', due_date: day(9), amount_millimes: offer }] } });
  need(p?.agreement_id && p?.version_id, 'Échéancier indisponible');
  const body = () => ({ p_agreement_id: p.agreement_id, p_version_id: p.version_id, p_idempotency_key: randomUUID() });
  await rpc(client(), 'accept_precontract_agreement', body());
  const a = await rpc(artisan(), 'accept_precontract_agreement', body());
  check(a?.status === 'agreed' && a.contract_signed === false, 'Accord informatif non convenu');
  return { id: p.agreement_id, version: p.version_id, evidence: { status: a.status, nonEngaging: true } };
});
await step('planning', ['award', 'artisan'], async () => {
  const body = { p_award_item_id: state.award.item, p_activity_id: null, p_action: 'create',
    p_parent_activity_id: null, p_kind: 'activity', p_title: 'Activité test #812',
    p_scope: 'Planning synthétique', p_position: 0, p_planned_start: day(-1), p_planned_end: day(9),
    p_duration_days: 10, p_expected_revision: null, p_idempotency_key: key() };
  const p = await rpc(artisan(), 'native_execution_activity_write', body);
  check(p?.id, 'Activité de planning non enregistrée');
  return { id: p.id, evidence: { activityId: p.id, revision: p.revision } };
});
await step('planning_projection', ['planning'], async () => {
  const view = await req('/api/projects/native-execution?project_id=' + project() + '&limit=50', { app: true, user: client() });
  check(view.data?.activities?.items?.some(a => a.id === state.planning.id),
    'Activité enregistrée mais absente de la projection Client, supported=' + view.data?.activities?.supported);
  return { evidence: { clientPlanVisible: true } };
});
// Document de preuve synthétique, déposé par le client et contrôlé par le gestionnaire affecté.
function pdf() {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R >>',
    '<< /Length 0 >>\nstream\n\nendstream'];
  let s = '%PDF-1.4\n', offsets = [0];
  objects.forEach((v, i) => { offsets.push(Buffer.byteLength(s)); s += (i + 1) + ' 0 obj\n' + v + '\nendobj\n'; });
  const x = Buffer.byteLength(s);
  s += 'xref\n0 5\n0000000000 65535 f \n' + offsets.slice(1).map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('');
  s += 'trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n' + x + '\n%%EOF\n';
  return Buffer.from(s);
}
await step('proof', ['award', 'artisan', 'manager'], async () => {
  const bytes = pdf();
  const r = await req('/api/documents/project', { app: true, user: client(), method: 'POST',
    body: { project_id: project(), original_name: 'preuve-test-812.pdf', mime_type: 'application/pdf',
      size_bytes: bytes.length, share_scope: 'project_members' } });
  const d = r.data;
  need(d?.document?.id && d?.path && d?.token, 'Autorisation de dépôt indisponible');
  const db = createClient(target, env.DAO_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false },
    global: { headers: { Authorization: 'Bearer ' + client().token } } });
  const uploaded = await db.storage.from('dao-private').uploadToSignedUrl(d.path, d.token, bytes, { contentType: 'application/pdf' });
  if (uploaded.error) fail('Dépôt du document refusé', uploaded.error.code || 'STORAGE');
  const control = await rpc(manager(), 'document_file_control_v1', { p_document_id: d.document.id,
    p_decision: 'approved', p_reason: 'Contrôle de la preuve synthétique #812', p_idempotency_key: key() });
  check(control?.status === 'approved', 'Contrôle du document non confirmé');
  return { id: d.document.id, evidence: { documentId: d.document.id, status: control.status } };
});
await step('work', ['award', 'artisan'], async () => {
  const command = { p_award_item_id: state.award.item, p_bid_sub_lot_id: null, p_work_date: day(),
    p_note: 'Intervention synthétique #812', p_percent: 100, p_quote_line_id: null,
    p_executed_quantity_milli: 12500, p_quantity_unit: 'm2',
    p_document_ids: state.proof ? [state.proof.id] : [], p_idempotency_key: key() };
  const e = one(await rpc(artisan(), 'record_site_intervention_v2', command));
  const retry = one(await rpc(artisan(), 'record_site_intervention_v2', command));
  check(e?.id && retry?.id === e.id && Number(e.executed_quantity_milli) === 12500, 'Intervention non stable');
  return { id: e.id, evidence: { eventId: e.id, quantityMilli: 12500, retryStable: true, attachedProof: !!state.proof } };
});
await step('budget_work', ['work','award'], async () => ({ evidence: await budget('travaux', offer) }));
await step('observation', ['work'], async () => {
  const o = one(await rpc(client(), 'record_site_observation', { p_event_id: state.work.id,
    p_outcome: 'technical_validated', p_reason: 'Constat technique synthétique #812', p_idempotency_key: key() }));
  check(o?.outcome === 'technical_validated', 'Constat non validé');
  return { evidence: { outcome: o.outcome } };
});
async function situation(action, previous, extra = {}) {
  return rpc(previous.user, 'native_work_situation_command_v1', { p_action: action,
    p_situation_id: previous.id || null, p_project_id: project(), p_contractor_id: artisan().profile,
    p_period_start: day(-1), p_period_end: day(), p_lines: null, p_validated_lines: null,
    p_note: null, p_expected_revision: previous.revision || null, p_idempotency_key: key(), ...extra });
}
await step('situation', ['work', 'artisan'], async () => {
  const line = { lineId: randomUUID(), awardItemId: state.award.item, quoteLineId: null,
    label: 'Intervention test #812', quantityUnit: 'm2', quantityReportedMilli: '12500',
    sourceEventIds: [state.work.id], evidenceDocumentIds: [] };
  const a = await situation('create', { user: artisan() }, { p_lines: [line] });
  check(a?.situationId && a.status === 'draft', 'Situation brouillon absente');
  const b = await situation('submit', { user: artisan(), id: a.situationId, revision: a.revision });
  check(b.status === 'submitted', 'Situation non soumise');
  return { id: b.situationId, revision: b.revision, line: line.lineId, evidence: { status: b.status } };
});
await step('situation_review', ['situation', 'manager'], async () => {
  const s = state.situation;
  const lines = [{ lineId: s.line, quantityValidatedMilli: '12500' }];
  const a = await situation('manager_suggestion', { user: manager(), id: s.id, revision: s.revision }, { p_validated_lines: lines, p_note: 'Suggestion test #812' });
  const b = await situation('start_review', { user: client(), id: s.id, revision: a.revision });
  const c = await situation('validate_technical', { user: client(), id: s.id, revision: b.revision }, { p_validated_lines: lines });
  check(c.status === 'validated_technical', 'Situation technique non validée');
  return { evidence: { status: c.status, quantityMilli: 12500, managerSuggestion: true } };
});
await step('budget_situation', ['situation_review','award'], async () => ({ evidence: await budget('situation validée', offer) }));
await step('installment', ['agreement', 'award'], async () => {
  const a = state.agreement, events = [];
  for (const [user, type] of [[artisan(), 'declared'], [client(), 'verified'], [client(), 'authorized']]) {
    const r = await rpc(user, 'record_precontract_installment_event', { p_agreement_id: a.id,
      p_version_id: a.version, p_installment_no: 1, p_event_type: type, p_reason: 'Simulation #812',
      p_idempotency_key: randomUUID() });
    check(r.money_moved === false && r.payment_recorded === false, 'Absence de mouvement non attestée');
    events.push({ type, moneyMoved: r.money_moved, paymentRecorded: r.payment_recorded });
  }
  return { evidence: { expectedMillimes: offer, events } };
});
await step('budget_installment', ['installment','award'], async () => ({ evidence: await budget('échéance simulée', offer) }));
await step('inspection', ['award'], async () => {
  const a = await rpc(client(), 'request_native_technical_inspection_v1', { p_award_item_id: state.award.item,
    p_note: 'Inspection technique simulée #812', p_document_ids: state.proof ? [state.proof.id] : [], p_idempotency_key: key() });
  const b = await rpc(client(), 'record_native_technical_inspection_event_v1', { p_inspection_id: a.inspectionId,
    p_action: 'start', p_note: 'Début du constat test', p_document_ids: [], p_expected_revision: a.revision, p_idempotency_key: key() });
  check(b.status === 'in_progress', 'Inspection non démarrée');
  return { id: a.inspectionId, revision: b.revision, evidence: { status: b.status } };
});
await step('reserve', ['inspection'], async () => {
  const r = await rpc(client(), 'create_native_technical_reserve_v1', { p_award_item_id: state.award.item,
    p_inspection_id: state.inspection.id, p_title: 'Réserve test #812', p_description: 'Défaut synthétique à corriger',
    p_category: 'workmanship', p_severity: 'minor', p_location: 'Zone de test', p_bid_sub_lot_id: null,
    p_native_activity_id: null, p_due_date: null, p_document_ids: [], p_idempotency_key: key() });
  check(r?.status === 'open', 'Réserve non ouverte');
  const decisions = await rpc(client(), 'project_decisions_v1', { p_project_id: project(), p_limit: 100 });
  check(JSON.stringify(decisions).includes(r.reserveId), 'Réserve absente des décisions');
  return { id: r.reserveId, revision: r.revision, evidence: { status: r.status, decisionVisible: true } };
});
await step('inspection_complete', ['reserve', 'artisan'], async () => {
  const a = await rpc(artisan(), 'record_native_technical_reserve_event_v1', { p_reserve_id: state.reserve.id,
    p_action: 'declare_correction', p_note: 'Correction synthétique réalisée', p_document_ids: [],
    p_expected_revision: state.reserve.revision, p_idempotency_key: key() });
  const b = await rpc(client(), 'record_native_technical_reserve_event_v1', { p_reserve_id: state.reserve.id,
    p_action: 'confirm_resolved', p_note: 'Correction constatée en recette', p_document_ids: [],
    p_expected_revision: a.revision, p_idempotency_key: key() });
  check(b.status === 'resolved_confirmed', 'Réserve non levée');
  const c = await rpc(client(), 'record_native_technical_inspection_event_v1', { p_inspection_id: state.inspection.id,
    p_action: 'complete', p_note: 'Fin du constat technique simulé', p_document_ids: [],
    p_expected_revision: state.inspection.revision, p_idempotency_key: key() });
  check(c.status === 'technical_check_complete', 'Inspection technique non terminée');
  return { evidence: { reserve: b.status, inspection: c.status, legalReception: false } };
});
await step('budget_final', ['award'], async () => ({ evidence: await budget('fin', offer) }));

async function browserCheck(role, user) {
  const { chromium, expect } = require('@playwright/test');
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(safe(e)));
  const checks = [], displayed = {};
  try {
    await page.goto('https://dao-dev.logiclab.fr/auth/login');
    await page.getByPlaceholder('Votre email').fill(user.email);
    await page.getByPlaceholder('Mot de passe').fill(user.password);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await page.waitForURL('**/app**', { timeout: 30000 });
    if (role === 'artisan') {
      need(state.award, 'Aucune attribution à ouvrir');
      const r = await page.goto('https://dao-dev.logiclab.fr/app/native-execution/' + project());
      check(r?.status() === 200, 'Page de suivi artisan inaccessible');
      await expect(page.getByText('Lot test rénovation').first()).toBeVisible({ timeout: 20000 });
      checks.push('suivi artisan');
    } else {
      for (const tab of ['budget','planning','decisions']) {
        const r = await page.goto('https://dao-dev.logiclab.fr/app/projects/' + project() + '?tab=' + tab);
        check(r?.status() === 200, 'Page ' + tab + ' inaccessible');
        if (tab === 'budget') {
          const tiles = page.getByTestId('budget-tiles');
          await expect(tiles).toBeVisible({ timeout: 20000 });
          const tile = tiles.getByText('Budget projet', { exact: true }).locator('..').locator('p').first();
          const expected = new Intl.NumberFormat('fr-TN', { maximumFractionDigits: 3 }).format(initial / 1000).replace(/[  ]/g, ' ');
          await expect.poll(async () => (await tile.innerText()).replace(/[  ]/g, ' ')).toBe(expected + ' TND');
          await expect(page.getByTestId('project-budget')).toBeVisible({ timeout: 20000 });
          if (state.award && role === 'client') {
            const awarded = tiles.getByText('Montant attribué', { exact: true }).locator('..').locator('p').first();
            const expectedAward = new Intl.NumberFormat('fr-TN', { maximumFractionDigits: 3 }).format(offer / 1000).replace(/[  ]/g, ' ');
            await expect.poll(async () => (await awarded.innerText()).replace(/[  ]/g, ' ')).toBe(expectedAward + ' TND');
            await page.reload();
            await expect.poll(async () => (await awarded.innerText()).replace(/[  ]/g, ' ')).toBe(expectedAward + ' TND');
            await expect.poll(async () => (await tile.innerText()).replace(/[  ]/g, ' ')).toBe(expected + ' TND');
          }
          displayed.initial = await tile.innerText();
          if (state.award && role === 'client') displayed.awarded = await tiles.getByText('Montant attribué', { exact: true }).locator('..').locator('p').first().innerText();
          displayed.paidLabelInConsolidatedBudget = /\bPayé\b|\bPayés\b|\bPaiements? effectués?\b/i.test(await page.getByTestId('project-budget').innerText());
          displayed.balanceLabelInConsolidatedBudget = /\bSolde\b/i.test(await page.getByTestId('project-budget').innerText());
          checks.push('budget initial et attribution contrôlés après rechargement');
        } else if (tab === 'planning') {
          await expect(page.getByTestId('planning-tiles')).toBeVisible({ timeout: 20000 });
          checks.push('planning');
        } else {
          await expect(page.getByTestId('decision-tiles')).toBeVisible({ timeout: 20000 });
          checks.push('décisions');
        }
        check(!(await page.locator('[role="alert"]:not(#__next-route-announcer__)').count()), 'Alerte sur ' + tab);
      }
    }
    await page.waitForLoadState('networkidle', { timeout: 20000 });
    check(!errors.length, 'Erreur navigateur ' + errors.join(' | '));
    return { evidence: { role, checks, displayed, pageErrors: 0 } };
  } finally { await context.close(); await browser.close(); }
}
await step('browser_client', ['project','client'], () => browserCheck('client', client()));
await step('browser_artisan', ['project','artisan','award'], () => browserCheck('artisan', artisan()));
await step('browser_manager', ['project','manager','review'], () => browserCheck('manager', manager()));
await step('paid_balance_display', ['project','browser_client'], async () => {
  const view = await rpc(client(), 'project_budget_v1', { p_project_id: project() });
  const ui = state.browser_client.evidence.displayed;
  need(Object.hasOwn(view, 'paidMillimes') && Object.hasOwn(view, 'balanceMillimes')
    && ui.paidLabelInConsolidatedBudget && ui.balanceLabelInConsolidatedBudget,
    'Payé et solde indisponibles dans le budget consolidé. Attendus sans paiement réel, payé 0 et solde attribué 25000000 millimes si attribution.');
  return { evidence: { paid: view.paidMillimes, balance: view.balanceMillimes } };
});
report.push({ stage: 'legal_reception', status: 'BLOQUÉ',
  reason: 'Le parcours couvre le constat technique et les réserves. Aucune réception juridique distincte vérifiée.' });
const output = { sha: env.GITHUB_SHA, runId, projectId: state.project?.id, report };
console.log('RECIPE_812_REPORT=' + JSON.stringify(output));
if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY,
  '\n### Résultats #812\n\n~~~json\n' + JSON.stringify(output, null, 2) + '\n~~~\n');
if (report.some(r => r.status === 'FAIL' || r.status === 'BLOQUÉ')) process.exitCode = 1;
