import { test, expect } from './support/fixtures';
import { createDraftProject, login, openProjectTab } from './support/flow';
import type { Route } from '@playwright/test';

const LOT_DATED = '00000000-0000-4000-8000-0000000000a1';
const LOT_UNDATED = '00000000-0000-4000-8000-0000000000a2';
const LOT_UNAWARDED = '00000000-0000-4000-8000-0000000000a3';
const AWARD_DATED = '00000000-0000-4000-9000-0000000000b1';
const AWARD_UNDATED = '00000000-0000-4000-9000-0000000000b2';
const CONTRACTOR = '00000000-0000-4000-9000-0000000000c1';

function lot(requestId: string, title: string, awardId: string | null, dates: any = null) {
  return {
    requestId, requestVersionId: null, title, scope: null, status: awardId ? 'awarded' : 'open',
    award: awardId ? { awardId, awardItemId: awardId, contractorId: CONTRACTOR, contractorName: null } : null,
    permissions: { canRead: true, canPrepareChange: false, canDeclareProgress: false, canReviewProgress: true,
      canAcceptEngagingChange: false, canEditActivities: false },
    dates: dates ?? { proposed: null, agreed: null, plan: null, observed: null },
    progress: null, quantities: [], officialSubLots: [], executionSubLots: [], milestones: [], dependencies: [], modalities: null,
  };
}

function nativePlan(projectId: string, lots: ReturnType<typeof lot>[]) {
  return {
    schemaVersion: 1, projectId, generatedAt: '2027-01-01T10:00:00Z', viewer: { workspace: 'client' },
    sourceRevisions: { plan: 1, executionCursor: null }, page: { limit: 50, nextCursor: null },
    lots, agreementsByAward: [], activities: { supported: false, items: [], truncated: false },
    dependencies: [], changeProposals: [], changeProposalsTruncated: false, forecast: null,
  };
}

