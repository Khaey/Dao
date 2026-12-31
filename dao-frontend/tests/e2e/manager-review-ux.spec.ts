import type { Page } from '@playwright/test';
import { test, expect } from './support/fixtures';
import { createProjectWithMainLot, login, openReview } from './support/flow';

// #338 — Gestionnaire journey: actionable dashboard, assignment-aware queue, guarded decisions, filter continuity.
// Real Supabase flow; permissions remain server-side (claim_review / manages_project).
// On failure, names the elements sticking out so the overflow can be fixed without artifacts.
const noHorizontalScroll = async (page: Page) => {
  const report = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const culprits = [...document.querySelectorAll('body *')].filter((element) => element.getBoundingClientRect().right > width + 1)
      .slice(0, 5).map((element) => `${element.tagName.toLowerCase()}.${String(element.getAttribute('class') ?? '').slice(0, 80)} → ${Math.round(element.getBoundingClientRect().right)}px`);
    return { overflow: document.documentElement.scrollWidth - width, culprits };
  });
  expect(report.overflow, `${page.url()} déborde : ${report.culprits.join(' | ')}`).toBeLessThanOrEqual(0);
};

test('Gestionnaire #338 : file actionnable, prise en charge, lecture seule et retour filtré', async ({ page, browser, e2eClient, e2eReviewer, e2eOtherReviewer, e2eAdmin }, info) => {
  test.skip(!e2eClient || !e2eReviewer || !e2eOtherReviewer || !e2eAdmin, 'E2E Supabase credentials are not available');
  test.setTimeout(300_000);
  const viewport = info.project.name === 'mobile' ? { width: 390, height: 844 } : { width: 1440, height: 900 };
  await login(page, e2eClient!);
  const project = await createProjectWithMainLot(page, info, 'manager-ux', 'Pose et essais du réseau électrique.', 'Lot électricité gestionnaire');
  await page.goto(`/app/projects/${project.projectId}`);
  await expect(page.getByRole('link', {name:'Vérifier et envoyer mon dossier', exact:true})).toHaveCSS('background-color', 'rgb(242, 107, 29)');
  // Simulated read failure only; access permissions and the actual save remain real.
  const privateRoute = '**/rest/v1/project_private_details*';
  await page.route(privateRoute, route => route.fulfill({status:503, json:{message:'Synthetic read error'}}));
  await page.reload();
  const privatePanel = page.locator('details').filter({ has: page.locator('summary').filter({ hasText: 'Coordonnées privées / Accès chantier — ouvrir' }) });
  await privatePanel.locator('summary').click();
  const privateAlert = privatePanel.getByRole('alert');
  await expect(privateAlert.getByText('Les coordonnées privées n’ont pas pu être chargées.', { exact: true })).toBeVisible();
  await expect(privatePanel.getByLabel('Adresse exacte')).toHaveCount(0);
  await page.unroute(privateRoute);
  await privateAlert.getByRole('button',{name:'Réessayer'}).click();
  await expect(privatePanel.locator('summary')).toBeVisible();
  await expect(privateAlert).toHaveCount(0);
  const address = 'Adresse fictive #1115 — rue E2E';
  if (await privatePanel.getAttribute('open') === null) await privatePanel.locator('summary').click();
  await expect(privatePanel.getByText('Adresse exacte non renseignée.', {exact:true})).toBeVisible();
  await page.getByLabel('Adresse exacte').fill(address);
  await page.locator('form').filter({ has: page.getByLabel('Adresse exacte') }).getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByText('Coordonnées privées enregistrées.', { exact: true })).toBeVisible();
  await page.goto(`/app/projects/${project.projectId}/review`);
  await page.getByRole('button', { name: 'Envoyer mon dossier', exact: true }).click();
  await expect(page).toHaveURL(`/app/projects/${project.projectId}`);

  const rc = await browser.newContext({ viewport }), reviewer = await rc.newPage();
  await login(reviewer, e2eReviewer!);
  const summary = `/app/projects/${project.projectId}`;
  await reviewer.goto(summary);
  await expect(reviewer.getByTestId('journey-next-step')).toContainText('attend une prise en charge');
  await reviewer.getByText('Coordonnées privées / Accès chantier — ouvrir').click();
  await expect(reviewer.getByLabel('Adresse exacte')).toHaveValue(address);
  await expect(reviewer.getByLabel('Adresse exacte')).toHaveAttribute('readonly', '');
  await noHorizontalScroll(reviewer);
  await reviewer.screenshot({path: info.outputPath('1115-revue-synthese.png'), fullPage:true, mask:[reviewer.getByLabel('Téléphone privé'), reviewer.getByLabel('Email privé')]});
  await expect(reviewer.getByRole('link', {name:'Examiner le dossier', exact:true})).toHaveCSS('background-color', 'rgb(242, 107, 29)');
  await reviewer.getByRole('link', {name:'Examiner le dossier', exact:true}).click();
  await expect(reviewer).toHaveURL(`/app/dao/projects/${project.projectId}`);
  await expect(reviewer.getByRole('button', {name:'Prendre en charge', exact:true})).toBeVisible();
  await reviewer.goto('/app/dao');
  await expect(reviewer.getByRole('heading', { name: 'Votre file de revue' })).toBeVisible();
  await noHorizontalScroll(reviewer);
  await reviewer.getByRole('link', { name: /^À prendre en charge/ }).click();
  await expect(reviewer).toHaveURL(/\/app\/dao\/review\?vue=todo$/);
  await expect(reviewer.getByRole('radio', { name: 'À prendre en charge' })).toBeChecked();
  await openReview(reviewer, project.title);
  const heading = reviewer.getByRole('heading', { name: project.title, exact: true });
  const card = heading.locator('xpath=../../..');
  await expect(card.getByText('Nouveau dossier', { exact: true })).toBeVisible();
  await expect(card.getByText(project.lotScope, { exact: true })).toBeVisible();

  // Network failure: explicit error in the card, nothing presented as recorded.
  await reviewer.route('**/api/dao/review/decision', (route) => route.abort());
  await card.getByRole('button', { name: 'Passer en revue DAO' }).click();
  await expect(card.getByRole('alert')).toContainText('Décision non enregistrée');
  await reviewer.unroute('**/api/dao/review/decision');

  // A double click sends a single decision.
  let decisions = 0;
  reviewer.on('request', (request) => { if (request.url().includes('/api/dao/review/decision')) decisions += 1; });
  await card.getByRole('button', { name: 'Passer en revue DAO' }).dblclick();
  await expect(reviewer.getByRole('status')).toContainText('passe en revue DAO');
  expect(decisions).toBe(1);
  await expect(heading).toHaveCount(0);

  // Keyboard: the filter is a radio group; « Mes revues » now holds the dossier.
  await reviewer.getByRole('radio', { name: 'À prendre en charge' }).focus();
  await reviewer.keyboard.press('ArrowRight');
  await expect(reviewer.getByRole('radio', { name: 'Mes revues' })).toBeChecked();
  await expect(reviewer).toHaveURL(/\?vue=mine$/);
  await openReview(reviewer, project.title);
  await expect(card.getByText('Revue DAO', { exact: true })).toBeVisible();
  await expect(card.getByText('Vous', { exact: true })).toBeVisible();
  await reviewer.goto(summary);
  await expect(reviewer.getByTestId('journey-next-step')).toContainText('Examinez cette version');
  await expect(reviewer.getByRole('link', {name:'Examiner le dossier', exact:true})).toBeVisible();
  await reviewer.goto('/app/dao/review?vue=mine');
  await openReview(reviewer, project.title);

  // Detail: progressive sections, guarded refusal, then « retour » to the same filtered queue.
  await reviewer.getByRole('link', { name: project.title, exact: true }).click();
  await expect(reviewer.getByText('Vous pouvez gérer ce dossier.', { exact: true })).toBeVisible();
  for (const name of ['Résumé du dossier', 'Lots et sous-lots examinés', 'Décision']) await expect(reviewer.getByRole('heading', { name: new RegExp(name) })).toBeVisible();
  await expect(reviewer.getByRole('button', { name: 'Refuser', exact: true })).toBeDisabled();
  await reviewer.getByLabel('Commentaire de revue').fill('Précisez la puissance du tableau électrique.');
  await reviewer.getByRole('button', { name: 'Refuser', exact: true }).click();
  await expect(reviewer.getByRole('group', { name: 'Confirmer la demande de corrections' })).toContainText('Précisez la puissance du tableau électrique.');
  await reviewer.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(reviewer.getByRole('button', { name: 'Approuver', exact: true })).toBeEnabled();
  await noHorizontalScroll(reviewer);
  await reviewer.getByRole('navigation', { name: 'Fil d’Ariane' }).getByRole('link', { name: 'Revues', exact: true }).click();
  await expect(reviewer).toHaveURL(/\/app\/dao\/review\?vue=mine$/);
  await expect(reviewer.getByRole('radio', { name: 'Mes revues' })).toBeChecked();

  // Another reviewer: read-only everywhere, never a decision control.
  const oc = await browser.newContext({ viewport }), other = await oc.newPage();
  await login(other, e2eOtherReviewer!);
  await other.goto(summary);
  await expect(other.getByTestId('journey-next-step')).toContainText('autre gestionnaire');
  await expect(other.getByRole('link', {name:'Examiner le dossier', exact:true})).toHaveCount(0);
  await expect(other.getByRole('link', {name:'Consulter le dossier', exact:true})).toBeVisible();
  await other.goto('/app/dao/review?vue=others');
  await openReview(other, project.title);
  const otherCard = other.getByRole('heading', { name: project.title, exact: true }).locator('xpath=../../..');
  await expect(otherCard.getByText(/^Lecture seule :/)).toBeVisible();
  await expect(otherCard.getByLabel('Commentaire de revue')).toHaveCount(0);
  await expect(otherCard.getByRole('button')).toHaveCount(0);
  await otherCard.getByRole('link', { name: 'Consulter le dossier' }).click();
  await expect(other.getByText(/^Lecture seule : ce dossier est affecté à/)).toBeVisible();
  await expect(other.getByLabel('Commentaire de revue')).toHaveCount(0);
  await expect(other.getByRole('button', { name: 'Prendre en charge' })).toHaveCount(0);
  await expect(other.getByRole('heading', { name: /Décision/ })).toHaveCount(0);
  await noHorizontalScroll(other);
  await oc.close();

  // Admin: can act on another reviewer's dossier and is told so; admin-only navigation stays admin-only.
  const ac = await browser.newContext({ viewport }), admin = await ac.newPage();
  await login(admin, e2eAdmin!);
  await admin.goto('/app/dao/review');
  await openReview(admin, project.title);
  const adminCard = admin.getByRole('heading', { name: project.title, exact: true }).locator('xpath=../../..');
  await expect(adminCard.getByText(/vous intervenez en tant qu’administrateur/)).toBeVisible();
  await expect(adminCard.getByLabel('Commentaire de revue')).toBeVisible();
  await ac.close();

  // Chantiers: filters live in the URL and survive the round trip through a dossier.
  await reviewer.goto('/app/dao/projects');
  await reviewer.getByLabel('État du chantier').selectOption('dao_review');
  await reviewer.getByLabel('Mes revues').check();
  await reviewer.getByLabel('Rechercher un chantier').fill(project.title);
  await expect(reviewer).toHaveURL(/status=dao_review/);
  await expect(reviewer).toHaveURL(/mine=true/);
  await expect(reviewer).toHaveURL(/q=/);
  await reviewer.getByRole('grid', { name: 'Chantiers' }).getByRole('link', { name: project.title, exact: true }).click();
  await reviewer.getByRole('navigation', { name: 'Fil d’Ariane' }).getByRole('link', { name: 'Chantiers', exact: true }).click();
  await expect(reviewer.getByLabel('État du chantier')).toHaveValue('dao_review');
  await expect(reviewer.getByLabel('Mes revues')).toBeChecked();
  await expect(reviewer.getByLabel('Rechercher un chantier')).toHaveValue(project.title);
  await expect(reviewer.getByRole('grid', { name: 'Chantiers' }).getByRole('link', { name: project.title, exact: true })).toBeVisible();
  await noHorizontalScroll(reviewer);

  // Close the loop: confirmed correction request from the detail page.
  await reviewer.goto(`/app/dao/projects/${project.projectId}`);
  await reviewer.getByLabel('Commentaire de revue').fill('Précisez la puissance du tableau électrique.');
  await reviewer.getByRole('button', { name: 'Refuser', exact: true }).click();
  await reviewer.getByRole('button', { name: 'Confirmer la demande de corrections' }).click();
  await expect(reviewer.getByRole('status')).toContainText('Corrections demandées au client.');
  await expect(reviewer.getByLabel('Commentaire de revue')).toHaveCount(0);
  await reviewer.goto(summary);
  await expect(reviewer.getByTestId('journey-next-step')).toContainText('Corrections demandées');
  await expect(reviewer.getByRole('link', {name:'Examiner le dossier', exact:true})).toHaveCount(0);
  await rc.close();

  // Actual notification created by the refused review, not an injected fixture.
  await page.goto('/app/notifications');
  const notice = page.getByRole('listitem').filter({ has: page.locator('a[href*="' + project.projectId + '"]') }).filter({ has: page.getByRole('heading', { name: 'Dossier à corriger', exact: true }) });
  await expect(notice).toBeVisible();
  const unread = page.locator('[aria-label$="notifications non lues"]');
  await expect(unread).toBeVisible();
  const before = Number((await unread.getAttribute('aria-label'))?.split(' ')[0]);
  expect(before).toBeGreaterThan(0);
  await expect(page.getByTestId('support-bell-count')).toHaveText(String(before));
  await notice.getByRole('button', {name:'Marquer comme lue : Dossier à corriger'}).click();
  await expect(notice).toContainText('Lue');
  await expect(notice.getByRole('button', {name:'Marquer comme lue : Dossier à corriger'})).toHaveCount(0);
  await expect(unread).toHaveAttribute('aria-label', `${before - 1} notifications non lues`);
  if (info.project.name === 'mobile') {
    await page.getByRole('button', {name:'Plus',exact:true}).click();
    await expect(page.getByRole('link', {name:/^Mes notifications/})).toBeVisible();
  }
});
