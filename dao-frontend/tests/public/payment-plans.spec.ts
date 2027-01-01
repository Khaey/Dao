import { openSettingsTopic } from '../settings-topic';
import { expect, test, type Page } from '@playwright/test';
import { advancePercent, planLines, planReady, toInstallments, type PlanInput } from '../../lib/payment-plan';
import { noSideScroll, signIn } from './support/signed-in';

// Façons de payer un lot, vérification d'une étape par D.A.O. et réglages : écrans avec API simulée. La base est couverte par payment-plans-cases.
const id = (n: number) => `20000000-0000-4000-8000-0000000000${n}`;
const projectId = id(3), award = id(11), step = 'Saignées et gaines';
const line = (no: number, label: string, amountMillimes: string, extra: object = {}) => ({ no, label, dueDate: null, amountMillimes, status: 'planned', confirmedMillimes: '0', kind: null, requestId: null, requestedMillimes: '0', ...extra });
const agreed = [line(1, 'Avance', '4000000', { kind: 'advance', confirmedMillimes: '4000000', requestedMillimes: '4000000' }), line(2, step, '6000000', { requestId: id(21), requestedMillimes: '6000000' }), line(3, 'Câblage', '6000000'), line(4, 'Tableau et mise en service', '4000000')];
const wait = { state: 'pending', at: null, note: null, since: '2026-12-25T09:00:00Z', late: false }, fine = { ...wait, state: 'verified', at: '2026-12-25T09:00:00Z', note: 'Gaines posées dans toutes les pièces.' }, fix = { ...wait, state: 'to_fix', at: '2026-12-25T09:00:00Z', note: 'Fixez les gaines du salon.' };
function lot(role: string, check: object | null, extra: object = {}) {
  return { awardItemId: award, awardId: award, requestId: id(12), title: 'Électricité', contractorName: 'Bâti Sahel', active: true, viewerRole: role, canDeclare: role === 'client', canStateHistory: false, canAnswerHistory: false, installments: agreed, validation: { validated: false, openReserves: 0 },
    summary: { agreedMillimes: '20000000', netChangesMillimes: '0', acceptedChanges: 0, revisedMillimes: '20000000', confirmedMillimes: '4000000', confirmedCount: 1, advanceMillimes: '4000000', settlementMillimes: '0', pendingMillimes: '0', pendingCount: 0, disputedMillimes: '0', disputedCount: 0, history: { state: 'complete', role: null, at: null, reason: null }, paidMillimes: '4000000', balanceMillimes: '16000000', maxBalanceMillimes: '16000000', works: { situations: 0, valuedMillimes: null, unpricedLines: 0, duplicatedLines: 0, overQuantityLines: 0, indicative: true } },
    payments: [{ id: id(31), state: 'confirmed', kind: 'advance', amountMillimes: '4000000', paidOn: '2026-12-10', method: 'transfer', note: null, declaredAt: '2026-12-10T09:00:00Z', installmentNo: 1, replacesId: null, pendingCancel: null, documents: [], history: [], canConfirm: false, canDispute: false, canCorrect: false, canWithdraw: false, canAttach: false, canRequestCancel: false, canAnswerCancel: false }],
    plan: { paymentMode: 'milestone', settlementMode: 'checked', canPropose: role !== 'observer', proposal: null },
    requests: [{ id: id(21), reference: 'DAO-1A2B3C4D', state: 'open', kind: 'settlement', label: step, amountMillimes: '6000000', confirmedMillimes: '0', pendingMillimes: '0', remainingMillimes: '6000000', installmentNo: 2, requestedAt: '2026-12-24T09:00:00Z', account: { holder: 'Bâti Sahel', rib: '10006035183598478831', ribEnd: '8831' }, paymentLink: null, accountChanged: false, history: [], canPay: role === 'client', canRefuse: role === 'client', canWithdraw: role === 'contractor', check }],
    canRequest: role === 'contractor', requestableMillimes: '10000000', lastAccount: null, ...extra };
}
const planOptions = { rhythms: ['lot_end', 'milestone', 'monthly', 'sub_lot', 'free'], modes: ['direct', 'checked', 'card'], advanceMaxPercent: 30, maxInstallments: 24 };
const subLot = (n: number, title: string) => ({ node_key: id(40 + n), title });
const agreement = { agreement: null, current_version: null, versions: [], acceptances: [], events: [], permissions: { party_role: 'client', can_propose: true, can_accept: false, can_reject: false },
  reference: { award_id: award, project_id: projectId, currency: 'TND', total_millimes: 20000000, items: [{ award_item_id: award, request_id: id(12), agreed_millimes: 20000000, title: 'Électricité', sub_lots: [subLot(1, 'Gaines'), subLot(2, 'Appareillage')] }] } };

