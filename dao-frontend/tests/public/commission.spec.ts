import { expect, test, type Page } from '@playwright/test';
import { addVat, commissionOn, parsePercent } from '../../lib/commission';
import { noSideScroll, signIn } from './support/signed-in';

// Commission D.A.O. d'un chantier : écrans de l'Admin et du Client, API simulée.
const id = (n: number) => `20000000-0000-4000-8000-0000000000${n}`;
const projectId = id(3), award = id(11), step = 'Gros œuvre du rez-de-chaussée';
const account = { holder: 'D.A.O. (exemple)', rib: '10006035183598478831', reference: 'COM-1A2B3C4D' };
const percent = { mode: 'percent', rateBps: 200, fixedMillimes: null, vatBps: 1900 }, fixed = { mode: 'fixed', rateBps: null, fixedMillimes: '1200000', vatBps: 1900 };
const base = { role: 'client', termsId: id(31), ...percent, accepted: true, inForce: percent as object | null, locked: false, contractSigned: false, remainingMillimes: '0', declaredMillimes: '0', confirmedMillimes: '0', rejected: null as string | null, account };
const lot = (extra: object = {}, link: string | null = null, role = 'client') => ({ awardItemId: award, awardId: award, requestId: id(12), title: 'Maçonnerie', contractorName: 'Bâti Sahel', active: true, viewerRole: role, canDeclare: role === 'client', canStateHistory: false, canAnswerHistory: false, installments: [], validation: { validated: true, openReserves: 0 },
  summary: { agreedMillimes: '60000000', netChangesMillimes: '0', acceptedChanges: 0, revisedMillimes: '60000000', confirmedMillimes: '0', confirmedCount: 0, advanceMillimes: '0', settlementMillimes: '0', pendingMillimes: '0', pendingCount: 0, disputedMillimes: '0', disputedCount: 0, history: { state: 'complete', role: null, at: null, reason: null }, paidMillimes: '0', balanceMillimes: '60000000', maxBalanceMillimes: '60000000', works: { situations: 0, valuedMillimes: null, unpricedLines: 0, duplicatedLines: 0, overQuantityLines: 0, indicative: true } },
  payments: [], requests: [{ id: id(21), reference: 'DAO-1A2B3C4D', state: 'open', kind: 'settlement', label: step, amountMillimes: '10000000', confirmedMillimes: '0', pendingMillimes: '0', remainingMillimes: '10000000', installmentNo: null, requestedAt: '2026-12-27T09:00:00Z', account: { holder: 'Bâti Sahel', rib: '10006035183598478831', ribEnd: '8831' }, paymentLink: link, accountChanged: false, history: [], canPay: role === 'client', canRefuse: role === 'client', canWithdraw: role === 'contractor', check: null }],
  canRequest: false, requestableMillimes: '0', lastAccount: null, ...extra });

async function openPayments(page: Page, commission: any, link: string | null = null, extra: object = {}, role: 'client' | 'contractor' = 'client') {
  const sent: any[] = [];
  await page.route('**/rest/v1/**', r => r.fulfill({ json: [] }));
  await page.route('**/rest/v1/projects**', r => r.fulfill({ json: { client_id: role === 'client' ? '10000000-0000-4000-8000-000000000001' : 'x', title: 'Villa à Sousse' } }));
  await page.route('**/api/**', r => r.fulfill({ json: { data: { rows: [], unread_count: 0, next_cursor: null } } }));
  await page.route('**/api/projects/payments**', r => r.fulfill({ json: { data: { projectId, declarativeOnly: true, moneyMoved: false, debtCreated: false, lots: [lot(extra, link, role)] } } }));
  await page.route('**/api/projects/commission**', r => { if (role !== 'client') return r.fulfill({ status: 403, json: { error: 'Refusé', code: 'FORBIDDEN' } });
    if (r.request().method() === 'POST') { const b = r.request().postDataJSON(); sent.push(b); commission = b.action === 'accept' ? { ...commission, accepted: true, inForce: percent } : { ...commission, remainingMillimes: '0', declaredMillimes: b.amountMillimes }; } return r.fulfill({ json: { data: commission } }); });
  await signIn(page, role, 'Amine'); await page.goto(`/app/native-execution/${projectId}?section=versements`);
  await expect(page.getByTestId('payment-lot')).toBeVisible();
  return sent;
}
/** Captures à montrer, seulement à la demande : COMMISSION_SHOTS=<dossier>. */
async function shot(page: Page, name: string, part?: string) {
  await noSideScroll(page); const dir = process.env.COMMISSION_SHOTS; if (!dir) return;
  await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); window.scrollTo(0, 0); });
  await page.getByText('Format de suivi inattendu.').locator('xpath=ancestor-or-self::*[contains(@class,"fixed")][1]').evaluateAll(all => all.forEach(e => { (e as HTMLElement).style.display = 'none'; }));
  const size = page.viewportSize()!; if (part) await page.setViewportSize({ width: size.width, height: 3200 });
  await page.waitForTimeout(400); const path = `${dir}/${test.info().project.name}-${name}.png`;
  await (part ? page.getByTestId(part).screenshot({ path }) : page.screenshot({ path, fullPage: true }));
  await page.setViewportSize(size);
}

