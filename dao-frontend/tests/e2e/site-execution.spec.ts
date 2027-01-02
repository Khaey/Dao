import { randomUUID } from 'node:crypto';
import { test, expect } from './support/fixtures';
import { createProjectWithMainLot, login, openProjectTab } from './support/flow';
import { actorCommand, adminInsert, adminPatch, adminRows, approveDocument, signOut } from './support/collaboration';

test('Carnet d’exécution : lot attribué, intervention justifiée et observation Client', async ({ page, browser, e2eClient, e2eOtherClient, e2eArtisan, e2eSecondArtisan }, testInfo) => {
  test.skip(!e2eClient || !e2eOtherClient || !e2eArtisan || !e2eSecondArtisan, 'E2E Supabase credentials are not available');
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

  // Lot attribué dans un projet qui reste privé : le Client propriétaire ouvre le carnet depuis Preuves.
  await page.goto(`/app/projects/${project.projectId}`);
  await openProjectTab(page, 'Preuves');
  const notebookLink = page.getByRole('link', { name: 'Ouvrir le carnet photo' });
  await expect(notebookLink).toBeVisible();
  await notebookLink.click();
  await expect(page.getByRole('heading', { name: 'Carnet de chantier' })).toBeVisible();
  await expect(page.getByText(project.lotTitle, { exact: false }).first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('private-carnet-client.png'), fullPage: true });
  await page.evaluate(() => localStorage.setItem('dao:langue', 'ar'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', { name: 'كرّاس المرمّة' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('private-carnet-client-ar-rtl.png'), fullPage: true });
  await page.evaluate(() => localStorage.setItem('dao:langue', 'fr'));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Carnet de chantier' })).toBeVisible();

  // Le même carnet refuse un Client tiers, y compris avec l’URL directe.
  const otherClientContext = await browser.newContext({ viewport: testInfo.project.name === 'mobile' ? { width: 390, height: 844 } : { width: 1440, height: 900 } });
  const otherClientPage = await otherClientContext.newPage();
  await login(otherClientPage, e2eOtherClient!);
  const privateApiStatuses: number[] = [];
  otherClientPage.on('response', response => { if (response.url().includes('/api/projects/site-photos')) privateApiStatuses.push(response.status()); });
  await otherClientPage.goto(`/app/carnet/${project.projectId}`);
  const deniedAlert = otherClientPage.getByRole('alert').filter({ hasText: 'Carnet indisponible' });
  await expect(deniedAlert).toContainText('Carnet indisponible');
  await expect.poll(() => privateApiStatuses).toContain(403);
  await expect(otherClientPage.getByText(project.lotTitle, { exact: false })).toHaveCount(0);
  await expect(otherClientPage.getByTestId('carnet-camera')).toHaveCount(0);
  await otherClientContext.close();

  await signOut(page);
  await login(page, e2eArtisan!);
  await page.goto(`/app/carnet/${project.projectId}`);
  await expect(page.getByRole('heading', { name: 'Carnet de chantier' })).toBeVisible();
  await expect(page.getByTestId('carnet-camera')).toHaveCount(1);
  await page.evaluate(() => localStorage.setItem('dao:langue', 'fr'));
  await page.reload();
  await expect(page.getByTestId('carnet-camera')).toHaveCount(1);
  await page.screenshot({ path: testInfo.outputPath('private-carnet-artisan.png'), fullPage: true });
  await page.evaluate(() => localStorage.setItem('dao:langue', 'ar'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByTestId('carnet-camera')).toHaveCount(1);
  await page.screenshot({ path: testInfo.outputPath('private-carnet-artisan-ar-rtl.png'), fullPage: true });
  await page.evaluate(() => localStorage.setItem('dao:langue', 'fr'));
  await page.reload();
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
  const progressEvent = (await adminRows('site_log_events', `award_item_id=eq.${awardItem.id}&event_kind=eq.progress&select=id&order=created_at.desc&limit=1`))[0];
  const intervention = page.locator('details').filter({ hasText: 'Consigner une intervention' });
  await intervention.locator('summary').click();
  await intervention.getByLabel('Rapport court').fill('Pose du réseau principal et contrôle visuel.');
  await intervention.getByText('preuve-intervention.jpg', { exact: true }).click();
  await intervention.getByRole('button', { name: 'Ajouter l’intervention' }).click();
  await expect(page.getByRole('status')).toContainText('Intervention ajoutée');
  await expect(page.getByText('Pose du réseau principal et contrôle visuel.', { exact: true }).last()).toBeVisible();
  await expect(page.getByText('preuve-intervention.jpg', { exact: true }).last()).toBeVisible();
  const interventionEvent = (await adminRows('site_log_events', `award_item_id=eq.${awardItem.id}&event_kind=eq.intervention&select=id&order=created_at.desc&limit=1`))[0];
  const progressEventsAfterPhoto = await adminRows('site_log_events', `award_item_id=eq.${awardItem.id}&event_kind=eq.progress&select=id`);
  expect(progressEventsAfterPhoto.map(row => row.id)).toEqual([progressEvent.id]);

  // Ajout tardif de plusieurs photos à l’intervention existante : aucun nouvel événement ni changement de pourcentage.
  const interventionRows = await adminRows('site_log_events', `project_id=eq.${project.projectId}&event_kind=eq.intervention&select=id,note,progress_percent`);
  const existingIntervention = interventionRows.find((row: any) => row.note === 'Pose du réseau principal et contrôle visuel.');
  expect(existingIntervention).toBeTruthy();
  const evidenceBefore = await adminRows('site_log_evidence', `event_id=eq.${existingIntervention.id}&select=document_id`);
  const eventsBefore = await adminRows('site_log_events', `project_id=eq.${project.projectId}&select=id`);
  await page.goto(`/app/carnet/${project.projectId}`);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/r3sAAAAASUVORK5CYII=', 'base64');
  await page.getByTestId('carnet-camera').setInputFiles([{ name: 'carnet-ajout-1.png', mimeType: 'image/png', buffer: png }, { name: 'carnet-ajout-2.png', mimeType: 'image/png', buffer: png }]);
  const destination = page.getByLabel('Rattacher les photos');
  await expect(destination).toBeVisible();
  await destination.selectOption(existingIntervention.id);
  await expect(page.getByRole('status').filter({ hasText: 'L’avancement déclaré restera inchangé' })).toContainText('L’avancement déclaré restera inchangé');
  const attachResponsePromise = page.waitForResponse(response => response.url().includes('/api/projects/site-photos') && response.request().method() === 'POST' && (response.request().postData() ?? '').includes('"action":"attach"'));
  await page.getByRole('button', { name: 'Envoyer' }).click();
  const attachResponse = await attachResponsePromise;
  const attachBody = await attachResponse.text();
  expect(attachResponse.status(), `Rattachement photo refusé (${attachResponse.status()}): ${attachBody}`).toBe(200);
  await expect(page.getByRole('heading', { name: 'Carnet de chantier' })).toBeVisible();
  await expect.poll(async () => (await adminRows('site_log_evidence', `event_id=eq.${existingIntervention.id}&select=document_id`)).length).toBe(evidenceBefore.length + 2);
  expect((await adminRows('site_log_events', `project_id=eq.${project.projectId}&select=id`)).length).toBe(eventsBefore.length);
  const unchanged = (await adminRows('site_log_events', `id=eq.${existingIntervention.id}&select=progress_percent`))[0];
  expect(unchanged.progress_percent).toBe(existingIntervention.progress_percent);
  await page.screenshot({ path: testInfo.outputPath('private-carnet-artisan-late-photos.png'), fullPage: true });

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
      await expect(tile.locator('..')).toContainText('Avancement officiel');
      await expect(tile).toContainText('0 %');
      if (testInfo.project.name === 'desktop') await expect(tile.locator('..')).toContainText('Dernière déclaration : 20 % · en attente du Client');
      const four = client.getByTestId('project-overview-tiles').locator(':scope > div');
      await expect(four).toHaveCount(4);
      const tops = await four.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().top));
      expect(new Set(tops).size).toBe(1);
    } else if (tab === 'travaux') {
      await expect(client.locator('section[aria-labelledby="project-title"]').getByText('0 %', {exact:true}).filter({visible:true}).first()).toBeVisible();
    } else {
      await expect(client.getByText(/Avancement déclaré.*20 %/).first()).toBeVisible();
    }
    if (testInfo.project.name === 'desktop') await expect(client.getByTestId('sidebar-project-card')).toContainText('0 %');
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
  await expect(card.getByRole('progressbar')).toHaveAttribute('aria-valuenow','0');
  await client.screenshot({path:testInfo.outputPath('1098-progress-carte.png'),fullPage:true});
  await client.goto(`/app/carnet/${project.projectId}`);
  const clientEvent = client.getByRole('link', { name: 'Pose du réseau principal et contrôle visuel.' });
  await expect(clientEvent).toBeVisible();
  await clientEvent.click();
  await expect(client.getByRole('link', { name: /Ouvrir la photo/ })).toHaveCount(3);
  await client.screenshot({path:testInfo.outputPath('private-carnet-client-event-photos.png'),fullPage:true});

  await client.goto(`/app/native-execution/${project.projectId}?section=journal&request_id=${request.id}&event_id=${interventionEvent.id}`);
  await expect(client.getByRole('heading', { name: 'Carnet de chantier' })).toBeVisible();
  const linkedIntervention = client.locator(`#journal-event-${interventionEvent.id}`);
  await expect(linkedIntervention).toBeVisible();
  await expect(linkedIntervention).toContainText('Pose du réseau principal et contrôle visuel.');
  await client.screenshot({path:testInfo.outputPath('1124-linked-intervention-journal.png'),fullPage:true});
  const linkedDeclaration = client.locator(`#journal-event-${progressEvent.id}`);
  await expect(linkedDeclaration).toBeVisible();
  await expect(linkedDeclaration).toContainText('20 %');
  await expect(linkedDeclaration).toContainText('en attente du Client');
  const linkedForm = linkedDeclaration.locator('details').filter({ hasText: 'Décision du Client sur cet avancement' });
  await linkedForm.locator('summary').click();
  await linkedForm.getByLabel('Retour').selectOption('progress_confirmed');
  await linkedForm.getByRole('button', { name: 'Enregistrer le retour' }).click();
  await expect(client.getByRole('status')).toContainText('Avancement confirmé');
  await client.screenshot({path:testInfo.outputPath('1124-confirmed-progress-journal.png'),fullPage:true});
  await client.goto(`/app/projects/${project.projectId}?tab=documents`);
  await expect(client.getByTestId('project-progress-tile')).toContainText('20 %');
  await client.goto(`/app/projects/${project.projectId}?tab=preuves`);
  await expect(client.getByText('Pose du réseau principal et contrôle visuel.', { exact: true })).toBeVisible();
  const event = client.locator('li').filter({ hasText: 'Pose du réseau principal et contrôle visuel.' }).first();
  await event.locator('summary').filter({ hasText: 'Ajouter une observation Client' }).click();
  await event.getByLabel('Retour').selectOption('disputed');
  await event.getByLabel(/Motif/).fill('Merci d’ajouter une photo du raccord final.');
  await event.getByRole('button', { name: 'Enregistrer le retour' }).click();
  await expect(client.getByRole('status')).toContainText('Contestation enregistrée');
  await expect(event.getByText('Avancement contesté par le Client', { exact: true }).locator('..')).toContainText('Merci d’ajouter une photo du raccord final.');
  expect(await client.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  await client.goto(`/app/native-execution/${project.projectId}?section=journal&request_id=${request.id}&event_id=${interventionEvent.id}`);
  await expect(client.getByRole('heading', { name: 'Carnet de chantier' })).toBeVisible();
  await client.evaluate(() => localStorage.setItem('dao:langue', 'ar'));
  await client.reload();
  await expect(client.locator('html')).toHaveAttribute('lang', 'ar-TN');
  await expect(client.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(client.getByText('آخر تصريح:').first()).toBeVisible({ timeout: 15_000 });
  await client.screenshot({path:testInfo.outputPath('1124-client-progress-journal-ar-tn.png'),fullPage:true});
  await clientContext.close();

  await page.goto(`/app/projects/${project.projectId}`);
  await openProjectTab(page, 'Preuves');
  const artisanEvent = page.locator('li').filter({ hasText: 'Pose du réseau principal et contrôle visuel.' }).first();
  await expect(artisanEvent.getByText('Avancement contesté par le Client', { exact: true }).locator('..')).toContainText('Merci d’ajouter une photo du raccord final.');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  await page.goto(`/app/native-execution/${project.projectId}?section=journal&request_id=${request.id}&event_id=${interventionEvent.id}`);
  await expect(page.getByRole('heading', { name: 'Carnet de chantier' })).toBeVisible();
  await page.evaluate(() => localStorage.setItem('dao:langue', 'ar'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar-TN');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByText('آخر تصريح:').first()).toBeVisible({ timeout: 15_000 });
  await page.screenshot({path:testInfo.outputPath('1124-artisan-progress-journal-ar-tn.png'),fullPage:true});
});