async function open(page: Page, role: 'client' | 'contractor', check: object | null, extra: object = {}, options: object = planOptions) {
  const sent: any[] = [];
  await page.route('**/rest/v1/**', r => r.fulfill({ json: [] }));
  await page.route('**/rest/v1/projects**', r => r.fulfill({ json: { client_id: role === 'client' ? '10000000-0000-4000-8000-000000000001' : 'x', title: 'Villa à Sousse' } }));
  await page.route('**/api/**', r => r.fulfill({ json: { data: { rows: [], unread_count: 0, next_cursor: null } } }));
  await page.route('**/api/projects/payments**', r => { if (r.request().method() === 'POST') sent.push(r.request().postDataJSON());
    return r.fulfill({ json: { data: { projectId, declarativeOnly: true, moneyMoved: false, debtCreated: false, planOptions: options, lots: [lot(role, check, extra)] } } }); });
  await page.route('**/api/contracts/agreements**', r => { if (r.request().method() === 'GET') return r.fulfill({ json: { data: agreement } }); sent.push(r.request().postDataJSON()); return r.fulfill({ json: { data: { agreement_id: id(51), version_id: id(52) } } }); });
  await signIn(page, role, role === 'client' ? 'Amine' : 'Sami');
  await page.goto(`/app/native-execution/${projectId}?section=versements`);
  await expect(page.getByTestId('payment-plan')).toBeVisible();
  return sent;
}
/** Captures à comparer à la maquette, seulement à la demande : PAYMENT_SHOTS=<dossier>. */
async function shot(page: Page, name: string, part?: string) {
  await noSideScroll(page); const dir = process.env.PAYMENT_SHOTS; if (!dir) return;
  await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); window.scrollTo(0, 0); });
  await page.getByText('Format de suivi inattendu.').locator('xpath=ancestor-or-self::*[contains(@class,"fixed")][1]').evaluateAll(all => all.forEach(e => { (e as HTMLElement).style.display = 'none'; }));
  await page.waitForTimeout(400); const path = `${dir}/${name}-${test.info().project.name}.png`;
  await (part ? page.getByTestId(part).screenshot({ path }) : page.screenshot({ path, fullPage: true }));
}