test('commission amounts are whole millimes and a rate is never guessed', () => {
  expect(commissionOn('10000000', base as any)).toEqual({ net: BigInt(200000), vat: BigInt(38000), total: BigInt(238000) });
  expect(commissionOn('10000000', null)).toBeNull(); expect(commissionOn('10000000', fixed as any)).toBeNull();
  expect(addVat(BigInt(1200000), 1900).total).toBe(BigInt(1428000));
  expect(commissionOn('333', base as any)).toEqual({ net: BigInt(7), vat: BigInt(1), total: BigInt(8) });
  expect(['2', '2,5', '100'].map(parsePercent)).toEqual([200, 250, 10000]);
  expect(['0', '100,01', '2,555', '-1', 'deux', ''].map(parsePercent)).toEqual([null, null, null, null, null, null]);
});

test('Client accepts the percentage before it applies', async ({ page }) => {
  const sent = await openPayments(page, { ...base, accepted: false, inForce: null });
  const card = page.getByTestId('client-commission');
  await expect(card).toContainText('2 % HT'); await expect(card).toContainText('Rien à payer aujourd’hui'); await expect(card.getByText('0 TND', { exact: true })).toHaveCount(0); await expect(card).toContainText('238 TND');
  await expect(page.getByTestId('commission-total')).toHaveCount(0);
  await shot(page, '3-client-accord'); await shot(page, '3b-client-accord-pourcentage', 'client-commission');
  await card.getByRole('button', { name: 'Accepter, sans rien payer aujourd’hui' }).click();
  await expect(page.getByTestId('commission-total')).toContainText('10 238 TND');
  await expect(card).toHaveCount(0); expect(sent[0]).toMatchObject({ action: 'accept', projectId, termsId: id(31) });
});

test('Client reads a fixed commission before accepting it', async ({ page }) => {
  await openPayments(page, { ...base, ...fixed, accepted: false, inForce: null });
  await expect(page.getByTestId('client-commission')).toContainText('Pas de contrat signé, pas de commission.');
  await shot(page, '3c-client-accord-signature', 'client-commission');
});

test('the commission message is read in Tunisian Arabic', async ({ page }) => {
  await openPayments(page, { ...base, ...fixed, accepted: false, inForce: null });
  await page.evaluate(() => localStorage.setItem('dao:langue', 'ar')); await page.reload();
  const card = page.getByTestId('client-commission'); await expect(card).toContainText('من غير اشتراك');
  for (const text of ['Tout D.A.O.', 'Artisan', 'signé', 'Accepter', 'accord', 'comprise']) await expect(card).not.toContainText(text);
  await shot(page, '3e-client-accord-arabe', 'client-commission');
});

test('a commission proposed after the signature never promises a free day', async ({ page }) => {
  await openPayments(page, { ...base, ...fixed, accepted: false, inForce: null, contractSigned: true });
  const card = page.getByTestId('client-commission'); await expect(card).toContainText('Contrat déjà signé : à payer après votre accord');
  await expect(card).not.toContainText('Aujourd’hui'); await expect(card.getByRole('button', { name: 'Accepter la commission' })).toBeVisible();
  await shot(page, '3d-client-accord-contrat-signe', 'client-commission');
});

