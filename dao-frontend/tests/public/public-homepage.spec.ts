import { test, expect } from '@playwright/test';

// Page publique : aucune donnée ni compte requis.

test('accueil : simulateur pour les clients et inscription existante pour les professionnels', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const project = page.getByRole('link', { name: 'Simuler mon projet', exact: true }).first();
  const professional = page.getByRole('link', { name: 'Je suis professionnel', exact: true });
  await expect(project).toHaveAttribute('href', '/simulateur?projet=construction');
  await expect(professional).toHaveAttribute('href', '/auth/register');
  // Pas de présélection de rôle : le choix reste dans le formulaire d’inscription.
  expect(await project.getAttribute('href')).not.toContain('role');
  expect(await professional.getAttribute('href')).not.toContain('role');
  await professional.click();
  await expect(page).toHaveURL(/\/auth\/register$/);
  await expect(page.getByRole('radio', { name: /Client/ })).toBeVisible();
  await expect(page.getByRole('radio', { name: /Artisan \/ Entreprise/ })).toBeVisible();
});

test('accueil : navigation, sections distinctes et étapes', async ({ page }) => {
  await page.goto('/');
  const header = page.getByRole('banner');
  await expect(header.getByRole('link', { name: 'Se connecter' })).toHaveAttribute('href', '/auth/login');
  await expect(header.getByRole('link', { name: 'Créer mon compte' })).toHaveAttribute('href', '/auth/register');
  // « Simuler » n'est pas répété dans l'en-tête : il vit dans le héros.
  await expect(header.getByRole('link', { name: /Simuler/ })).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 2, name: 'De l’idée aux clés.' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Construire ensemble.' })).toBeVisible();
  await expect(page.getByRole('list').filter({ has: page.getByRole('heading', { level: 3, name: 'Gardez la maîtrise.' }) }).getByRole('listitem')).toHaveCount(3);
  await expect(page.getByRole('heading', { level: 3, name: 'Vous avez un projet' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 3, name: 'Vous êtes professionnel' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Mot de passe oublié' })).toHaveAttribute('href', '/auth/forgot-password');
});

test('accueil : une offre peut couvrir un ou plusieurs lots', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('body')).toContainText('une offre sur un ou plusieurs lots');
  await expect(page.locator('body')).not.toContainText('Une offre par lot');
});

test('accueil : la démonstration du parcours change d’onglet', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Comparer/ }).click();
  await expect(page.getByText('Lot · Menuiseries')).toBeVisible();
  await page.getByRole('button', { name: /Préparer/ }).click();
  await expect(page.getByText('Préparer ma maison')).toBeVisible();
});

test('accueil : aucune allégation sur des fonctions non livrées', async ({ page }) => {
  await page.goto('/');
  const text = (await page.locator('body').innerText()).toLowerCase();
  for (const forbidden of ['signature électronique', 'paiement', 'assurance', 'garantie', 'accompagnement personnalisé']) {
    expect(text, forbidden).not.toContain(forbidden);
  }
});

test('accueil : clavier (lien d’évitement) et mobile sans défilement horizontal', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Aller au contenu' })).toBeFocused();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await expect(page.getByRole('link', { name: 'Simuler mon projet', exact: true }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Je suis professionnel', exact: true })).toBeVisible();
});

test('accueil : capture pleine page jointe au rapport', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const path = testInfo.outputPath(`homepage-${testInfo.project.name}.png`);
  await page.screenshot({ path, fullPage: true });
  await testInfo.attach(`homepage-${testInfo.project.name}`, { path, contentType: 'image/png' });
});