test('opening payments does not read the whole schedule, and opening the schedule reads it once', async ({ page }) => {
  let reads = 0;
  page.on('request', r => { if (new URL(r.url()).pathname === '/api/projects/native-execution') reads++; });
  await open(page, 'client', null);
  await page.waitForLoadState('networkidle');
  expect(reads).toBe(0);
  await page.goto(`/app/native-execution/${projectId}`);
  await expect(page.getByText('Format de suivi inattendu.').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(reads).toBe(1);
});

test('schedule lines always add up to the agreed amount', () => {
  const base: PlanInput = { total: BigInt(20000001), advancePercent: 30, rhythm: 'monthly', count: 3, start: '2026-12-31', subLots: [], edits: {} };
  const monthly = planLines(base);
  expect(monthly.map(l => l.due_date)).toEqual([null, '2027-01-31', '2027-02-28', '2027-03-31']);
  expect(monthly[0]).toMatchObject({ label: 'Avance', kind: 'advance', amount: BigInt(6000000) });
  for (const total of [1, 999, 7001, 20000001, 987654321]) for (const count of [1, 3, 24]) for (const percent of [0, 7, 30])
    expect(planLines({ ...base, total: BigInt(total), count, advancePercent: percent }).reduce((s, l) => s + l.amount, BigInt(0))).toBe(BigInt(total));
  expect(planReady(planLines({ ...base, rhythm: 'free', count: 2, edits: { 0: { amount: BigInt(20000001) } } }))).toBe(false);
  expect(toInstallments(planLines({ ...base, advancePercent: 0, rhythm: 'lot_end' }))).toEqual([{ label: 'Lot terminé', due_date: null, amount_millimes: 20000001 }]);
  expect(advancePercent(BigInt(20000000), { kind: 'advance', amountMillimes: '4000000' })).toBe(20);
});

test('Client chooses when and how to pay, then proposes it', async ({ page }) => {
  const sent = await open(page, 'client', fine), plan = page.getByTestId('payment-plan');
  await expect(plan).toContainText('Avance 20 %, puis par étape'); await expect(plan).toContainText('Virement après vérification');
  await expect(page.getByTestId('step-check')).toContainText('Étape vérifiée par l’équipe D.A.O.');
  await shot(page, '1-client-suivi');
  await plan.getByRole('button', { name: 'Modifier' }).click();
  await plan.getByRole('radio', { name: /Chaque mois/ }).check();
  await plan.getByLabel('Nombre de mois').fill('4');
  await plan.getByLabel('Début').fill('2027-01-31');
  await expect(plan.getByTestId('plan-preview').getByRole('listitem')).toHaveCount(5);
  await shot(page, '2-client-choix', 'payment-plan');
  await plan.getByRole('radio', { name: /Virement direct/ }).check();
  await plan.getByRole('button', { name: 'Proposer à l’Artisan' }).click();
  await expect(page.getByText('Proposition envoyée à l’Artisan.')).toBeVisible();
  expect(sent[0]).toMatchObject({ action: 'propose', award_id: award, terms: { payment_mode: 'monthly', installments: [{ label: 'Avance', kind: 'advance', amount_millimes: 4000000 }, { label: 'Mois 1', due_date: '2027-02-28', amount_millimes: 4000000 }, {}, {}, {}] } });
  expect(sent[0].terms).not.toHaveProperty('settlement_mode');
  expect(sent[1]).toMatchObject({ action: 'accept', version_id: id(52) });
});

test('Client waits for the check but may always pay without it', async ({ page }) => {
  await open(page, 'client', wait);
  const card = page.getByTestId('payment-request');
  await expect(card).toContainText('Attendez son avis avant de payer.'); await expect(card.getByText('J’ai fait le virement')).toHaveCount(0);
  await card.getByRole('button', { name: 'Payer sans attendre' }).click();
  await expect(card.getByRole('button', { name: 'J’ai fait le virement' })).toBeVisible(); await expect(card).toContainText('10 006');
});

test('Artisan asks for a step in one tap and answers a correction', async ({ page }) => {
  const sent = await open(page, 'contractor', fix, { lastAccount: { holder: 'Bâti Sahel', rib: '10006035183598478831' } });
  await shot(page, '3-artisan-suivi');
  await page.getByRole('button', { name: 'J’ai corrigé, revérifier' }).click();
  await expect.poll(() => sent[0]).toMatchObject({ action: 'check_resubmit', requestId: id(21) });
  await page.getByRole('button', { name: 'Demander : Câblage' }).click();
  await expect(page.getByLabel(/Montant/).first()).toHaveValue('6000');
  await shot(page, '3b-artisan-demande', 'payment-requests');
});

test('the other party accepts a proposed way to pay', async ({ page }) => {
  const proposal = { agreementId: id(51), versionId: id(52), role: 'client', mine: false, accepted: false, otherChanges: false, paymentMode: 'lot_end', settlementMode: 'direct', installments: [line(1, 'Lot terminé', '20000000')] };
  const sent = await open(page, 'contractor', null, { requests: [], plan: { paymentMode: 'none', settlementMode: 'direct', canPropose: true, proposal }, installments: [] });
  const box = page.getByTestId('plan-proposal'); await expect(box).toContainText('Proposition du Client');
  await shot(page, '3c-proposition', 'payment-plan');
  await box.getByRole('button', { name: 'Accepter' }).click();
  await expect.poll(() => sent[0]).toMatchObject({ action: 'accept', agreement_id: id(51), version_id: id(52) });
});

test('D.A.O. checks a step and the Admin sets what is offered', async ({ page }) => {
  const sent: any[] = [];
  const row = { requestId: id(21), projectId, projectTitle: 'Villa à Sousse', lotTitle: 'Électricité', step, contractorName: 'Bâti Sahel', amountMillimes: '6000000', since: '2026-12-24T09:00:00Z', late: true, openReserves: 0, lastNote: null, photoCount: 1, photos: null };
  await page.route('**/rest/v1/**', r => r.fulfill({ json: [] }));
  await page.route('**/rest/v1/rpc/admin_settings_overview', r => r.fulfill({ json: { catalog_version: 10, version: 1, overrides: [], trades: [], definitions: [] } }));
  await page.route('**/rest/v1/rpc/admin_setting_command', r => { sent.push(r.request().postDataJSON()); return r.fulfill({ json: {} }); });
  await page.route('**/api/**', r => r.fulfill({ json: { data: { rows: [], unread_count: 0, next_cursor: null } } }));
  await page.route('**/api/projects/payments**', r => { if (r.request().method() === 'POST') sent.push(r.request().postDataJSON());
    return r.fulfill({ json: { data: { rows: [r.request().url().includes('checks=all') ? row : { ...row, photos: [{ documentId: id(61), note: 'Salon', place: 'Salon', at: '2026-12-24T08:00:00Z', url: '/accueil/suivi.webp' }] }] } } }); });
  await signIn(page, 'dao_admin', 'Équipe D.A.O.');
  await page.goto('/app/dao/payment-checks');
  await expect(page.getByText(step).first()).toBeVisible(); await shot(page, '5-gestionnaire-liste');
  await page.getByText(step).first().click();
  await expect(page.getByRole('img', { name: /Photo du/ })).toBeAttached();
  if (process.env.PAYMENT_SHOTS) await page.screenshot({ path: `${process.env.PAYMENT_SHOTS}/6-gestionnaire-avis-${test.info().project.name}.png` });
  await page.getByRole('button', { name: 'À corriger' }).click(); await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: 'Étape vérifiée' }).click();
  await expect.poll(() => sent[0]).toMatchObject({ action: 'check_verify', requestId: id(21) });
  await page.goto('/app/dao/settings'); await openSettingsTopic(page, 'Paiement');
  await expect(page.getByTestId('payment-settings').first()).toBeVisible(); await shot(page, '4-admin-reglages');
  for (const name of [/Carte/i, /Argent confié/i]) await expect(page.getByRole('switch', { name })).toHaveAttribute('aria-checked', 'false');
});