test('a fixed commission accepted before the signature shows nothing to pay', async ({ page }) => {
  await openPayments(page, { ...base, ...fixed, inForce: fixed });
  await expect(page.getByTestId('payment-request')).toBeVisible(); await expect(page.getByTestId('client-commission')).toHaveCount(0);
});

test('Client pays the Artisan and D.A.O. by two transfers, declared together', async ({ page }) => {
  const sent = await openPayments(page, base);
  const request = page.getByTestId('payment-request');
  await expect(request).toContainText('Virement 1 : l’Artisan, 10 000 TND'); await expect(request).toContainText('Virement 2 : D.A.O., 238 TND');
  await expect(page.getByText('l’argent des travaux va directement à l’Artisan')).toBeVisible();
  await shot(page, '4-client-virement', 'payment-request');
  await request.getByRole('button', { name: 'J’ai fait les deux virements' }).click();
  const form = page.getByTestId('payment-form'); await form.getByLabel('Date du versement').fill('2026-12-27'); await form.getByRole('button', { name: 'Déclarer' }).click();
  await expect(page.getByTestId('client-commission')).toContainText('238 TND déclarés'); expect(sent[0]).toMatchObject({ action: 'declare', amountMillimes: '238000' });
});

test('a card payment covers the Artisan only: the commission stays to be transferred', async ({ page }) => {
  await openPayments(page, base, 'https://app.flouci.com/pay/exemple');
  const request = page.getByTestId('payment-request');
  await expect(request).toContainText('Paiement 1 : l’Artisan'); await expect(request).toContainText('Virement 2 : D.A.O., 238 TND');
  await shot(page, '5-client-carte', 'payment-request');
});

test('Client pays what is left after a refused transfer', async ({ page }) => {
  await openPayments(page, { ...base, remainingMillimes: '238000', rejected: 'Rien reçu sur le compte' });
  const card = page.getByTestId('client-commission'); await expect(card).toContainText('Rien reçu sur le compte'); await expect(card).toContainText('pour vos paiements déjà déclarés');
  await shot(page, '7-client-reste', 'client-commission');
});

test('Client pays a fixed commission once, at the signature', async ({ page }) => {
  const sent = await openPayments(page, { ...base, ...fixed, inForce: fixed, remainingMillimes: '1428000' });
  const card = page.getByTestId('client-commission'); await expect(card).toContainText('1 428 TND');
  await expect(page.getByTestId('commission-total')).toHaveCount(0);
  await shot(page, '6-client-signature', 'client-commission');
  await card.getByRole('button', { name: 'J’ai fait le virement' }).click();
  await expect(card).toContainText('Virement déclaré'); expect(sent[0]).toMatchObject({ action: 'declare', projectId, amountMillimes: '1428000' });
});

test('the Artisan never sees the commission', async ({ page }) => {
  await openPayments(page, base, null, {}, 'contractor');
  await expect(page.getByTestId('payment-request')).toBeVisible();
  await expect(page.getByText(/Commission D\.A\.O\./)).toHaveCount(0);
});

