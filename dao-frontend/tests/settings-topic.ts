import type { Page } from '@playwright/test';

/** Ouvre une rubrique des Paramètres de l'Admin : menu à gauche sur PC, liste déroulante sur téléphone. */
export async function openSettingsTopic(page: Page, name: string) {
  await page.getByLabel('Rechercher un réglage').waitFor();
  const entry = page.getByRole('navigation', { name: 'Rubriques des paramètres' }).getByRole('button', { name, exact: true });
  if (await entry.isVisible()) await entry.click(); else await page.getByLabel('Rubrique', { exact: true }).selectOption({ label: name });
}
