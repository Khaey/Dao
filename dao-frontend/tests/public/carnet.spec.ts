import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// #926 — Carnet de chantier sur téléphone : photo directe, envoi gardé sans réseau, réponses du Client. Aucun compte ni Supabase.
test.use({ serviceWorkers: 'block' });
const project = '20000000-0000-4000-8000-000000000001', lot = '30000000-0000-4000-8000-000000000001';
const image = readFileSync(join(__dirname, '../../public/simulateur/chantier.webp'));
const pictures = (process.env.CARNET_PHOTOS ?? '').split(',').filter(Boolean).map(path => readFileSync(path));
const shot = async (page: Page, name: string) => { if (process.env.CARNET_SHOTS) { await page.waitForLoadState('networkidle'); await page.screenshot({ path: `${process.env.CARNET_SHOTS}/${name}-${page.viewportSize()!.width}.png` }); } };
const uuid = (n: number) => `40000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ago = (days: number, hour: number, minute: number) => { const date = new Date(); date.setDate(date.getDate() - days); date.setHours(hour, minute, 0, 0); return date.toISOString(); };
type Observation = { id: string; createdAt: string; outcome: string; reason: string | null; reply: { body: string; createdAt: string } | null };
const seen = (day: number): Observation => ({ id: uuid(80 + day), createdAt: ago(day, 18, 0), outcome: 'acknowledged', reason: null, reply: null });

async function open(page: Page, role: 'client' | 'contractor') {
  const context = page.context(); // Les écrans gardés sans réseau passent par le contexte, pas seulement par la page.
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const user = { id: '10000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'essai@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
  const expires_at = Math.floor(Date.now() / 1000) + 3600;
  const access_token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: user.id, exp: expires_at, role: 'authenticated' })}.c2lnbmF0dXJl`;
  const photo = (n: number) => ({ documentId: uuid(n), mime: 'image/webp', name: `Photo ${n}`, url: `https://photos-carnet.invalid/${n}` });
  const entry = (n: number, createdAt: string, note: string, place: string, percent: number | null, photos: number[], observations: Observation[] = []) => ({ id: uuid(n), createdAt, awardItemId: lot, note, place, percent, previousPercent: percent === null ? null : percent - 10, photos: photos.map(photo), observations });
  const state = {
    offline: false, posts: [] as Record<string, any>[], uploads: 0, percent: 80,
    entries: [entry(1, ago(1, 16, 20), 'Faïence du mur de la cuisine posée', 'Cuisine', 80, [11, 12, 13], [seen(1)]), entry(2, ago(1, 9, 5), 'Joints du couloir en cours', 'Couloir', null, [14], [{ id: uuid(90), createdAt: ago(1, 11, 0), outcome: 'question', reason: 'Quelle couleur de joint ?', reply: null }]), entry(3, ago(4, 15, 40), 'Sol du salon terminé', 'Salon', 60, [15, 16], [seen(4)])],
  };
  await context.route('**/api/**', route => route.fulfill({ status: 503, json: { error: 'Indisponible' } }));
  await context.route('**/rest/v1/**', route => route.fulfill({ json: [] }));
  await context.route('**/rest/v1/rpc/**', route => route.fulfill({ json: null }));
  await context.route('**/rest/v1/user_roles**', route => route.fulfill({ json: [{ role }] }));
  await context.route('**/rest/v1/profiles**', route => route.fulfill({ json: { display_name: role === 'client' ? 'Leïla' : 'Karim', last_workspace: role } }));
  await context.route('**/auth/v1/user**', route => route.fulfill({ json: user }));
  await context.route('**/auth/v1/token**', route => route.fulfill({ json: { access_token, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at, user } }));
  await context.route('https://photos-carnet.invalid/**', route => route.fulfill({ contentType: 'image/webp', headers: { 'access-control-allow-origin': '*' }, body: pictures.length ? pictures[Number(route.request().url().split('/').pop()) % pictures.length] : image }));
  await context.route('**/storage/v1/object/upload/sign/**', route => state.offline ? route.abort('internetdisconnected') : route.fulfill({ json: { Key: 'essai' } }));
  await context.route('**/api/projects/site-photos**', async route => {
    if (state.offline) return route.abort('internetdisconnected');
    const request = route.request();
    if (request.method() === 'GET') {
      const event = new URL(request.url()).searchParams.get('event_id');
      return route.fulfill({ json: { data: { projectId: project, projectTitle: 'Villa Yasmine', role, lots: [{ awardItemId: lot, title: 'Carrelage', contractorName: 'Karim Carrelage', canWrite: role === 'contractor', percent: state.percent, places: ['Salle de bain', 'Cuisine', 'Couloir'] }], entries: event ? state.entries.filter(item => item.id === event) : state.entries, next: null } } });
    }
    const body = request.postDataJSON(); state.posts.push(body);
    if (body.action === 'upload') { state.uploads += 1; return route.fulfill({ json: { data: { documentId: uuid(20 + state.uploads), path: `essai/${state.uploads}`, token: 'jeton' } } }); }
    if (body.action === 'send') { state.entries.unshift(entry(50 + state.posts.length, new Date().toISOString(), body.note, body.place, body.percent, body.documentIds.map((id: string) => Number(id.slice(-2))))); if (body.percent !== null) state.percent = body.percent; }
    if (body.action === 'answer') state.entries.find(item => item.id === body.eventId)!.observations.push({ id: uuid(70 + state.posts.length), createdAt: new Date().toISOString(), outcome: body.outcome, reason: body.reason, reply: null });
    if (body.action === 'reply') state.entries.flatMap(item => item.observations).find(item => item.id === body.observationId)!.reply = { body: body.body, createdAt: new Date().toISOString() };
    return route.fulfill({ json: { data: { id: uuid(60) } } });
  });
  await page.goto('/auth/login');
  await page.getByLabel('Adresse e-mail').fill(user.email);
  await page.getByRole('textbox', { name: 'Mot de passe' }).fill('mot-de-passe');
  await page.getByRole('button', { name: /Se connecter/ }).click();
  await expect(page).toHaveURL(/\/app/);
  await page.goto(`/app/carnet/${project}`);
  await expect(page.getByTestId('carnet-entry')).toHaveCount(3);
  return state;
}
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test('l’Artisan envoie une photo, même quand le réseau manque', async ({ page, context }) => {
  const state = await open(page, 'contractor');
  await noOverflow(page); await shot(page, '1-carnet');
  const files = (pictures.length ? pictures.slice(0, 2) : [image, image]).map((buffer, index) => ({ name: `photo-${index}.webp`, mimeType: 'image/webp', buffer }));
  if (await page.getByTestId('carnet-camera').getAttribute('capture')) { await page.getByTestId('carnet-camera').setInputFiles(files[0]); await page.getByTestId('carnet-more').setInputFiles(files.slice(1)); } else await page.getByTestId('carnet-camera').setInputFiles(files);
  await expect(page.getByRole('button', { name: /Retirer la photo/ })).toHaveCount(2);
  await page.getByLabel('Ce qui est fait').fill('Salle de bain terminée');
  await page.getByRole('button', { name: 'Salle de bain', exact: true }).click();
  await page.getByRole('button', { name: 'Plus 5 %' }).click(); await page.getByRole('button', { name: 'Plus 5 %' }).click();
  await expect(page.getByText('80 % avant cet envoi')).toBeVisible();
  await noOverflow(page); await shot(page, '2-envoyer');

  state.offline = true; await context.setOffline(true);
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.getByText('Pas de réseau, rien n’est perdu')).toBeVisible();
  await expect(page.getByTestId('carnet-entry').first()).toContainText('En attente du réseau');
  expect(state.posts).toHaveLength(0);
  await shot(page, '3-sans-reseau');

  state.offline = false; await context.setOffline(false);
  await expect(page.getByText('2 photos envoyées. Le Client est prévenu.')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('carnet-entry')).toHaveCount(4);
  await expect(page.getByTestId('carnet-entry').first()).toContainText('Client prévenu');
  const sent = state.posts.filter(post => post.action === 'send');
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ note: 'Salle de bain terminée', place: 'Salle de bain', percent: 90 });
  await shot(page, '4-envoye');

  await page.getByRole('link', { name: 'Joints du couloir en cours' }).click();
  await page.getByLabel('Votre réponse').fill('Gris clair, comme prévu.');
  await shot(page, '5-reponse');
  await page.getByRole('button', { name: 'Répondre' }).click();
  await expect(page.getByTestId('carnet-thread')).toContainText('Gris clair, comme prévu.');
  await expect(page.getByLabel('Votre réponse')).toHaveCount(0);
});

