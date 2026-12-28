import { expect, expectNoHorizontalOverflow, test } from './support';

// #1012 — lecture seule : l'écran lit la vraie base, sans réglage enregistré ni prix accepté.
test('Admin : Prix du marché, liste et réglages', async ({ as, snap }) => {
  const page = await as('admin');
  await page.goto('/app/dao/referential?tab=marche');
  const row = page.getByRole('grid', { name: 'Prix du marché' }).getByRole('row').filter({ hasText: 'Maçonnerie et cloisons' });
  await expect(row).toContainText('TND/m²');
  await expect(row).toContainText(/Pas assez de devis|Voir|À jour|Prix gardé/);
  await expectNoHorizontalOverflow(page);
  await snap(page, 'prix-marche-liste');
  await page.getByRole('button', { name: 'Réglages' }).click();
  const panel = page.getByRole('dialog');
  await expect(panel.getByLabel('Artisans différents, au moins')).toHaveValue(/^\d+$/);
  await snap(page, 'prix-marche-reglages');
  await panel.getByRole('button', { name: 'Fermer' }).click();
  await expect(panel).toHaveCount(0);
});
