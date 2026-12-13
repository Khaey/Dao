import { test, expect } from './support/fixtures';
import { createProjectWithMainLot, login, openReview } from './support/flow';
import { actorCommand, adminRows } from './support/collaboration';
import { recordE2EValue } from './support/state';

// Bounded actions: a stuck step fails with its own locator instead of a bare test timeout.
test.use({ actionTimeout: 20_000, navigationTimeout: 30_000 });

// #346 B1 against the REAL backend delivered in #345/#348, through the actual product journey
// (publish → bid → award), with no manual membership insertion.
test('Accord avant contrat #346 réel : Client propose, Artisan attributaire accepte la même version, concurrent refusé', async ({ page, browser, e2eClient, e2eReviewer, e2eArtisan, e2eSecondArtisan }, info) => {
  test.skip(!e2eClient || !e2eReviewer || !e2eArtisan || !e2eSecondArtisan, 'E2E Supabase credentials are not available');
  test.setTimeout(240_000);
  const lotTitle = `Lot accord réel ${info.project.name}`;
  await login(page, e2eClient!);
  const project = await createProjectWithMainLot(page, info, 'precontract-real', 'Pose de menuiseries intérieures.', lotTitle);
  await page.goto(`/app/projects/${project.projectId}/review`);
  await page.getByRole('button', { name: 'Soumettre pour revue DAO' }).click();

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

  const ac = await browser.newContext(), artisan = await ac.newPage();
  await login(artisan, e2eArtisan!); await artisan.goto(`/app/artisan/publications/${publicationId}`);
  const line = artisan.locator('div.rounded-xl').filter({ has: artisan.getByRole('heading', { name: lotTitle, exact: true }) }).filter({ has: artisan.getByLabel('Prix proposé (TND)') });
  await line.getByLabel('Prix proposé (TND)').fill('1500');
  await line.getByLabel('Délai (jours)').fill('12');
  await line.getByLabel('Proposition technique / inclusions').fill('Fourniture et pose');
  await artisan.getByRole('button', { name: 'Soumettre l’offre' }).click();
  await expect(artisan.getByRole('heading', { name: 'Offre envoyée' })).toBeVisible();

  await page.goto(`/app/publications/${publicationId}`);
  const comparison = page.getByRole('heading', { name: 'Comparer et attribuer les offres' }).locator('..');
  const lot = comparison.getByRole('heading', { name: lotTitle, exact: true }).locator('xpath=../..');
  await lot.getByRole('button', { name: 'Attribuer cette offre' }).click();
  await lot.getByRole('button', { name: 'Confirmer l’attribution' }).click();
  await expect(comparison.getByText('Lot attribué', { exact: true })).toBeVisible();
  const [award] = await adminRows('award_items', `project_id=eq.${project.projectId}&active=eq.true&select=award_id`);
  expect(award?.award_id).toBeTruthy();

  // Client: the entry appears on the awarded lot once the real service answers, and leads to the exact award.
  await lot.getByRole('link', { name: 'Conditions et calendrier' }).click();
  await expect(page).toHaveURL(`/app/awards/${award.award_id}/conditions`);
  await expect(page.getByRole('heading', { name: 'Conditions et calendrier' })).toBeVisible();
  await expect(page.getByText(lotTitle, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Proposer des conditions' }).click();
  await page.getByLabel('Date de début souhaitée').fill('2026-11-16');
  await page.getByLabel('Durée des travaux (jours)').fill('12');
  await page.getByLabel('Modalité de paiement de référence').selectOption('lot_end');
  await page.getByRole('button', { name: 'Relire avant envoi' }).click();
  await page.getByRole('button', { name: 'Envoyer à l’Artisan' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Proposition envoyée à l’Artisan' })).toBeVisible();
  await expect(page.getByText('Confirmez votre accord sur votre proposition', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Accepter la version 1' }).click();
  await page.getByRole('button', { name: 'Confirmer mon accord' }).click();
  await expect(page.getByText('En attente de l’accord de l’Artisan', { exact: true })).toBeVisible();
  // Server truth: one version, one Client acceptance, nothing signed and the award untouched.
  const [agreement] = await adminRows('precontract_agreements', `award_id=eq.${award.award_id}&select=id,status`);
  expect(agreement.status).toBe('negotiating');
  expect(await adminRows('precontract_agreement_acceptances', `agreement_id=eq.${agreement.id}&select=party_role`)).toEqual([{ party_role: 'client' }]);
  expect(await adminRows('contracts', `project_id=eq.${project.projectId}&select=id`)).toHaveLength(0);

  // Competitor: refused, conditions never shown.
  const cc = await browser.newContext(), competitor = await cc.newPage();
  await login(competitor, e2eSecondArtisan!);
  const forged = await actorCommand(competitor, e2eSecondArtisan!, '/api/contracts/agreements', { action: 'accept', agreement_id: agreement.id, version_id: (await adminRows('precontract_agreement_versions', `agreement_id=eq.${agreement.id}&select=id`))[0].id, idempotency_key: crypto.randomUUID() });
  expect(forged.status()).toBe(403);
  await competitor.goto(`/app/awards/${award.award_id}/conditions`);
  await expect(competitor.getByRole('alert').filter({ hasText: 'Seuls le Client et l’Artisan attributaire' })).toBeVisible();
  await expect(competitor.getByText('Pose de menuiseries intérieures.')).toHaveCount(0);
  await cc.close();

  // Awarded Artisan (owner decision A, #345): access follows the active award, no team invitation needed.
  // Entry from the selected offer, then acceptance of the SAME version: common agreement, still unsigned.
  await artisan.goto(`/app/artisan/publications/${publicationId}`);
  await artisan.getByRole('link', { name: /Conditions et calendrier/ }).click();
  await expect(artisan).toHaveURL(`/app/awards/${award.award_id}/conditions`);
  await expect(artisan.getByText('Client vous propose la version 1', { exact: true })).toBeVisible();
  await artisan.getByRole('button', { name: 'Accepter la version 1' }).click();
  await artisan.getByRole('button', { name: 'Confirmer mon accord' }).dblclick();
  await expect(artisan.getByRole('heading', { name: 'Le Client et l’Artisan ont accepté la version 1' })).toBeVisible();
  await expect(artisan.getByText(/Conditions convenues — contrat non signé/)).toBeVisible();
  const [final] = await adminRows('precontract_agreements', `id=eq.${agreement.id}&select=status`);
  expect(final.status).toBe('agreed');
  expect((await adminRows('precontract_agreement_acceptances', `agreement_id=eq.${agreement.id}&select=party_role`)).map(row => row.party_role).sort()).toEqual(['client', 'contractor']);
  expect(await adminRows('contracts', `project_id=eq.${project.projectId}&select=id`)).toHaveLength(0);
  // #387 phase 1: the Artisan's dashboard states the real per-lot agreement, not a frozen « Conditions à convenir ».
  await artisan.goto('/app');
  const wonLot = artisan.getByRole('region', { name: 'Mes chantiers attribués' }).getByRole('listitem').filter({ hasText: lotTitle });
  await expect(wonLot.getByText('Lot retenu · Conditions convenues', { exact: true })).toBeVisible();
  await expect(artisan.getByRole('link', { name: `Conditions — ${lotTitle}` })).toHaveAttribute('href', `/app/awards/${award.award_id}/conditions`);
  // #175 (décision 03/11): once work is logged, the plan keeps the AGREED dates as reference
  // and shows the observed ones underneath with the start variance, never in their place.
  await artisan.goto(`/app/native-execution/${project.projectId}?section=journal`);
  const intervention = artisan.locator('details').filter({ hasText: 'Consigner une intervention' });
  await intervention.locator('summary').click();
  await intervention.getByLabel('Rapport court').fill('Démarrage constaté sur site.');
  await intervention.getByRole('button', { name: 'Ajouter l’intervention' }).click();
  await expect(artisan.getByRole('status').filter({ hasText: 'Intervention ajoutée' })).toBeVisible();
  await ac.close();
  await page.goto(`/app/native-execution/${project.projectId}`);
  await expect(page.getByText('16 nov. 2026 – 27 nov. 2026').first()).toBeVisible();
  await expect(page.getByText('Convenues', { exact: true }).first()).toBeVisible();
  const observedDates = page.getByTestId('observed-dates');
  await expect(observedDates).toContainText('Constatées :');
  await expect(observedDates).toContainText(/démarrage \d+ jours? (avant|après) la date prévue|démarrage à la date prévue/);
});
