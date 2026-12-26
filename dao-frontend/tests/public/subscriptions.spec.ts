import { expect, test, type Page } from '@playwright/test';
import { noSideScroll, signIn } from './support/signed-in';

// Abonnements : écrans de l'abonné et de l'Admin, API simulée. Droits, prix et limites sont prouvés en base (subscriptions-cases).
const id = (n: number) => `20000000-0000-4000-8000-0000000000${n}`;
const plan = (name: string, tnd: number, limit: number | null = null, ready = true) => ({ plan: name, priceMillimes: String(tnd * 1000), limit, ready });
const contractor = [plan('free', 0, 3), plan('pro', 39)], client = [plan('free', 0, 1), plan('pro', 29)], engineering = [plan('free', 0, 2), plan('pro', 59)];
const account = { holder: 'D.A.O. (exemple)', rib: '10006035183598478831', reference: 'ABO-1A2B3C4D' };
const payment = (n: number, state: string, extra: object = {}) => ({ id: id(n), plan: 'pro', months: 3, amountMillimes: '117000', reference: 'ABO-1A2B3C4D', state, declaredAt: '2026-12-26T09:00:00Z', decidedAt: null, reason: null, ...extra });
const mine = (profile: string, plans: object[], extra: object = {}) => ({ profile, charged: true, plans, current: null, used: 1, canTry: true, account, payments: [] as any[], ...extra });
const now = (state: string, endsOn: string, kind = 'paid') => ({ plan: 'pro', kind, endsOn, state });

async function setup(page: Page, role: 'client' | 'contractor' | 'dao_admin', menu: boolean) {
  await page.route('**/rest/v1/**', r => r.fulfill({ json: [] }));
  await page.route('**/rest/v1/rpc/subscription_menu_v1', r => r.fulfill({ json: menu }));
  await page.route('**/rest/v1/rpc/my_effective_settings', r => r.fulfill({ json: { settings: {} } }));
  await page.route('**/api/**', r => r.fulfill({ json: { data: { rows: [], unread_count: 0, next_cursor: null } } }));
  return () => signIn(page, role, 'Essai');
}
async function openMine(page: Page, role: 'client' | 'contractor', profiles: any[], menu = true) {
  const sent: any[] = [], login = await setup(page, role, menu);
  await page.route('**/api/subscriptions', r => {
    if (r.request().method() === 'POST') { const b = r.request().postDataJSON(); sent.push(b); const p = profiles.find(x => x.profile === b.profile);
      if (b.action === 'declare_payment') { p.payments = [payment(1, 'pending', { months: b.months, amountMillimes: b.amountMillimes })]; p.canTry = false; }
      if (b.action === 'start_trial') { p.current = now('trial', '2027-01-25', 'trial'); p.canTry = false; } }
    return r.fulfill({ json: { data: { trialDays: 30, profiles } } });
  });
  await login(); await page.goto('/app/abonnement');
  await expect(page.getByRole('heading', { level: 1, name: /Mon abonnement/ })).toBeVisible();
  return sent;
}
const adminRow = (n: number, name: string, profile: string, current: object | null, pending: object | null, last: object | null) => ({ userId: id(n), profile, name, current, pending, last });
const adminData = () => ({ rules: { enabled: true, trialDays: 30, reminderDays: 7, graceDays: 15, accountHolder: account.holder, rib: account.rib },
  profiles: [{ profile: 'contractor', charged: true, ready: true, plans: [...contractor, plan('company', 99, null, false)] }, { profile: 'client', charged: true, ready: true, plans: client },
    { profile: 'engineering', charged: true, ready: true, plans: engineering }, { profile: 'supplier', charged: false, ready: false, plans: [plan('free', 0, null, false), plan('pro', 49, null, false)] }],
  receivedMillimes: '1107000', rows: [
    adminRow(11, 'Électricité Exemple', 'contractor', null, payment(1, 'pending'), null), adminRow(12, 'Plomberie Exemple', 'contractor', now('paid', '2027-03-14'), null, payment(2, 'confirmed')),
    adminRow(13, 'Peinture Exemple', 'contractor', now('late', '2026-12-08'), null, payment(3, 'confirmed')), adminRow(14, 'Bureau Études Exemple', 'engineering', now('trial', '2027-01-09', 'trial'), null, null),
    adminRow(15, 'Client Exemple', 'client', now('paid', '2027-12-02'), null, payment(4, 'confirmed', { months: 12, amountMillimes: '290000' }))] });
async function openAdmin(page: Page, data = adminData()) {
  const sent: any[] = [], login = await setup(page, 'dao_admin', false);
  await page.route('**/api/dao/subscriptions', r => { if (r.request().method() === 'POST') sent.push(r.request().postDataJSON()); return r.fulfill({ json: { data } }); });
  await login(); await page.goto('/app/dao/subscriptions');
  await expect(page.getByRole('heading', { level: 1, name: /Abonnements/ })).toBeVisible();
  return sent;
}
/** Captures à comparer à la maquette, seulement à la demande : SUBSCRIPTION_SHOTS=<dossier>. */
async function shot(page: Page, name: string) {
  await noSideScroll(page); const dir = process.env.SUBSCRIPTION_SHOTS; if (!dir) return;
  const size = page.viewportSize()!; const height = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width: size.width, height: Math.max(size.height, height) });
  await page.waitForTimeout(500); await page.screenshot({ path: `${dir}/${test.info().project.name}-${name}.png` });
  await page.setViewportSize(size);
}

