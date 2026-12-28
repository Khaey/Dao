import { expect, test, type Page } from '@playwright/test';
import { addVat, commissionOn, parsePercent } from '../../lib/commission';
import { noSideScroll, signIn } from './support/signed-in';

// Commission D.A.O. d'un chantier : écrans de l'Admin et du Client, API simulée.
const id = (n: number) => `20000000-0000-4000-8000-0000000000${n}`;
const projectId = id(3), award = id(11), step = 'Gros œuvre du rez-de-chaussée';
const account = { holder: 'D.A.O. (exemple)', rib: '10006035183598478831', reference: 'COM-1A2B3C4D' };
const base = { mode: 'percent', rateBps: 200, fixedMillimes: null, vatBps: 1900, accepted: true, signed: false, payment: null, account };
const lot = (extra: object = {}, link: string | null = null, role = 'client') => ({ awardItemId: award, awardId: award, requestId: id(12), title: 'Maçonnerie', contractorName: 'Bâti Sahel', active: true, viewerRole: role, canDeclare: role === 'client', canStateHistory: false, canAnswerHistory: false, installments: [], validation: { validated: true, openReserves: 0 },
  summary: { agreedMillimes: '60000000', netChangesMillimes: '0', acceptedChanges: 0, revisedMillimes: '60000000', confirmedMillimes: '0', confirmedCount: 0, advanceMillimes: '0', settlementMillimes: '0', pendingMillimes: '0', pendingCount: 0, disputedMillimes: '0', disputedCount: 0, history: { state: 'complete', role: null, at: null, reason: null }, paidMillimes: '0', balanceMillimes: '60000000', maxBalanceMillimes: '60000000', works: { situations: 0, valuedMillimes: null, unpricedLines: 0, duplicatedLines: 0, overQuantityLines: 0, indicative: true } },
  payments: [], requests: [{ id: id(21), reference: 'DAO-1A2B3C4D', state: 'open', kind: 'settlement', label: step, amountMillimes: '10000000', confirmedMillimes: '0', pendingMillimes: '0', remainingMillimes: '10000000', installmentNo: null, requestedAt: '2026-12-27T09:00:00Z', account: { holder: 'Bâti Sahel', rib: '10006035183598478831', ribEnd: '8831' }, paymentLink: link, accountChanged: false, history: [], canPay: role === 'client', canRefuse: role === 'client', canWithdraw: role === 'contractor', check: null }],
  canRequest: false, requestableMillimes: '0', lastAccount: null, ...extra });

async function openPayments(page: Page, commission: object, link: string | null = null, extra: object = {}, role: 'client' | 'contractor' = 'client') {
  const sent: any[] = [];
  await page.route('**/rest/v1/**', r => r.fulfill({ json: [] }));
  await page.route('**/rest/v1/projects**', r => r.fulfill({ json: { client_id: role === 'client' ? '10000000-0000-4000-8000-000000000001' : 'x', title: 'Villa à Sousse' } }));
  await page.route('**/api/**', r => r.fulfill({ json: { data: { rows: [], unread_count: 0, next_cursor: null } } }));
  await page.route('**/api/projects/payments**', r => r.fulfill({ json: { data: { projectId, declarativeOnly: true, moneyMoved: false, debtCreated: false, lots: [lot(extra, link, role)] } } }));
  await page.route('**/api/projects/commission**', r => { if (r.request().method() === 'POST') { const b = r.request().postDataJSON(); sent.push(b); commission = b.action === 'accept' ? { ...commission, accepted: true } : { ...commission, payment: 'declared' }; } return r.fulfill({ json: { data: commission } }); });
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
  expect(commissionOn('10000000', { ...base, accepted: false } as any)).toBeNull();
  expect(addVat(BigInt(1200000), 1900).total).toBe(BigInt(1428000));
  expect(commissionOn('333', base as any)).toEqual({ net: BigInt(7), vat: BigInt(1), total: BigInt(8) });
  expect(['2', '2,5', '100'].map(parsePercent)).toEqual([200, 250, 10000]);
  expect(['0', '100,01', '2,555', '-1', 'deux', ''].map(parsePercent)).toEqual([null, null, null, null, null, null]);
});

test('Client accepts the percentage before it applies', async ({ page }) => {
  const sent = await openPayments(page, { ...base, accepted: false });
  const card = page.getByTestId('client-commission');
  await expect(card).toContainText('2 % HT en plus de chaque paiement'); await expect(card).toContainText('238 TND');
  await expect(page.getByTestId('commission-total')).toHaveCount(0);
  await shot(page, '3-client-accord');
  await card.getByRole('button', { name: 'Accepter la commission' }).click();
  await expect(page.getByTestId('commission-total')).toContainText('10 238 TND');
  await expect(card).toHaveCount(0); expect(sent[0]).toMatchObject({ action: 'accept', projectId });
});

