import { test, expect } from './support/fixtures';
import { createProjectWithMainLot, login } from './support/flow';

function paymentLot(awardItemId: string, title: string) {
  return {
    awardItemId, awardId: `award-${awardItemId}`, requestId: `request-${awardItemId}`, title,
    contractorName: 'Artisan E2E', active: true, viewerRole: 'client',
    summary: {
      agreedMillimes: '10000000', netChangesMillimes: '0', acceptedChanges: 0, revisedMillimes: '10000000',
      confirmedMillimes: '0', confirmedCount: 0, advanceMillimes: '0', settlementMillimes: '0',
      pendingMillimes: '0', pendingCount: 0, disputedMillimes: '0', disputedCount: 0,
      history: { state: 'unknown', role: null, at: null, reason: null },
      paidMillimes: null, balanceMillimes: null, maxBalanceMillimes: '10000000',
      works: { situations: 0, valuedMillimes: null, unpricedLines: 0, duplicatedLines: 0, overQuantityLines: 0, indicative: true },
    },
    canDeclare: false, canStateHistory: false, canAnswerHistory: false,
    installments: [], payments: [], plan: null, held: null, requests: [], canRequest: false,
    requestableMillimes: null, lastAccount: null,
  };
}

test('OPT5 #1124 B13/B14/B17: native suivi keeps the chantier and requested lot', async ({ page, e2eDualRole }, info) => {
  test.skip(!e2eDualRole, 'E2E Supabase credentials are not available');
  await login(page, e2eDualRole!);
  const project = await createProjectWithMainLot(page, info, 'follow-up-navigation');

  const lots = [
    paymentLot('award-first', 'Premier lot fictif'),
    paymentLot('award-second', 'Second lot fictif'),
  ];
  let allowPaymentRead = true;
  await page.route('**/api/projects/payments**', async route => {
    const url = new URL(route.request().url());
    if (url.searchParams.get('project_id') !== project.projectId) return route.continue();
    if (route.request().method() !== 'GET') return route.abort();
    if (!allowPaymentRead) return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'Opération non autorisée.' }) });
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: {
      projectId: project.projectId, declarativeOnly: true, moneyMoved: false, debtCreated: false, lots,
    } }) });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  const nativeUrl = `/app/native-execution/${project.projectId}?section=versements&lot=award-second`;
  await page.goto(nativeUrl);
  const projectMenu = page.getByRole('group', { name: 'Ce chantier' });
  await expect(projectMenu).toBeVisible();
  await expect(projectMenu).toContainText(project.title);
  const paymentLink = projectMenu.getByTestId('project-payments-link');
  await expect(paymentLink).toHaveAttribute('href', nativeUrl);
  await expect(paymentLink).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('navigation', { name: 'Sections du suivi' }).getByRole('button', { name: 'Paiements', exact: true })).toHaveAttribute('aria-current', 'true');
  await expect(page.getByTestId('payment-lot')).toHaveAttribute('aria-label', 'Paiements du lot Second lot fictif');
  await page.screenshot({ path: info.outputPath('1124-b13-b14-client-pc-1440-fr.png'), fullPage: true });
  await expect(page.getByRole('button', { name: 'Artisan', exact: true })).toBeVisible();
  allowPaymentRead = false;
  await page.getByRole('button', { name: 'Artisan', exact: true }).click();
  await expect(page).toHaveURL('/app');
  await page.goto(nativeUrl);
  await expect(page.getByTestId('project-payments-link')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('lot-payments')).toContainText('Les paiements sont réservés au Client, à l’Artisan titulaire du lot et au gestionnaire du chantier.');
  await expect(page.getByTestId('lot-payments')).not.toContainText('10 000 TND');
  await page.screenshot({ path: info.outputPath('1124-b13-b14-artisan-tier-pc-1440-fr.png'), fullPage: true });
  allowPaymentRead = true;
  await page.getByRole('button', { name: 'Client', exact: true }).click();
  await expect(page).toHaveURL('/app');
  await page.goto(nativeUrl);
  await expect(page.getByTestId('project-payments-link')).toHaveAttribute('aria-current', 'page');
  await page.evaluate(() => localStorage.setItem('dao:langue', 'ar'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByTestId('project-payments-link')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('payment-lot')).toBeVisible();
  await page.screenshot({ path: info.outputPath('1124-b13-b14-client-pc-1440-ar-tn.png'), fullPage: true });
  await page.evaluate(() => localStorage.removeItem('dao:langue'));
  await page.reload();
  await expect(page.locator('html')).not.toHaveAttribute('dir', 'rtl');
  await page.evaluate(() => { const url = new URL(window.location.href); url.searchParams.set('lot', 'award-first'); window.history.pushState(window.history.state, '', url); });
  await expect(page.getByTestId('payment-lot')).toHaveAttribute('aria-label', 'Paiements du lot Premier lot fictif');
  await page.evaluate(() => { const url = new URL(window.location.href); url.searchParams.set('lot', 'award-second'); window.history.pushState(window.history.state, '', url); });
  await expect(page.getByTestId('payment-lot')).toHaveAttribute('aria-label', 'Paiements du lot Second lot fictif');

  const scopeLink = page.getByTestId('payment-lot').getByRole('link', { name: 'Modifications des travaux — Second lot fictif' });
  await expect(scopeLink).toHaveAttribute('href', `/app/native-execution/${project.projectId}?section=perimetre&lot=award-second`);
  await scopeLink.click();
  await expect(page).toHaveURL(new RegExp(`/app/native-execution/${project.projectId}\\?section=perimetre&lot=award-second`));
  await expect(page.getByRole('navigation', { name: 'Sections du suivi' }).getByRole('button', { name: 'Modifications des travaux', exact: true })).toHaveAttribute('aria-current', 'true');
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/app/native-execution/${project.projectId}\\?section=versements&lot=award-second`));
  await expect(page.getByTestId('payment-lot')).toHaveAttribute('aria-label', 'Paiements du lot Second lot fictif');
  await page.reload();
  await expect(page.getByTestId('payment-lot')).toHaveAttribute('aria-label', 'Paiements du lot Second lot fictif');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(nativeUrl);
  const bar = page.getByTestId('mobile-tab-bar');
  await expect(bar).toBeVisible();
  await bar.locator('button').last().click();
  const menu = page.getByRole('dialog', { name: 'Menu de navigation' }).getByRole('group', { name: 'Ce chantier' });
  await expect(menu.getByText(project.title, { exact: true })).toBeVisible();
  await expect(menu.getByTestId('project-payments-link')).toHaveAttribute('aria-current', 'page');
  await menu.getByTestId('project-payments-link').click();
  await expect(page).toHaveURL(new RegExp(`/app/native-execution/${project.projectId}\\?section=versements&lot=award-second`));
  await expect(page.getByTestId('payment-lot')).toHaveAttribute('aria-label', 'Paiements du lot Second lot fictif');
  await page.screenshot({ path: info.outputPath('1124-b13-b14-client-mobile-390-fr.png'), fullPage: true });
  await page.evaluate(() => localStorage.setItem('dao:langue', 'ar'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  const rtlBar = page.getByTestId('mobile-tab-bar');
  await rtlBar.locator('button').last().click();
  const rtlMenu = page.getByRole('dialog', { name: 'Menu de navigation' }).getByRole('group', { name: 'Ce chantier' });
  await expect(rtlMenu.getByTestId('project-payments-link')).toHaveAttribute('aria-current', 'page');
  await page.screenshot({ path: info.outputPath('1124-b13-b14-client-mobile-390-ar-tn.png'), fullPage: true });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Menu de navigation' })).toHaveCount(0);
  await page.evaluate(() => localStorage.removeItem('dao:langue'));
  await page.reload();
  await page.getByTestId('mobile-tab-bar').locator('button').last().click();
  const workspaceMenu = page.getByRole('dialog', { name: 'Menu de navigation' });
  allowPaymentRead = false;
  await workspaceMenu.getByRole('button', { name: 'Artisan', exact: true }).click();
  await expect(page).toHaveURL('/app');
  await page.goto(nativeUrl);
  await expect(page.getByTestId('lot-payments')).toContainText('Les paiements sont réservés au Client, à l’Artisan titulaire du lot et au gestionnaire du chantier.');
  await expect(page.getByTestId('lot-payments')).not.toContainText('10 000 TND');
  await page.getByTestId('mobile-tab-bar').locator('button').last().click();
  const artisanMenu = page.getByRole('dialog', { name: 'Menu de navigation' }).getByRole('group', { name: 'Ce chantier' });
  await expect(artisanMenu.getByTestId('project-payments-link')).toHaveAttribute('aria-current', 'page');
  await page.screenshot({ path: info.outputPath('1124-b13-b14-artisan-tier-mobile-390-fr.png'), fullPage: true });
});
