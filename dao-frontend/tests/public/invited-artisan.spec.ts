import { expect, test } from '@playwright/test';

// #915 : écrans accessibles sans rien promettre de refusé, et bulle d'aide qui ne couvre aucune action.
const id = '20000000-0000-4000-8000-000000000001';
const userId = '10000000-0000-4000-8000-000000000001';

test('entreprise invitée sans lot attribué : ni Planning ni Preuves, et aucune lecture des ouvrages', async ({ page, isMobile }) => {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const user = { id: userId, aud: 'authenticated', role: 'authenticated', email: 'artisan@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
  const expires_at = Math.floor(Date.now() / 1000) + 3600;
  const access_token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: user.id, exp: expires_at, role: 'authenticated' })}.c2lnbmF0dXJl`;
  let worksReads = 0;
  const member = { id: 'm1', user_id: userId, name: 'Entreprise Essai', participation_role: 'contractor', status: 'accepted', created_at: '2026-01-01T00:00:00Z' };
  await page.route('**/api/**', route => {
    const url = route.request().url();
    if (url.includes('/api/projects/work-items')) worksReads += 1;
    if (url.includes('/api/projects/team')) return route.fulfill({ json: { data: { members: [member], invitations: [], events: [], is_client: false, can_prepare: false, can_view_private_details: false } } });
    return route.fulfill({ status: 503, json: { error: 'indisponible' } });
  });
  await page.route('**/rest/v1/**', route => {
    const name = new URL(route.request().url()).pathname.split('/').pop()!;
    if (name === 'user_roles') return route.fulfill({ json: [{ role: 'contractor' }] });
    if (name === 'profiles') return route.fulfill({ json: { display_name: 'Artisan', last_workspace: 'contractor' } });
    if (name === 'projects') return route.fulfill({ json: { id, status: 'published', project_type: 'house', project_stage: 'not_started', client_id: '10000000-0000-4000-8000-000000000002', confirmed_at: '2026-01-01T00:00:00Z' } });
    if (name === 'project_versions') return route.fulfill({ json: [{ id: 'v1', project_id: id, version_no: 1, status: 'approved', title: 'Villa essai', description: 'Essai' }] });
    if (name === 'project_requests') return route.fulfill({ json: [{ id: 'r1', status: 'open', created_at: '2026-01-01T00:00:00Z', contractor_member_id: null }] });
    if (name === 'project_request_versions') return route.fulfill({ json: [{ id: 'rv1', request_id: 'r1', version_no: 1, title: 'Maçonnerie', scope: 'Murs', budget_millimes: 1000 }] });
    if (name === 'project_today_v1' || name === 'schedule_delays_v1') return route.fulfill({ status: 403, json: { code: '42501', message: 'access denied' } });
    return route.fulfill({ json: route.request().url().includes('/rpc/') ? null : [] });
  });
  await page.route('**/auth/v1/user**', route => route.fulfill({ json: user }));
  await page.route('**/auth/v1/token**', route => route.fulfill({ json: { access_token, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at, user } }));
  await page.goto('/auth/login');
  await page.getByLabel('Adresse e-mail').fill(user.email);
  await page.getByRole('textbox', { name: 'Mot de passe' }).fill('mot-de-passe');
  await page.getByRole('button', { name: /Se connecter/ }).click();
  await expect(page).toHaveURL(/\/app/);

  await page.goto(`/app/projects/${id}?tab=travaux`);
  await expect(page.getByText('Maçonnerie').first()).toBeVisible();
  const menu = isMobile ? page.getByRole('navigation', { name: 'Navigation du chantier' }) : page.getByRole('group', { name: 'Ce chantier' });
  await expect(menu.getByRole('link', { name: /Travaux/ })).toBeVisible();
  await expect(menu.getByRole('link', { name: /Planning/ })).toHaveCount(0);
  await expect(menu.getByRole('link', { name: /Preuves/ })).toHaveCount(0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/invite-${isMobile ? 'mobile' : 'pc'}.png` });

  // Ancien lien reçu : une phrase claire, aucune alerte.
  await page.goto(`/app/projects/${id}?tab=preuves`);
  await expect(page.getByText('s’ouvrent aux entreprises une fois un lot attribué')).toBeVisible();
  await expect(page.getByTestId('proof-tiles')).toHaveCount(0);
  expect(worksReads).toBe(0);
});

test('connexion à 320 px : la bulle d’aide ne couvre pas « Créer un compte »', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/auth/login');
  const help = page.getByRole('button', { name: 'Aide D.A.O.' });
  await expect(help).toBeVisible();
  const link = page.getByRole('link', { name: 'Créer un compte' });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const [a, b] = [(await link.boundingBox())!, (await help.boundingBox())!];
  expect(a.x + a.width <= b.x || a.y + a.height <= b.y || a.y >= b.y + b.height, JSON.stringify({ a, b })).toBe(true);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/login-320.png` });
});