async function fulfillJson(route: Route, status: number, body: unknown) {
  await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

async function openTracking(page: import('@playwright/test').Page) {
  const panel = page.locator('#planning-tracking');
  if ((await panel.getAttribute('open')) === null) await panel.locator('summary').click();
  await expect(panel).toHaveAttribute('open', '');
  return panel;
}

test('planning privé : lots attribués, dates absentes, suivi déclaratif et arabe tunisien RTL', async ({ page, e2eClient }, testInfo) => {
  await page.route(/\/api\/projects\/native-execution\?/, async route => {
    const projectId = new URL(route.request().url()).searchParams.get('project_id') ?? '';
    await fulfillJson(route, 200, { data: nativePlan(projectId, [
      lot(LOT_DATED, 'Lot synthétique maçonnerie planifié', AWARD_DATED, {
        proposed: null, agreed: null, plan: { start: '2027-01-03', end: '2027-01-10' }, observed: null,
      }),
      lot(LOT_UNDATED, 'Lot synthétique carrelage à planifier', AWARD_UNDATED),
      lot(LOT_UNAWARDED, 'Lot synthétique sans attribution', null),
    ]) });
  });

  await login(page, e2eClient!);
  await createDraftProject(page, testInfo, 'planning-prive-mixte');
  await openProjectTab(page, 'Planning');

  const planning = page.getByRole('region', { name: 'Planning des lots attribués' });
  await expect(page.getByRole('heading', { name: 'Planning des lots attribués' })).toBeVisible();
  await expect(planning.getByText('Lot synthétique maçonnerie planifié')).toBeVisible();
  await expect(planning.getByText('Lot synthétique carrelage à planifier')).toBeVisible();
  await expect(planning.locator('small').filter({ hasText: 'À planifier' })).toBeVisible();
  await expect(planning.getByText('Lot synthétique sans attribution')).toHaveCount(0);
  await expect(planning.getByRole('link', { name: 'Ouvrir le suivi du chantier →' })).toBeVisible();

  const tracking = await openTracking(page);
  await expect(tracking.getByLabel('Avancement déclaré du chantier')).toBeVisible();
  await expect(tracking.getByLabel('Situation déclarée du paiement — optionnel')).toHaveValue('not_set');
  await tracking.getByLabel('Avancement déclaré du chantier').selectOption('in_progress');
  await tracking.getByLabel('Situation déclarée du paiement — optionnel').selectOption('paid');
  await tracking.getByRole('button', { name: 'Enregistrer le suivi' }).click();
  await expect(tracking.getByRole('status').filter({ hasText: 'Suivi du chantier enregistré.' })).toBeVisible();
  await expect(tracking.getByRole('listitem', { current: 'step' })).toContainText('Travaux en cours');

  await testInfo.attach('planning-suivi-fr-' + testInfo.project.name, {
    body: await page.screenshot({ fullPage: true, animations: 'disabled' }), contentType: 'image/png',
  });

  let automatic: { automatic: true; status: 'unpaid' | 'partial' | 'paid'; canOpenPayments: boolean } = {
    automatic: true, status: 'unpaid', canOpenPayments: true,
  };
  await page.route(/\/rest\/v1\/rpc\/project_payment_status_v1(?:\?|$)/, route =>
    fulfillJson(route, 200, automatic));
  for (const [status, label] of [
    ['unpaid', 'Aucun versement confirmé'],
    ['partial', 'Partiellement payé'],
    ['paid', 'Payé'],
  ] as const) {
    automatic = { automatic: true, status, canOpenPayments: true };
    await page.reload();
    const statusPanel = await openTracking(page);
    await expect(statusPanel.getByTestId('payment-status-auto')).toContainText(label);
    await expect(statusPanel.getByRole('link', { name: 'Voir les paiements →' })).toBeVisible();
  }

  await page.evaluate(() => localStorage.setItem('dao:langue', 'ar'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar-TN');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByText('يلزم يتبرمج', { exact: false })).toBeVisible();
  const rtlTracking = await openTracking(page);
  await expect(rtlTracking.getByLabel('تقدّم الأشغال المصرّح بيه')).toHaveValue('in_progress');
  await expect(rtlTracking.getByTestId('payment-status-auto')).toContainText('اللي تخلّص');
  await testInfo.attach('planning-suivi-ar-tn-rtl-' + testInfo.project.name, {
    body: await page.screenshot({ fullPage: true, animations: 'disabled' }), contentType: 'image/png',
  });
});

test('planning privé : chargement, absence, refus et erreur restent distincts', async ({ page, e2eClient }, testInfo) => {
  let mode: 'loading' | 'empty' | 'awarded' | 'refused' | 'failed' = 'loading';
  let releaseLoading: (() => void) | null = null;
  await page.route(/\/api\/projects\/native-execution\?/, async route => {
    if (mode === 'loading') await new Promise<void>(resolve => { releaseLoading = resolve; });
    if (mode === 'refused') return fulfillJson(route, 403, { code: 'FORBIDDEN', error: 'Accès refusé.' });
    if (mode === 'failed') return fulfillJson(route, 503, { code: 'UNAVAILABLE', error: 'Indisponible.' });
    const projectId = new URL(route.request().url()).searchParams.get('project_id') ?? '';
    const lots = mode === 'awarded'
      ? [lot(LOT_UNDATED, 'Lot privé simple sans dates', AWARD_UNDATED)]
      : [lot(LOT_UNAWARDED, 'Lot privé sans attribution', null)];
    return fulfillJson(route, 200, { data: nativePlan(projectId, lots) });
  });

  await login(page, e2eClient!);
  await createDraftProject(page, testInfo, 'planning-prive-etats');
  await openProjectTab(page, 'Planning');
  await expect(page.getByText('Chargement du planning…', { exact: true })).toBeVisible();
  await expect(page.getByText('Aucun lot attribué', { exact: true })).toHaveCount(0);

  mode = 'empty';
  releaseLoading?.();
  await expect(page.getByText('Aucun lot attribué', { exact: true })).toBeVisible();

  mode = 'awarded';
  await page.reload();
  const planning = page.getByRole('region', { name: 'Planning des lots attribués' });
  await expect(planning.getByText('Lot privé simple sans dates')).toBeVisible();
  await expect(planning.locator('small').filter({ hasText: 'À planifier' })).toBeVisible();
  await expect(planning.getByText('Dates non renseignées')).toHaveCount(0);
  await expect(planning.getByRole('link', { name: 'Ouvrir le suivi du chantier →' })).toBeVisible();
  await testInfo.attach('planning-prive-simple-fr-' + testInfo.project.name, {
    body: await page.screenshot({ fullPage: true, animations: 'disabled' }), contentType: 'image/png',
  });

  mode = 'refused';
  await page.reload();
  await expect(page.getByText('Accès au planning refusé.', { exact: true })).toBeVisible();
  await expect(page.getByText('Aucun lot attribué', { exact: true })).toHaveCount(0);

  mode = 'failed';
  await page.reload();
  await expect(planning.getByRole('alert')).toContainText('Suivi du projet temporairement indisponible.');
  await expect(page.getByText('Aucun lot attribué', { exact: true })).toHaveCount(0);
});
