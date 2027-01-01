import { randomUUID } from 'node:crypto';
import { test, expect } from './support/fixtures';
import { createProjectWithMainLot, login, openProjectTab } from './support/flow';
import { actorCommand, adminInsert, adminPatch, adminRows, approveDocument, signOut } from './support/collaboration';

test('Carnet photo : entrée depuis Preuves sur un lot privé, accès Client/Artisan et refus à un tiers', async ({ page, e2eClient, e2eOtherClient, e2eArtisan }, testInfo) => {
  test.skip(!e2eClient || !e2eOtherClient || !e2eArtisan, 'E2E Supabase credentials are not available');

  await login(page, e2eClient!);
  const project = await createProjectWithMainLot(page, testInfo, 'private-photo-notebook', 'Lot privé pour le carnet photo.');
  const request = (await adminRows('project_requests', `project_id=eq.${project.projectId}&select=id`))[0];
  const requestVersion = (await adminRows('project_request_versions', `request_id=eq.${request.id}&select=id`))[0];
  const contractor = (await adminRows('contractor_profiles', `user_id=eq.${e2eArtisan!.id}&select=id`))[0];

  await adminInsert('project_members', { project_id: project.projectId, user_id: e2eArtisan!.id, participation_role: 'contractor', status: 'accepted' });
  await adminPatch('profiles', `user_id=eq.${e2eArtisan!.id}`, { last_workspace: 'contractor' });
  const bid = (await adminInsert('bids', { project_id: project.projectId, contractor_id: contractor.id }))[0];
  const bidVersion = (await adminInsert('bid_versions', { bid_id: bid.id, project_id: project.projectId, contractor_id: contractor.id, version_no: 1, status: 'draft', validity: 'current', expires_at: '2099-01-01' }))[0];
  const bidItem = (await adminInsert('bid_items', { bid_version_id: bidVersion.id, project_id: project.projectId, contractor_id: contractor.id, request_version_id: requestVersion.id, request_id: request.id, price_millimes: 1500000, duration_days: 7, inclusions: 'Lot synthétique de recette' }))[0];
  await adminPatch('bid_versions', `id=eq.${bidVersion.id}`, { status: 'submitted', submitted_at: new Date().toISOString() });
  const award = (await adminInsert('awards', { project_id: project.projectId, contractor_id: contractor.id, status: 'confirmed' }))[0];
  await adminInsert('award_items', { award_id: award.id, project_id: project.projectId, contractor_id: contractor.id, request_id: request.id, bid_item_id: bidItem.id, agreed_millimes: 1500000, active: true });
  await adminPatch('project_requests', `id=eq.${request.id}`, { status: 'awarded' });

  // Le projet reste privé : le propriétaire doit pouvoir ouvrir le carnet de son lot attribué.
  await page.goto(`/app/projects/${project.projectId}`);
  await openProjectTab(page, 'Preuves');
  const notebookLink = page.getByRole('link', { name: 'Ouvrir le carnet photo' });
  await expect(notebookLink).toBeVisible();
  await notebookLink.click();
  await expect(page.getByRole('heading', { name: 'Carnet de chantier' })).toBeVisible();
  await expect(page.getByText(project.lotTitle, { exact: false }).first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('private-carnet-client.png'), fullPage: true });

  // Le titulaire Artisan ouvre le même lot et conserve les commandes du carnet.
  await signOut(page);
  await login(page, e2eArtisan!);
  await page.goto(`/app/carnet/${project.projectId}`);
  await expect(page.getByRole('heading', { name: 'Carnet de chantier' })).toBeVisible();
  await expect(page.getByTestId('carnet-camera')).toHaveCount(1);
  await page.screenshot({ path: testInfo.outputPath('private-carnet-artisan.png'), fullPage: true });

  // Le carnet privé refuse un autre Client même si celui-ci connaît l’URL.
  await signOut(page);
  await login(page, e2eOtherClient!);
  await page.goto(`/app/carnet/${project.projectId}`);
  await expect(page.getByRole('heading', { name: 'Carnet indisponible' })).toBeVisible();
  await expect(page.getByRole('alert')).toBeVisible();
});

