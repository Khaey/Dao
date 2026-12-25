import { createHash } from 'node:crypto';
import { expect, type Page, type TestInfo } from '@playwright/test';
import type { E2EUser } from './fixtures';
import { recordE2EValue } from './state';

export async function login(page: Page, user: E2EUser) {
  await page.goto('/auth/login');
  await page.getByPlaceholder('Votre email').fill(user.email);
  await page.getByPlaceholder('Mot de passe').fill(user.password);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL(/\/app(?:\/(?:projects|dao))?(?:[/?#]|$)/);
}

export function dateOffset(days: number) {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export async function createDraftProject(
  page: Page,
  testInfo: TestInfo,
  scenario: string,
  options: { validateEndBeforeStart?: boolean; address?: string; description?: string; lot?: { title: string; scope: string } } = {},
) {
  const testKey = createHash('sha1').update(testInfo.testId).digest('hex').slice(0, 10);
  const run = process.env.GITHUB_RUN_ID || `local-${process.pid}`;
  const attempt = process.env.GITHUB_RUN_ATTEMPT || '1';
  const title = `DAO E2E ${scenario} ${run}-${attempt}-${testInfo.project.name}-${testInfo.workerIndex}-${testKey}`;
  const description = options.description ?? `Projet E2E autonome ${scenario} ${testKey}`;
  const startDate = dateOffset(30);
  const endDate = dateOffset(60);

  await page.goto('/app/projects/new');
  await page.getByRole('button', { name: 'Je cherche des professionnels' }).click();
  await page.getByLabel('Titre du projet').fill(title);
  await page.getByLabel('Description').fill(description);
  await page.getByLabel('Type de projet').selectOption('renovation');
  await page.getByLabel('Surface (m²)').fill('180');
  if (options.lot) {
    // Lot saisi par le Client : c'est lui qui est créé, jamais un lot automatique en plus (#915).
    await page.getByRole('button', { name: 'Séparer les travaux en plusieurs lots' }).click();
    await page.getByRole('button', { name: 'Retirer le lot 2' }).click();
    await page.getByLabel('Métier du lot 1').selectOption({ label: 'Entreprise générale' });
    await page.getByLabel('Nom du lot 1').fill(options.lot.title);
    await page.getByLabel('Travaux à faire du lot 1').fill(options.lot.scope);
    await page.getByLabel('Budget du lot 1 (TND)').fill('150000');
  } else await page.getByLabel('Métier recherché').selectOption({ label: 'Entreprise générale' });
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByLabel('Gouvernorat').selectOption({ index: 1 });
  await expect(page.getByLabel('Délégation')).toBeEnabled();
  await page.getByLabel('Délégation').selectOption({ index: 1 });
  await expect(page.getByLabel('Localité')).toBeEnabled();
  await page.getByLabel('Localité').selectOption({ index: 1 });
  if (options.address) await page.getByLabel('Quartier ou adresse précise').fill(options.address);
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByLabel('Budget indicatif (TND)').fill('150000');
  await page.getByRole('radio', { name: /À des dates précises/ }).check();
  await page.getByLabel('Début souhaité').fill(startDate);
  await page.getByLabel('Fin souhaitée').fill(endDate);
  if (options.validateEndBeforeStart) {
    await page.getByLabel('Fin souhaitée').fill(dateOffset(14));
    await page.getByRole('button', { name: 'Continuer' }).click();
    await expect(page.locator('p[role="alert"]')).toContainText('date de fin');
    await page.getByLabel('Fin souhaitée').fill(endDate);
  }
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page.getByRole('heading', { name: 'Vérifiez les informations' })).toBeVisible();
  await page.getByRole('button', { name: 'Créer le projet' }).click();
  await expect(page).toHaveURL(/\/app\/projects\/(?!new(?:\/|$))[^/?#]+/);
  const projectId = page.url().split('/').pop()!;
  recordE2EValue(testInfo, 'projects', projectId);
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  return { projectId, title, description, startDate, endDate };
}

/** Le premier lot naît avec le chantier (#915) : l'ouvrir dans Travaux et vérifier son contenu. */
export async function expectMainLot(page: Page, lotTitle: string, scope: string) {
  await openProjectTab(page, 'Travaux');
  const row = page.locator('tr').filter({ hasText: lotTitle });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Entreprise générale');
  await expect(row).toContainText('v1');
  await expect(row).toContainText(scope);
  return row;
}

export async function createProjectWithMainLot(page: Page, testInfo: TestInfo, scenario: string, scope?: string, lotTitle?: string) {
  const lotScope = scope || `Travaux autonomes E2E ${scenario}`;
  // Sans nom de lot, le lot automatique reprend le titre et la description du chantier.
  const project = await createDraftProject(page, testInfo, scenario, lotTitle ? { lot: { title: lotTitle, scope: lotScope } } : { description: lotScope });
  await expectMainLot(page, lotTitle || project.title, lotScope);
  return { ...project, lotTitle: lotTitle || project.title, lotScope };
}

/** #619 C1 : ouvre une entrée du chantier (six entrées principales, menu « Plus » pour Équipe, Documents, Historique, Consultation). */
export async function openProjectTab(page: Page, label: 'Aujourd’hui' | 'Décisions' | 'Travaux' | 'Planning' | 'Budget' | 'Preuves' | 'Équipe' | 'Documents' | 'Historique' | 'Consultation') {
  // #619 A2 : menu en arborescence (grand écran) ; barre du bas + menu « Plus » (mobile). Le nom du chantier est sa synthèse.
  if ((page.viewportSize()?.width ?? 0) >= 1024) {
    const group = page.getByRole('group', { name: 'Ce chantier' });
    const entry = label === 'Aujourd’hui' ? group.getByTestId('project-synthesis-link') : group.getByRole('link', { name: new RegExp(`^${label}`) });
    // Menu simple : une entrée encore sans utilité est rangée sous « Plus ».
    const more = group.getByRole('button', { name: 'Plus', exact: true });
    // Le menu se complète quand l'état du chantier est connu : « Plus » peut alors disparaître avant le clic.
    await expect(async () => {
      if (!(await entry.isVisible())) await more.click({ timeout: 1_000 });
      await expect(entry).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 30_000 });
    await entry.click();
    await expect(entry).toHaveAttribute('aria-current', 'page');
    return;
  }
  const bar = page.getByTestId('mobile-tab-bar');
  const openFromMenu = async () => {
    await bar.getByRole('button', { name: /^Plus/ }).click();
    const menu = page.getByRole('dialog', { name: 'Menu de navigation' });
    await menu.getByRole('group', { name: 'Ce chantier' }).getByRole('link', { name: new RegExp(`^${label}`) }).click();
    await expect(menu).toHaveCount(0);
  };
  const barLabel = label === 'Aujourd’hui' ? 'Synthèse' : label;
  if (['Aujourd’hui', 'Décisions', 'Travaux', 'Planning'].includes(label)) {
    const entry = bar.getByRole('link', { name: new RegExp(barLabel) });
    await expect(bar.getByRole('link', { name: /Travaux/ })).toBeVisible();
    if (!(await entry.isVisible())) return openFromMenu();
    await entry.click();
    // Comme sur grand écran : attendre que la navigation soit effective avant l'étape suivante (sinon course avec les routes simulées).
    await expect(entry).toHaveAttribute('aria-current', 'page');
    return;
  }
  await openFromMenu();
}

/** Ouvre le dossier d'une revue depuis le tableau « Revues en attente » (panneau latéral). */
export async function openReview(page: Page, title: string) {
  const row = page.getByRole('grid', { name: 'Revues en attente' }).getByRole('row').filter({ hasText: title }).first();
  await expect(row).toBeVisible();
  const heading = page.getByRole('heading', { name: title, exact: true }).first();
  // Le panneau reste ouvert quand la ligne suit la personne d'un filtre à l'autre : ne pas le rouvrir.
  if (!(await heading.isVisible())) await row.click();
  await expect(heading).toBeVisible();
}

/** #619 : le « Dossier » (préparation, publication, offres et attribution) est une section repliée en bas de la Synthèse. */
export async function openDossier(page: Page) {
  const dossier = page.getByTestId('project-dossier');
  await expect(dossier).toBeVisible({ timeout: 20_000 });
  if ((await dossier.getAttribute('open')) === null) await dossier.locator('summary').first().click();
  await expect(dossier).toHaveAttribute('open', '');
}
