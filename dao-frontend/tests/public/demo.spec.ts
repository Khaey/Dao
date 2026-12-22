import { test, expect } from '@playwright/test';

test.setTimeout(120000);

test('Villa Jasmin · écrans partagés, deux rôles et deux sessions isolées', async ({ page, browser, baseURL }, info) => {
  const other = await browser.newPage({ baseURL, viewport: page.viewportSize() });
  const button = (name: string) => page.getByRole('button', { name, exact:true });
  const go = async (name:string) => {
    if (info.project.name === 'mobile') await button('Plus').click();
    await page.getByRole('navigation', { name:'Menu du chantier' }).getByRole('link', {name}).click();
  };
  const capture = async (label: string) => {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior:'instant' }));
    // Repère de démo : barre noire sur PC ; sur mobile, « Mode démonstration » au choix du rôle puis « Démo · » dans la barre épinglée.
    await expect(page.locator('text=/Mode démonstration|Démo ·/ >> visible=true').first()).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(label + '.png'), fullPage:true });
  };
  await page.goto('/');
  await page.getByRole('link', { name:'Découvrir la démo' }).click();
  await expect(page).toHaveURL(/\/demo$/);
  const effects: string[] = [];
  for (const tab of [page, other]) {
    tab.on('pageerror', err => effects.push(err.message));
    tab.on('request', req => {
      const url = new URL(req.url());
      if (req.method() !== 'GET' || url.origin !== baseURL || /^\/(api|app)\//.test(url.pathname)) effects.push(req.method() + ' ' + url.pathname);
    });
  }
  await other.goto('/demo', { waitUntil:'networkidle' });
  await other.getByRole('button', { name:/Client/ }).click();
  await expect(page.getByText('Gestionnaire')).toHaveCount(0);
  await capture('roles');
  await page.getByRole('button',{name:/Client/}).click();
  await expect(page.getByTestId('dashboard-counters')).toBeVisible();
  await capture('client');
  await button('Villa Jasmin · Sousse').click();
  await expect(page.getByTestId('today-synthesis')).toBeVisible();
  await capture('synthese');
  await go('Budget');
  await expect(page.getByText('320 000 TND')).toBeVisible();
  await expect(page.getByTestId('budget-payments').locator('dd')).toHaveText(['209 100 TND','84 400 TND']);
  await capture('budget');
  await go('Planning');
  await expect(page.getByTestId('planning-gantt')).toBeVisible();
  await capture('planning');
  await go('Preuves');
  await page.getByAltText('Visite de chantier').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await button('Fermer').click();
  await go('Documents');
  await page.getByText(/Fiche technique/).click();
  await expect(page.getByText(/Intérieur · 150/)).toBeVisible();
  await go('Décisions');
  await button('Sable').click();
  await expect(page.getByText('Finition retenue · Sable')).toBeVisible();
  await button('Changer de rôle').click();
  await page.getByRole('button',{name:/Artisan/}).click();
  await expect(page.getByText('Mes chantiers attribués')).toBeVisible();
  await expect(page.getByText('Budget')).toHaveCount(0);
  await expect(page.getByText(/Sahel Bâtiment/)).toHaveCount(0);
  await capture('artisan');
  await button('Ouvrir la demande').click();
  await expect(page.getByText('Finition retenue · Sable')).toBeVisible();
  await page.getByLabel('Prix par').fill('-1');
  await expect(button('Proposer le devis fictif')).toBeDisabled();
  await page.getByLabel('Prix par').fill('40,125');
  await expect(page.getByText('Total TTC · 1 605 TND')).toBeVisible();
  await capture('devis');
  await button('Proposer le devis fictif').click();
  await expect(page.getByRole('button',{name:/Examiner le devis/})).toBeVisible();
  await go('Travaux');
  await page.getByRole('slider').press('ArrowRight');
  await button('Déclarer mon avancement').click();
  await expect(page.getByText('Avancement déclaré · 70 %')).toBeVisible();
  await capture('travaux');
  await button('Changer de rôle').click();
  await page.getByRole('button',{name:/Client/}).click();
  await button('Voir les décisions').click();
  await button('Retenir le devis').click();
  await expect(page.getByText(/Devis retenu/)).toBeVisible();
  await capture('decisions');
  await button('Voir le budget actualisé').click();
  await expect(page.getByTestId('budget-payments').locator('dd')).toHaveText(['209 100 TND','86 005 TND']);
  await go('Historique');
  await expect(page.getByText(/70 % déclarés/)).toBeVisible();
  await other.getByRole('button',{name:'Voir les décisions'}).click();
  await expect(other.getByText('Décision attendue')).toBeVisible();
  await expect(other.getByText(/Devis retenu/)).toHaveCount(0);
  await other.close();
  await button('Recommencer').click();
  await page.getByRole('button',{name:/Client/}).click();
  await button('Voir les décisions').click();
  await expect(button('Sable')).toBeVisible();
  await expect(page.getByText(/Devis retenu/)).toHaveCount(0);
  await button('Sable').click();
  expect(effects).toEqual([]);
  await page.getByRole('link',{name:'Créer mon vrai projet'}).click();
  await expect(page).toHaveURL(baseURL + '/auth/register');
  await expect(page.getByRole('radio',{name:/Client/})).toBeVisible();
  await expect(page.getByText(/Villa Jasmin/)).toHaveCount(0);
});

test('expiration automatique', async ({ page }) => {
  await page.clock.install();
  await page.goto('/demo', { waitUntil:'networkidle' });
  for (let i=0; i<2; i++) {
    await page.getByRole('button',{name:/Client/}).click();
    await page.getByRole('button',{name:'Voir les décisions'}).click();
    await expect(page.getByText('Décision attendue')).toBeVisible();
    await page.getByRole('button',{name:'Sable'}).click();
    await page.clock.fastForward(901000);
    await expect(page.getByText('Quel rôle voulez-vous essayer ?')).toBeVisible();
  }
});
