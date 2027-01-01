import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { signIn, noSideScroll } from './support/signed-in';
import { missingBudgetExplanation } from '../../components/execution-native/budget-indicators';
import { holderSummary } from '../../components/project-tabs/holder-summary';
import type { MoneySummary } from '../../components/payments/model';

// Les captures de visa restent locales. Aucun fichier image ni trace n'est produit par la CI.
test.use({ screenshot: 'off', trace: 'off', video: 'off' });
const project = '20000000-0000-4000-8000-000000000001';
const user = '10000000-0000-4000-8000-000000000001';
const other = '10000000-0000-4000-8000-000000000002';
const ids = ['30000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000003'];
type Role = 'client' | 'contractor' | 'third';
type BudgetState = 'absent' | 'compensated' | 'no-estimate' | 'no-award' | 'complete' | 'unavailable';
const base: MoneySummary = {
  agreedMillimes: '10000000', netChangesMillimes: '1000000', acceptedChanges: 1, revisedMillimes: '11000000',
  confirmedMillimes: '12000000', confirmedCount: 2, advanceMillimes: '3000000', settlementMillimes: '9000000',
  pendingMillimes: '500000', pendingCount: 1, disputedMillimes: '200000', disputedCount: 1,
  history: { state: 'stated', role: 'client', at: null, reason: null },
  paidMillimes: null, balanceMillimes: null, maxBalanceMillimes: '-1000000',
  works: { situations: 0, valuedMillimes: null, unpricedLines: 0, duplicatedLines: 0, overQuantityLines: 0, indicative: true },
};
const paymentLot = (i: number, role: 'client' | 'contractor' | 'observer') => ({
  awardItemId: ids[i], awardId: 'award-' + i, requestId: 'r' + i, title: ['Maçonnerie', 'Peinture', 'Plomberie'][i],
  contractorName: 'Titulaire ' + i, active: true, viewerRole: role, summary: i === 0 ? base : {
    ...base, agreedMillimes: '5000000', netChangesMillimes: '0', acceptedChanges: 0, revisedMillimes: '5000000',
    confirmedMillimes: '1000000', advanceMillimes: '1000000', settlementMillimes: '0',
    history: { state: 'complete', role: 'client', at: null, reason: null }, paidMillimes: '1000000', balanceMillimes: '4000000', maxBalanceMillimes: '4000000',
  }, canDeclare: false, canStateHistory: false, canAnswerHistory: false, installments: null, payments: [],
});
const scopeLot = (i: number, role: 'client' | 'contractor') => ({
  awardItemId: ids[i], requestId: 'r' + i, title: ['Maçonnerie', 'Peinture', 'Plomberie'][i], contractorName: 'Titulaire ' + i,
  viewerRole: role, currentVersion: { versionNo: 1, works: [] }, versions: [], subLots: [], canPropose: false, changes: [],
});
function budget(state: BudgetState) {
  const hasEstimate = ['compensated', 'no-award', 'complete'].includes(state);
  const hasAward = ['compensated', 'no-estimate', 'complete'].includes(state);
  const planned = hasEstimate ? { available: true, approved: true, mode: 'manual', referenceDate: '2027-01-01',
    coverage: { status: 'complete', pricedLines: 2, totalLines: 2 }, totals: { htMinMinor: 10000000, htMaxMinor: 10000000, ttcMinMinor: 12000000, ttcMaxMinor: 12000000 } } : { available: false };
  return { projectId: project, nonContractual: true, currency: 'TND', planned,
    awarded: { count: hasAward ? 2 : 0, amountMillimes: hasAward ? '15000000' : '0' },
    acceptedChanges: { acceptedCount: state === 'compensated' ? 2 : 0, netMillimes: '0', plusMillimes: state === 'compensated' ? '1000000' : '0', minusMillimes: state === 'compensated' ? '1000000' : '0' },
    revisedAwardedMillimes: hasAward ? '15000000' : '0', paidMillimes: null, balanceMillimes: null,
    payments: { lots: hasAward ? 2 : 0, completeLots: 0, confirmedMillimes: '0', advanceMillimes: '0', pendingMillimes: '0', pendingCount: 0, disputedMillimes: '0', disputedCount: 0, maxBalanceMillimes: hasAward ? '15000000' : '0', cancelledAwardsMillimes: '0' },
    situations: { byStatus: {}, quantityOnly: true }, lots: hasAward ? [0, 1].map(i => {
      const amount = i === 0 ? '10000000' : '5000000';
      const change = state === 'compensated' ? (i === 0 ? '1000000' : '-1000000') : '0';
      const revised = (BigInt(amount) + BigInt(change)).toString();
      return { requestId: 'r' + i, title: i === 0 ? 'Maçonnerie' : 'Peinture', status: 'awarded',
        clientBudgetMillimes: null, coverage: { totalItems: 0, pricedItems: 0, status: 'no_items' },
        awarded: { awardItemId: ids[i], contractorName: 'Titulaire ' + i, amountMillimes: amount,
          netChangesMillimes: change, acceptedPriceChanges: state === 'compensated' ? 1 : 0,
          pendingScopeChanges: 0, revisedMillimes: revised },
        payments: { ...base, agreedMillimes: amount, netChangesMillimes: change,
          acceptedChanges: state === 'compensated' ? 1 : 0, revisedMillimes: revised,
          confirmedMillimes: '0', confirmedCount: 0, advanceMillimes: '0', settlementMillimes: '0',
          pendingMillimes: '0', pendingCount: 0, disputedMillimes: '0', disputedCount: 0,
          maxBalanceMillimes: revised, paidMillimes: null, balanceMillimes: null } };
    }) : [] };
}
async function setup(page: Page, role: Role, state: () => BudgetState = () => 'absent') {
  const calls: { path: string; method: string }[] = [];
  await page.route('**/rest/v1/**', route => {
    const request = route.request(), name = new URL(request.url()).pathname.split('/').pop();
    const single = request.headers().accept?.includes('vnd.pgrst.object');
    if (name === 'projects') {
      const row = { id: project, status: 'draft', project_type: 'renovation', project_stage: 'in_progress',
        client_id: role === 'client' ? user : other, confirmed_at: '2026-01-01T00:00:00Z', indicative_budget_millimes: null };
      return route.fulfill({ json: single ? row : [row] });
    }
    if (name === 'project_versions') return route.fulfill({ json: [{ id: 'pv1', project_id: project, version_no: 1, status: 'draft', title: 'Rénovation appartement', description: 'Chantier de test', project_type: 'renovation' }] });
    if (name === 'project_requests' || name === 'project_request_versions' || name === 'documents') return route.fulfill({ json: [] });
    if (name === 'project_decisions_v1') return route.fulfill({ json: { projectId: project, viewerRole: role === 'client' ? 'client' : 'contractor', items: [], total: 0, mineCount: 0, byKind: {} } });
    return route.fulfill({ json: request.url().includes('/rpc/') ? null : [] });
  });
  await page.route('**/api/**', route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    calls.push({ path, method: req.method() });
    if (path === '/api/projects/team') return route.fulfill({ json: { data: { members: [{ id: 'm1', user_id: user, name: 'Compte essai', participation_role: role === 'client' ? 'client' : 'contractor', status: 'accepted', created_at: '2026-01-01T00:00:00Z' }], invitations: [], events: [], is_client: role === 'client', can_prepare: true, can_view_private_details: role === 'client' } } });
    if (path === '/api/projects/budget') return state() === 'unavailable'
      ? route.fulfill({ status: 503, json: { error: 'Budget temporairement indisponible.' } })
      : route.fulfill({ json: { data: budget(state()) } });
    if (path === '/api/projects/payments') {
      if (role === 'third') return route.fulfill({ status: 403, json: { error: 'Accès refusé.' } });
      const lots = role === 'client' ? [paymentLot(0, 'client'), paymentLot(1, 'client'), paymentLot(2, 'client')]
        : [paymentLot(0, 'contractor'), paymentLot(1, 'contractor')];
      return route.fulfill({ json: { data: { projectId: project, declarativeOnly: true, moneyMoved: false, debtCreated: false, lots } } });
    }
    if (path === '/api/projects/scope-changes') {
      if (role === 'third') return route.fulfill({ status: 403, json: { error: 'Accès refusé.' } });
      const lots = (role === 'client' ? [0, 1, 2] : [0, 1]).map(i => scopeLot(i, role));
      return route.fulfill({ json: { data: { projectId: project, catalogVersion: null, lots } } });
    }
    return route.fulfill({ status: 503, json: { error: 'Indisponible.' } });
  });
  await signIn(page, role === 'client' ? 'client' : 'contractor', 'Compte essai');
  return calls;
}
async function language(page: Page, lang: 'fr' | 'ar') {
  await page.evaluate(value => localStorage.setItem('dao:langue', value), lang);
}
async function capture(page: Page, name: string) {
  const dir = process.env.DEV21_PRIVATE_SHOTS;
  if (!dir || process.env.CI) return;
  mkdirSync(dir, { recursive: true });
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.screenshot({ path: join(dir, name + '-' + test.info().project.name + '.png'), scale: 'css', animations: 'disabled' });
}
async function frame(page: Page, id: string) {
  await page.getByTestId(id).evaluate(el => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
  await page.evaluate(() => window.scrollBy(0, -85));
}

test('budget : explications conditionnelles et montants conservés', async () => {
  expect(missingBudgetExplanation(false, false)).toHaveLength(2);
  expect(missingBudgetExplanation(false, true)).toEqual(['Aucune estimation.']);
  expect(missingBudgetExplanation(true, false)).toEqual(['Aucun lot attribué, donc aucun montant révisé.']);
  expect(missingBudgetExplanation(true, true)).toEqual([]);
  expect(holderSummary(base)).toEqual({ paid: null, balance: null, overpaid: '1000000' });
  expect(holderSummary({ ...base, history: { ...base.history, state: 'complete' }, paidMillimes: '12000000', balanceMillimes: '-1000000' }))
    .toEqual({ paid: '12000000', balance: '-1000000', overpaid: '1000000' });
});

for (const lang of ['fr', 'ar'] as const) {
  test('budget client : états et erreurs ' + lang, async ({ page }) => {
    let state: BudgetState = 'absent';
    await setup(page, 'client', () => state);
    await language(page, lang);
    const open = async () => { await page.goto('/app/projects/' + project + '?tab=budget'); };
    await open();
    if (lang === 'ar') await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    const tiles = page.getByTestId('project-budget-tiles'), note = page.getByTestId('budget-missing-explanation');
    await expect(tiles.locator(':scope > div')).toHaveCount(4);
    expect(await tiles.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(4);
    await expect(note).toBeVisible();
    await expect(note).toContainText(lang === 'fr' ? 'Aucune estimation.' : 'ما فمّا حتّى تقدير.');
    await expect(note).toContainText(lang === 'fr' ? 'Aucun lot attribué' : 'ما تعطى حتّى قسم');
    await frame(page, 'project-budget-tiles'); await capture(page, 'budget-absent-' + lang);
    for (const [next, expected] of [['no-estimate', 1], ['no-award', 1], ['complete', 0], ['compensated', 0]] as const) {
      state = next; await page.reload();
      await expect(tiles).toBeVisible();
      if (expected) {
        await expect(note.locator('span')).toHaveCount(expected);
        await expect(note).toContainText(next === 'no-estimate'
          ? (lang === 'fr' ? 'Aucune estimation.' : 'ما فمّا حتّى تقدير.')
          : (lang === 'fr' ? 'Aucun lot attribué' : 'ما تعطى حتّى قسم'));
      } else await expect(note).toHaveCount(0);
    }
    await expect(page.getByText(lang === 'fr' ? 'Maçonnerie' : 'البناء', { exact: true }).first()).toBeVisible();
    await expect(page.getByText(lang === 'fr' ? 'Peinture' : 'الدهينة', { exact: true }).first()).toBeVisible();
    await expect(tiles.locator(':scope > div').nth(2)).toContainText(lang === 'fr' ? /0\s*TND/ : /0\s*د\.ت/);
    await frame(page, 'project-budget-tiles'); await capture(page, 'budget-compensated-' + lang);
    state = 'unavailable'; await page.reload();
    await expect(page.getByTestId('project-budget').getByRole('alert')).toBeVisible();
    await expect(tiles).toHaveCount(0);
    await frame(page, 'project-budget'); await capture(page, 'budget-503-' + lang);
    await noSideScroll(page);
  });

  for (const role of ['client', 'contractor', 'third'] as const) {
    test('périmètre : lecture et changement de query ' + role + ' ' + lang, async ({ page }) => {
      const calls = await setup(page, role);
      await language(page, lang);
      await page.goto('/app/native-execution/' + project + '?section=perimetre&lot=' + ids[0]);
      const cards = page.getByTestId('scope-lot');
      if (role === 'third') {
        await expect(page.getByTestId('scope-changes')).toBeVisible();
        await expect(page.getByTestId('scope-changes')).toContainText(lang === 'fr'
          ? 'Aucun lot attribué dont vous êtes partie sur ce chantier.' : 'ما عندك حتّى قسم');
        await expect(cards).toHaveCount(0);
        return;
      }
      await expect(cards).toHaveCount(role === 'client' ? 3 : 2);
      await expect(page.locator('#scope-lot-' + ids[0])).toHaveAttribute('aria-current', 'true');
      await page.evaluate(id => { const url = new URL(location.href); url.searchParams.set('lot', id); history.replaceState(null, '', url); }, ids[1]);
      await expect(page.locator('#scope-lot-' + ids[1])).toHaveAttribute('aria-current', 'true');
      await expect(page.locator('#scope-lot-' + ids[0])).not.toHaveAttribute('aria-current', 'true');
      if (role === 'client') {
        await page.evaluate(() => { const url = new URL(location.href); url.searchParams.set('section', 'planning'); url.searchParams.delete('lot'); history.replaceState(null, '', url); });
        await expect(page.getByRole('button', { name: lang === 'fr' ? 'Lots et planning' : /الرزنامة/ })).toHaveAttribute('aria-current', 'true');
        await page.evaluate(id => { const url = new URL(location.href); url.searchParams.set('section', 'perimetre'); url.searchParams.set('lot', id); history.replaceState(null, '', url); }, ids[1]);
        await expect(page.locator('#scope-lot-' + ids[1])).toHaveAttribute('aria-current', 'true');
      }
      if (role === 'contractor') {
        await page.evaluate(id => { const url = new URL(location.href); url.searchParams.set('lot', id); history.replaceState(null, '', url); }, ids[2]);
        await expect(page.getByTestId('scope-changes').getByRole('status')).toContainText(lang === 'fr' ? 'n’est pas accessible' : 'ما تنجّمش تشوفو');
        await expect(page.locator('#scope-lot-' + ids[2])).toHaveCount(0);
        await page.evaluate(id => { const url = new URL(location.href); url.searchParams.set('lot', id); history.replaceState(null, '', url); }, ids[1]);
        await expect(page.locator('#scope-lot-' + ids[1])).toHaveAttribute('aria-current', 'true');
      }
      await frame(page, 'scope-changes'); await capture(page, 'scope-' + role + '-' + lang);
      expect(calls.filter(c => c.method !== 'GET')).toEqual([]);
      await noSideScroll(page);
    });
  }

  for (const role of ['contractor', 'third'] as const) {
    test('finances : titulaire ou tiers ' + role + ' ' + lang, async ({ page }) => {
      const calls = await setup(page, role);
      await language(page, lang);
      await page.goto('/app/projects/' + project + '?tab=budget');
      const view = page.getByTestId('holder-lot-finances');
      await expect(view).toBeVisible();
      if (role === 'third') {
        await expect(view.getByTestId('holder-lot')).toHaveCount(0);
      } else {
        const lots = view.getByTestId('holder-lot');
        await expect(lots).toHaveCount(2);
        await expect(lots.nth(0)).toContainText(lang === 'fr' ? '10 000' : '10 000');
        await expect(lots.nth(0)).toContainText(lang === 'fr' ? 'À préciser' : 'مازال يتوضّح');
        await expect(lots.nth(0)).toContainText(lang === 'fr' ? 'Versé en trop' : 'مدفوع زايد');
        await expect(lots.nth(1)).toContainText(/4\s*000/);
        await expect(lots.nth(0).getByRole('link')).toHaveAttribute('href', '/app/native-execution/' + project + '?section=versements');
        await frame(page, 'holder-lot-finances'); await capture(page, 'holder-finances-' + lang);
      }
      expect(calls.filter(c => c.path === '/api/projects/budget')).toEqual([]);
      expect(calls.filter(c => c.method !== 'GET')).toEqual([]);
      await noSideScroll(page);
    });
  }
}