test('Carnet d’exécution : lot attribué, intervention justifiée et observation Client', async ({ page, browser, e2eClient, e2eArtisan, e2eSecondArtisan }, testInfo) => {
  test.skip(!e2eClient || !e2eArtisan || !e2eSecondArtisan, 'E2E Supabase credentials are not available');
  await login(page, e2eClient!);
  const project = await createProjectWithMainLot(page, testInfo, 'site-execution', 'Pose et essais du réseau.', 'Lot plomberie carnet E2E');

  await openProjectTab(page, 'Preuves');
  await expect(page.getByRole('heading', { name: 'Carnet de chantier' })).toBeVisible();
  await expect(page.getByText('Aucun lot attribué accessible')).toBeVisible();

  const request = (await adminRows('project_requests', `project_id=eq.${project.projectId}&select=id`))[0];
  const requestVersion = (await adminRows('project_request_versions', `request_id=eq.${request.id}&select=id`))[0];
  const contractor = (await adminRows('contractor_profiles', `user_id=eq.${e2eArtisan!.id}&select=id`))[0];
  await adminInsert('project_members', { project_id: project.projectId, user_id: e2eArtisan!.id, participation_role: 'contractor', status: 'accepted' });
  await adminPatch('profiles', `user_id=eq.${e2eArtisan!.id}`, { last_workspace: 'contractor' });
  const bid = (await adminInsert('bids', { project_id: project.projectId, contractor_id: contractor.id }))[0];
  const bidVersion = (await adminInsert('bid_versions', { bid_id: bid.id, project_id: project.projectId, contractor_id: contractor.id, version_no: 1, status: 'draft', validity: 'current', expires_at: '2099-01-01' }))[0];
  const bidItem = (await adminInsert('bid_items', { bid_version_id: bidVersion.id, project_id: project.projectId, contractor_id: contractor.id, request_version_id: requestVersion.id, request_id: request.id, price_millimes: 1500000, duration_days: 7, inclusions: 'Pose et essais' }))[0];
  await adminPatch('bid_versions', `id=eq.${bidVersion.id}`, { status: 'submitted', submitted_at: new Date().toISOString() });
  const award = (await adminInsert('awards', { project_id: project.projectId, contractor_id: contractor.id, status: 'confirmed' }))[0];
  const awardItem = (await adminInsert('award_items', { award_id: award.id, project_id: project.projectId, contractor_id: contractor.id, request_id: request.id, bid_item_id: bidItem.id, agreed_millimes: 1500000, active: true }))[0];
  await adminPatch('project_requests', `id=eq.${request.id}`, { status: 'awarded' });

  await signOut(page);
  await login(page, e2eArtisan!);
  await page.goto(`/app/projects/${project.projectId}`);
  await openProjectTab(page, 'Documents');
  await page.getByLabel('Partage du nouveau document').selectOption('project_members');
  await page.getByLabel('Ajouter un document').setInputFiles({ name: 'preuve-intervention.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('image-e2e') });
  await expect(page.getByText('preuve-intervention.jpg', { exact: true }).last()).toBeVisible();
  const document = (await adminRows('documents', `project_id=eq.${project.projectId}&original_name=eq.preuve-intervention.jpg&select=id`))[0];
  await approveDocument(document.id);
  await page.reload();
  await openProjectTab(page, 'Preuves');
  await expect(page.getByText('Votre lot', { exact: true })).toBeVisible();
  const declaration = page.locator('details').filter({ hasText: 'Déclarer un avancement' });
  await declaration.locator('summary').click();
  await declaration.getByLabel('Progression déclarée (%)').fill('20');
  await declaration.getByLabel('Justification').fill('Déclaration initiale à 20 %.');
  await declaration.getByRole('button', { name: 'Ajouter l’avancement' }).click();
  await expect(page.getByRole('status')).toContainText('Avancement du lot ajouté');
  const intervention = page.locator('details').filter({ hasText: 'Consigner une intervention' });
  await intervention.locator('summary').click();
  await intervention.getByLabel('Rapport court').fill('Pose du réseau principal et contrôle visuel.');
  await intervention.getByLabel('Progression après intervention — facultatif').fill('20');
  await intervention.getByText('preuve-intervention.jpg', { exact: true }).click();
  await intervention.getByRole('button', { name: 'Ajouter l’intervention' }).click();
  await expect(page.getByRole('status')).toContainText('Intervention ajoutée');
  await expect(page.getByText('Pose du réseau principal et contrôle visuel.', { exact: true }).last()).toBeVisible();
  await expect(page.getByText('preuve-intervention.jpg', { exact: true }).last()).toBeVisible();

  const denied = await actorCommand(page, e2eSecondArtisan!, '/api/projects/execution', { kind: 'progress', award_item_id: awardItem.id, status: 'in_progress', percent: 50, reason: 'Tentative concurrente', document_ids: [], idempotency_key: randomUUID() });
  expect(denied.status()).toBe(403);

  const clientContext = await browser.newContext({ viewport: testInfo.project.name === 'mobile' ? { width: 390, height: 844 } : { width: 1440, height: 900 } });
  const client = await clientContext.newPage();
  await login(client, e2eClient!);
  // #1098: six surfaces Client, rechargées séparément, et carte du chantier.
  for (const tab of ['documents', 'equipe', 'historique', 'consultation', 'travaux', 'preuves']) {
    await client.goto(`/app/projects/${project.projectId}?tab=${tab}`);
    await expect(client.locator('section[aria-labelledby="project-title"]')).toBeVisible();
    if (['documents', 'equipe', 'historique', 'consultation'].includes(tab)) {
      const tile = client.getByTestId('project-progress-tile');
      await expect(tile.locator('..')).toContainText('Avancement déclaré');
      await expect(tile).toContainText('20 %');
      const four = client.getByTestId('project-overview-tiles').locator(':scope > div');
      await expect(four).toHaveCount(4);
      const tops = await four.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().top));
      expect(new Set(tops).size).toBe(1);
    } else if (tab === 'travaux') {
      await expect(client.locator('section[aria-labelledby="project-title"]').getByText('20 %', {exact:true}).filter({visible:true}).first()).toBeVisible();
    } else {
      await expect(client.getByText(/Avancement déclaré.*20 %/).first()).toBeVisible();
    }
    if (testInfo.project.name === 'desktop') await expect(client.getByTestId('sidebar-project-card')).toContainText('20 %');
    await expect(client.locator('section[aria-labelledby="project-title"]')).not.toContainText('Pas encore commencé');
    if (tab === 'documents') {
      const uploadAction = client.getByLabel('Ajouter un document').locator('..');
      await expect(uploadAction).toBeVisible();
      await expect(uploadAction).toHaveCSS('background-color', 'rgb(242, 107, 29)');
      if (testInfo.project.name === 'desktop') {
        await uploadAction.hover();
        await expect(uploadAction).toHaveCSS('background-color', 'rgb(242, 107, 29)');
      }
    }
    await client.screenshot({path:testInfo.outputPath(`1098-progress-${tab}.png`),fullPage:true});
  }
  await client.goto('/app/projects');
  const card = client.getByTestId(`project-row-${project.projectId}`);
  await expect(card.getByRole('progressbar')).toHaveAttribute('aria-valuenow','20');
  await expect(card).not.toContainText('Pas encore commencé');
  await client.screenshot({path:testInfo.outputPath('1098-progress-carte.png'),fullPage:true});
  await client.goto(`/app/projects/${project.projectId}?tab=preuves`);
  await expect(client.getByText('Pose du réseau principal et contrôle visuel.', { exact: true })).toBeVisible();
  const event = client.locator('li').filter({ hasText: 'Pose du réseau principal et contrôle visuel.' }).first();
  await event.locator('summary').filter({ hasText: 'Ajouter une observation Client' }).click();
  await event.getByLabel('Retour').selectOption('disputed');
  await event.getByLabel(/Motif/).fill('Merci d’ajouter une photo du raccord final.');
  await event.getByRole('button', { name: 'Enregistrer le retour' }).click();
  await expect(client.getByRole('status')).toContainText('Contestation enregistrée');
  await expect(event.getByText('Observation Client', { exact: true }).locator('..')).toContainText('Merci d’ajouter une photo du raccord final.');
  expect(await client.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  await clientContext.close();

  await page.reload();
  await openProjectTab(page, 'Preuves');
  const artisanEvent = page.locator('li').filter({ hasText: 'Pose du réseau principal et contrôle visuel.' }).first();
  await expect(artisanEvent.getByText('Observation Client', { exact: true }).locator('..')).toContainText('Merci d’ajouter une photo du raccord final.');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});