test('le Client regarde la photo, dit « J’ai vu » et pose une question', async ({ page }) => {
  const state = await open(page, 'client');
  await expect(page.getByTestId('carnet-camera')).toHaveCount(0);
  await noOverflow(page); await shot(page, '6-client');
  await page.getByRole('link', { name: 'Joints du couloir en cours' }).click();
  await expect(page).toHaveURL(/photo=/);
  await noOverflow(page); await shot(page, '7-client-photo');
  await page.getByRole('button', { name: 'J’ai vu' }).click();
  await expect(page.getByRole('button', { name: /^Vu à/ })).toBeDisabled();
  await page.getByRole('button', { name: 'Question' }).click();
  await page.getByLabel('Votre question').fill('Quand finissez-vous ?');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.getByTestId('carnet-thread').filter({ hasText: 'Quand finissez-vous ?' })).toBeVisible();
  expect(state.posts.map(post => post.outcome)).toEqual(['acknowledged', 'question']);
  await page.goto('/app/telephone');
  await expect(page.getByRole('heading', { name: 'D.A.O. sur mon téléphone' })).toBeVisible();
  await noOverflow(page); await shot(page, '8-telephone');
});

test('ouvrir une alerte marque sa notification comme lue et garde l’écran', async ({ page }) => {
  await open(page, 'client');
  const read: unknown[] = [];
  await page.context().route('**/api/notifications', route => { if (route.request().method() === 'PATCH') { read.push(route.request().postDataJSON()); return route.fulfill({ json: { data: { acknowledged: true } } }); } return route.fallback(); });
  await page.goto(`/app/carnet/${project}?photo=${uuid(2)}&alerte=${uuid(70)}`);
  await expect(page.getByTestId('carnet-thread')).toBeVisible();
  await expect.poll(() => read).toEqual([{ id: uuid(70) }]);
  await expect(page).toHaveURL(new RegExp(`/app/carnet/${project}\\?photo=${uuid(2)}$`));
  await page.context().route('**/api/notifications?view=preferences', route => route.fulfill({ json: { data: { workspace: 'client', invitation_expiring: true } } }));
  await page.goto('/app/notifications/preferences');
  await expect(page.getByRole('heading', { name: 'Alertes sur le téléphone' })).toBeVisible();
  await expect(page.getByRole('switch')).toHaveText('Activé');
  await noOverflow(page); await shot(page, '13-preferences');
  await page.getByRole('link', { name: 'Régler' }).click();
  await expect(page).toHaveURL(/\/app\/telephone$/);
});

