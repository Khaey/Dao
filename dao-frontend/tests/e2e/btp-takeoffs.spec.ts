import { test, expect } from './support/fixtures';
import { createDraftProject, expectMainLot, login, openProjectTab } from './support/flow';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

// #560 — Parcours métrés complet sur la pile Supabase jetable : chantier → ouvrage du référentiel
// → dimensions réelles avec provenance → données insuffisantes → calcul justifié → soumission sans
// auto-validation → validation par l'administration → budget honnête → révision et comparaison.
test('Métrés #560 : dimensions réelles, calcul justifié, validation sans auto-validation et budget honnête', async ({ page, browser, e2eClient, e2eAdmin, e2eArtisan }, info) => {
  test.skip(!e2eClient || !e2eAdmin || !e2eArtisan, 'E2E Supabase credentials are not available');
  test.setTimeout(300_000);
  const viewport = info.project.name === 'mobile' ? { width: 375, height: 812 } : { width: 1440, height: 900 };
  await login(page, e2eClient!);
  const project = await createDraftProject(page, info, 'metres', { description: 'Terrasse et abords' });

  // Entrée unique depuis la fiche chantier : sans ouvrage, les métrés renvoient vers les lots (#577).
  await page.getByText('Plus d’options : quantités et estimation').click();
  await page.getByRole('link', { name: 'Saisir les quantités' }).click();
  await expect(page).toHaveURL(`/app/projects/${project.projectId}/metres`);
  await expect(page.getByRole('heading', { name: 'Métrés', level: 1 })).toBeVisible();
  await expect(page.getByTestId('validation-policy')).toContainText('Aucun gestionnaire n’est affecté');
  await expect(page.getByText('Aucun ouvrage pour l’instant')).toBeVisible();
  await page.getByRole('link', { name: 'Ajouter des ouvrages' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/projects/${project.projectId}\\?tab=lots$`));
  await expectMainLot(page, project.title, 'Terrasse et abords');

  // #577 — l'ouvrage est choisi dans le lot (sans dimension), puis « Dimensions » ouvre son métré.
  const lot = page.locator('tr').filter({ hasText: project.title });
  await lot.getByRole('button', { name: /Ajouter des ouvrages au lot/ }).click();
  await lot.getByLabel('Rechercher un ouvrage').fill('terrasse');
  await lot.getByRole('checkbox', { name: /Terrasse extérieure/ }).check();
  await lot.getByRole('button', { name: /Ajouter 1 ouvrage/ }).click();
  await expect(lot.getByTestId('work-item').filter({ hasText: 'Terrasse extérieure' })).toBeVisible();
  await page.reload();
  await openProjectTab(page, 'Travaux');
  await expect(page.locator('tr').filter({ hasText: project.title }).getByTestId('work-item').filter({ hasText: 'Terrasse extérieure' })).toBeVisible();
  await page.locator('tr').filter({ hasText: project.title }).getByRole('link', { name: /Renseigner les dimensions : Terrasse extérieure/ }).click();
  await expect(page).toHaveURL(new RegExp(`/app/projects/${project.projectId}/metres\\?item=`));
  const editor = page.getByTestId('takeoff-editor');
  await expect(editor.getByText(/formule : Longueur × largeur/)).toBeVisible();
  await editor.getByLabel('Nom du métré').fill('Terrasse sud');
  await editor.getByLabel('Longueur — valeur', { exact: true }).fill('1000');
  await editor.getByLabel('Longueur — unité', { exact: true }).selectOption('cm');
  await editor.getByLabel('Longueur — provenance', { exact: true }).selectOption('document');
  await editor.getByLabel('Longueur — référence', { exact: true }).fill('Plan A-12');
  // Saisie commencée mais incomplète : erreur ciblée, rien n'est complété à la place du client.
  await editor.getByLabel('Largeur — valeur', { exact: true }).fill('6');
  await editor.getByRole('button', { name: 'Calculer et enregistrer' }).click();
  await expect(editor.getByRole('alert')).toContainText('provenance');
  // Dimension inconnue laissée vide : révision « données insuffisantes », aucune quantité.
  await editor.getByLabel('Largeur — valeur', { exact: true }).fill('');
  await editor.getByRole('button', { name: 'Calculer et enregistrer' }).click();
  const detail = page.getByTestId('takeoff-detail');
  await expect(detail.getByTestId('takeoff-insufficient')).toContainText('Renseignez « Largeur »');
  await expect(detail.getByRole('button', { name: 'Soumettre pour validation' })).toHaveCount(0);

  await detail.getByRole('button', { name: 'Compléter les dimensions' }).click();
  await expect(editor.getByLabel('Longueur — valeur', { exact: true })).toHaveValue('1000');
  await editor.getByLabel('Largeur — valeur', { exact: true }).fill('6');
  await editor.getByLabel('Largeur — provenance', { exact: true }).selectOption('manual');
  await editor.getByLabel('Largeur — référence', { exact: true }).fill('Mesuré sur site');
  await editor.getByRole('button', { name: 'Calculer et enregistrer' }).click();
  await expect(detail.getByTestId('takeoff-result')).toHaveText(/^60(,0+)? m²$/);
  await expect(detail.getByRole('cell', { name: '1000 cm' })).toBeVisible();
  await expect(detail.getByRole('cell', { name: '10 m' })).toBeVisible();
  await expect(detail.getByText('Plan ou document — Plan A-12')).toBeVisible();

  // Soumission : le client ne peut pas valider son propre métré.
  await detail.getByRole('button', { name: 'Soumettre pour validation' }).click();
  await expect(detail.getByText('En attente de validation technique').first()).toBeVisible();
  await expect(detail.getByRole('button', { name: /Valider la révision/ })).toHaveCount(0);
  await expect(page.getByTestId('takeoff-budget')).toContainText('pas encore validé');
  await expect(page.locator('main')).not.toContainText(/\bTND\b/);

  // Un Artisan n'a aucun accès aux métrés ni au budget.
  const ac = await browser.newContext({ viewport }), artisan = await ac.newPage();
  await login(artisan, e2eArtisan!);
  await artisan.goto(`/app/projects/${project.projectId}/metres`);
  await expect(artisan.getByText('Accès réservé')).toBeVisible();
  await ac.close();

  // Validation par l'administration D.A.O. (droits réels de la base), sans Gestionnaire affecté.
  const xc = await browser.newContext({ viewport }), admin = await xc.newPage();
  await login(admin, e2eAdmin!);
  await admin.goto(`/app/projects/${project.projectId}/metres`);
  await admin.getByRole('button', { name: /Terrasse sud/ }).click();
  await admin.getByLabel('Note').fill('Dimensions contrôlées');
  await admin.getByRole('button', { name: 'Valider la révision 2' }).click();
  await expect(admin.getByTestId('takeoff-detail').getByText('Validé', { exact: true }).first()).toBeVisible();
  await xc.close();

  // Budget : le métré validé est lu, aucun tarif vérifié → indisponible et cause par ligne.
  await page.reload();
  await page.getByRole('button', { name: /Terrasse sud/ }).click();
  await expect(detail.getByText('Révision validée de référence : 2')).toBeVisible();
  const budget = page.getByTestId('takeoff-budget');
  await expect(budget).toContainText('métré validé (révision 2)');
  await expect(budget).toContainText('Aucun tarif sourcé et vérifié');
  await expect(budget.getByText('Budget indisponible')).toBeVisible();

  // Correction après validation : nouvelle révision en brouillon, la validée reste la référence.
  await detail.getByRole('button', { name: 'Corriger les dimensions' }).click();
  await editor.getByLabel('Largeur — valeur', { exact: true }).fill('5,5');
  await editor.getByRole('button', { name: 'Calculer et enregistrer' }).click();
  await expect(detail.getByTestId('takeoff-result')).toHaveText(/^55(,0+)? m²$/);
  await expect(detail.getByText('Comparaison avec la révision validée 2')).toBeVisible();
  await expect(detail.getByText(/la révision 2 \(60(,0+)? m²\) reste la référence/)).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);

  // Référentiel réel : ajouter les ouvrages compatibles dans le lot du chantier, sans simuler l'API BTP.
  await page.goto(`/app/projects/${project.projectId}?tab=lots`);
  for (const [term, label] of [['carrelage', /Carrelage et faïence/], ['peinture', /Préparation des supports et peinture/]] as const) {
    await lot.getByRole('button', { name: /Ajouter des ouvrages au lot/ }).click();
    await lot.getByLabel('Rechercher un ouvrage').fill(term);
    await lot.getByRole('checkbox', { name: label }).check();
    await lot.getByRole('button', { name: /Ajouter 1 ouvrage/ }).click();
    await expect(lot.getByTestId('work-item').filter({ hasText: label })).toBeVisible();
  }
  await page.setViewportSize(info.project.name === 'mobile' ? { width: 390, height: 844 } : { width: 1440, height: 1000 });
  // #1010 — Même chantier CI jetable, plan architectural fictif détaillé reprenant les cotes de la maquette Cord.
  const doc = '00000000-0000-4000-8000-000000000001', revision = '00000000-0000-4000-8000-000000000002';
  const family = '00000000-0000-4000-8000-000000000003';
  await page.route('**/api/documents/dossier?**', route => route.fulfill({ json: { data: { families: [{ id: family, title: 'Villa Jasmin · RDC', category: 'plan', revisions: [{ id: revision, revisionNo: 1, isCurrent: true, fileStatus: 'approved', document: { id: doc, originalName: 'villa-jasmin-rdc.png', mimeType: 'image/png' } }] }] } } }));
  // Visual fixture only. Real SQL authorization, calculations and history are
  // independently tested in btp-plan-persistence-cases on PostgreSQL.
  let central: any;
  await page.route('**/api/btp/takeoffs*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.searchParams.has('plan_project_id')) return route.fulfill({ json: { data: central ? [central] : [] } });
    if (url.searchParams.has('plan_workspace_id')) return route.fulfill({ json: { data: central } });
    if (request.method() !== 'POST') return route.continue();
    const body = request.postDataJSON();
    if (body.action === 'plan_save') {
      const rev = (central?.currentRevision ?? 0) + 1;
      central = { id: '00000000-0000-4000-8000-000000000004', projectId: project.projectId,
        requestId: body.request_id, familyId: family, page: body.work.page, currentRevision: rev, revision: rev,
        documentRevisionId: revision, work: body.work, createdAt: new Date().toISOString(),
        history: [{ revision: rev, documentRevisionId: revision, createdAt: new Date().toISOString() }], links: central?.links ?? [] };
      return route.fulfill({ json: { data: central } });
    }
    if (body.action === 'plan_integrate') {
      if (!central.links.some((l: any) => l.traceId === body.trace_id && l.quantityKey === body.quantity_key))
        central.links.push({ traceId: body.trace_id, quantityKey: body.quantity_key, workItemId: body.work_item_id,
          takeoffId: crypto.randomUUID(), takeoffRevision: 1, currentTakeoffRevision: 1, planRevision: central.currentRevision, status: 'draft' });
      return route.fulfill({ json: { data: central } });
    }
    return route.continue();
  });
  await page.route('**/api/documents/project/download', route => route.fulfill({ json: { data: new URL('/plan-recette-1010.png', page.url()).href } }));
  await page.route('**/plan-recette-1010.png', route => route.fulfill({ contentType: 'image/png', body: Buffer.from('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', 'base64') }));
  await page.goto(`/app/projects/${project.projectId}/metres`);
  await page.getByRole('button', { name: 'Métré sur plan' }).click();
  await expect(page.getByRole('heading', { name: /Métré sur plan/, level: 1 })).toBeVisible();
  await page.getByLabel('Plan du dossier').selectOption(revision);
  await page.getByLabel('Lot du métré').selectOption({ label: project.title });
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
  for (const [x, y] of [[50,62],[350,62],[38,22],[764,22]]) await clickPoint(x,y);
  await page.getByLabel('Longueur A–B (m)').fill('5');
  await page.getByLabel('Contrôle C–D (m)').fill('12,10');
  const discrepancy = page.getByLabel('J’ai vérifié l’écart et je conserve la cote A–B.');
  if (await discrepancy.isVisible()) await discrepancy.check();
  await expect(nav.getByText('À confirmer', { exact: true })).toBeVisible();
  await fit();
  if (info.project.name === 'desktop') await expect(page.getByRole('navigation', { name: 'Fil d’Ariane' })).toContainText('Métré sur plan');
  await page.evaluate(() => window.scrollTo(0,0));
  await page.screenshot({ path: info.outputPath('1010-echelle.png'), fullPage: true });
  await page.getByRole('button', { name: 'Confirmer l’échelle' }).click();
  await expect(nav.getByText('Échelle OK')).toBeVisible();
  await clickPoint(50,62);
  await expect(nav.getByText('Échelle OK')).toBeVisible();
  for (const [x,y] of [[350,62],[350,302],[50,302]]) await clickPoint(x,y);
  await expect(page.getByRole('button', { name: '+ Porte' })).toBeVisible();
  await page.getByLabel('Pièce ou repère').fill('Séjour');
  await page.getByLabel('Hauteur des murs (m)').fill('2,50');
  await page.getByLabel('Je confirme cette hauteur.').check();
  await page.getByRole('button', { name: '+ Porte' }).click();
  await page.getByLabel('Largeur (m)', { exact: true }).last().fill('0,90');
  await page.getByLabel('Hauteur (m)', { exact: true }).last().fill('2,00');
  await page.getByRole('button', { name: '+ Fenêtre' }).click();
  await page.getByLabel('Largeur (m)', { exact: true }).last().fill('1,20');
  await page.getByLabel('Hauteur (m)', { exact: true }).last().fill('1,00');
  await page.getByLabel('Je confirme les portes et fenêtres saisies.').check();
  await fit();
  await page.evaluate(() => window.scrollTo(0,0));
  await page.screenshot({ path: info.outputPath('1010-trace.png'), fullPage: true });
  await page.getByRole('button', { name: '+ Contour' }).click();
  await page.getByLabel('Pièce ou repère').fill('Cuisine');
  for (const [x,y] of [[356,62],[566,62],[566,218],[464,218],[464,302],[356,302]]) await clickPoint(x,y);
  await page.getByRole('group', { name: 'Type de tracé' }).getByRole('button', { name: 'Dalle', exact: true }).click();
  await page.getByLabel('Pièce ou repère').fill('Dalle RDC');
  for (const [x,y] of [[38,50],[764,50],[764,578],[38,578]]) await clickPoint(x,y);
  await page.getByLabel('Épaisseur de la dalle (cm)').fill('15');
  await page.evaluate(() => window.scrollTo(0,0));
  await page.screenshot({ path: info.outputPath('1010-dalle.png'), fullPage: true });
  await page.getByRole('button', { name: 'Voir les quantités' }).click();
  await expect(nav.getByText('Échelle OK')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ajouter au brouillon du métré' })).toBeDisabled();
  await expect(page.getByText('Aucune ligne n’est sélectionnée.')).toBeVisible();
  const quantities = page.getByRole('grid', { name: 'Quantités calculées sur le plan' });
  for (const label of ['Séjour', 'Cuisine', 'Dalle RDC']) await expect(quantities).toContainText(label);
  const roomGroup = quantities.getByRole('button', { name: /^Séjour/ });
  await expect(roomGroup).toHaveAttribute('aria-expanded', 'true');
  await roomGroup.click();
  await expect(quantities.getByRole('checkbox', { name: /Conserver · Séjour/ })).toHaveCount(0);
  await roomGroup.click();
  await expect(roomGroup).toHaveAttribute('aria-expanded', 'true');
  if (info.project.name === 'desktop') {
    // Maquette Cord : le plan reste la zone principale ; le tableau ne défile pas horizontalement.
    const planBox = await svg.boundingBox();
    const panelBox = await page.getByRole('heading', { name: 'Quantités à ajouter' }).locator('../..').boundingBox();
    expect(planBox).not.toBeNull();
    expect(panelBox).not.toBeNull();
    expect(planBox!.width).toBeGreaterThan(panelBox!.width);
    await expect(page.getByRole('toolbar', { name: 'Outils du plan' })).toBeVisible();
    expect(await quantities.evaluate(el => (el.parentElement?.scrollWidth ?? 0) - (el.parentElement?.clientWidth ?? 0))).toBeLessThanOrEqual(1);
  }
  // Les clics du navigateur sont arrondis aux pixels écran : la géométrie exacte est testée séparément.
  const values = (await quantities.locator('td').allTextContents()).flatMap(text => {
    const match = text.trim().match(/^(\d+(?:,\d+)?)\s+(m²|m³|m)$/);
    return match ? [{ value: Number(match[1].replace(',', '.')), unit: match[2] }] : [];
  });
  for (const [expected, unit] of [[20, 'm²'], [42, 'm²'], [17.10, 'm'], [11.62, 'm²'], [106.48, 'm²'], [15.97, 'm³']] as const) {
    expect(values.some(row => row.unit === unit && Math.abs(row.value - expected) <= Math.max(0.08, expected * 0.02)), `Quantité attendue : ${expected} ${unit}`).toBeTruthy();
  }
  await page.evaluate(() => window.scrollTo(0,0));
  await page.screenshot({ path: info.outputPath('1010-quantites.png'), fullPage: true });
  for (const [name, work] of [
    ['Conserver · Séjour · Sol', /Carrelage et faïence/],
    ['Conserver · Séjour · Murs intérieurs à enduire ou peindre', /Préparation des supports et peinture/],
    ['Conserver · Cuisine · Sol', /Carrelage et faïence/],
  ] as const) {
    const checkbox = quantities.getByRole('checkbox', { name, exact: true });
    await expect(checkbox).not.toBeChecked();
    await checkbox.check();
    const row = quantities.getByRole('row').filter({ has: page.getByRole('checkbox', { name, exact: true }) });
    await expect(row).toContainText(work);
    const select = row.getByLabel(name.replace('Conserver', 'Ouvrage du référentiel'), { exact: true });
    if (await select.count()) await expect(select.locator('option:checked')).toHaveText(work);
  }
  const add = page.getByRole('button', { name: 'Ajouter au brouillon du métré' });
  await expect(add).toBeDisabled();
  await page.getByRole('button', { name: 'Enregistrer le travail dans D.A.O.' }).click();
  await expect(page.getByText('Version centrale v1 enregistrée')).toBeVisible();
  await page.screenshot({ path: info.outputPath('1010-sauvegarde-centrale.png'), fullPage: true });
  await expect(add).toBeEnabled();
  await page.evaluate(() => { window.print = () => { document.body.dataset.planPrinted = 'yes'; }; });
  await page.getByRole('button', { name: 'Imprimer ou enregistrer le plan annoté en PDF' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-plan-printed', 'yes');
  await page.emulateMedia({ media: 'print' });
  const sheet = page.locator('[data-plan-print]');
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('img', { name: 'Plan annoté' })).toBeVisible();
  for (const label of ['Séjour', 'Cuisine', 'Dalle RDC', 'Épaisseur 15 cm']) {
    if (label === 'Épaisseur 15 cm') await expect(sheet).toContainText('épaisseur 15 cm');
    else await expect(sheet).toContainText(label);
  }
  await expect(sheet).toContainText('Murs intérieurs à enduire ou peindre');
  await page.emulateMedia({ media: 'screen' });
  await expect(sheet).toBeHidden();
  await page.evaluate(() => window.scrollTo(0,0));
  await page.screenshot({ path: info.outputPath('1010-quantites-cochees.png'), fullPage: true });
  await add.click();
  await expect(page.getByText('3 quantités enregistrées', { exact: true })).toBeVisible();
  expect(central.links).toHaveLength(3);
  await expect(add).toBeDisabled();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Enregistrer / partager le fichier de travail' }).click();
  const download = await downloadPromise;
  const stream = await download.createReadStream();
  expect(stream).toBeTruthy();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  await page.getByText('Rouvrir un fichier de travail du chantier', { exact: true }).click();
  await page.getByLabel('Rouvrir un fichier de travail du chantier').setInputFiles({
    name: 'metre-plan-travail.json', mimeType: 'application/json', buffer: Buffer.concat(chunks),
  });
  await expect(page.getByText(/Travail rouvert/)).toBeVisible();
  await page.getByRole('button', { name: 'Voir les quantités' }).click();
  await expect(page.getByRole('grid', { name: 'Quantités calculées sur le plan' })).toContainText('Séjour');
  await page.goto(`/app/projects/${project.projectId}/metres`);
  await page.getByRole('button', { name: 'Métré sur plan' }).click();
  await page.getByLabel('Plan du dossier').selectOption(revision);
  await page.getByLabel('Lot du métré').selectOption({ label: project.title });
  await expect(page.getByText('Version centrale v1 enregistrée')).toBeVisible();
  await expect(nav.getByText('Échelle OK')).toBeVisible();
  await page.screenshot({ path: info.outputPath('1010-reprise-centrale.png'), fullPage: true });
  await page.getByRole('button', { name: 'Voir les quantités' }).click();
  await expect(page.getByRole('grid', { name: 'Quantités calculées sur le plan' })).toContainText('Cuisine');

  // Un vrai PDF à deux pages : exerce aussi PDF.js et son worker dans le build,
  // et vérifie que l'échelle d'une page ne fuit pas sur l'autre.
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] /Contents 5 0 R >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents 6 0 R >>',
    '<< /Length 17 >>\nstream\n0 0 400 300 re S\nendstream',
    '<< /Length 17 >>\nstream\n0 0 300 400 re S\nendstream',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n` +
    offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('') +
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  central = undefined; // Separate synthetic plan fixture, not the previously saved workspace.
  await page.unroute('**/api/documents/dossier?**');
  await page.unroute('**/api/documents/project/download');
  await page.route('**/api/documents/dossier?**', route => route.fulfill({ json: { data: { families: [{ id: family, title: 'Plan PDF RECETTE', category: 'plan', revisions: [{ id: revision, revisionNo: 1, isCurrent: true, fileStatus: 'approved', document: { id: doc, originalName: 'plan-recette.pdf', mimeType: 'application/pdf' } }] }] } } }));
  await page.route('**/api/documents/project/download', route => route.fulfill({ json: { data: new URL('/plan-recette-1010.pdf', page.url()).href } }));
  await page.route('**/plan-recette-1010.pdf', route => route.fulfill({ contentType: 'application/pdf', body: Buffer.from(pdf) }));
  await page.goto(`/app/projects/${project.projectId}/metres`);
  await page.getByRole('button', { name: 'Métré sur plan' }).click();
  await page.getByLabel('Plan du dossier').selectOption(revision);
  await page.getByLabel('Lot du métré').selectOption({ label: project.title });
  await expect(svg.locator('image')).toHaveAttribute('href', /^blob:/, { timeout: 30_000 });
  await expect(page.getByLabel('Page du plan')).toContainText('2/2');
  const firstFrame = await svg.locator('image').getAttribute('href');
  await page.getByLabel('Page du plan').selectOption('2');
  await expect(svg.locator('image')).not.toHaveAttribute('href', firstFrame!, { timeout: 30_000 });
  await page.getByRole('button', { name: 'Tourner 90°' }).click();
  await page.getByRole('button', { name: 'Agrandir' }).click();
  await expect(nav.getByText('À calibrer')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Confirmer l’échelle' })).toBeDisabled();

  // Contre-recette visuelle sur un véritable relevé architectural HABS ME-53
  // (Morse-Libby House, 1934), domaine public. Source : loc.gov/item/me0023/.
  // L’image est recadrée sur la feuille ; les cotes ci-dessous sont de recette,
  // pas une expertise du bâtiment historique.
  await page.unroute('**/api/documents/dossier?**');
  await page.unroute('**/api/documents/project/download');
  await page.route('**/api/documents/dossier?**', route => route.fulfill({ json: { data: { families: [{ id: family, title: 'Relevé HABS ME-53', category: 'plan', revisions: [{ id: revision, revisionNo: 1, isCurrent: true, fileStatus: 'approved', document: { id: doc, originalName: 'morse-libby-plan.png', mimeType: 'image/png' } }] }] } } }));
  await page.route('**/api/documents/project/download', route => route.fulfill({ json: { data: new URL('/plan-habs-1010.png', page.url()).href } }));
  const habs = await readFile(join(__dirname, 'morse-libby-plan.png'));
  await page.route('**/plan-habs-1010.png', route => route.fulfill({ contentType: 'image/png', body: habs }));
  await page.goto(`/app/projects/${project.projectId}/metres`);
  await page.getByRole('button', { name: 'Métré sur plan' }).click();
  await page.getByLabel('Plan du dossier').selectOption(revision);
  await page.getByLabel('Lot du métré').selectOption({ label: project.title });
  await expect(svg.locator('image')).toHaveAttribute('href', /^blob:/, { timeout: 30_000 });
  await expect(page.getByText('Une photo oblique peut déformer les mesures. Vérifiez les deux cotes sur le plan.')).toBeVisible();
  for (const [x, y] of [[95, 180], [150, 180], [95, 255], [150, 255]]) await clickPoint(x, y);
  await page.getByLabel('Longueur A–B (m)').fill('4');
  await page.getByLabel('Contrôle C–D (m)').fill('4');
  if (await discrepancy.isVisible()) await discrepancy.check();
  await page.getByRole('button', { name: 'Confirmer l’échelle' }).click();
  for (const [x, y] of [[98, 185], [147, 185], [147, 249], [98, 249]]) await clickPoint(x, y);
  await page.getByLabel('Pièce ou repère').fill('Parloir');
  await page.getByLabel('Hauteur des murs (m)').fill('2,5');
  await page.getByLabel('Je confirme cette hauteur.').check();
  await page.getByRole('button', { name: '+ Porte' }).click();
  await page.getByLabel('Largeur (m)', { exact: true }).last().fill('0,90');
  await page.getByLabel('Hauteur (m)', { exact: true }).last().fill('2');
  await page.getByRole('button', { name: '+ Fenêtre' }).click();
  await page.getByLabel('Largeur (m)', { exact: true }).last().fill('1,20');
  await page.getByLabel('Hauteur (m)', { exact: true }).last().fill('1');
  await page.getByLabel('Je confirme les portes et fenêtres saisies.').check();
  await page.getByRole('button', { name: '+ Contour' }).click();
  await page.getByLabel('Pièce ou repère').fill('Salle à manger');
  for (const [x, y] of [[218, 198], [300, 198], [300, 246], [218, 246]]) await clickPoint(x, y);
  await page.getByRole('button', { name: 'Parloir', exact: true }).click();
  await expect(page.getByLabel('Je confirme les portes et fenêtres saisies.')).toBeChecked();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath('1010-plan-habs-ouvertures.png'), fullPage: true });
  await page.getByRole('button', { name: 'Voir les quantités' }).click();
  await expect(page.getByRole('toolbar', { name: 'Outils du plan' })).toBeVisible();
  await expect(quantities).toContainText('Parloir');
  await expect(quantities).toContainText('Salle à manger');
  await quantities.getByRole('checkbox', { name: 'Conserver · Parloir · Sol' }).check();
  await quantities.getByRole('checkbox', { name: 'Conserver · Parloir · Murs intérieurs à enduire ou peindre' }).check();
  await quantities.getByRole('checkbox', { name: 'Conserver · Salle à manger · Sol' }).check();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath('1010-plan-habs.png'), fullPage: true });
});
