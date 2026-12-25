import { expect, test, type Page } from '@playwright/test';

// Règle du propriétaire (25/12/2026) : aucun lien ni fil au-dessus du bandeau ; il commence au même endroit sur tous les écrans.
const id = '20000000-0000-4000-8000-000000000001';

async function login(page: Page, role: string) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const user = { id: '10000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'essai@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
  const expires_at = Math.floor(Date.now() / 1000) + 3600;
  const access_token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: user.id, exp: expires_at, role: 'authenticated' })}.c2lnbmF0dXJl`;
  await page.route('**/api/**', route => route.fulfill({ status: 503, json: { error: 'Indisponible' } }));
  await page.route('**/rest/v1/**', route => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/rpc/**', route => route.fulfill({ json: null }));
  await page.route('**/rest/v1/user_roles**', route => route.fulfill({ json: [{ role }] }));
  await page.route('**/rest/v1/profiles**', route => route.fulfill({ json: { display_name: 'Leïla', last_workspace: role } }));
  await page.route('**/auth/v1/user**', route => route.fulfill({ json: user }));
  await page.route('**/auth/v1/token**', route => route.fulfill({ json: { access_token, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at, user } }));
  await page.goto('/auth/login');
  await page.getByLabel('Adresse e-mail').fill(user.email);
  await page.getByRole('textbox', { name: 'Mot de passe' }).fill('mot-de-passe');
  await page.getByRole('button', { name: /Se connecter/ }).click();
  await expect(page).toHaveURL(/\/app/);
}
async function sameTop(page: Page, paths: string[], shots: string, reference: string) {
  const top = async (path: string) => {
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    const hero = page.getByTestId('project-hero').first();
    await expect(hero, path).toBeVisible();
    if (process.env.HERO_SHOTS) await page.screenshot({ path: `${process.env.HERO_SHOTS}/${shots}-${path.replace(/[^a-z]+/g, '-')}.png` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBeLessThanOrEqual(0);
    // Depuis le haut de la page : une erreur affichée peut faire défiler l'écran.
    return hero.evaluate(node => Math.round(node.getBoundingClientRect().top + window.scrollY));
  };
  const expected = await top(reference);
  for (const path of paths) expect.soft(await top(path), path).toBe(expected);
}

const project = `/app/projects/${id}`, follow = `/app/native-execution/${id}`;
for (const [name, paths] of Object.entries({
  chantier: [follow, `${follow}/reception`, `${project}/rapport`, `${project}/metres`, `${project}/estimate`, `${project}/ouvrages`, '/app/projects/new'],
  compte: [`/app/contracts/${id}`, `/app/awards/${id}/conditions`, `/app/awards/${id}/contrat`, '/app/notifications/preferences', `/app/messages/${id}`, '/app/engineering/qualifications', '/app/engineering/mandates'],
})) test(`le bandeau commence à la même hauteur : ${name}`, async ({ page }, info) => {
  await login(page, 'client');
  await sameTop(page, paths, info.project.name, '/app/contracts');
  await expect(page.getByTestId('project-hero').getByRole('link').first()).toBeVisible();
});

test('sur mobile, le bandeau de l’équipe D.A.O. porte le retour', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'Le fil d’Ariane reste sur grand écran');
  await login(page, 'dao_admin');
  await sameTop(page, ['/app/dao/support', '/app/dao/publications', '/app/dao/publications/new'], 'staff', '/app/dao/tracking');
  await expect(page.getByRole('navigation', { name: 'Fil d’Ariane' }).getByRole('link', { name: 'Publications', exact: true })).toBeVisible();
});