test('Client pays the Artisan and D.A.O. by two transfers, or once with Flouci', async ({ page }) => {
  await openPayments(page, base);
  const request = page.getByTestId('payment-request');
  await expect(request).toContainText('Virement 1 : l’Artisan, 10 000 TND'); await expect(request).toContainText('Virement 2 : D.A.O., 238 TND');
  await expect(request.getByRole('button', { name: 'J’ai fait les deux virements' })).toBeVisible();
  await shot(page, '4-client-virement', 'payment-request');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await openPayments(page, base, 'https://app.flouci.com/pay/exemple');
  await expect(request).toContainText('Un seul paiement'); await expect(request).not.toContainText('Virement 1');
  await shot(page, '5-client-flouci', 'payment-request');
});

test('Client pays a fixed commission once, at the signature', async ({ page }) => {
  const sent = await openPayments(page, { ...base, mode: 'fixed', rateBps: null, fixedMillimes: '1200000', payment: 'due' });
  const card = page.getByTestId('client-commission'); await expect(card).toContainText('1 428 TND');
  await expect(page.getByTestId('commission-total')).toHaveCount(0);
  await shot(page, '6-client-signature', 'client-commission');
  await card.getByRole('button', { name: 'J’ai fait le virement' }).click();
  await expect(card).toContainText('Virement déclaré'); expect(sent[0]).toMatchObject({ action: 'declare', projectId });
});

test('the Artisan never sees the commission', async ({ page }) => {
  await openPayments(page, base, null, {}, 'contractor');
  await expect(page.getByTestId('payment-request')).toBeVisible();
  await expect(page.getByText(/Commission D\.A\.O\./)).toHaveCount(0);
});

test('Admin sets the commission of one project', async ({ page }) => {
  const sent: any[] = []; let commission: any = { ...base, mode: 'none', rateBps: null, accepted: false };
  const version = { id: id(5), version_no: 1, title: 'Villa à Sousse', status: 'approved', project_type: 'construction', description: 'Construction d’une villa.', indicative_budget_millimes: 60000000, created_at: '2026-12-20T09:00:00Z' };
  await page.route('**/rest/v1/**', r => r.fulfill({ json: [] }));
  await page.route('**/rest/v1/rpc/project_review_history', r => r.fulfill({ json: { events: [], versions: [] } }));
  await page.route('**/api/**', r => r.fulfill({ json: { data: { rows: [], unread_count: 0, next_cursor: null } } }));
  await page.route('**/api/dao/backoffice**', r => r.fulfill({ json: { data: r.request().url().includes('view=project&') ? { admin: true, actor_id: id(1), offset: 0, limit: 100, rows: { project: { status: 'draft' }, version, versions: [version], lots: [], assignment: null, can_manage: true } } : { admin: true, rows: [], offset: 0, limit: 100 } } }));
  await page.route('**/api/projects/commission**', r => { if (r.request().method() === 'POST') { const b = r.request().postDataJSON(); sent.push(b); commission = { ...base, mode: b.mode, rateBps: b.rateBps ?? null, fixedMillimes: b.fixedMillimes ?? null, accepted: false }; } return r.fulfill({ json: { data: commission } }); });
  await signIn(page, 'dao_admin', 'Équipe D.A.O.'); await page.goto(`/app/dao/projects/${projectId}`);
  const card = page.getByTestId('commission-setting'); await expect(card).toContainText('Sans commission');
  await card.getByRole('button', { name: 'Modifier' }).click();
  await card.getByRole('radio', { name: /À chaque paiement/ }).check(); await expect(card.getByRole('button', { name: 'Enregistrer' })).toBeDisabled();
  await card.getByLabel('Pourcentage HT').fill('2'); await expect(card.getByTestId('commission-example')).toContainText('238 TND');
  await shot(page, '1-admin-pourcentage', 'commission-setting');
  await card.getByRole('radio', { name: /À la signature/ }).check(); await card.getByLabel('Montant fixe HT (TND)').fill('1 200');
  await expect(card.getByTestId('commission-example')).toContainText('1 428 TND'); await shot(page, '2-admin-signature');
  await card.getByRole('radio', { name: /À chaque paiement/ }).check(); await card.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(card).toContainText('En attente du Client'); expect(sent[0]).toMatchObject({ action: 'set', projectId, mode: 'percent', rateBps: 200 });
});
