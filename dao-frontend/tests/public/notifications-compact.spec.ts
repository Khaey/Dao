import { expect, test, type Page } from '@playwright/test';

// #1027 — Notifications en une ligne, choix des alertes et proposition de les activer. Aucun compte ni Supabase.
test.use({ serviceWorkers: 'block' });
const shot = async (page: Page, name: string) => { if (process.env.CARNET_SHOTS) { await page.waitForLoadState('networkidle'); await page.screenshot({ path: `${process.env.CARNET_SHOTS}/${name}-${page.viewportSize()!.width}.png` }); } };
const uuid = (n: number) => `40000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString().replace('Z', '000Z');
const villa = uuid(900), loft = uuid(901);
type Row = { id: string; kind: string; created_at: string; read_at: string | null; target_id: string; source_id: string | null; action_required: boolean; expires_at: string | null; reminded?: boolean; project_title?: string | null };
const row = (n: number, kind: string, hours: number, more: Partial<Row> = {}): Row => ({ id: uuid(n), kind, created_at: ago(hours), read_at: null, target_id: villa, source_id: null, action_required: false, expires_at: null, project_title: 'Villa Yasmine', ...more });

async function open(page: Page, rows: Row[]) {
  const context = page.context(), encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const user = { id: '10000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'essai@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
  const expires_at = Math.floor(Date.now() / 1000) + 3600, access_token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: user.id, exp: expires_at, role: 'authenticated' })}.c2lnbmF0dXJl`;
  const state = { read: [] as string[], choices: { muted: [] as string[], quiet: true, quietFrom: 21, quietUntil: 7 } };
  await context.route('**/api/**', route => route.fulfill({ status: 503, json: { error: 'Indisponible' } }));
  await context.route('**/rest/v1/**', route => route.fulfill({ json: [] }));
  await context.route('**/rest/v1/rpc/**', route => route.fulfill({ json: null }));
  await context.route('**/rest/v1/user_roles**', route => route.fulfill({ json: [{ role: 'client' }] }));
  await context.route('**/rest/v1/profiles**', route => route.fulfill({ json: { display_name: 'Leïla', last_workspace: 'client' } }));
  await context.route('**/auth/v1/user**', route => route.fulfill({ json: user }));
  await context.route('**/auth/v1/token**', route => route.fulfill({ json: { access_token, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at, user } }));
  await context.route('**/api/notifications**', route => {
    if (route.request().method() === 'PATCH') { state.read.push(route.request().postDataJSON().id); return route.fulfill({ json: { data: { acknowledged: true } } }); }
    const all = rows.map(item => state.read.includes(item.id) ? { ...item, read_at: ago(0) } : item), limit = Number(new URL(route.request().url()).searchParams.get('limit') ?? 20);
    return route.fulfill({ json: { data: { workspace: 'client', rows: limit === 1 ? [] : all, unread_count: all.filter(item => !item.read_at).length, next_cursor: null } } });
  });
  await context.route('**/api/phone-alerts**', route => {
    if (route.request().method() === 'PATCH') Object.assign(state.choices, route.request().postDataJSON());
    return route.fulfill({ json: { data: state.choices } });
  });
  await page.goto('/auth/login');
  await page.getByLabel('Adresse e-mail').fill(user.email);
  await page.getByRole('textbox', { name: 'Mot de passe' }).fill('mot-de-passe');
  await page.getByRole('button', { name: /Se connecter/ }).click();
  await expect(page).toHaveURL(/\/app/);
  return state;
}
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
const day = () => [
  row(1, 'bid_received', 1, { target_id: uuid(800) }), row(2, 'contract_received', 50, { reminded: true }),
  ...[3, 4, 5, 6, 7].map(n => row(n, 'site_photo', 52 + n, { source_id: uuid(n + 100) })),
  row(8, 'project_message', 70, { target_id: uuid(801), project_title: 'Loft du Lac' }), row(9, 'payment_request_received', 74, { target_id: loft, project_title: 'Loft du Lac' }),
  ...[10, 11, 12, 13].map((n, i) => row(n, ['reception_to_answer', 'material_choice_to_answer', 'engineering_mandate_accepted', 'review_approved'][i], 100 + n * 20, { read_at: ago(80), target_id: loft, source_id: uuid(n + 100), project_title: 'Loft du Lac' })),
];

