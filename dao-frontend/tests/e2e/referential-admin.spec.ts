import type { Page } from '@playwright/test';
import { test, expect } from './support/fixtures';
import { login } from './support/flow';

// #547 — une seule entrée « Référentiel » (Admin), sept onglets, données réelles du catalogue
// publié (#541), ancien onglet de Paramètres redirigé, refus des autres rôles.
// Lecture seule : la publication d'une version est couverte par les tests SQL (tests/btp-admin-cases.mjs)
// pour ne pas modifier le catalogue partagé par les autres scénarios.
async function navLinks(page: Page, name: string) {
  if (test.info().project.name === 'mobile') await page.getByRole('button', { name: /^(Ouvrir le menu|Plus)$/ }).click();
  // The navigation renders once roles are loaded: wait for a link every role has.
  await expect(page.getByRole('link', { name: 'Tableau de bord', exact: true }).filter({ visible: true }).first()).toBeVisible();
  return page.getByRole('link', { name, exact: true }).filter({ visible: true });
}

test('Référentiel Admin : entrée unique, sept onglets et catalogue réel', async ({ page, e2eAdmin }) => {
  expect(e2eAdmin).toBeTruthy();
  await login(page, e2eAdmin!);
  const links = await navLinks(page, 'Référentiel');
  await expect(links).toHaveCount(1);
  await links.click();
  await expect(page).toHaveURL(/\/app\/dao\/referential/);
  await expect(page.getByRole('heading', { name: 'Référentiel BTP', exact: true })).toBeVisible();
  const tabs = page.getByRole('tab');
  await expect(tabs).toHaveText(['Métiers', 'Lots & sous-lots', 'Ouvrages', 'Prix du marché', 'Unités & métrés', 'Règles & dépendances', 'Versions']);
  await expect(page.locator('strong').filter({ hasText: /^TN-\d{4}\.\d+$/ }).first()).toBeVisible();
  await expect(page.getByLabel('Rechercher un métier')).toBeVisible();

  await page.getByRole('tab', { name: 'Lots & sous-lots' }).click();
  await expect(page).toHaveURL(/tab=lots/);
  await page.getByRole('button', { name: 'Voir le lot Terrassement et gros œuvre' }).click();
  const panel = page.getByRole('dialog');
  await expect(page.getByRole('heading', { name: 'Terrassement et gros œuvre', exact: true })).toBeVisible();
  await expect(panel.getByText('btp_lot_earth_structure', { exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'Fermer', exact: true }).click();
  await expect(panel).toHaveCount(0);

  // #1012 — la base réelle rend les prix D.A.O. et la date de départ annoncée ; sans 5 Artisans, aucun prix n'est proposé.
  await page.getByRole('tab', { name: 'Prix du marché' }).click();
  const market = page.getByRole('grid', { name: 'Prix du marché' }).getByRole('row').filter({ hasText: 'Maçonnerie et cloisons' });
  await expect(market).toContainText('TND/m²'); await expect(market).toContainText(/[0-4] sur 5/); await expect(market).toContainText('Pas assez de devis');
  await expect(page.getByText('Aucun devis n’est encore utilisé.')).toHaveCount(0);
  await page.getByRole('button', { name: 'Réglages' }).click();
  await expect(panel.getByLabel('Utiliser les devis envoyés à partir du', { exact: true })).toHaveValue('2026-12-29');
  await expect(panel.getByLabel('Montrer l’analyse aux Clients')).toBeChecked();
  await panel.getByRole('button', { name: 'Fermer', exact: true }).click();
  await expect(panel).toHaveCount(0);

  await page.getByRole('tab', { name: 'Ouvrages' }).click();
  await page.getByLabel('Rechercher un ouvrage ou un synonyme').fill('cloison');
  await page.getByRole('grid', { name: 'Ouvrages' }).getByRole('row', { name: 'Ouvrir Maçonnerie et cloisons' }).click();
  const fiche = page.getByRole('heading', { name: 'Maçonnerie et cloisons', exact: true });
  await expect(fiche).toBeVisible();
  await expect(page.getByText(/aucune quantité n’est associée/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Enregistrer dans le brouillon' })).toHaveCount(0);

  // #836 — prix estimé à côté de l'ouvrage : lecture seule ici, l'écriture est couverte par les tests SQL.
  const price = page.getByRole('region', { name: 'Prix estimé' });
  await expect(price.getByText('le m²', { exact: true })).toBeVisible();
  await price.getByRole('button', { name: 'Modifier le prix' }).click();
  await price.getByLabel('Prix moyen (TND)').fill('90');
  await expect(price.getByText('Effet sur le simulateur (prix TTC)')).toBeVisible();
  await price.getByRole('button', { name: 'Fermer', exact: true }).click();
  await panel.getByRole('button', { name: 'Fermer', exact: true }).first().click();
  await expect(panel).toHaveCount(0);
  // Excel : le fichier exporté, réimporté sans modification, ne propose aucun changement (rien n'est écrit).
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exporter en Excel' }).click()]);
  expect(file.suggestedFilename()).toMatch(/^ouvrages-et-prix-dao-.*\.xlsx$/);
  await page.getByLabel('Fichier Excel à importer').setInputFiles(await file.path());
  const preview = page.getByRole('region', { name: 'Aperçu de l’import' });
  await expect(preview.getByText('Aucun changement')).toBeVisible();
  await expect(preview.getByRole('button', { name: 'Enregistrer ces changements' })).toHaveCount(0);
  await preview.getByRole('button', { name: 'Fermer', exact: true }).click();

  await page.getByRole('tab', { name: 'Unités & métrés' }).click();
  await expect(page.getByRole('grid', { name: 'Unités' }).getByText(/Mètre carré/).first()).toBeVisible();
  await page.getByRole('tab', { name: 'Règles & dépendances' }).click();
  await expect(page.getByRole('grid', { name: 'Règles' }).getByRole('row', { name: /^Ouvrir / })).not.toHaveCount(0);
  await page.getByRole('tab', { name: 'Versions' }).click();
  await expect(page.getByRole('grid', { name: 'Versions' }).getByText(/^TN-\d{4}\.\d+/).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test('Référentiel : plus d’onglet dans Paramètres, ancien lien redirigé', async ({ page, e2eAdmin }) => {
  expect(e2eAdmin).toBeTruthy();
  await login(page, e2eAdmin!);
  await page.goto('/app/dao/settings');
  await expect(page.getByRole('heading', { name: 'Paramètres D.A.O' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Rubriques des paramètres' }).getByRole('button', { name: /Référentiel/ })).toHaveCount(0);
  await page.goto('/app/dao/settings?tab=catalog');
  await expect(page).toHaveURL(/\/app\/dao\/referential\?tab=metiers/);
  await expect(page.getByLabel('Rechercher un métier')).toBeVisible();
});

for (const [role, fixture] of [['Gestionnaire', 'e2eReviewer'], ['Client', 'e2eClient']] as const) {
  test(`Référentiel : refusé au ${role}`, async ({ page, e2eReviewer, e2eClient }) => {
    const user = fixture === 'e2eReviewer' ? e2eReviewer : e2eClient;
    expect(user).toBeTruthy();
    await login(page, user!);
    await expect(await navLinks(page, 'Référentiel')).toHaveCount(0);
    await page.goto('/app/dao/referential');
    await expect(page.getByText('Réservé à l’Admin D.A.O.', { exact: false })).toBeVisible();
    await expect(page.getByRole('tab')).toHaveCount(0);
  });
}
