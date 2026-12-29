import { expect, expectNoHorizontalOverflow, test } from './support';

// #1012 — écran Admin en lecture seule : ni réglage enregistré, ni prix accepté.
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

test('Conditions et Confidentialité annoncent l’usage des devis, sans date de départ', async ({ as, snap }) => {
  const page = await as('artisanA');
  await page.goto('/conditions');
  await expect(page.getByRole('heading', { name: '5. Prix des devis et prix indicatifs' })).toBeVisible();
  await expect(page.getByText('Cette utilisation n’a pas commencé')).toBeVisible();
  await page.goto('/confidentialite');
  await expect(page.getByText('Prix des devis', { exact: true })).toBeVisible();
  await expect(page.getByText('Cette utilisation n’a pas commencé')).toBeVisible();
  await snap(page, 'prix-devis-confidentialite');
});

// Le compte Artisan de test refuse, retrouve son refus après rechargement, puis revient à son choix d'origine.
test('Artisan : refuse puis autorise de nouveau l’usage de ses devis', async ({ as, snap }) => {
  const page = await as('artisanA');
  await page.goto('/app/settings');
  const choice = page.getByRole('checkbox', { name: 'Autoriser D.A.O. à utiliser les prix de mes devis' });
  await expect(choice).toBeEnabled();
  await expect(choice).toBeChecked();
  await snap(page, 'prix-devis-choix');
  try {
    await choice.click();
    await expect(choice).toBeEnabled();
    await expect(choice).not.toBeChecked();
    await page.reload();
    await expect(choice).toBeEnabled();
    await expect(choice).not.toBeChecked();
  } finally {
    await expect(choice).toBeEnabled();
    if (!(await choice.isChecked())) await choice.click();
    await expect(choice).toBeChecked();
  }
  await page.reload();
  await expect(choice).toBeChecked();
});
