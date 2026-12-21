import { test, expect } from '@playwright/test';

test.setTimeout(120000);

test('villa de Sousse · trois rôles et deux sessions isolées', async ({ page, browser, baseURL }, info) => {
  const other = await browser.newPage({ baseURL, viewport: page.viewportSize() });
  const button = (name: string) => page.getByRole('button', { name });
  const capture = async (label: string) => {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await expect(page.getByText('Mode démonstration')).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(label + '.png'), fullPage: true });
  };
  await page.goto('/');
  await page.getByRole('link', { name: 'Découvrir la démo' }).click();
  await expect(page).toHaveURL(/\/demo$/);
  const effects: string[] = [];
  for (const tab of [page, other]) {
    tab.on('request', req => {
      const url = new URL(req.url());
      if (req.method() !== 'GET' || url.origin !== baseURL || url.pathname.startsWith('/api/')) effects.push(req.method() + ' ' + url.pathname);
    });
  }
  await other.goto('/demo', { waitUntil: 'networkidle' });
  await other.getByRole('button', { name: /Client/ }).click();
  await capture('roles');
  await button('Client').click();
  await expect(page.getByText('300 000 TND')).toBeVisible();
  await expect(page.getByText('225 000 TND')).toBeVisible();
  await expect(button('Ouvrir la demande')).toHaveCount(0);
  await button('Photo suivante').click();
  await expect(page.getByAltText('Visite de chantier')).toBeVisible();
  await button('Sable').click();
  await expect(page.getByText('Finition retenue · Sable')).toBeVisible();
  await capture('client');
  await button('Changer de rôle').click();
  await button('Artisan').click();
  await expect(page.getByText('Budget initial')).toHaveCount(0);
  await button('Ouvrir la demande').click();
  await page.getByLabel('Prix par').fill('-1');
  await expect(button('Préparer le devis')).toBeDisabled();
  await page.getByLabel('Prix par').fill('40,125');
  await expect(page.getByText('Total HT · 1 605 TND')).toBeVisible();
  await button('Préparer le devis').click();
  await expect(page.getByText(/Devis fictif préparé/)).toBeVisible();
  await capture('artisan');
  await button('Changer de rôle').click();
  await button('Gestionnaire').click();
  await expect(page.getByText('Budget initial')).toHaveCount(0);
  await page.getByRole('slider').press('End');
  await button('Simuler la mise à jour').click();
  await expect(page.getByText(/mis à jour · 100/)).toBeVisible();
  await expect(page.getByRole('slider')).toHaveValue('100');
  await expect(page.getByRole('slider')).toHaveAttribute('min', '0');
  await capture('gestionnaire');
  await button('Changer de rôle').click();
  await button('Client').click();
  await expect(page.getByText('100 %', { exact: true })).toBeVisible();
  await expect(other.getByText('60 %', { exact: true })).toBeVisible();
  await expect(other.getByText('Décision attendue')).toBeVisible();
  await button('Recommencer').click();
  await button('Client').click();
  await expect(page.getByText('60 %', { exact: true })).toBeVisible();
  await expect(button('Sable')).toBeVisible();
  await other.close();
  expect(effects).toEqual([]);
  await button('Sable').click();
  await page.getByRole('link', { name: 'Créer mon vrai projet' }).click();
  await expect(page).toHaveURL(baseURL + '/auth/register');
  await expect(page.getByRole('radio', { name: /Client/ })).toBeVisible();
  await expect(page.getByText(/Villa à Sousse/)).toHaveCount(0);
});

test('expiration automatique', async ({ page }) => {
  await page.clock.install();
  await page.goto('/demo', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Client/ }).click();
  await page.getByRole('button', { name: 'Sable' }).click();
  await page.clock.fastForward(901000);
  await expect(page.getByText('Quel rôle voulez-vous essayer ?')).toBeVisible();
  await page.getByRole('button', { name: /Client/ }).click();
  await expect(page.getByText('Décision attendue')).toBeVisible();
});