test('nothing appears while subscriptions are off', async ({ page }) => {
  await openMine(page, 'contractor', [mine('contractor', contractor, { charged: false, canTry: false, account: null })], false);
  await expect(page.getByText('D.A.O. est gratuit pour vous. Vous n’avez rien à faire.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Choisir|Essayer/ })).toHaveCount(0);
  await expect(page.locator('a[href="/app/abonnement"]')).toHaveCount(0);
  await shot(page, '0-desactive');
});

test('an Artisan chooses a plan, reads the account and reports the transfer', async ({ page }) => {
  const sent = await openMine(page, 'contractor', [mine('contractor', contractor)]);
  await expect(page.getByText('Utilisé : 1 sur 3')).toBeVisible(); await shot(page, '1-artisan');
  await page.getByRole('button', { name: 'Choisir Pro' }).click();
  const pay = page.getByTestId('subscription-pay');
  await expect(pay).toContainText('10 006 0351835984788 31'); await expect(pay).toContainText('117 TND');
  await pay.getByLabel('Durée').selectOption('12'); await expect(pay).toContainText('390 TND');
  await pay.getByLabel('Durée').selectOption('3'); await shot(page, '2-virement');
  await pay.getByRole('button', { name: 'J’ai fait le virement' }).click();
  await expect(page.getByText('Virement en vérification')).toBeVisible(); await expect(page.getByRole('button', { name: 'Choisir Pro' })).toHaveCount(0);
  expect(sent[0]).toMatchObject({ action: 'declare_payment', profile: 'contractor', plan: 'pro', months: 3, amountMillimes: '117000' });
  await shot(page, '3-verification');
});

test('several profiles, one free trial, and an overdue plan that stays open', async ({ page }) => {
  const sent = await openMine(page, 'client', [mine('client', client), mine('engineering', engineering, { current: now('late', '2026-12-01'), canTry: false })]);
  await shot(page, '4-client');
  await page.getByRole('button', { name: 'Choisir Suivi plus' }).click(); await page.getByRole('button', { name: 'Essayer 30 jours sans payer' }).click();
  await expect(page.getByText('Votre essai a commencé.')).toBeVisible(); expect(sent[0]).toMatchObject({ action: 'start_trial', profile: 'client' });
  await page.getByRole('button', { name: 'Architecte' }).click();
  await expect(page.getByText(/Votre formule reste ouverte en attendant/)).toBeVisible();
});

test('a Client sees the limit before filling the form', async ({ page }) => {
  await openMine(page, 'client', [mine('client', client)]);
  await page.goto('/app/projects/new');
  await expect(page.getByText(/Votre formule gratuite est déjà utilisée/)).toBeVisible(); await shot(page, '5-nouveau-chantier');
});

test('the Admin confirms a transfer, refuses with a reason and decides on a late plan', async ({ page }) => {
  const sent = await openAdmin(page); await shot(page, '6-admin');
  await page.getByRole('button', { name: 'Virement reçu' }).click(); await page.getByRole('button', { name: 'Oui, reçu' }).click();
  await expect(page.getByText('Virement confirmé pour Électricité Exemple.')).toBeVisible();
  await page.getByRole('button', { name: '+ 15 jours' }).click(); await expect(page.getByText(/prolongé de 15 jours/)).toBeVisible();
  await page.getByRole('button', { name: 'Repasser en gratuit' }).click();
  const panel = page.getByRole('dialog'); await expect(panel.getByRole('button', { name: 'Repasser en gratuit' })).toBeDisabled();
  await panel.getByLabel('Motif').fill('Virement jamais reçu'); await panel.getByRole('button', { name: 'Repasser en gratuit' }).click();
  await expect(panel).toHaveCount(0);
  expect(sent.map(b => b.action)).toEqual(['confirm', 'extend', 'end']); expect(sent[2]).toMatchObject({ userId: id(13), profile: 'contractor', reason: 'Virement jamais reçu' });
});

test('the Admin settings: no activation without an account, unbuilt profiles locked', async ({ page }) => {
  const data = adminData(); data.rules = { ...data.rules, enabled: false, accountHolder: null as any, rib: null as any };
  const sent = await openAdmin(page, data);
  await expect(page.getByText('Désactivés : tout est gratuit')).toBeVisible();
  await page.getByRole('button', { name: 'Formules et réglages' }).click();
  await expect(page.getByRole('switch', { name: 'Abonnements' })).toBeDisabled(); await expect(page.getByRole('switch', { name: 'Fournisseur et loueur' })).toBeDisabled();
  await page.getByLabel('RIB (20 chiffres)').fill('10006035183598478832'); await expect(page.getByText(/RIB invalide/)).toBeVisible();
  await page.getByLabel('Titulaire du compte').fill('D.A.O.'); await page.getByLabel('RIB (20 chiffres)').fill('10006035183598478831');
  await page.getByRole('button', { name: 'Enregistrer les règles' }).click();
  await expect(page.getByText('Règles enregistrées.')).toBeVisible(); expect(sent[0]).toMatchObject({ action: 'set_rules', enabled: false, rib: '10006035183598478831', graceDays: 15 });
  const price = page.getByLabel(/^Artisan, Pro/); await price.fill('45'); await price.press('Enter');
  await expect.poll(() => sent.length).toBe(2); expect(sent[1]).toMatchObject({ action: 'set_plan', profile: 'contractor', plan: 'pro', priceMillimes: '45000', limit: null });
  await shot(page, '7-reglages');
});