const holder = { name: 'DHMAD', accountHolder: 'Compte clients DHMAD', rib: '10006035183598478831' };
const deposit = (no: number, label: string, amountMillimes: string, state: string, extra = {}) => ({ id: state === 'to_deposit' ? null : id(70 + no), installmentNo: no, label, kind: no === 1 ? 'advance' : 'settlement', amountMillimes, reference: `DAO-7C3E000${no}`, state, at: state === 'to_deposit' ? null : '2026-12-26T09:00:00Z',
  note: null, returning: null, returnReason: null, history: state === 'to_deposit' ? [] : [{ event: 'declared', at: '2026-12-25T09:00:00Z', movedOn: null, reference: null, note: null }, { event: 'received', at: '2026-12-26T09:00:00Z', movedOn: '2026-12-26', reference: 'VIR-88101', note: null }], ...extra });
const heldLot = (role: string, state: string, extra = {}) => ({ requests: [], canRequest: false, plan: { paymentMode: 'milestone', settlementMode: 'held', holderName: 'DHMAD', canPropose: role !== 'observer', proposal: null }, installments: agreed.map(l => ({ ...l, requestId: null })),
  held: { open: true, holder, deposits: [deposit(1, 'Avance', '4000000', 'released'), deposit(2, step, '6000000', state, extra)] } });

test('Client entrusts the money to the holder, the Artisan sees it arrived', async ({ page, browser }) => {
  const sent = await open(page, 'client', null, heldLot('client', 'to_deposit'), { ...planOptions, modes: ['direct', 'checked', 'held'], holderName: 'DHMAD' });
  await expect(page.getByTestId('payment-plan')).toContainText('Argent confié à DHMAD');
  await shot(page, '7-client-depot');
  await page.getByTestId('payment-plan').getByRole('button', { name: 'Modifier' }).click();
  await expect(page.getByRole('radio', { name: /Argent confié à DHMAD/ })).toBeChecked(); await shot(page, '7b-client-choix', 'payment-plan');
  await page.getByRole('button', { name: 'J’ai déposé l’argent' }).click();
  await expect.poll(() => sent[0]).toMatchObject({ action: 'held_declare', awardId: award, installmentNo: 2, amountMillimes: '6000000', reference: 'DAO-7C3E0002' });
  const other = await (await browser.newContext(test.info().project.use)).newPage();
  const mine = await open(other, 'contractor', null, heldLot('contractor', 'received'));
  await expect(other.getByTestId('held-current')).toContainText('Vous pouvez commencer.'); await shot(other, '8-artisan-recu');
  await other.getByRole('button', { name: 'Étape terminée' }).click();
  await other.getByLabel('Titulaire du compte').fill('Sami Trabelsi'); await other.getByLabel('RIB (20 chiffres)').fill('10 006 0351835984788 31'); await shot(other, '8b-artisan-termine');
  await other.getByRole('button', { name: 'Envoyer pour vérification' }).click();
  await expect.poll(() => mine[0]).toMatchObject({ action: 'held_ready', depositId: id(72), accountHolder: 'Sami Trabelsi', rib: holder.rib });
});

