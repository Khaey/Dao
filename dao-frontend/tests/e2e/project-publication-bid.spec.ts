import { test, expect } from './support/fixtures';
import { createProjectWithMainLot, login, openProjectTab, openReview } from './support/flow';
import { recordE2EValue } from './support/state';
import { adminRows } from './support/collaboration';

test('Publication, comparaison, attribution par lot et confidentialité publique', async ({ page, browser, e2eClient, e2eReviewer, e2eArtisan, e2eSecondArtisan }, testInfo) => {
  test.skip(!e2eClient || !e2eReviewer || !e2eArtisan || !e2eSecondArtisan, 'E2E Supabase credentials are not available');

  await login(page, e2eClient!);
  const project = await createProjectWithMainLot(page, testInfo, 'publication-bid', 'Fourniture, pose, essais et remise en état.', 'Lot plomberie E2E publication');
  const initialLotRow = page.locator('tr').filter({ hasText: project.lotTitle });
  await expect(initialLotRow).toHaveCount(1);
  await initialLotRow.getByTitle('Modifier').click();
  project.lotTitle = 'Lot plomberie E2E publication v2';
  await page.getByLabel('Intitulé du lot').fill(project.lotTitle);
  await page.getByRole('button', { name: 'Enregistrer les modifications' }).click();
  await expect(page.getByText('v2', { exact: true })).toBeVisible();
  await openProjectTab(page, 'Aujourd’hui');
  await page.getByText('Coordonnées privées / Accès chantier — ouvrir').click();
  await page.getByLabel('Adresse exacte').fill('12 rue de Sahloul, Sousse');
  await page.getByLabel('Instructions d’accès').fill('Appeler avant l’arrivée.');
  await page.getByLabel('Téléphone privé').fill('+21620123456');
  await page.getByLabel('Email privé').fill('client-e2e@example.invalid');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('status')).toContainText('Coordonnées privées enregistrées.');

  await page.goto(`/app/projects/${project.projectId}/review`);
  await page.getByRole('button', { name: 'Envoyer mon dossier' }).click();

  const reviewerContext = await browser.newContext();
  const reviewer = await reviewerContext.newPage();
  await login(reviewer, e2eReviewer!);
  await reviewer.goto('/app/dao/review');
  await openReview(reviewer, project.title);
  const reviewHeading = reviewer.getByRole('heading', { name: project.title, exact: true });
  await expect(reviewHeading).toHaveCount(1);
  const reviewCard = reviewHeading.locator('xpath=../../..');
  await expect(reviewCard.getByText(project.lotTitle, { exact: true })).toBeVisible();
  await expect(reviewCard.getByText(project.lotScope, { exact: true })).toBeVisible();
  await reviewCard.getByRole('button', { name: 'Passer en revue DAO' }).click();
  await expect(reviewCard.getByText('Revue DAO', { exact: true })).toBeVisible();
  await reviewCard.getByRole('button', { name: 'Approuver' }).click();
  await expect(reviewHeading).toHaveCount(0);

  await reviewer.goto(`/app/dao/publications/new?project_id=${project.projectId}`);
  const lotLabel = reviewer.locator('label').filter({ hasText: project.lotTitle }).filter({ hasText: project.lotScope });
  const lotCheckbox = lotLabel.getByRole('checkbox');
  await expect(lotLabel).toHaveCount(1);
  await expect(lotCheckbox).toHaveCount(1);
  const publishButton = reviewer.getByRole('button', { name: 'Publier le DAO' });
  await expect(publishButton).toBeEnabled();
  await lotCheckbox.uncheck();
  await expect(reviewer.getByText('Sélectionnez au moins un lot pour publier.')).toBeVisible();
  await expect(publishButton).toBeDisabled();
  await lotCheckbox.check();
  await expect(publishButton).toBeEnabled();
  // #520: reject an expired deadline without sending an SQL-invalid publication.
  const deadline=reviewer.locator('input[type="datetime-local"]');
  await deadline.fill('2026-10-16T04:06');
  await expect(reviewer.getByText(/La date limite des offres doit être postérieure/)).toBeVisible();
  await expect(publishButton).toBeDisabled();
  await deadline.fill('');
  await expect(publishButton).toBeEnabled();
  await publishButton.click();
  await expect(reviewer).toHaveURL(/\/app\/publications\/[^/]+/);
  const publicationUrl = reviewer.url();
  const publicationId = publicationUrl.split('/').pop();
  if (!publicationId) throw new Error('Publication URL did not include an ID');
  recordE2EValue(testInfo, 'publications', publicationId);
  await expect(reviewer.getByRole('heading', { name: project.title })).toBeVisible();
  await reviewerContext.close();

  // #340: a published chantier keeps its own status even while the latest DAO version remains approved.
  await page.goto('/app/projects');
  const clientProjectRow = page.getByTestId(`project-row-${project.projectId}`);
  await expect(clientProjectRow.getByText('Publié', { exact: true })).toBeVisible();
  await expect(clientProjectRow.getByText(/Version \d+ approuvée/)).toBeVisible();
  await expect(clientProjectRow.getByText('Prêt à publier', { exact: true })).toHaveCount(0);
  await page.getByLabel('Filtrer par statut').selectOption('published');
  await expect(clientProjectRow).toBeVisible();
  await page.goto('/app');
  const dashboardProject = page.locator(`a[href="/app/projects/${project.projectId}"]`);
  // #477: the dashboard row shows the commercial state; the progress marks the chantier as published (not « Prêt à publier »).
  await expect(dashboardProject.getByRole('list', { name: 'Avancement du chantier' })).toContainText('Publié : fait');
  await expect(dashboardProject).not.toContainText('Prêt à publier');
  await page.goto(`/app/projects/${project.projectId}`);
  await expect(page.getByText('Publié', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Prêt à publier', { exact: true })).toHaveCount(0);

  const artisanContext = await browser.newContext();
  const artisan = await artisanContext.newPage();
  await login(artisan, e2eArtisan!);
  await artisan.goto('/app/artisan');
  await expect(artisan.getByText(project.title, { exact: true })).toBeVisible();
  const publicationLink = artisan.locator('a:visible').filter({ hasText: project.title });
  await expect(publicationLink).toHaveCount(1);
  await publicationLink.click();
  await expect(artisan).toHaveURL(/\/app\/artisan\/publications\//);
  const publishedLotHeading = artisan.getByRole('article').getByRole('heading', { name: project.lotTitle, exact: true });
  await expect(publishedLotHeading).toBeVisible();
  await artisan.getByLabel('Répondre à ce lot').check();
  await artisan.getByRole('button', { name: 'Envoyer le devis' }).click();
  const validationToast = artisan.getByTestId('error-toast');
  await expect(validationToast).toContainText('Complétez le prix, le délai et la proposition technique');
  await expect(validationToast).toBeHidden({ timeout: 8000 });
  await artisan.getByLabel('Prix proposé (TND)').fill('25000');
  await artisan.getByLabel('Délai (jours)').fill('21');
  await artisan.getByLabel('Proposition technique / inclusions').fill('Fourniture, pose, essais et remise en état.');
  await artisan.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(artisan.getByRole('status')).toContainText('Brouillon enregistré');
  await artisan.goto('/app/artisan');
  const draftCard = artisan.getByRole('link').filter({ hasText: project.title });
  await expect(draftCard.getByText('Brouillon', { exact: true })).toBeVisible();
  await draftCard.click();
  await artisan.getByRole('button', { name: 'Envoyer le devis' }).click();
  await expect(artisan.getByRole('heading', { name: 'Offre envoyée' })).toBeVisible();
  // #175 recette 03/11: fr-TN defaults to a 12-hour clock; submission stamps must read 24 h (no AM/PM).
  await expect(artisan.getByText(/Version 1 soumise le/)).not.toContainText(/\b(AM|PM)\b/);
  await artisan.getByRole('button', { name: 'Préparer une nouvelle version' }).click();
  await artisan.getByLabel('Délai (jours)').fill('22');
  await artisan.getByLabel('Proposition technique / inclusions').fill('Version révisée avec délai actualisé.');
  // #387 phase 2: price, delay and proposal first; posts, sub-lots and exclusions sit under one optional summary.
  await artisan.locator('summary').filter({hasText:'Détailler ce lot (facultatif)'}).click();
  await artisan.getByRole('button',{name:'Ajouter un poste'}).click();
  await artisan.getByLabel('Catégorie').selectOption('materials');
  await artisan.getByLabel('Désignation').fill('Tube cuivre');
  await artisan.getByLabel('Unité').fill('m');
  await artisan.getByLabel('Quantité').fill('2');
  await artisan.getByLabel('PU TND').fill('13000');
  await expect(artisan.getByText('Total du lot :')).toContainText('26');
  // The delete button must fit the mobile width once scrolled to (the optional block moved the row lower).
  await artisan.getByRole('button',{name:'Supprimer le poste 1'}).scrollIntoViewIfNeeded();
  await expect(artisan.getByRole('button',{name:'Supprimer le poste 1'})).toBeInViewport();
  expect(await artisan.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBe(0);
  // #325 : décomposition technique proposée + enchaînement (proposition seulement, l'attribution reste par lot).
  await artisan.getByRole('button',{name:'Ajouter un sous-lot'}).click();
  await artisan.getByLabel('Sous-lot 1',{exact:true}).fill('Rainures E2E');
  await artisan.getByTestId('bid-sub-lot').nth(0).getByLabel('Début',{exact:true}).fill('2027-01-10');
  await artisan.getByTestId('bid-sub-lot').nth(0).getByLabel('Fin',{exact:true}).fill('2027-01-14');
  await artisan.getByRole('button',{name:'Ajouter un sous-lot'}).click();
  await artisan.getByLabel('Sous-lot 2',{exact:true}).fill('Câblage E2E');
  await artisan.getByTestId('bid-sub-lot').nth(1).getByLabel('Début',{exact:true}).fill('2027-01-15');
  await artisan.getByTestId('bid-sub-lot').nth(1).getByLabel('Fin',{exact:true}).fill('2027-01-20');
  // #486: the budget summary states the real allocation (26 000 TND total from the detail lines).
  const budgetLine=artisan.getByText(/Budgets déclarés/);
  await artisan.getByTestId('bid-sub-lot').nth(0).getByLabel('Budget (TND)').fill('10000');
  await artisan.getByTestId('bid-sub-lot').nth(1).getByLabel('Budget (TND)').fill('2000');
  await expect(budgetLine).toContainText('restent non répartis');
  await artisan.getByTestId('bid-sub-lot').nth(1).getByLabel('Budget (TND)').fill('20000');
  await expect(budgetLine).toContainText('le total dépasse le prix proposé');
  await artisan.getByTestId('bid-sub-lot').nth(1).getByLabel('Budget (TND)').fill('16000');
  await expect(budgetLine).toContainText('tout le prix est réparti');
  await expect(budgetLine).not.toContainText('non répartis');
  await artisan.locator('summary').filter({hasText:'Compléments facultatifs'}).click();
  await artisan.getByRole('button',{name:'Ajouter un lien'}).click();
  const predecessorValue=await artisan.locator('option',{hasText:'Rainures E2E'}).first().getAttribute('value');
  const successorValue=await artisan.locator('option',{hasText:'Câblage E2E'}).first().getAttribute('value');
  await artisan.getByLabel('Commence après la fin de').selectOption(predecessorValue!);
  await artisan.getByLabel('Ce travail').selectOption(successorValue!);
  await artisan.locator('input[type=file][accept*="pdf"]').setInputFiles({name:'devis-v2.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\n%%EOF')});
  await expect(artisan.getByRole('status')).toContainText('Devis PDF joint et contrôlé');
  await artisan.getByRole('button', { name: 'Envoyer le devis' }).click();
  await expect(artisan.getByText(/Version 2 soumise/)).toBeVisible();
  await artisanContext.close();
  const proposedSubLots=await adminRows('bid_sub_lots',`project_id=eq.${project.projectId}&select=title,position&order=position`);
  expect(proposedSubLots).toEqual([{title:'Rainures E2E',position:1},{title:'Câblage E2E',position:2}]);
  expect(await adminRows('bid_sub_lot_links',`project_id=eq.${project.projectId}&select=pred_kind,succ_kind,relationship_type,lag_days`)).toEqual([{pred_kind:'proposal',succ_kind:'proposal',relationship_type:'FS',lag_days:0}]);

  const secondArtisanContext = await browser.newContext();
  const secondArtisan = await secondArtisanContext.newPage();
  await login(secondArtisan, e2eSecondArtisan!);
  await secondArtisan.goto(`/app/artisan/publications/${publicationId}`);
  await secondArtisan.getByLabel('Répondre à ce lot').check();
  await secondArtisan.getByLabel('Prix proposé (TND)').fill('24000');
  await secondArtisan.getByLabel('Délai (jours)').fill('25');
  await secondArtisan.getByLabel('Proposition technique / inclusions').fill('Seconde offre concurrente complète.');
  await secondArtisan.getByRole('button', { name: 'Envoyer le devis' }).click();
  await expect(secondArtisan.getByRole('heading', { name: 'Offre envoyée' })).toBeVisible();
  await secondArtisan.goto('/app/artisan/offers');
  const offerCard=secondArtisan.getByRole('grid',{name:'Mes offres'}).getByRole('row').filter({hasText:project.title});
  await expect(offerCard.getByText('Soumise',{exact:true})).toBeVisible();
  await offerCard.getByRole('button',{name:'Retirer l’offre'}).click();
  await secondArtisan.getByRole('dialog').getByRole('button', { name: 'Retirer l’offre', exact: true }).click();
  await expect(secondArtisan.getByRole('status')).toContainText('Offre retirée');
  const withdrawnCard=secondArtisan.getByRole('grid',{name:'Mes offres'}).getByRole('row').filter({hasText:project.title});
  await expect(withdrawnCard.getByText('Retirée',{exact:true})).toBeVisible();
  await withdrawnCard.getByRole('link',{name:'Voir le DAO'}).click();
  await secondArtisan.getByRole('button',{name:'Préparer une nouvelle version'}).click();
  await secondArtisan.getByLabel('Répondre à ce lot').check();
  await secondArtisan.getByLabel('Prix proposé (TND)').fill('24000');
  await secondArtisan.getByLabel('Délai (jours)').fill('25');
  await secondArtisan.getByLabel('Proposition technique / inclusions').fill('Seconde offre concurrente complète.');
  await secondArtisan.getByRole('button', { name: 'Envoyer le devis' }).click();
  await expect(secondArtisan.getByText(/Version 2 soumise/)).toBeVisible();
  await secondArtisanContext.close();

  // Les dossiers de ces artisans peuvent avoir été approuvés par un autre scénario du worker.
  // Attendre leurs lectures réelles : seuls les dossiers autorisés doivent produire un lien.
  const profileIds = await adminRows<{ id: string }>('contractor_profiles', `user_id=in.(${e2eArtisan!.id},${e2eSecondArtisan!.id})&select=id`);
  expect(profileIds).toHaveLength(2);
  const profileReads = profileIds.map(({ id }) => page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === '/api/professionals' && url.searchParams.get('view') === 'public' && url.searchParams.get('id') === id;
  }));
  await page.goto(publicationUrl);
  await expect(page.getByText(project.title)).toBeVisible();
  await expect(page.getByText('12 rue de Sahloul, Sousse', { exact: true })).toHaveCount(0);
  await expect(page.getByText('client-e2e@example.invalid', { exact: true })).toHaveCount(0);
  const comparison = page.getByRole('heading', { name: 'Comparer les offres' }).locator('..');
  await expect(comparison.getByTestId('offer-card')).toHaveCount(2);
  const profileLinks = comparison.getByRole('link', { name: 'Consulter la fiche professionnelle' });
  const readable: string[] = [];
  for (const response of await Promise.all(profileReads)) {
    expect([200, 403]).toContain(response.status());
    if (response.ok()) { const profile = (await response.json()).data; expect(profile.preview).toBe(false); readable.push(profile.id); }
  }
  await expect(profileLinks).toHaveCount(readable.length);
  for (const id of readable) await expect(comparison.locator(`a[href="/app/professionals/${id}"]`)).toHaveCount(1);
  await expect(comparison.getByText('Version révisée avec délai actualisé.', { exact: true })).toBeVisible();
  for (const card of await comparison.getByTestId('offer-card').all()) await card.locator('summary').click();
  await expect(comparison.getByText('Tube cuivre', { exact: false })).toBeVisible();
  await expect(comparison.getByTestId('offer-sub-lots')).toContainText('Rainures E2E');
  await expect(comparison.getByTestId('offer-card').filter({hasText:'Seconde offre concurrente complète.'}).getByTestId('offer-sub-lots')).toHaveCount(0);
  await expect(comparison.getByRole('button',{name:'Voir devis-v2.pdf'})).toBeVisible();
  const exportResponse=page.waitForResponse(response=>response.url().includes('/api/bids/quote/export')&&response.request().method()==='GET');
  await comparison.getByTestId('offer-card').filter({hasText:'Version révisée avec délai actualisé.'}).getByRole('button',{name:'Exporter le devis PDF'}).click();
  expect((await exportResponse).headers()['content-type']).toContain('application/pdf');
  await expect(comparison.getByText('Fourniture, pose, essais et remise en état.', { exact: true })).toHaveCount(0);
  const selectedOffer = comparison.getByTestId('offer-card').filter({ hasText: 'Seconde offre concurrente complète.' });
  await selectedOffer.getByRole('button', { name: 'Choisir cette offre' }).click();
  const awardResponse = page.waitForResponse(response => response.url().includes('/api/awards') && response.request().method() === 'POST');
  await selectedOffer.getByRole('button', { name: 'Confirmer mon choix' }).click();
  expect((await awardResponse).ok()).toBeTruthy();
  await expect(comparison.getByRole('status')).toContainText('Aucun contrat');
  await expect(comparison.getByText('Lot attribué', { exact: true })).toBeVisible();
  await expect(selectedOffer.getByText(/Offre retenue/)).toBeVisible();

  const requests = await adminRows('project_requests', `project_id=eq.${project.projectId}&select=id,status`);
  expect(requests).toEqual([{ id: expect.any(String), status: 'awarded' }]);
  const awards = await adminRows('award_items', `project_id=eq.${project.projectId}&active=eq.true&select=id,request_id,bid_item_id,agreed_millimes`);
  expect(awards).toHaveLength(1);
  expect(awards[0]).toEqual(expect.objectContaining({ request_id: requests[0].id, agreed_millimes: 24000000 }));
  expect(await adminRows('contracts', `project_id=eq.${project.projectId}&select=id`)).toHaveLength(0);
  const nonSelected = comparison.getByTestId('offer-card').filter({ hasText: 'Version révisée avec délai actualisé.' });
  await expect(nonSelected.getByText('Non retenue', { exact: true })).toBeVisible();
  const artisanCheckContext = await browser.newContext();
  const artisanCheck = await artisanCheckContext.newPage();
  await login(artisanCheck, e2eArtisan!);
  await artisanCheck.goto(`/app/artisan/publications/${publicationId}`);
  await expect(artisanCheck.getByText('Non retenue', { exact: true })).toBeVisible();
  await expect(artisanCheck.getByText('Lot fermé aux nouvelles offres')).toBeVisible();
  await expect(artisanCheck.getByRole('button', { name: 'Préparer une nouvelle version' })).toHaveCount(0);
  await artisanCheckContext.close();

  await comparison.getByRole('button', { name: 'Annuler l’attribution', exact: true }).click();
  const cancellation = page.getByRole('dialog', { name: 'Annuler l’attribution' });
  await expect(cancellation.getByRole('button', { name: 'Confirmer l’annulation' })).toBeDisabled();
  await cancellation.getByLabel('Motif d’annulation').selectOption('other');
  await expect(cancellation.getByRole('button', { name: 'Confirmer l’annulation' })).toBeDisabled();
  await cancellation.getByLabel('Commentaire').fill('Désaccord documenté E2E');
  const cancelResponse = page.waitForResponse(response => response.url().endsWith('/api/awards/cancel') && response.request().method() === 'POST');
  await cancellation.getByRole('button', { name: 'Confirmer l’annulation' }).click();
  expect((await cancelResponse).ok()).toBeTruthy();
  await expect(comparison.getByRole('status')).toContainText('Attribution annulée');
  await expect(comparison.getByText('Lot attribué', { exact: true })).toHaveCount(0);
  await expect(comparison.getByText(/Désaccord documenté E2E/)).toBeVisible();
  await nonSelected.getByRole('button', { name: 'Choisir cette offre' }).click();
  const reassignment = page.waitForResponse(response => response.url().endsWith('/api/awards') && response.request().method() === 'POST');
  await nonSelected.getByRole('button', { name: 'Confirmer mon choix' }).click();
  expect((await reassignment).ok()).toBeTruthy();
  await expect(nonSelected.getByText(/Offre retenue/)).toBeVisible();
  await expect(selectedOffer.getByText('Non retenue', { exact: true })).toBeVisible();
  const history = await adminRows('award_items', `project_id=eq.${project.projectId}&select=id,active,agreed_millimes`);
  expect(history).toHaveLength(2);
  expect(history.filter(row => row.active)).toHaveLength(1);
  expect(history.find(row => row.id === awards[0].id)).toEqual(expect.objectContaining({ active: false, agreed_millimes: 24000000 }));
  const cancelAudit = await adminRows('award_cancellations', `award_item_id=eq.${awards[0].id}&select=actor_id,created_at,reason,comment`);
  expect(cancelAudit).toEqual([{ actor_id: expect.any(String), created_at: expect.any(String), reason: 'other', comment: 'Désaccord documenté E2E' }]);

  // #325 B : planning global. Le lien proposé n'est effectif qu'après attribution du lot ET confirmation du Client.
  await page.goto(`/app/projects/${project.projectId}`);
  await openProjectTab(page, 'Planning');
  // #387 phase 2: the global/OCE planning is optional and folded under one summary in « Suivi du chantier ».
  await page.locator('summary').filter({ hasText: 'Planning global' }).click();
  const globalPlan = page.getByTestId('project-global-plan');
  await expect(globalPlan).toBeVisible();
  await expect(globalPlan.getByTestId('plan-lot')).toHaveCount(1);
  await expect(globalPlan.getByTestId('plan-node')).toHaveCount(2);
  const proposed = globalPlan.getByTestId('plan-link');
  await expect(proposed).toHaveCount(1);
  await expect(proposed).toContainText('À confirmer');
  expect(await adminRows('project_plan_link_decisions', `project_id=eq.${project.projectId}&select=id`)).toHaveLength(0);
  const decision = page.waitForResponse(response => response.url().includes('/api/oce/project-plan') && response.request().method() === 'POST');
  await proposed.getByRole('button', { name: 'Confirmer' }).click();
  expect((await decision).ok()).toBeTruthy();
  await expect(proposed).toContainText('Effectif');
  await expect(globalPlan.getByTestId('plan-node').filter({ has: page.getByText('Câblage E2E', { exact: true }) })).toContainText('Commence après : Rainures E2E');
  expect(await adminRows('project_plan_link_decisions', `project_id=eq.${project.projectId}&select=decision`)).toEqual([{ decision: 'confirmed' }]);

  // #325 : aucun lien n'est irréversible. Retirer, rétablir, ajouter puis remplacer, chaque fois en UNE action métier.
  const cablage = globalPlan.getByTestId('plan-node').filter({ has: page.getByText('Câblage E2E', { exact: true }) });
  await proposed.getByRole('button', { name: 'Retirer le lien' }).click();
  await proposed.getByRole('group', { name: 'Retirer ce lien' }).getByRole('button', { name: 'Retirer', exact: true }).click();
  await expect(proposed).toContainText('Rejeté');
  await expect(cablage).not.toContainText('Commence après');
  await proposed.getByRole('button', { name: 'Reconsidérer' }).click();
  await expect(proposed).toContainText('Effectif');
  await expect(cablage).toContainText('Commence après : Rainures E2E');
  await globalPlan.getByRole('button', { name: 'Modifier le lien' }).click();
  const editor = globalPlan.getByTestId('plan-link-editor');
  await editor.getByLabel('Doit être terminé').selectOption({ label: 'Câblage E2E' });
  await editor.getByLabel('Avant que commence').selectOption({ label: 'Rainures E2E' });
  await editor.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(globalPlan.getByTestId('plan-node').filter({ has: page.getByText('Rainures E2E', { exact: true }) })).toContainText('Commence après : Câblage E2E');
  await expect(cablage).not.toContainText('Commence après');
  const decisions = await adminRows('project_plan_link_decisions', `project_id=eq.${project.projectId}&select=decision&order=seq.asc`);
  expect(decisions.map(row => row.decision)).toEqual(['confirmed', 'rejected', 'confirmed', 'rejected']);
  expect(await adminRows('project_plan_manual_links', `project_id=eq.${project.projectId}&select=id`)).toHaveLength(1);
  // Retirer le lien ajouté : il quitte le plan, l'historique reste (retrait append-only).
  const added = globalPlan.getByTestId('plan-link').filter({ hasText: 'ajouté par le Client' });
  await added.getByRole('button', { name: 'Retirer le lien' }).click();
  await added.getByRole('group', { name: 'Retirer ce lien' }).getByRole('button', { name: 'Retirer', exact: true }).click();
  await expect(added).toHaveCount(0);
  await expect(globalPlan.getByTestId('plan-node').filter({ has: page.getByText('Rainures E2E', { exact: true }) })).not.toContainText('Commence après');
  expect(await adminRows('project_plan_manual_link_removals', `project_id=eq.${project.projectId}&select=link_id`)).toHaveLength(1);

});
