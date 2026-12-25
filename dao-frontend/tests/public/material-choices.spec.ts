import { expect, test, type Page } from '@playwright/test';

// #936 — Choix des matériaux, parcours complet dans la démonstration (droits et états prouvés en base).
async function enter(page: Page, role: 'Artisan' | 'Client') {
  await page.getByRole('button', { name: new RegExp(role) }).click();
  const app = page.frameLocator('iframe');
  await expect(app.locator('[data-app-content]')).toBeVisible({ timeout: 15000 });
  return app;
}

test('Le Client choisit, change d’avis et demande autre chose ; l’Artisan propose et confirme', async ({ page }, info) => {
  test.setTimeout(100_000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const mobile = info.project.name === 'mobile';
  const capture = async (name: string) => {
    expect(await page.frameLocator('iframe').locator('html').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
  };
  const decisions = async (app: Awaited<ReturnType<typeof enter>>) => {
    await app.locator('a[href^="/app/projects/"]').filter({ hasText: 'Villa Jasmin' }).first().click();
    if (mobile) await app.getByRole('button', { name: 'Plus', exact: true }).click();
    await app.getByRole('group', { name: 'Ce chantier' }).getByRole('link', { name: 'Décisions' }).click();
  };
  await page.goto('/demo', { waitUntil: 'networkidle' });

  const client = await enter(page, 'Client');
  await decisions(client);
  await expect(client.getByTestId('chosen-finishes')).toContainText('Faïence blanche mate');
  await expect(client.getByRole('link', { name: 'Faire choisir un matériau au Client' })).toHaveCount(0);
  await capture('1-client-decisions');
  await client.getByRole('link', { name: 'Choisir →' }).click();
  await expect(client.getByRole('heading', { name: 'Carrelage du couloir' })).toBeVisible();
  await capture('2-client-options');
  await client.getByRole('button', { name: /^Choisir Grès effet bois/ }).click();
  await expect(client.getByText('C’est noté. L’Artisan est prévenu.')).toBeVisible();
  await capture('3-client-choisi');
  await client.getByRole('button', { name: 'Changer d’avis' }).click();
  await client.getByRole('button', { name: 'Aucun ne me plaît' }).click();
  await client.getByLabel('Que cherchez-vous ?').fill('Un carrelage plus foncé');
  await client.getByRole('button', { name: 'Demander d’autres options' }).click();
  await expect(client.getByText('Votre demande est envoyée à l’Artisan.')).toBeVisible();

  await page.getByRole('button', { name: 'Changer de rôle' }).click();
  const artisan = await enter(page, 'Artisan');
  await artisan.getByRole('region', { name: 'Mes chantiers attribués' }).getByRole('link', { name: 'Suivi du chantier' }).first().click();
  await artisan.getByRole('button', { name: 'Choix du Client' }).click();
  await expect(artisan.getByText('Autres options demandées')).toBeVisible();
  await capture('4-artisan-suivi');
  await artisan.getByRole('link', { name: /Carrelage du couloir/ }).click();
  await expect(artisan.getByText('Un carrelage plus foncé')).toBeVisible();
  await artisan.getByRole('link', { name: 'Proposer d’autres options' }).click();
  await expect(artisan.getByLabel('Que doit-il choisir ?')).toHaveValue('Carrelage du couloir');
  const send = artisan.getByRole('button', { name: 'Envoyer au Client' });
  await artisan.getByLabel('Nom de l’option 1').fill('Grès anthracite');
  await expect(send).toBeDisabled();
  await artisan.getByLabel('Nom de l’option 2').fill('Ardoise');
  await artisan.getByLabel('Supplément de l’option 2').fill('cent');
  await expect(send).toBeDisabled();
  await artisan.getByLabel('Supplément de l’option 2').fill('1 250,5');
  await artisan.getByLabel('Photo de l’option 1').setInputFiles('public/simulateur/mat-marbre.webp');
  await capture('5-artisan-propose');
  await send.click();
  await expect(artisan.getByText('En attente du Client')).toBeVisible();

  await page.getByRole('button', { name: 'Changer de rôle' }).click();
  const again = await enter(page, 'Client');
  await decisions(again);
  await again.getByRole('link', { name: 'Choisir →' }).click();
  await expect(again.locator('[data-option] img')).toHaveCount(1);
  await expect(again.getByText('+ 1 250,5 TND')).toBeVisible();
  await again.getByRole('button', { name: 'Choisir Ardoise' }).click();
  await expect(again.getByRole('button', { name: 'Changer d’avis' })).toBeVisible();

  await page.getByRole('button', { name: 'Changer de rôle' }).click();
  const order = await enter(page, 'Artisan');
  await order.getByRole('region', { name: 'Mes chantiers attribués' }).getByRole('link', { name: 'Suivi du chantier' }).first().click();
  await order.getByRole('button', { name: 'Choix du Client' }).click();
  await order.getByRole('link', { name: /Carrelage du couloir/ }).click();
  await order.getByRole('button', { name: 'C’est commandé' }).click();
  await expect(order.getByText('C’est commandé.', { exact: true })).toBeVisible();
  await capture('6-artisan-commande');
  expect(errors).toEqual([]);
});
