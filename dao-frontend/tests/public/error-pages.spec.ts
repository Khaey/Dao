import { expect, test, type Page } from '@playwright/test';

// Pages de secours : en français et au thème, jamais l'écran blanc en anglais de Next.js.
test('adresse inconnue : page introuvable en français avec un retour', async ({ page }) => {
  const response = await page.goto('/page-qui-n-existe-pas');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: 'Page introuvable' })).toBeVisible();
  await expect(page.getByText('This page could not be found')).toHaveCount(0);
  await page.getByRole('link', { name: 'Retour à l’accueil' }).click();
  await expect(page).toHaveURL(/\/$/);
});

test('nouveau mot de passe sans lien valide : les deux liens sont sur des lignes séparées', async ({ page }) => {
  await page.goto('/auth/reset-password');
  const renew = await page.getByRole('link', { name: 'Demander un nouveau lien' }).boundingBox();
  const back = await page.getByRole('link', { name: 'Retour à la connexion' }).boundingBox();
  expect(back!.y).toBeGreaterThanOrEqual(renew!.y + renew!.height);
});

// Page ouverte avant une mise en ligne : un de ses fichiers n'existe plus sur le serveur.
const files = '**/_next/static/chunks/**/*.js';
async function missing(page: Page, times: number) {
  let left = times; let opened = 0;
  page.on('request', request => { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) { opened += 1; if (opened > 1) left = Math.max(0, times - 1); } });
  await page.route(files, route => left > 0 ? route.fulfill({ status: 404, body: '' }) : route.continue());
  return () => opened;
}

test('fichier disparu : la page se recharge seule, puis marche', async ({ page }) => {
  const opened = await missing(page, 1);
  await page.goto('/auth/login');
  await expect.poll(opened).toBe(2);
  await expect(page.getByTestId('page-recovery')).toHaveCount(0);
  await page.waitForFunction(() => Boolean((window as unknown as { next?: { router?: unknown } }).next?.router));
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible();
});

test('fichier toujours absent : un écran propre, sans boucle de rechargements', async ({ page }) => {
  const opened = await missing(page, 9);
  await page.goto('/auth/login');
  await expect(page.getByRole('heading', { name: 'Cet écran n’a pas pu s’afficher' })).toBeVisible();
  await page.waitForTimeout(1500);
  expect(opened()).toBe(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/recovery-${test.info().project.name}.png` });
  await page.unroute(files);
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible();
});

test('page déjà utilisable : un fichier manquant ne fait pas perdre la saisie', async ({ page }) => {
  await page.goto('/auth/login');
  await page.waitForFunction(() => Boolean((window as unknown as { next?: { router?: unknown } }).next?.router));
  await page.getByPlaceholder('Votre email').fill('saisie@exemple.tn');
  await page.evaluate(() => new Promise(resolve => { const script = document.createElement('script'); script.src = '/_next/static/chunks/disparu.js'; script.onerror = resolve; document.head.append(script); }));
  await page.waitForTimeout(500);
  await expect(page.getByPlaceholder('Votre email')).toHaveValue('saisie@exemple.tn');
});

test('message brut de Next.js : jamais laissé à l’écran', async ({ page }) => {
  await page.goto('/auth/login');
  await page.waitForFunction(() => Boolean((window as unknown as { next?: { router?: unknown } }).next?.router));
  const opened = page.waitForEvent('load');
  const fail = () => page.evaluate(() => { document.body.textContent = 'Application error: a client-side exception has occurred'; document.documentElement.id = '__next_error__'; });
  await fail();
  await opened;
  await page.waitForFunction(() => Boolean((window as unknown as { next?: { router?: unknown } }).next?.router));
  await fail();
  await expect(page.getByTestId('page-recovery')).toBeVisible();
  await expect(page.getByText('Application error')).toHaveCount(0);
});

test('écran de secours : en arabe et de droite à gauche quand la langue est l’arabe', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('dao:langue', 'ar'));
  await missing(page, 9);
  await page.goto('/auth/login');
  await expect(page.getByRole('button', { name: 'عاود جرّب' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
});

test('« Application error » dans un contenu de D.A.O. : aucun rechargement', async ({ page }) => {
  await page.goto('/auth/login');
  await page.waitForFunction(() => Boolean((window as unknown as { next?: { router?: unknown } }).next?.router));
  await page.getByPlaceholder('Votre email').fill('saisie@exemple.tn');
  // Tout en haut de la page, puis avec le repère de Next.js mais ailleurs dans la page ; un fichier manque en plus.
  await page.evaluate(() => {
    const first = document.createElement('p'); first.textContent = 'Application error: message d’un client'; document.body.prepend(first);
    const script = document.createElement('script'); script.src = '/_next/static/chunks/disparu.js'; document.head.append(script);
  });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { document.body.append(document.body.firstElementChild!); document.documentElement.id = '__next_error__'; });
  await page.waitForTimeout(500);
  await expect(page.getByPlaceholder('Votre email')).toHaveValue('saisie@exemple.tn');
  await expect(page.getByTestId('page-recovery')).toHaveCount(0);
});