test('une ligne par notification, les identiques réunies, toute la ligne ouvre', async ({ page }) => {
  const state = await open(page, day());
  await page.goto('/app/notifications');
  const items = page.getByRole('list', { name: 'Notifications personnelles' }).getByRole('listitem');
  await expect(items).toHaveCount(9); await expect(page.getByLabel('9 notifications non lues', { exact: true })).toBeVisible();
  await expect(items.nth(1)).toContainText('Rappel : votre réponse est attendue'); await expect(items.nth(2)).toContainText('×5');
  for (const box of await Promise.all((await items.all()).map(item => item.boundingBox()))) expect(box!.height).toBeLessThanOrEqual(84);
  for (const button of await page.locator('section[aria-labelledby="notifications-title"]').getByRole('button').all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44); // Tenu au doigt.
  await noOverflow(page); await shot(page, '1-notifications');
  await page.getByRole('button', { name: 'Marquer comme lue : Nouvelles photos du chantier' }).click();
  await expect.poll(() => [...state.read].sort()).toEqual([3, 4, 5, 6, 7].map(uuid)); // Tout le groupe, rien d'autre.
  await expect(page.getByLabel('4 notifications non lues', { exact: true })).toBeVisible();
  const line = (await items.nth(0).boundingBox())!; await page.mouse.click(line.x + line.width / 2, line.y + line.height / 2);
  await expect(page).toHaveURL(new RegExp(`/app/publications/${uuid(800)}`)); expect(state.read).toContain(uuid(1));
});

test('chacun choisit ses alertes, et peut couper le silence de nuit', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Notification, 'permission', { get: () => 'granted' });
    const registration = { pushManager: { getSubscription: async () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/x' }) } };
    navigator.serviceWorker.getRegistration = async () => registration as unknown as ServiceWorkerRegistration;
  });
  const state = await open(page, []);
  await page.goto('/app/telephone');
  await expect(page.getByRole('switch')).toHaveCount(0);
  await page.getByRole('button', { name: 'Choisir mes alertes' }).click();
  await expect(page.getByRole('switch')).toHaveCount(6);
  for (const item of await page.getByRole('switch').all()) await expect(item).toBeChecked();
  await noOverflow(page); await page.getByRole('switch').last().scrollIntoViewIfNeeded(); await shot(page, '2-choix');
  await page.getByRole('switch', { name: 'Nouvelles photos' }).click(); await expect(page.getByRole('switch', { name: 'Nouvelles photos' })).not.toBeChecked();
  await expect(page.getByRole('switch', { name: 'Silence la nuit' })).toBeEnabled(); await page.getByRole('switch', { name: 'Silence la nuit' }).click();
  await expect.poll(() => state.choices).toMatchObject({ muted: ['photos'], quiet: false });
});

test('la proposition d’activer s’affiche au téléphone, puis se fait oublier', async ({ page, isMobile }) => {
  await page.addInitScript(() => Object.defineProperty(Notification, 'permission', { get: () => 'default' }));
  await open(page, day()); await page.goto('/app/notifications'); await expect(page.getByRole('listitem').first()).toBeVisible();
  const ask = () => page.evaluate(() => window.dispatchEvent(new CustomEvent('dao:proposer-alertes', { detail: 'publication' })));
  const card = page.getByRole('region', { name: 'Alertes sur ce téléphone' });
  await page.waitForTimeout(500); await ask();
  if (!isMobile) { await page.waitForTimeout(500); await expect(card).toHaveCount(0); return; }
  await expect(card).toContainText('Être prévenu quand une offre arrive ?'); await noOverflow(page); await shot(page, '3-proposition');
  await card.getByRole('button', { name: 'Plus tard' }).click(); await expect(card).toHaveCount(0);
  await ask(); await page.waitForTimeout(500); await expect(card).toHaveCount(0);
});

test('en arabe : rien en français, aucun débordement', async ({ page }) => {
  await open(page, day()); await page.evaluate(() => localStorage.setItem('dao:langue', 'ar'));
  await page.goto('/app/notifications'); await expect(page.locator('main li')).toHaveCount(9);
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('main h1, main h2, main button, main p, main span')].filter(element => element.getClientRects().length && !element.querySelector('*') && !element.closest('[translate="no"]')).map(element => (element.textContent ?? '').trim()).filter(text => /[a-zà-ÿ]{3,}/i.test(text)))).toEqual([]);
  await noOverflow(page); await shot(page, '4-arabe');
});
