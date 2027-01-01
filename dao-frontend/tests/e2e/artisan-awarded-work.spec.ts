import { compareDemo } from './support/demo-parity';
import { test, expect } from './support/fixtures';
import { createProjectWithMainLot, login, openReview } from './support/flow';
import { adminRows } from './support/collaboration';
import { recordE2EValue } from './support/state';

// #356 P0 (owner report): after a real award — and WITHOUT any team membership — the awarded Artisan finds the
// chantier in their dashboard and « Mes chantiers », and the winning offer leaves « En cours » for the results.
// A cancelled award immediately leaves the active space while the history stays readable.
test.use({ actionTimeout: 20_000, navigationTimeout: 30_000 });

test('Artisan #356 : chantier attribué visible sans appartenance, offre classée dans les résultats, annulation', async ({ page, browser, e2eClient, e2eReviewer, e2eArtisan, e2eOtherClient }, info) => {
  test.skip(!e2eClient || !e2eReviewer || !e2eArtisan || !e2eOtherClient, 'E2E Supabase credentials are not available');
  test.setTimeout(240_000);
  const viewport = info.project.name === 'mobile' ? { width: 390, height: 844 } : { width: 1440, height: 900 };
  await page.setViewportSize(viewport);
  const lotTitle = `Lot attribué Artisan ${info.project.name}`;
  await login(page, e2eClient!);
  const project = await createProjectWithMainLot(page, info, 'artisan-awarded', 'Carrelage de la salle d’eau.', lotTitle);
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

  const ac = await browser.newContext({ viewport }), artisan = await ac.newPage();
  await login(artisan, e2eArtisan!); await artisan.goto(`/app/artisan/publications/${publicationId}`);
  const line = artisan.getByRole('region', { name: `Prix du lot ${lotTitle}`, exact: true });
  await line.getByLabel('Prix proposé (TND)').fill('2600');
  await line.getByLabel('Délai (jours)').fill('8');
  await line.getByLabel('Proposition technique / inclusions').fill('Pose et joints');
  await artisan.getByRole('button', { name: 'Envoyer le devis' }).click();
  await expect(artisan.getByRole('heading', { name: 'Offre envoyée' })).toBeVisible();
  // Open lot: still listed among « DAO disponibles ».
  await artisan.goto('/app/artisan');
  await expect(artisan.locator(`a[href="/app/artisan/publications/${publicationId}"]`)).toHaveCount(1);
  // Before the decision the offer is « en cours » and « Soumise ».
  await artisan.goto('/app/artisan/offers');
  await artisan.getByRole('button', { name: /^En cours/ }).click();
  const pendingCard = artisan.getByRole('grid', { name: 'Mes offres' }).getByRole('row').filter({ hasText: project.title });
  await expect(pendingCard.getByText('Soumise', { exact: true })).toBeVisible();

  await page.goto(`/app/publications/${publicationId}`);
  const comparison = page.getByRole('heading', { name: 'Comparer les offres' }).locator('..');
  const lot = comparison.getByRole('heading', { name: lotTitle, exact: true }).locator('xpath=../..');
  await lot.getByRole('button', { name: 'Choisir cette offre' }).click();
  await lot.getByRole('button', { name: 'Confirmer mon choix' }).click();
  await expect(comparison.getByText('Lot attribué', { exact: true })).toBeVisible();
  expect(await adminRows('project_members', `project_id=eq.${project.projectId}&user_id=eq.${e2eArtisan!.id}&select=id`)).toHaveLength(0);

  // PILOT 14 #1124: the native read must follow the actual active award, without granting project membership.
  const nativeUrl = '/app/native-execution/' + project.projectId;
  const [clientPlanResponse] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === '/api/projects/native-execution' && response.status() === 200),
    page.goto(nativeUrl),
  ]);
  const clientPlan = await clientPlanResponse.json() as any;
  expect(clientPlan.data.viewer.workspace).toBe('client');
  expect(clientPlan.data.lots).toHaveLength(1);
  expect(clientPlan.data.lots[0].title).toBe(lotTitle);
  expect(clientPlan.data.lots[0].award.awardItemId).toBeTruthy();
  expect(clientPlan.data.lots[0].dates.plan).toBeNull();

  const clientTrack = page.getByRole('region', { name: 'Suivi natif du chantier' });
  const clientRow = clientTrack.getByText(lotTitle, { exact: true }).locator('xpath=../../..');
  await expect(clientTrack.getByRole('heading', { name: 'Lots et planning', exact: true })).toBeVisible();
  await expect(clientRow.getByText('Non renseignées', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.innerWidth)).toBe(viewport.width);
  await info.attach('opt20-client-' + info.project.name + '-fr-sans-dates', {
    body: await page.screenshot({ fullPage: true, animations: 'disabled' }), contentType: 'image/png',
  });

  await page.evaluate(() => localStorage.setItem('dao:langue', 'ar'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar-TN');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByText('موش مكتوبة', { exact: true }).first()).toBeVisible();
  await info.attach('opt20-client-' + info.project.name + '-ar-tn-rtl-sans-dates', {
    body: await page.screenshot({ fullPage: true, animations: 'disabled' }), contentType: 'image/png',
  });

  const [artisanPlanResponse] = await Promise.all([
    artisan.waitForResponse(response => new URL(response.url()).pathname === '/api/projects/native-execution' && response.status() === 200),
    artisan.goto(nativeUrl),
  ]);
  const artisanPlan = await artisanPlanResponse.json() as any;
  expect(artisanPlan.data.viewer.workspace).toBe('contractor');
  expect(artisanPlan.data.lots).toHaveLength(1);
  expect(artisanPlan.data.lots[0].title).toBe(lotTitle);
  expect(artisanPlan.data.lots[0].award.awardItemId).toBeTruthy();
  expect(artisanPlan.data.lots[0].dates.plan).toBeNull();
  const artisanTrack = artisan.getByRole('region', { name: 'Suivi natif du chantier' });
  const artisanRow = artisanTrack.getByText(lotTitle, { exact: true }).locator('xpath=../../..');
  await expect(artisanTrack.getByRole('heading', { name: 'Lots et planning', exact: true })).toBeVisible();
  await expect(artisanRow.getByText('Non renseignées', { exact: true })).toBeVisible();
  expect(await artisan.evaluate(() => window.innerWidth)).toBe(viewport.width);
  await info.attach('opt20-artisan-' + info.project.name + '-fr-sans-dates', {
    body: await artisan.screenshot({ fullPage: true, animations: 'disabled' }), contentType: 'image/png',
  });

  await artisan.evaluate(() => localStorage.setItem('dao:langue', 'ar'));
  await artisan.reload();
  await expect(artisan.locator('html')).toHaveAttribute('lang', 'ar-TN');
  await expect(artisan.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(artisan.getByText('موش مكتوبة', { exact: true }).first()).toBeVisible();
  await info.attach('opt20-artisan-' + info.project.name + '-ar-tn-rtl-sans-dates', {
    body: await artisan.screenshot({ fullPage: true, animations: 'disabled' }), contentType: 'image/png',
  });

  // An unrelated Client is not an award holder and must be refused by the real JWT-scoped endpoint.
  const outsiderContext = await browser.newContext({ viewport });
  const outsider = await outsiderContext.newPage();
  await login(outsider, e2eOtherClient!);
  const [deniedResponse] = await Promise.all([
    outsider.waitForResponse(response => new URL(response.url()).pathname === '/api/projects/native-execution' && response.status() === 403),
    outsider.goto(nativeUrl),
  ]);
  expect(deniedResponse.status()).toBe(403);
  await expect(outsider.getByTestId('native-access-denied')).toBeVisible();
  await expect(outsider.getByText(lotTitle, { exact: true })).toHaveCount(0);

  // Restore French before using the French-only date form labels.
  await page.evaluate(() => localStorage.setItem('dao:langue', 'fr'));
  await page.reload();
  expect(await page.locator('html').getAttribute('dir')).toBeNull();

  // The Client records indicative dates through the existing lot-date form; only the assigned Artisan reads them.
  await clientTrack.getByRole('button', { name: 'Options', exact: true }).click();
  const dateSection = clientTrack.locator('details').filter({ hasText: 'Dates prévues du lot' }).first();
  if ((await dateSection.getAttribute('open')) === null) await dateSection.locator('summary').click();
  await expect(dateSection.getByLabel('Début prévu')).toBeVisible();
  await dateSection.getByLabel('Début prévu').fill('2027-01-03');
  await dateSection.getByLabel('Fin prévue').fill('2027-01-10');
  await dateSection.getByRole('button', { name: 'Enregistrer les dates', exact: true }).click();
  await expect(dateSection.getByRole('status')).toContainText('Dates prévues enregistrées.');
  const [datedClientResponse] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === '/api/projects/native-execution' && response.status() === 200),
    page.reload(),
  ]);
  const datedClientPlan = await datedClientResponse.json() as any;
  expect(datedClientPlan.data.lots[0].dates.plan).toMatchObject({ start: '2027-01-03', end: '2027-01-10' });
  await expect(clientRow.getByText(/2027/)).toBeVisible();
  await info.attach('opt20-client-' + info.project.name + '-fr-avec-dates', {
    body: await page.screenshot({ fullPage: true, animations: 'disabled' }), contentType: 'image/png',
  });

  await page.evaluate(() => localStorage.setItem('dao:langue', 'ar'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar-TN');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByText(/2027/)).toBeVisible();
  await info.attach('opt20-client-' + info.project.name + '-ar-tn-rtl-avec-dates', {
    body: await page.screenshot({ fullPage: true, animations: 'disabled' }), contentType: 'image/png',
  });

  await page.evaluate(() => localStorage.setItem('dao:langue', 'fr'));
  await page.reload();
  expect(await page.locator('html').getAttribute('dir')).toBeNull();
  await expect(clientRow.getByText(/2027/)).toBeVisible();

  const [stillDenied] = await Promise.all([
    outsider.waitForResponse(response => new URL(response.url()).pathname === '/api/projects/native-execution' && response.status() === 403),
    outsider.reload(),
  ]);
  expect(stillDenied.status()).toBe(403);
  await expect(outsider.getByTestId('native-access-denied')).toBeVisible();

  const [datedArtisanResponse] = await Promise.all([
    artisan.waitForResponse(response => new URL(response.url()).pathname === '/api/projects/native-execution' && response.status() === 200),
    artisan.reload(),
  ]);
  const datedArtisanPlan = await datedArtisanResponse.json() as any;
  expect(datedArtisanPlan.data.viewer.workspace).toBe('contractor');
  expect(datedArtisanPlan.data.lots[0].dates.plan).toMatchObject({ start: '2027-01-03', end: '2027-01-10' });
  await expect(artisan.getByText(/2027/)).toBeVisible();
  await info.attach('opt20-artisan-' + info.project.name + '-ar-tn-rtl-avec-dates', {
    body: await artisan.screenshot({ fullPage: true, animations: 'disabled' }), contentType: 'image/png',
  });

  await artisan.evaluate(() => localStorage.setItem('dao:langue', 'fr'));
  await artisan.reload();
  expect(await artisan.locator('html').getAttribute('dir')).toBeNull();
  await expect(artisanRow.getByText(/2027/)).toBeVisible();
  await info.attach('opt20-artisan-' + info.project.name + '-fr-avec-dates', {
    body: await artisan.screenshot({ fullPage: true, animations: 'disabled' }), contentType: 'image/png',
  });
  await outsiderContext.close();

  // Restore the Client publication page for the original award lifecycle assertions below.
  await page.goto('/app/publications/' + publicationId);
  await expect(comparison).toBeVisible();

  // 1/1 lot awarded: the DAO leaves « DAO disponibles » (no « Fermé » card in the catalogue).
  await artisan.goto('/app/artisan');
  await expect(artisan.getByRole('heading', { name: 'DAO disponibles' })).toBeVisible();
  await expect(artisan.locator(`a[href="/app/artisan/publications/${publicationId}"]`)).toHaveCount(0);
  // Dashboard and « Mes chantiers »: the awarded chantier is found without being a team member.
  await artisan.goto('/app');
  const dashboard = artisan.getByRole('region', { name: 'Mes chantiers attribués' });
  await expect(dashboard).toContainText(lotTitle);
  await expect(dashboard).toContainText('Conditions à convenir');
  await compareDemo(page, artisan, project.projectId);
  // #356: a temporary unreadable award source must not silently erase won lots from the dashboard.
  const awardFailure = async (route: import('@playwright/test').Route) => {
    if (route.request().method() === 'OPTIONS') return route.continue();
    await route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'PGRST000', message: 'temporary failure' }) });
  };
  await artisan.route('**/rest/v1/award_items*', awardFailure);
  await artisan.goto('/app');
  await expect(artisan.getByRole('alert').filter({ hasText: 'Vos chantiers attribués sont momentanément indisponibles' })).toBeVisible();
  await expect(artisan.getByRole('region', { name: 'Mes chantiers attribués' })).toHaveCount(0);
  await artisan.unroute('**/rest/v1/award_items*', awardFailure);
  await artisan.getByRole('button', { name: 'Réessayer' }).click();
  await expect(artisan.getByRole('region', { name: 'Mes chantiers attribués' })).toContainText(lotTitle);
  // « Mes chantiers »: ONE table; the awarded chantier is a regular row (owner decision), never a link to the
  // private project page for an Artisan without team membership.
  await artisan.goto('/app/projects');
  await expect(artisan.getByRole('region', { name: 'Mes chantiers attribués' })).toHaveCount(0);
  const row = artisan.locator(`[data-testid="project-row-${project.projectId}"]:visible`);
  await expect(row).toContainText(`Lot retenu : ${lotTitle}`);
  await expect(row).toContainText('Lot attribué');
  await expect(row).toContainText('Montant attribué');
  await expect(row.locator(`a[href="/app/projects/${project.projectId}"]`)).toHaveCount(0);
  await artisan.getByRole('combobox', { name: 'Filtrer par mes offres' }).selectOption('won');
  await expect(row).toBeVisible();
  await artisan.getByRole('combobox', { name: 'Filtrer par mes offres' }).selectOption('lost');
  await expect(row).toHaveCount(0);
  await artisan.getByRole('button', { name: 'Effacer les filtres' }).first().click();
  await artisan.getByRole('combobox', { name: 'Filtrer par statut' }).selectOption('awarded');
  await expect(row).toBeVisible();
  // « ⋯ » lists only real destinations (DAO), keyboard-closable.
  // Late signals may re-render the list: retry opening until the menu is really open.
  await expect(async () => {
    const more = row.getByRole('button', { name: /^Autres actions/ });
    if (await more.getAttribute('aria-expanded') !== 'true') await more.click();
    await expect(artisan.getByRole('link', { name: 'Voir le DAO' })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await artisan.keyboard.press('Escape');
  await expect(artisan.getByRole('link', { name: 'Voir le DAO' })).toHaveCount(0);
  expect(await artisan.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await row.getByRole('button', { name: /^Autres actions/ }).click();
  // In menu-only mode the accessible link text is « Conditions », not the old CTA aria-label « Conditions — titre ».
  await row.locator('a[href^="/app/awards/"][href$="/conditions"]').click();
  await expect(artisan).toHaveURL(/\/app\/awards\/[^/]+\/conditions$/);
  await expect(artisan.getByRole('heading', { name: 'Conditions et calendrier' })).toBeVisible();

  // Offers: the winning version leaves « En cours » and is listed in the results as « Retenue ».
  await artisan.goto('/app/artisan/offers');
  await artisan.getByRole('button', { name: /^En cours/ }).click();
  await expect(artisan.getByRole('grid', { name: 'Mes offres' }).getByRole('row').filter({ hasText: project.title })).toHaveCount(0);
  await artisan.getByRole('button', { name: /^Résultats et historique/ }).click();
  const wonCard = artisan.getByRole('grid', { name: 'Mes offres' }).getByRole('row').filter({ hasText: project.title });
  await expect(wonCard.getByText('Retenue', { exact: true })).toBeVisible();
  await expect(wonCard.getByText('1 lot attribué', { exact: true })).toBeVisible();
  await expect(wonCard.getByText('Soumise', { exact: true })).toHaveCount(0);

  // Cancellation by the Client: out of the active space at once, history kept and labelled.
  await lot.getByRole('button', { name: 'Annuler l’attribution', exact: true }).click();
  const cancellation = page.getByRole('dialog', { name: 'Annuler l’attribution' });
  await cancellation.getByLabel('Motif d’annulation').selectOption('financing');
  await cancellation.getByRole('button', { name: 'Confirmer l’annulation' }).click();
  await expect(comparison.getByText('Lot attribué', { exact: true })).toHaveCount(0);
  await artisan.goto('/app/projects');
  await expect(artisan.locator(`[data-testid="project-row-${project.projectId}"]:visible`)).toHaveCount(0);
  await artisan.goto('/app/artisan/offers');
  // The lot is open again: the offer is back « en cours », labelled with the cancelled award.
  await artisan.getByRole('button', { name: /^En cours/ }).click();
  const cancelledCard = artisan.getByRole('grid', { name: 'Mes offres' }).getByRole('row').filter({ hasText: project.title });
  await expect(cancelledCard.getByText('Attribution annulée', { exact: true })).toBeVisible();
  await expect(cancelledCard.getByText(/lot attribué/)).toHaveCount(0);
  await ac.close();
});
