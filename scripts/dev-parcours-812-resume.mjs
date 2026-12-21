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
  const prior = await rows(manager(), 'native_execution_activity_proposals',
    'award_item_id=eq.' + state.award.item + '&select=id&limit=1');
  need(!prior.length, 'Une proposition existe déjà, reprise manuelle nécessaire');
  const p = await rpc(manager(), 'native_execution_prepare_activity_change', {
    p_award_item_id: state.award.item, p_action: 'create', p_activity_id: null, p_parent_activity_id: null,
    p_kind: 'activity', p_title: 'Activité test #812', p_scope: 'Planning synthétique', p_position: 0,
    p_planned_start: day(-1), p_planned_end: day(9), p_duration_days: 10, p_expected_revision: null,
    p_idempotency_key: key() });
  check(p?.proposalId && p.activityId, 'Proposition de planning absente');
  for (const user of [client(), artisan()]) {
    const a = await rpc(user, 'native_execution_accept_activity_change', {
      p_proposal_id: p.proposalId, p_decision: 'accepted', p_idempotency_key: key() });
    if (user === artisan()) check(a.state === 'accepted', 'Planning non accepté par les deux parties');
  }
  return { id: p.activityId, evidence: { activityId: p.activityId, proposalId: p.proposalId, acceptedByBoth: true } };
});
await step('planning_projection', ['planning'], async () => {
  const v = await req('/api/projects/native-execution?project_id=' + project() + '&limit=50', { app: true, user: client() });
  check(v.data?.activities?.items?.some(a => a.id === state.planning.id),
    'Activité acceptée absente de la projection Client, supported=' + v.data?.activities?.supported);
  return { evidence: { clientPlanVisible: true } };
});
await step('work', ['award', 'artisan'], async () => {
  const existing = await rows(client(), 'site_log_events', 'project_id=eq.' + project() + '&select=id&limit=1');
  need(!existing.length, 'Un événement existe déjà, aucune nouvelle déclaration');
  const command = { p_award_item_id: state.award.item, p_bid_sub_lot_id: null, p_work_date: day(),
    p_note: 'Intervention synthétique #812', p_percent: 100, p_quote_line_id: null,
    p_executed_quantity_milli: 12500, p_quantity_unit: 'm2',
    p_document_ids: [], p_idempotency_key: key() };
  const e = one(await rpc(artisan(), 'record_site_intervention_v2', command));
  const retry = one(await rpc(artisan(), 'record_site_intervention_v2', command));
  check(e?.id && retry?.id === e.id && Number(e.executed_quantity_milli) === 12500, 'Intervention non stable');
  return { id: e.id, evidence: { eventId: e.id, quantityMilli: 12500, retryStable: true, attachedProof: false } };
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
await step('decisions_situation', ['situation'], async () => {
  const d = await rpc(client(), 'project_decisions_v1', { p_project_id: project(), p_limit: 100 });
  check(JSON.stringify(d).includes(state.situation.id), 'Situation soumise absente des décisions');
  return { evidence: { submittedSituationVisible: true } };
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
          if (role === 'client') await expect(page.getByTestId('project-budget')).toBeVisible({ timeout: 20000 });
          displayed.consolidatedBudgetVisible = await page.getByTestId('project-budget').isVisible();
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
          displayed.paidLabelInConsolidatedBudget = displayed.consolidatedBudgetVisible && /\bPayé\b|\bPayés\b|\bPaiements? effectués?\b/i.test(await page.getByTestId('project-budget').innerText());
          displayed.balanceLabelInConsolidatedBudget = displayed.consolidatedBudgetVisible && /\bSolde\b/i.test(await page.getByTestId('project-budget').innerText());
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
await step('manager_budget_api', ['award','manager'], async () => {
  const b = await rpc(manager(), 'project_budget_v1', { p_project_id: project() });
  check(Number(b.awarded?.amountMillimes) === offer, 'Budget gestionnaire inattendu');
  return { evidence: { awardedMillimes: Number(b.awarded.amountMillimes) } };
});
await step('browser_client', ['project','client'], () => browserCheck('client', client()));
await step('browser_manager', ['project','manager'], () => browserCheck('manager', manager()));
await step('manager_budget_ui', ['manager_budget_api','browser_manager'], async () => {
  check(state.browser_manager.evidence.displayed.consolidatedBudgetVisible,
    'Le budget consolidé est autorisé par RPC au gestionnaire mais son panneau est absent de la page Budget.');
  return { evidence: { consolidatedBudgetVisible: true } };
});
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
const output = { sha: env.GITHUB_SHA, sourceRunId: '50543464744', runId, projectId: state.project?.id, report };
console.log('RECIPE_812_REPORT=' + JSON.stringify(output));
if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY,
  '\n### Résultats #812\n\n~~~json\n' + JSON.stringify(output, null, 2) + '\n~~~\n');
if (report.some(r => r.status === 'FAIL' || r.status === 'BLOQUÉ')) process.exitCode = 1;
