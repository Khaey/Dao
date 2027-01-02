import { test, expect } from './support/fixtures';
import { createProjectWithMainLot, login, openReview } from './support/flow';
import { actorCommand, adminRows } from './support/collaboration';
import { recordE2EValue } from './support/state';

// #356 closing edge cases (PILOT 9 recipe): two lots, two Artisans, partial award then award of the other lot to a
// competitor. Each Artisan sees ONLY their own active lot, the catalogue keeps the DAO while a lot is open, and the
// offers are classified from the real decisions. No team membership is created.
test.use({ actionTimeout: 20_000, navigationTimeout: 30_000 });

test('Artisan #356 multi-lots : attribution partielle, lot du concurrent, catalogue et classement', async ({ page, browser, e2eClient, e2eOtherClient, e2eReviewer, e2eArtisan, e2eSecondArtisan }, info) => {
  test.skip(!e2eClient || !e2eOtherClient || !e2eReviewer || !e2eArtisan || !e2eSecondArtisan, 'E2E Supabase credentials are not available');
  test.setTimeout(300_000);
  const viewport = info.project.name === 'mobile' ? { width: 390, height: 844 } : { width: 1440, height: 900 };
  const lotA = `Lot A multi ${info.project.name}`, lotB = `Lot B multi ${info.project.name}`;
  await login(page, e2eClient!);
  const project = await createProjectWithMainLot(page, info, 'artisan-multilot', 'Électricité du rez-de-chaussée.', lotA);
  const trades = await adminRows('trades', 'code=eq.general_contractor&select=id');
  expect((await actorCommand(page, e2eClient!, '/api/projects/requests', { project_id: project.projectId, trade_id: trades[0].id, title: lotB, scope: 'Électricité de l’étage.', budget_millimes: null })).ok()).toBeTruthy();
  await page.goto(`/app/projects/${project.projectId}/review`);
  await page.getByRole('button', { name: 'Envoyer mon dossier' }).click();

  const rc = await browser.newContext(), reviewer = await rc.newPage();
  await login(reviewer, e2eReviewer!); await reviewer.goto('/app/dao/review');
  await openReview(reviewer, project.title);
  const card = reviewer.getByRole('heading', { name: project.title, exact: true }).locator('xpath=../../..');
  await card.getByRole('button', { name: 'Passer en revue DAO' }).click();
  await expect(card.getByText('Revue DAO', { exact: true })).toBeVisible();
  await card.getByRole('button', { name: 'Approuver' }).click();
  await expect(reviewer.getByRole('heading', { name: project.title, exact: true })).toHaveCount(0);
  await reviewer.goto(`/app/dao/publications/new?project_id=${project.projectId}`);
  await expect(reviewer.getByRole('button', { name: 'Publier le DAO' })).toBeEnabled();
  await reviewer.getByRole('button', { name: 'Publier le DAO' }).click();
  await expect(reviewer).toHaveURL(/\/app\/publications\/[^/]+/);
  const publicationId = reviewer.url().split('/').pop()!;
  recordE2EValue(info, 'publications', publicationId); await rc.close();

  const offerLine = (who: typeof page, title: string) => who.getByRole('region', { name: `Prix du lot ${title}`, exact: true });
  // Artisan 1 answers both lots separately (no package); Artisan 2 answers lot B only.
  const ac = await browser.newContext({ viewport }), first = await ac.newPage();
  await login(first, e2eArtisan!); await first.goto(`/app/artisan/publications/${publicationId}`);
  for (const title of [lotA, lotB]) { const line = offerLine(first, title); await line.getByLabel('Prix proposé (TND)').fill('3000'); await line.getByLabel('Délai (jours)').fill('9'); await line.getByLabel('Proposition technique / inclusions').fill(`Offre ${title}`); }
  await first.getByRole('button', { name: 'Envoyer le devis' }).click();
  await expect(first.getByRole('heading', { name: 'Offre envoyée' })).toBeVisible();
  const sc = await browser.newContext({ viewport }), second = await sc.newPage();
  await login(second, e2eSecondArtisan!); await second.goto(`/app/artisan/publications/${publicationId}`);
  await second.getByRole('article').filter({ has: second.getByRole('heading', { name: lotA, exact: true }) }).getByLabel('Répondre à ce lot').uncheck();
  const secondLine = offerLine(second, lotB); await secondLine.getByLabel('Prix proposé (TND)').fill('2900'); await secondLine.getByLabel('Délai (jours)').fill('10'); await secondLine.getByLabel('Proposition technique / inclusions').fill('Offre concurrente B');
  await second.getByRole('button', { name: 'Envoyer le devis' }).click();
  await expect(second.getByRole('heading', { name: 'Offre envoyée' })).toBeVisible();

  // #399: an account replacement in the same browser context must invalidate the mounted page immediately.
  // Supabase broadcasts the second tab's login to the already mounted « Mes offres » page.
  await first.goto('/app/artisan/offers');
  const currentOffer = () => first.getByRole('grid', { name: 'Mes offres' }).getByRole('row').filter({ hasText: project.title });
  await expect(currentOffer()).toContainText('2 lots');
  await expect(currentOffer()).toContainText(/6\s?000\s*TND/);
  const accountSwitcher = await ac.newPage();
  await login(accountSwitcher, e2eSecondArtisan!);
  await expect(currentOffer()).toContainText('1 lot');
  await expect(currentOffer()).toContainText(/2\s?900\s*TND/);
  await expect(currentOffer()).not.toContainText(/6\s?000\s*TND/);
  await login(accountSwitcher, e2eArtisan!);
  await expect(currentOffer()).toContainText('2 lots');
  await expect(currentOffer()).toContainText(/6\s?000\s*TND/);
  await expect(currentOffer()).not.toContainText(/2\s?900\s*TND/);
  await accountSwitcher.close();

  // Client awards lot A to Artisan 1 only.
  await page.goto(`/app/publications/${publicationId}`);
  const comparison = page.getByRole('heading', { name: 'Comparer les offres' }).locator('..');
  const lotASection = comparison.getByRole('heading', { name: lotA, exact: true }).locator('xpath=../..');
  await lotASection.getByRole('button', { name: 'Choisir cette offre' }).click();
  await lotASection.getByRole('button', { name: 'Confirmer mon choix' }).click();
  await expect(lotASection.getByText('Lot attribué', { exact: true })).toBeVisible();

  // Partial: Artisan 1 sees lot A only, the DAO stays listed with one lot still open, the offer stays « en cours ».
  const rowOf = (who: typeof page) => who.locator(`[data-testid="project-row-${project.projectId}"]:visible`);
  await first.goto('/app/projects');
  await expect(rowOf(first)).toContainText(`Lot retenu : ${lotA}`);
  await expect(rowOf(first)).not.toContainText(lotB);
  await first.goto('/app/artisan');
  const listed = first.locator(`a[href="/app/artisan/publications/${publicationId}"]`);
  await expect(listed).toHaveCount(1);
  await expect(listed).toContainText('1 lot sur 2 encore ouvert aux offres');
  await first.goto('/app/artisan/offers');
  await first.getByRole('button', { name: /^En cours/ }).click();
  const firstOffer = first.getByRole('grid', { name: 'Mes offres' }).getByRole('row').filter({ hasText: project.title });
  await expect(firstOffer.getByText('Partiellement retenue', { exact: true })).toBeVisible();
  await expect(firstOffer.getByText('1 lot en attente de décision', { exact: true })).toBeVisible();
  // Artisan 2 has nothing awarded yet and never sees Artisan 1's lot.
  await second.goto('/app/projects');
  await expect(rowOf(second)).toHaveCount(0);

  // Client awards lot B to the competitor: both lots decided.
  const lotBSection = comparison.getByRole('heading', { name: lotB, exact: true }).locator('xpath=../..');
  await lotBSection.getByTestId('offer-card').filter({ hasText: 'Offre concurrente B' }).getByRole('button', { name: 'Choisir cette offre' }).click();
  await lotBSection.getByRole('button', { name: 'Confirmer mon choix' }).click();
  await expect(lotBSection.getByText('Lot attribué', { exact: true })).toBeVisible();

  await second.goto('/app/projects');
  await expect(rowOf(second)).toContainText(`Lot retenu : ${lotB}`);
  await expect(rowOf(second)).not.toContainText(lotA);
  await first.goto('/app/projects');
  await expect(rowOf(first)).toHaveCount(1);
  await expect(rowOf(first)).not.toContainText(lotB);
  // Catalogue: no lot open any more → removed for everyone; offers move to the results.
  await first.goto('/app/artisan');
  await expect(first.locator(`a[href="/app/artisan/publications/${publicationId}"]`)).toHaveCount(0);
  await first.goto('/app/artisan/offers');
  await first.getByRole('button', { name: /^Résultats et historique/ }).click();
  await expect(first.getByRole('grid', { name: 'Mes offres' }).getByRole('row').filter({ hasText: project.title }).getByText('Partiellement retenue', { exact: true })).toBeVisible();
  await second.goto('/app/artisan/offers');
  await second.getByRole('button', { name: /^Résultats et historique/ }).click();
  await expect(second.getByRole('grid', { name: 'Mes offres' }).getByRole('row').filter({ hasText: project.title }).getByText('Retenue', { exact: true })).toBeVisible();

  // B14/B17: verify the exact lot URL against two real active award items and never fall back for an unavailable ID.
  const requests = await adminRows<{ id: string; request_id: string; title: string }>('project_request_versions', `project_id=eq.${project.projectId}&select=id,request_id,title`);
  const awarded = await adminRows<{ id: string; request_id: string; contractor_id: string }>('award_items', `project_id=eq.${project.projectId}&active=eq.true&select=id,request_id,contractor_id`);
  const requestA = requests.find(row => row.title === lotA), requestB = requests.find(row => row.title === lotB);
  const itemA = awarded.find(row => row.request_id === requestA?.request_id), itemB = awarded.find(row => row.request_id === requestB?.request_id);
  expect(itemA?.id).toBeTruthy(); expect(itemB?.id).toBeTruthy(); expect(itemA?.id).not.toBe(itemB?.id);
  const paymentUrl = (lotId: string) => `/app/native-execution/${project.projectId}?section=versements&lot=${lotId}`;
  await page.setViewportSize(viewport);
  await page.goto(paymentUrl(itemB!.id));
  await expect(page.getByTestId('payment-lot')).toContainText(lotB);
  const scopeLink = page.getByTestId('payment-lot').locator('a[href*="section=perimetre"]');
  const scopeHref = await scopeLink.getAttribute('href');
  expect(scopeHref).toBeTruthy();
  const scopeUrl = new URL(scopeHref ?? '/', 'http://local.invalid');
  expect(scopeUrl.searchParams.get('lot')).toBe(itemB!.id);
  await page.screenshot({ path: info.outputPath(`1124-b17-payments-${info.project.name}-fr.png`), fullPage: true });

  await page.evaluate(() => localStorage.setItem('dao:langue', 'ar'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  const selectedLotLabel = await page.getByTestId('payment-lot').getAttribute('aria-label');
  expect((selectedLotLabel ?? '').replace(/[\u2066-\u2069]/g, '')).toContain(lotB.replace(/^Lot\s+/, ''));
  await page.screenshot({ path: info.outputPath(`1124-b17-payments-${info.project.name}-ar-tn.png`), fullPage: true });

  const invalidLot = '00000000-0000-4000-8000-0000000000ff';
  await page.goto(paymentUrl(invalidLot));
  await expect(page.getByTestId('payment-lot-unavailable')).toBeVisible();
  await expect(page.getByTestId('payment-lot')).toHaveCount(0);
  const paymentGrid = page.getByRole('grid').first();
  const lotAKey = lotA.replace(/^Lot\s+/, '');
  const lotARowIndex = await paymentGrid.getByRole('row').evaluateAll((rows, title) => rows.findIndex(row => (row.textContent ?? '').replace(/[\u2066-\u2069]/g, '').includes(title)), lotAKey);
  expect(lotARowIndex).toBeGreaterThan(0);
  await paymentGrid.getByRole('row').nth(lotARowIndex).click();
  const selectedLotAfterChoice = await page.getByTestId('payment-lot').getAttribute('aria-label');
  expect((selectedLotAfterChoice ?? '').replace(/[\u2066-\u2069]/g, '')).toContain(lotAKey);

  // A genuinely unrelated Client cannot see either awarded lot and gets no fallback detail.
  const outsiderContext = await browser.newContext({ viewport });
  const outsider = await outsiderContext.newPage();
  await login(outsider, e2eOtherClient!);
  await outsider.goto(paymentUrl(itemA!.id));
  await expect(outsider.getByText('Les paiements sont réservés au Client, à l’Artisan titulaire du lot et au gestionnaire du chantier.')).toBeVisible();
  await expect(outsider.getByTestId('payment-lot')).toHaveCount(0);
  await outsiderContext.close();

  expect(await adminRows('project_members', `project_id=eq.${project.projectId}&participation_role=eq.contractor&select=id`)).toHaveLength(0);
  expect(await second.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await ac.close(); await sc.close();
});
