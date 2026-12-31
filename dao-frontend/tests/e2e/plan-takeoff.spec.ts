import { test, expect } from './support/fixtures';
import { createDraftProject, login } from './support/flow';

// #1010 : navigateur réel, authentification et chantier CI jetables.
// Seul le fichier de plan est simulé : aucune donnée de chantier réelle dans les captures.
test('Métré sur plan : confirmation conservée, bandeau lisible et quantités non présélectionnées', async ({ page, e2eClient }, info) => {
  test.skip(!e2eClient, 'E2E Supabase credentials are not available');
  test.setTimeout(180_000);
  await login(page, e2eClient!);
  const project = await createDraftProject(page, info, 'plan-metre', { description: 'Plan de recette synthétique' });
  const doc = '00000000-0000-4000-8000-000000000001', revision = '00000000-0000-4000-8000-000000000002';
  await page.route('**/api/documents/dossier?**', route => route.fulfill({ json: { data: { families: [{ title: 'Plan de recette', category: 'plan', revisions: [{ id: revision, revisionNo: 1, isCurrent: true, fileStatus: 'approved', document: { id: doc, originalName: 'plan-recette.png', mimeType: 'image/png' } }] }] } } }));
  await page.route('**/api/documents/project/download', route => route.fulfill({ json: { data: new URL('/plan-recette-1010.png', page.url()).href } }));
  await page.route('**/plan-recette-1010.png', route => route.fulfill({ contentType: 'image/png', body: Buffer.from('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qfb3/wtvvbefPfrYFZd+56HHHu2whwY7hQO+8IUXX3ml9XJLS8vlo65uvdzubmrV7rbdzAnHHltTU73w6X9rW9lyXwNsRmDFVFWViy6/7NfLl5dS1qxd26tHz3Zvtva/1/56+fJlb73ZUF9fSrnskktvnDRp3TvvlFJ+s27dhMmTL7/0O6WUI3r3/pdFi0op85966vDevTe7k1NPPOk/n3/uk3w0sPP59nnnT/rLWzds2FBKmTln9voN61vXt7KbtnPbjh1x1S233fbJTg/sWrxEGLPXnntNvXnSRZcN79KlS011zY+mTCn//6WEfkf0HT9m7PeuGXf+pcOqStVN468vpfQ/6aTlby//2uBzO3fqtGHjxmHnDz35+BNKKZNunDhy3Ngf/vVflVJum3TLZn/XF/ff/+Vfvfr+++9XV0tk+D9fGzhwybKlXzpr4N5779Vt725TJk5sXd/Kbmp3227puKOP7lRXt37DhtYft9zXn9RDAnZaVS0tLZWeYafR7q8I9UtnoQP4Zc+keCanYzj/AQAQJrAAAMIEFgBAmMACAAgTWAAAYQILACBMYAEAhAksAIAwgQUAECawAADCBBYAQJjAAgAIE1gAAGECCwAgTGABAIQJLACAMIEFABAmsAAAwgQWAECYwAIACBNYAABhAgsAIExgAQCECSwAgDCBBQAQJrAAAMIEFgBAmMACAAgTWAAAYQILACBMYAEAhAksAIAwgQUAECawAADCBBYAQJjAAgAIE1gAAGECCwAgTGABAIQJLACAMIEFABAmsAAAwgQWAECYwAIACBNYAABhAgsAIExgAQCECSwAgDCBBQAQJrAAAMIEFgBAmMACAAgTWAAAYQILACBMYAEAhAksAIAwgQUAECawAADCBBYAQJjAAgAIE1gAAGECCwAgTGABAIQJLACAMIEFABAmsAAAwgQWAECYwAIACBNYAABhAgsAIExgAQCECSwAgDCBBQAQJrAAAMIEFgBAmMACAAgTWAAAYQILACBMYAEAhAksAIAwgQUAECawAADCBBYAQJjAAgAIE1gAAGECCwAgTGABAIQJLACAMIEFABAmsAAAwgQWAECYwAIACBNYAABhAgsAIExgAQCECSwAgDCBBQAQJrAAAMIEFgBAmMACAAgTWAAAYQILACBMYAEAhAksAIAwgQUAECawAADCBBYAQJjAAgAIE1gAAGECCwAgTGABAIQJLACAMIEFABAmsAAAwgQWAECYwAIACBNYAABhAgsAIExgAQCECSwAgDCBBQAQJrAAAMIEFgBAmMACAAgTWAAAYQILACBMYAEAhAksAIAwgQUAECawAADCBBYAQJjAAgAIE1gAAGECCwAgTGABAIQJLACAMIEFABAmsAAAwgQWAECYwAIACBNYAABhAgsAIExgAQCECSwAgDCBBQAQJrAAAMIEFgBAmMACAAgTWAAAYQILACBMYAEAhAksAIAwgQUAECawAADCBBYAQJjAAgAIE1gAAGG1lR4A4COr33+/So8AsDXOYAEAhAksAIAwgQXsBFYuWbZyybJKTwGwvQQWAECYN7kDOw0nsfj4fEKCjuEMFgBAmMACAAgTWAAAYQILACBMYAEAhAksAIAwgQUAECawAADCBBYAQJjAAgAIE1gAAGECCwAgTGABAIQJLACAMIEFABAmsAAAwgQWAECYwAIACBNYAABhAgsAIExgAQCECSwAgDCBBQAQJrAAAMIEFgBAmMACAAgTWAAAYQILACBMYAEAhAksAIAwgQUAECawAADCBBYAQJjAAgAIE1gAAGECCwAgTGABAIQJLACAMIEFABAmsAAAwgQWAECYwAIACBNYAABhAgsAIExgAQCECSwAgDCBBQAQJrAAAMIEFgBAmMACAAgTWAAAYQILACBMYAEAhAksAIAwgQUAECawAADCBBYAQJjAAgAIE1gAAGECCwAgTGABAIQJLACAMIEFABAmsAAAwgQWAECYwAIACBNYAABhAgsAIExgAQCECSwAgDCBBQAQJrAAAMIEFgBAmMACAAgTWAAAYQILACBMYAEAhAksAIAwgQUAECawAADCBBYAQJjAAgAIE1gAAGECCwAgTGABAIQJLACAMIEFABAmsAAAwgQWAECYwAIACBNYAABhAgsAIExgAQCECSwAgDCBBQAQJrAAAMIEFgBAmMACAAgTWAAAYQILACBMYAEAhAksAIAwgQUAECawAADCBBYAQJjAAgAIE1gAAGECCwAgTGABAIQJLACAMIEFABAmsAAAwgQWAECYwAIACBNYAABhAgsAIExgAQCECSwAgDCBBQAQJrAAAMIEFgBAmMACAAgTWAAAYQILACBMYAEAhAksAIAwgQUAECawAADCBBYAQJjAAgAIE1gAAGECCwAgTGABAIQJLACAMIEFABAmsAAAwgQWAECYwAIACBNYAABhAgsAIExgAQCECSwAgDCBBQAQJrAAAMIEFgBAmMACAAgTWAAAYQILACBMYAEAhAksAIAwgQUAECawAADCBBYAQJjAAgAIE1gAAGECCwAgTGABAIQJLACAMIEFABAmsAAAwgQWAECYwAIACBNYAABhAgsAIExgAQCECSwAgDCBBQAQJrAAAMIEFgBAmMACAAgTWAAAYQILACBMYAEAhAksAIAwgQUAECawAADCBBYAQJjAAgAIE1gAAGECCwAgTGABAIQJLACAMIEFABAmsAAAwgQWAECYwAIACBNYAABhAgsAIExgAQCECSwAgDCBBQAQJrAAAMIEFgBAmMACAAgTWAAAYQILACBMYAEAhAksAIAwgQUAECawAADCBBYAQJjAAgAIE1gAAGECCwAgTGABAIQJLACAMIEFABAmsAAAwgQWAECYwAIACKut9AA7vfr996v0CADAp4szWAAAYQILACBMYAEAhAksAIAwgQUAECawAADCqlpaWio9AwDALsUZLACAMIEFABAmsAAAwgQWAECYwAIACBNYAABhAgsAIExgAQCECSwAgDCBBQAQJrAAAMIEFgBAmMACAAgTWAAAYQILACBMYAEAhAksAIAwgQUAECawAADCBBYAQFhtpQeAz7oFixZefd21vXr0KKUcc1S/a68e1bq+7p13Lh911eo1a/fea8/bb53adffdt1yp6OAAfKiqlpaWSs8An2k/mfn4u+82Dx0yZLP1CZMnNdTXD7/o4jvuvWf1mjXXjxm75UpFBgZgm7xECBW2oqlpn4aGLdd/MX/+2QPPKqWcPfCsufPmtbvS5oA+jVeOGX3UqSc/MG3a8JEjjjzlpDvvv69DxgegHQILKmzFyqa58+edec6g84ZdvOytN9vWm1ataqivL6Xs09DQtGpluyttfrd+/QWDh8yaPmPMDeOHDb1w1vQZt999V8c+DgD+QGBBhVWVqsMOOeSnjzx67qBBI8dds2N3Ul1dfXhjY68ePerq6g5vbNy3Z8/m5ubsnABsP4EFFXbJ0AuHDh5SSvnKgNNeefW1tvWGbt2aVq4spaxoamroVt/uSptOdXU1NTWllC6dO1dX29cAFeaJGCps4pTJT86bV0p59vnnDj34oFLK4qVLSykD+vefOWd2KWXmnNkD+vdvdwWATyefIoQKW7Js6RWjR9fW1nTu3HnKxJuam5vHTbhx1vQZH+lrGg7o07j4+RfbvQBAxxNY8OkyYfKkfn2P/Orpp1d6EAB2nMACAAjzHiwAgDCBBQAQJrAAAMIEFgBAmMACAAgTWAAAYQILACBMYAEAhAksAIAwgQUAECawAADCBBYAQJjAAgAIE1gAAGECCwAgTGABAIQJLACAMIEFABAmsAAAwgQWAECYwAIACBNYAABhAgsAIExgAQCECSwAgDCBBQAQJrAAAMIEFgBAmMACAAgTWAAAYQILACBMYAEAhAksAIAwgQUAECawAADCBBYAQJjAAgAIE1gAAGECCwAgTGABAIQJLACAMIEFABAmsAAAwgQWAECYwAIACBNYAABhAgsAIExgAQCECSwAgDCBBQAQJrAAAMIEFgBAmMACAAgTWAAAYQILACBMYAEAhAksAIAwgQUAECawAADCBBYAQJjAAgAIE1gAAGECCwAgTGABAIQJLACAMIEFABAmsAAAwgQWAEDY/wIxqoUP9TFL9AAAAABJRU5ErkJggg==', 'base64') }));
  await page.goto(`/app/projects/${project.projectId}/metres`);
  await page.getByRole('button', { name: 'Métré sur plan' }).click();
  await expect(page.getByRole('heading', { name: /Métré sur plan/, level: 1 })).toBeVisible();
  await page.getByLabel('Plan du dossier').selectOption(revision);
  const svg = page.locator('svg[aria-label="Plan à mesurer"]');
  await expect(svg).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Étapes du métré sur plan' });
  const fit = async () => {
    expect(await nav.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    expect(await page.getByLabel('Page du plan').locator('option:checked').textContent()).toBe('1/1');
  };
  const clickPoint = async (x: number, y: number) => {
    await svg.scrollIntoViewIfNeeded();
    const screen = await svg.locator(':scope > g').first().evaluate((element, p) => {
      const matrix = (element as SVGGraphicsElement).getScreenCTM()!;
      const point = new DOMPoint(p.x, p.y).matrixTransform(matrix);
      return { x: point.x, y: point.y };
    }, { x, y });
    await page.mouse.click(screen.x, screen.y);
  };
  for (const [x, y] of [[100,100],[600,100],[100,500],[600,500]]) await clickPoint(x,y);
  await page.getByLabel('Longueur A–B (m)').fill('5');
  await page.getByLabel('Contrôle C–D (m)').fill('5');
  const discrepancy = page.getByLabel('J’ai vérifié l’écart et je conserve la cote A–B.');
  if (await discrepancy.isVisible()) await discrepancy.check();
  await expect(nav.getByText('À confirmer', { exact: true })).toBeVisible();
  await fit();
  if (info.project.name === 'desktop') await expect(page.getByRole('navigation', { name: 'Fil d’Ariane' })).toContainText('Métré sur plan');
  await page.evaluate(() => window.scrollTo(0,0));
  await page.screenshot({ path: info.outputPath('1010-echelle.png'), fullPage: true });
  await page.getByRole('button', { name: 'Confirmer l’échelle' }).click();
  await expect(nav.getByText('Échelle OK')).toBeVisible();
  await clickPoint(100,100);
  await expect(nav.getByText('Échelle OK')).toBeVisible();
  for (const [x,y] of [[600,100],[600,500],[100,500]]) await clickPoint(x,y);
  await expect(page.getByRole('button', { name: '+ Porte' })).toBeVisible();
  await fit();
  await page.evaluate(() => window.scrollTo(0,0));
  await page.screenshot({ path: info.outputPath('1010-trace.png'), fullPage: true });
  await page.getByRole('button', { name: 'Voir les quantités' }).click();
  await expect(nav.getByText('Échelle OK')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ajouter au brouillon du métré' })).toBeDisabled();
  await expect(page.getByText('Aucune ligne n’est sélectionnée.')).toBeVisible();
  await page.evaluate(() => window.scrollTo(0,0));
  await page.screenshot({ path: info.outputPath('1010-quantites.png'), fullPage: true });
  await nav.getByRole('button', { name: /Échelle/ }).click();
  await expect(nav.getByText('À calibrer')).toBeVisible();
});