test('the money goes back only when the Artisan agrees', async ({ page, browser }) => {
  const past = { id: id(29), reference: 'DAO-1A2B3C4E', state: 'refused', kind: 'settlement', label: 'Ancienne demande', amountMillimes: '1000', confirmedMillimes: '0', pendingMillimes: '0', remainingMillimes: '1000', installmentNo: null, requestedAt: '2026-12-01T09:00:00Z', account: null, paymentLink: null, accountChanged: false, history: [], canPay: false, canRefuse: false, canCancel: false, check: null };
  const sent = await open(page, 'client', null, { ...heldLot('client', 'to_fix', { note: 'Ajoutez une photo du tableau.' }), requests: [past] });
  await expect(page.getByTestId('payment-requests')).toBeVisible(); await expect(page.getByText('directement sur le compte de l’Artisan')).toHaveCount(0);
  await expect(page.getByTestId('held-current')).toContainText('Ajoutez une photo du tableau.');
  await page.getByRole('button', { name: 'Demander le retour de l’argent' }).click(); await page.getByTestId('held-current').getByRole('textbox').fill('Le chantier est arrêté.');
  await page.getByRole('button', { name: 'Demander le retour', exact: true }).click();
  await expect.poll(() => sent[0]).toMatchObject({ action: 'held_return_request', depositId: id(72), note: 'Le chantier est arrêté.' });
  const other = await (await browser.newContext(test.info().project.use)).newPage();
  const mine = await open(other, 'contractor', null, heldLot('contractor', 'received', { returning: 'asked', returnReason: 'Le chantier est arrêté.' }));
  await expect(other.getByTestId('held-return')).toContainText('Le chantier est arrêté.'); await shot(other, '8c-artisan-retour');
  await expect(other.getByRole('button', { name: 'Étape terminée' })).toHaveCount(0);
  await other.getByRole('button', { name: 'Accepter le retour' }).click();
  await expect.poll(() => mine[0]).toMatchObject({ action: 'held_return_accept', depositId: id(72) });
});

test('D.A.O. confirms deposits and payments, and the Admin chooses the holder', async ({ page }) => {
  const sent: any[] = [];
  const row = (n: number, label: string, state: string, amountMillimes: string) => ({ depositId: id(80 + n), projectTitle: 'Villa à Sousse', lotTitle: 'Électricité', label, clientName: 'Amine', contractorName: 'Bâti Sahel', holderName: 'DHMAD', amountMillimes, reference: `DAO-7C3E${n}`, state, at: '2026-12-26T09:00:00Z', account: { holder: 'Bâti Sahel', rib: '10006035183598478831' }, returning: null, photos: null });
  await page.route('**/rest/v1/**', r => r.fulfill({ json: [] }));
  await page.route('**/rest/v1/rpc/admin_settings_overview', r => r.fulfill({ json: { catalog_version: 10, version: 1, overrides: [], trades: [], definitions: [] } }));
  await page.route('**/rest/v1/rpc/payment_holder_v1', r => { const input = r.request().postDataJSON().p_input; if (input) sent.push(input); return r.fulfill({ json: { holder: input } }); });
  await page.route('**/api/**', r => r.fulfill({ json: { data: { rows: [], unread_count: 0, next_cursor: null } } }));
  await page.route('**/api/projects/payments**', r => { if (r.request().method() === 'POST') sent.push(r.request().postDataJSON());
    return r.fulfill({ json: { data: { rows: [row(1, step, 'declared', '6000000'), row(2, 'Pose du carrelage', 'verified', '3500000'), row(3, 'Câblage', 'received', '6000000')] } } }); });
  await signIn(page, 'dao_admin', 'Équipe D.A.O.');
  await page.goto('/app/dao/held-payments'); await expect(page.getByText(step).first()).toBeVisible(); await shot(page, '9-equipe-liste');
  await page.getByText('Pose du carrelage').first().click(); await expect(page.getByRole('dialog').getByRole('button', { name: 'Artisan payé' })).toBeVisible();
  await page.getByLabel('Référence du virement').fill('VIR-88213');
  if (process.env.PAYMENT_SHOTS) await page.screenshot({ path: `${process.env.PAYMENT_SHOTS}/10-equipe-payer-${test.info().project.name}.png` });
  await page.getByRole('button', { name: 'Artisan payé' }).click();
  await expect.poll(() => sent[0]).toMatchObject({ action: 'held_release', reference: 'VIR-88213' });
  await page.goto('/app/dao/settings'); await openSettingsTopic(page, 'Paiement');
  const toggle = page.getByRole('switch', { name: 'Argent confié à un intermédiaire' }); await expect(toggle).toBeDisabled();
  await page.getByLabel('Nom affiché').fill('DHMAD'); await page.getByLabel('Titulaire du compte').fill('Compte clients DHMAD'); await page.getByLabel(/RIB/).fill('10 006 0351835984788 31');
  await page.getByTestId('held-settings').getByRole('button', { name: 'Enregistrer' }).click();
  await expect.poll(() => sent[1]).toEqual({ kind: 'provider', ...holder }); await expect(toggle).toBeEnabled(); await shot(page, '11-admin-reglages');
});

