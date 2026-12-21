// Relecture #812 du dossier synthétique existant. Aucune mutation métier.
import { appendFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setTimeout as pause } from 'node:timers/promises';
import { resolve } from 'node:path';

const require = createRequire(resolve('dao-frontend/package.json'));
const target = 'https://nmbpjdltirotoifwuzat.supabase.co';
const env = process.env;
const report = [], state = {};
const runId = env.GITHUB_RUN_ID || 'local';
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
  check(a.awarded?.count === 1 && a.lots?.length === 1 && Number(a.lots[0].clientBudgetMillimes) === lotBudget,
    'Lot ou nombre d’attributions inattendu');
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
await step('final_inspection', ['award'], async () => {
  const args = { p_project_id: project(), p_award_item_id: state.award.item,
    p_before_created_at: null, p_before_id: null, p_limit: 50 };
  const list = await rpc(client(), 'native_technical_inspections_v1', args);
  const final = list.items.filter(x => x.requestNote === 'Réception technique finale simulée #812');
  check(!list.hasMore && final.length === 1 && final[0].status === 'technical_check_complete', 'Constat final non confirmé');
  const reserves = await rpc(client(), 'native_technical_reserves_v1', { ...args, p_inspection_id: final[0].id });
  check(!reserves.hasMore && reserves.items.length === 1 && reserves.items[0].status === 'resolved_confirmed',
    'Levée de la réserve finale non confirmée');
  return { evidence: { technicalCheckComplete: true, reserveResolved: true, legalReception: 'non vérifiée' } };
});
await step('plans', ['project'], async () => {
  const v = one(await rows(client(), 'btp_catalog_versions', 'country_code=eq.TN&status=eq.published&select=id'));
  need(v?.id, 'Catalogue TN indisponible');
  const works = await rows(client(), 'btp_works', 'catalog_version_id=eq.' + v.id +
    '&active=eq.true&code=eq.btp_work_architectural_plans&select=id,unit_code');
  need(works.length === 1, 'Sélection des plans non unique');
  const [w] = works;
  const { result } = await rpc(client(), 'btp_estimate_command_v1', { p_action: 'preview', p_idempotency_key: null,
    p_input: { projectId: project(), mode: 'reference', referenceDate: day(), includePrivateAssumptions: false,
      includeAssistantScope: false, includeValidatedTakeoffs: false,
      lines: [{ workId: w.id, scopeKey: 'test-812', quantity: { value: '12.5', unit: w.unit_code },
        source: { kind: 'declared', reference: 'Quantité synthétique #812' } }] } });
  check(result.lines.length === 1 && result.lines[0].workCode === 'btp_work_architectural_plans', 'Ouvrage incorrect');
  if (result.coverage.pricedLines === 0) {
    check(result.lines[0].missing.includes('price_missing') &&
      ['htMinMinor','htMaxMinor','ttcMinMinor','ttcMaxMinor'].every(k => result.totals[k] === null), 'Prix absent mal traité');
  }
  return { evidence: { coverage: result.coverage, missing: result.lines[0].missing, totals: result.totals } };
});
await step('installment', ['award'], async () => {
  const s = await rpc(client(), 'precontract_installment_snapshot', { p_award_id: state.award.id });
  check(s.installments.length === 1 && s.installments[0].status === 'authorized' &&
    Number(s.installments[0].amount_millimes) === offer && s.money_moved === false &&
    s.payment_recorded === false && s.debt_created === false, 'Échéance de simulation non conforme');
  return { evidence: { authorizedMillimes: offer, moneyMoved: s.money_moved, paymentRecorded: s.payment_recorded } };
});
for (const [user, role] of [[client(),'client'], [artisan(),'contractor'], [manager(),'dao_manager']]) {
  if (!user || !state.award) continue; // Le prérequis manquant a déjà fait échouer la campagne.
  await step('planning_' + role, ['award'], async () => {
    const v = await req('/api/projects/native-execution?project_id=' + project() + '&limit=50', { app: true, user });
    const activity = v.data?.activities?.items?.find(a => a.title === 'Activité test #812');
    check(v.data?.viewer?.workspace === role && activity?.plannedDates?.durationDays === 10, 'Planning absent');
    return { evidence: { role, durationDays: 10 } };
  });
  await step('rights_' + role, ['award'], async () => {
    if (role === 'contractor') {
      try { await rpc(user, 'project_budget_v1', { p_project_id: project() }); }
      catch (e) { if (e.code === '42501') return { evidence: { privateBudgetDenied: true } }; throw e; }
      fail('Budget privé accessible à l’Artisan');
    }
    const d = await rpc(user, 'project_decisions_v1', { p_project_id: project() });
    check(d.viewerRole === (role === 'client' ? 'client' : 'manager') && !d.truncated && !d.total, 'Décisions inattendues');
    return { evidence: { viewerRole: d.viewerRole, pending: d.total } };
  });
}
const { chromium, expect } = require('@playwright/test');
const captures = [];
async function capture(page, panel, name) {
  // Capturer uniquement les panneaux du dossier synthétique, jamais la session ni la navigation.
  await page.evaluate(() => document.fonts.ready);
  await panel.scrollIntoViewIfNeeded();
  const content = await panel.innerText();
  need(!content.includes('@') && !Object.entries(env).some(([k,v]) => /^(DAO_RECETTE_|DAO_SUPABASE_)/.test(k) && v?.length >= 4 && content.includes(v)),
    'Capture refusée : contenu à vérifier');
  const file = name + '.png';
  await panel.screenshot({
    path: resolve('proofs-812', file), animations: 'disabled', timeout: 15000,
    mask: [panel.locator('img, input, textarea, [data-private]'), panel.locator('[data-testid="budget-situations"] ~ *')],
    maskColor: '#f5f0e7',
  });
  captures.push(file);
}
async function budgetScreen(page, name, trace) {
  trace.stage = 'chargement du budget';
  const panel = page.getByTestId('project-budget');
  const tiles = page.getByTestId('budget-tiles');
  await expect(tiles).toContainText(/100\s*000\s*TND/, { timeout: 20000 });
  await expect(panel.getByTestId('budget-payments')).toBeVisible({ timeout: 20000 });
  trace.stage = 'montants des tuiles';
  const awarded = /^25\s*000\s*TND$/;
  const gap = /^[-−]\s*5\s*000\s*TND$/;
  await expect(tiles.getByTestId('budget-awarded')).toHaveText(awarded);
  await expect(tiles.getByTestId('budget-gap')).toHaveText(gap);
  // Relire la ligne du lot, indépendamment des deux tuiles et du panneau consolidé.
  trace.stage = 'budget et écart du lot';
  const grids = page.getByRole('grid', { name: 'Budget par lot', exact: true });
  await expect(grids).toHaveCount(2);
  const lot = grids.first().locator('tbody tr[data-row-index]');
  await expect(lot).toHaveCount(1);
  await expect(lot.locator('td').nth(1)).toHaveText(/^30\s*000\s*TND$/);
  await expect(lot.locator('td').nth(2)).toHaveText(awarded);
  await expect(lot.locator('td').nth(3)).toHaveText(gap);
  trace.stage = 'attribué initial et révisé du consolidé';
  const detail = panel.locator('tbody tr[data-row-index]');
  await expect(detail).toHaveCount(1);
  await expect(detail.locator('td').nth(2)).toHaveText(awarded);
  await expect(detail.locator('td').nth(4)).toHaveText(awarded);
  await expect(panel.getByText('Attribué révisé', { exact: true }).first().locator('..')).toContainText(/25\s*000\s*TND/);
  trace.stage = 'soldes et actions';
  await expect(panel.getByTestId('budget-payments').locator('dd')).toHaveText(['Indisponible','Indisponible']);
  if (name.startsWith('manager-')) await expect(page.getByRole('link', { name: 'Budget prévisionnel détaillé' })).toHaveCount(0);
  // Le texte peut être exact tout en étant coupé en milieu de groupe à 390 px.
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const readable = await tiles.locator('p').filter({ hasText: /TND/ }).evaluateAll(labels => {
    const amounts = labels.filter(label => /^[-−]?\d[\d\s]*TND$/.test(label.textContent.trim()));
    return amounts.length >= 3 && amounts.every(label => {
      const node = label.firstChild;
      if (!label.clientWidth || label.scrollWidth > label.clientWidth || node?.nodeType !== Node.TEXT_NODE) return false;
      const range = document.createRange();
      for (const token of node.data.matchAll(/\S+/g)) {
        range.setStart(node, token.index);
        range.setEnd(node, token.index + token[0].length);
        if (range.getClientRects().length !== 1) return false;
      }
      return true;
    });
  });
  check(readable, name + ' : groupe de chiffres ou devise coupé dans les tuiles');
  if (page.viewportSize()?.width === 390) {
    const labels = await tiles.locator('p > span[aria-hidden="true"]').evaluateAll(nodes =>
      nodes.map(node => {
        const rect = node.getBoundingClientRect();
        return rect.width > 0 && rect.height <= 2 * parseFloat(getComputedStyle(node).lineHeight) + 1;
      }));
    check(labels.length === 2 && labels.every(Boolean), name + ' : libellés Budget sur plus de deux lignes');
  }
  await capture(page, tiles, name + '-tuiles');
  await capture(page, panel, name + '-consolide');
  await capture(page, panel.getByTestId('budget-payments'), name + '-paiements');
}
async function estimateScreen(page, name) {
  const panel = page.getByTestId('estimate-result');
  await expect(panel).toContainText('Plans architecturaux', { timeout: 25000 });
  await expect(panel).toContainText('0 ligne chiffrée sur 1');
  await expect(panel).toContainText('Aucun tarif sourcé et vérifié');
  await expect(panel).toContainText('Aucun montant ne peut être annoncé.');
  await expect(panel.locator('dd')).toHaveCount(0);
  await capture(page, panel, name);
}
async function qualityScreen(page, name, trace) {
  trace.stage = 'ouverture du lot';
  await page.getByRole('button', { name: 'Détails / options', exact: true }).click({ timeout: 25000 });
  const panel = page.getByRole('heading', { name: 'Contrôles techniques et réserves (facultatif)' }).locator('xpath=../..');
  trace.stage = 'chargement des contrôles';
  await expect(panel).toBeVisible({ timeout: 20000 });
  await expect(panel.getByText('Chargement…', { exact: true })).toHaveCount(0, { timeout: 20000 });
  check(await panel.getByRole('alert').count() === 0, 'Contrôles techniques indisponibles');
  const inspection = panel.locator('li').filter({ hasText: 'Réception technique finale simulée #812' });
  const reserve = panel.locator('li').filter({ hasText: 'Réserve finale simulée #812' });
  trace.stage = 'lecture du constat';
  await expect(inspection).toContainText('Contrôle technique terminé', { timeout: 20000 });
  trace.stage = 'lecture de la réserve';
  await expect(reserve).toContainText('Levée confirmée', { timeout: 20000 });
  trace.stage = 'portée du contrôle';
  await expect(panel).toContainText('ni une réception juridique');
  trace.stage = 'captures du contrôle';
  await capture(page, panel.locator('div').first(), name + '-portee');
  await capture(page, inspection, name + '-constat');
  await capture(page, reserve, name + '-reserve');
}
const screens = {
  budget: ['/app/projects/' + fixtureId + '?tab=budget', budgetScreen],
  estimation: ['/app/projects/' + fixtureId + '/estimate', estimateScreen],
  technique: ['/app/native-execution/' + fixtureId + '?section=planning', qualityScreen],
};
for (const role of ['client','manager','artisan']) {
  await step('login_ui_' + role, ['project',role], async () => {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await page.goto('https://dao-dev.logiclab.fr/auth/login');
      await page.getByPlaceholder('Votre email').fill(state[role].email);
      await page.getByPlaceholder('Mot de passe').fill(state[role].password);
      await page.getByPlaceholder('Mot de passe').press('Enter');
      await page.waitForURL('**/app**');
      return { session: await page.context().storageState() };
    } catch { fail('Connexion navigateur indisponible pour ' + role); }
    finally { await browser.close(); }
  });
  const targets = role === 'client' ? Object.keys(screens) : role === 'manager' ? ['budget','technique'] : ['technique'];
  for (const screen of targets) for (const width of [1440,390]) {
    const height = width === 390 ? 844 : 900;
    const label = [role, screen, width + 'x' + height].join('-');
    await step(label, ['login_ui_' + role], async () => {
      const browser = await chromium.launch();
      const [path, verify] = screens[screen];
      const trace = { stage: 'navigation', http: [], retries: 0 };
      let phase = 'ouverture';
      try {
        const page = await browser.newPage({ viewport: { width, height }, storageState: state['login_ui_' + role].session });
        const errors = [];
        page.on('pageerror', () => errors.push('pageerror'));
        // Diagnostic sans URL, jeton, données du dossier ni message d'exception Playwright.
        page.on('response', response => {
          const pathname = new URL(response.url()).pathname;
          if (!pathname.startsWith('/api/projects/native-execution')) return;
          const endpoint = pathname.match(/\/(inspections|reserves)(?:\/|$)/)?.[1] ??
            (pathname === '/api/projects/native-execution' ? 'planning' : 'autre');
          trace.http.push(endpoint + '=' + response.status());
        });
        for (const reload of [false,true]) {
          phase = reload ? 'apres-rechargement' : 'avant-rechargement';
          // Le panneau technique charge aussi les dépendances, jalons et situations.
          // Espacer ses consultations, une seule nouvelle lecture sur incident HTTP transitoire.
          if (screen === 'technique') await pause(12000);
          for (let attempt = 0; attempt < 2; attempt++) {
            const start = trace.http.length;
            trace.stage = 'navigation';
            if (reload || attempt) await page.reload();
            else await page.goto('https://dao-dev.logiclab.fr' + path);
            try {
              await verify(page, label + '-' + phase, trace);
              break;
            } catch (e) {
              const temporary = trace.http.slice(start).some(x => /^planning=(429|502|503|504)$/.test(x));
              if (attempt || !temporary || errors.length || e.code || trace.stage === 'captures du contrôle') throw e;
              trace.retries++;
              await pause(65000);
            }
          }
          check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Débordement horizontal');
        }
        check(!errors.length, 'Erreur navigateur');
        const amounts = screen === 'budget' ? { initial, lotBudget, awarded: offer, gap: offer - lotBudget, revised: offer, paid: null, balance: null } : {};
        return { evidence: { role, screen, width, height, reloadStable: true, ...amounts, trace } };
      } catch (e) {
        const reason = e.code === 'ASSERT' || e.code === 'BLOCKED' ? e.message : 'contrôle navigateur non satisfait';
        fail([label, phase, trace.stage, reason, trace.http.join(',')].join(' · '));
      } finally { await browser.close(); }
    });
  }
}
await step('budget_final', ['award'], async () => ({ evidence: await budget('fin de relecture', offer) }));
await step('captures', [], async () => {
  // 2 budgets × 3 zones + 1 estimation + 3 rôles × 3 zones techniques, deux largeurs et deux lectures.
  check(new Set(captures).size === 64, 'Captures incomplètes');
  return { evidence: { count: captures.length } };
});
const output = { sha: env.GITHUB_SHA, runId, projectId: state.project?.id, report, captures };
console.log('RECIPE_812_REPORT=' + JSON.stringify(output));
if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY,
  '\n### Relecture #812\n\n~~~json\n' + JSON.stringify(output, null, 2) + '\n~~~\n');
if (report.some(r => r.status !== 'PASS')) process.exitCode = 1;