test('en arabe : rien en français, aucun débordement', async ({ page }) => {
  await open(page, 'contractor');
  await page.evaluate(() => localStorage.setItem('dao:langue', 'ar'));
  const check = async (name: string) => {
    await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('main h1, main h2, main button, main a, main label, main p, main span')].filter(element => element.getClientRects().length && !element.querySelector('*') && !element.closest('[translate="no"]')).map(element => (element.textContent ?? '').trim()).filter(text => /[a-zà-ÿ]{3}/i.test(text) && !/[\u0600-\u06ff]/.test(text) && text !== 'Couloir.'))).toEqual([]);
    expect(await page.locator('main').innerText()).not.toContain('{');
    await noOverflow(page); await shot(page, name);
  };
  await page.reload(); await expect(page.getByTestId('carnet-entry')).toHaveCount(3); await check('9-arabe-carnet');
  await page.getByTestId('carnet-camera').setInputFiles({ name: 'photo.webp', mimeType: 'image/webp', buffer: image });
  await check('10-arabe-envoyer');
  await page.goto(`/app/carnet/${project}?photo=${uuid(2)}`); await expect(page.getByTestId('carnet-thread')).toBeVisible(); await check('11-arabe-photo');
  await page.goto('/app/telephone'); await check('12-arabe-telephone');
});

test.describe('comme sur un téléphone', () => {
  test.use({ serviceWorkers: 'allow' });
  test('le carnet déjà vu et l’envoi gardé sont toujours là', async ({ page, context }) => {
    const state = await open(page, 'contractor');
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    await page.reload(); await expect(page.getByTestId('carnet-entry')).toHaveCount(3); // Première page servie par le téléphone.
    await page.waitForLoadState('networkidle');
    state.offline = true; await context.setOffline(true);
    await page.getByTestId('carnet-camera').setInputFiles({ name: 'photo.webp', mimeType: 'image/webp', buffer: image });
    // Une photo suffit : ni phrase, ni endroit, ni avancement à remplir.
    await page.getByRole('button', { name: 'Envoyer' }).click();
    await expect(page.getByTestId('carnet-entry')).toHaveCount(4);
    await page.reload();
    await expect(page.getByTestId('carnet-entry')).toHaveCount(4);
    await expect(page.getByTestId('carnet-entry').first()).toContainText('En attente du réseau');
    state.offline = false; await context.setOffline(false);
    await expect(page.getByText('Photo envoyée. Le Client est prévenu.')).toBeVisible({ timeout: 20_000 });
    expect(state.posts.filter(post => post.action === 'send')).toMatchObject([{ note: 'Photo du chantier', place: null, percent: null }]);
  });

  test('la démonstration montre le même carnet et envoie une photo', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/demo');
    await page.getByRole('button', { name: /Artisan/ }).first().click();
    const frame = page.frameLocator('iframe');
    await frame.locator('[data-app-content]').waitFor();
    await frame.locator('body').evaluate(body => { const link = document.createElement('a'); link.href = '/app/carnet/visite'; body.append(link); link.click(); link.remove(); });
    await expect(frame.getByTestId('carnet-entry').first()).toBeVisible();
    const before = await frame.getByTestId('carnet-entry').count();
    await frame.getByTestId('carnet-camera').setInputFiles({ name: 'photo.webp', mimeType: 'image/webp', buffer: image });
    await frame.getByRole('button', { name: 'Envoyer' }).click();
    await expect(frame.getByText('Photo envoyée. Le Client est prévenu.')).toBeVisible();
    await expect(frame.getByTestId('carnet-entry')).toHaveCount(before + 1);
    expect(errors).toEqual([]);
    if (process.env.CARNET_SHOTS) await page.screenshot({ path: `${process.env.CARNET_SHOTS}/13-demo-${page.viewportSize()!.width}.png` });
  });
});