// #1124 B19/B20 : données fictives, lot accepté à 10 000 TND.
const money = (confirmed: string, confirmedCount: number, pending: string, pendingCount: number) => ({ agreedMillimes: '10000000', netChangesMillimes: '0', acceptedChanges: 0, revisedMillimes: '10000000', confirmedMillimes: confirmed, confirmedCount, advanceMillimes: '0', settlementMillimes: confirmed,
  pendingMillimes: pending, pendingCount, disputedMillimes: '0', disputedCount: 0, history: { state: 'unknown', role: null, at: null, reason: null }, paidMillimes: null, balanceMillimes: null, maxBalanceMillimes: String(10000000 - Number(confirmed)),
  works: { situations: 0, valuedMillimes: null, unpricedLines: 0, duplicatedLines: 0, overQuantityLines: 0, indicative: true } });
const paid = (n: number, amountMillimes: string, state: string, method: string) => ({ id: id(60 + n), state, kind: 'settlement', amountMillimes, paidOn: `2026-12-1${n}`, method, note: null, declaredAt: '2026-12-10T09:00:00Z', installmentNo: null, replacesId: null, pendingCancel: null, documents: [], history: [],
  canConfirm: false, canDispute: false, canCorrect: false, canWithdraw: false, canAttach: false, canRequestCancel: state === 'confirmed', canAnswerCancel: false });

test('pending payments already cover the rest: warn before paying again', async ({ page }) => {
  await open(page, 'client', null, { requests: [], summary: money('3000000', 1, '10000000', 1), payments: [paid(1, '3000000', 'confirmed', 'cash'), paid(2, '10000000', 'declared', 'transfer')] });
  await expect(page.getByTestId('payment-pending-cover')).toContainText('reste 0 TND, et 3 000 TND versés en plus');
  await expect(page.getByTestId('payment-pending-cover')).toContainText('Ne payez pas à nouveau');
  await expect(page.getByTestId('payment-excess')).toHaveCount(0);
  await shot(page, '4-en-attente', 'payment-lot');
});

test('13 000 confirmed on 10 000 is shown as paid beyond the commitment', async ({ page }) => {
  await open(page, 'client', null, { requests: [], summary: money('13000000', 3, '0', 0), payments: [paid(1, '8000000', 'confirmed', 'transfer'), paid(2, '2000000', 'confirmed', 'transfer'), paid(3, '3000000', 'confirmed', 'cash')] });
  await expect(page.getByTestId('payment-excess')).toContainText('3 000 TND versés en plus (+30 %)');
  await expect(page.getByTestId('payment-reconciliation')).toContainText('Reste à payer0 TND');
  await expect(page.getByTestId('payment-counts')).toContainText('Confirmés : 3. En attente : 0. Contestés : 0.');
  await expect(page.getByTestId('payment-lot')).toContainText('Espèces');
  await shot(page, '5-trop-verse', 'payment-lot');
});

test('the overpaid notice is read in Tunisian Arabic', async ({ page }) => {
  await open(page, 'client', null, { requests: [], summary: money('13000000', 3, '0', 0), payments: [paid(3, '3000000', 'confirmed', 'cash')] });
  await page.evaluate(() => localStorage.setItem('dao:langue', 'ar'));
  await page.reload();
  await expect(page.getByTestId('payment-excess')).toContainText('تدفعو زايد');
  await shot(page, '6-trop-verse-arabe', 'payment-lot');
});