test('Admin sets the commission of one project', async ({ page }) => {
  const sent: any[] = []; let commission: any = { ...base, role: 'admin', termsId: null, mode: 'none', rateBps: null, inForce: null, defaults: { percent: 3, vatBps: 1900 } };
  const version = { id: id(5), version_no: 1, title: 'Villa à Sousse', status: 'approved', project_type: 'construction', description: 'Construction d’une villa.', indicative_budget_millimes: 60000000, created_at: '2026-12-20T09:00:00Z' };
  await page.route('**/rest/v1/**', r => r.fulfill({ json: [] }));
  await page.route('**/rest/v1/rpc/project_review_history', r => r.fulfill({ json: { events: [], versions: [] } }));
  await page.route('**/api/**', r => r.fulfill({ json: { data: { rows: [], unread_count: 0, next_cursor: null } } }));
  await page.route('**/api/dao/backoffice**', r => r.fulfill({ json: { data: r.request().url().includes('view=project&') ? { admin: true, actor_id: id(1), offset: 0, limit: 100, rows: { project: { status: 'draft' }, version, versions: [version], lots: [], assignment: null, can_manage: true } } : { admin: true, rows: [], offset: 0, limit: 100 } } }));
  await page.route('**/api/projects/commission**', r => { if (r.request().method() === 'POST') { const b = r.request().postDataJSON(); sent.push(b); commission = { ...commission, mode: b.mode, rateBps: b.rateBps ?? null, fixedMillimes: b.fixedMillimes ?? null, accepted: false }; } return r.fulfill({ json: { data: commission } }); });
  await signIn(page, 'dao_admin', 'Équipe D.A.O.'); await page.goto(`/app/dao/projects/${projectId}`);
  const card = page.getByTestId('commission-setting'); await expect(card).toContainText('Sans commission');
  await card.getByRole('button', { name: 'Modifier' }).click();
  // La commission suggérée remplit le formulaire ; rien n'est envoyé sans l'Admin.
  await expect(card.getByLabel('Pourcentage HT')).toHaveValue('3'); expect(sent).toHaveLength(0); await card.getByLabel('Pourcentage HT').fill('');
  await card.getByRole('radio', { name: /À chaque paiement/ }).check(); await expect(card.getByRole('button', { name: 'Enregistrer' })).toBeDisabled();
  await card.getByLabel('Pourcentage HT').fill('2'); await expect(card.getByTestId('commission-example')).toContainText('238 TND');
  await shot(page, '1-admin-pourcentage', 'commission-setting');
  await card.getByRole('radio', { name: /À la signature/ }).check(); await card.getByLabel('Montant fixe HT (TND)').fill('1 200');
  await expect(card.getByTestId('commission-example')).toContainText('1 428 TND'); await shot(page, '2-admin-signature');
  await card.getByRole('radio', { name: /À chaque paiement/ }).check(); await card.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(card).toContainText('En attente du Client'); expect(sent[0]).toMatchObject({ action: 'set', projectId, mode: 'percent', rateBps: 200 });
});

test('Admin confirms a commission or refuses it with a reason', async ({ page }) => {
  const sent: any[] = []; const row = (n: number, project: string, client: string, amountMillimes: string) => ({ id: id(n), projectId, project, client, amountMillimes, declaredAt: '2026-12-27T09:00:00Z', reference: account.reference });
  let rows = [row(41, 'Villa à Sousse', 'Amine', '238000'), row(42, 'Immeuble à Sfax', 'Client Exemple', '1428000')];
  await page.route('**/rest/v1/**', r => r.fulfill({ json: [] }));
  await page.route('**/api/**', r => r.fulfill({ json: { data: { rows: [], unread_count: 0, next_cursor: null } } }));
  await page.route('**/api/dao/subscriptions', r => r.fulfill({ json: { data: { rules: { enabled: false, trialDays: 30, reminderDays: 7, graceDays: 15, accountHolder: account.holder, rib: account.rib }, profiles: [], receivedMillimes: '0', rows: [] } } }));
  await page.route('**/api/projects/commission**', r => { if (r.request().method() === 'POST') { const b = r.request().postDataJSON(); sent.push(b); rows = rows.filter(x => x.id !== b.transferId); } return r.fulfill({ json: { data: { receivedMillimes: '476000', rows } } }); });
  await signIn(page, 'dao_admin', 'Équipe D.A.O.'); await page.goto('/app/dao/subscriptions');
  const card = page.getByTestId('commission-transfers'); await expect(card).toContainText('Villa à Sousse'); await shot(page, '8-admin-virements');
  await card.getByRole('button', { name: 'Virement reçu' }).first().click(); await page.getByRole('button', { name: 'Oui, reçu' }).click();
  await expect(card).toContainText('Commission reçue pour Villa à Sousse.');
  await card.getByRole('button', { name: 'Non reçu' }).click(); const panel = page.getByRole('dialog');
  await panel.getByLabel('Motif').fill('Rien reçu sur le compte'); await panel.getByRole('button', { name: 'Confirmer' }).click();
  await expect(card).toContainText('Aucun virement à vérifier.'); expect(sent.map(b => b.action)).toEqual(['confirm', 'reject']);
});
