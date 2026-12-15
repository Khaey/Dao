// Read-only browser verification of the dedicated T21 fixture on shared DEV.
import { createRequire } from 'node:module';
import { fixtureEmail, fixturePassword } from './dev-t21-diaspora-fixture.mjs';

const requireFrontend = createRequire(new URL('../dao-frontend/package.json', import.meta.url));
const { chromium, devices, expect } = requireFrontend('@playwright/test');
const baseURL = 'https://dao-dev.logiclab.fr';
const project = process.env.DAO_T21_PROJECT_ID;
const mission = process.env.DAO_T21_MISSION_ID;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
if (process.env.DAO_FIXTURE_TARGET !== 'dev' || !uuid.test(project || '') || !uuid.test(mission || ''))
  throw Error('Refused: missing protected DEV fixture identifiers');

let phase = 'startup';
async function login(page, role) {
  await page.goto('/auth/login');
  await page.getByPlaceholder('Votre email').fill(fixtureEmail(role));
  await page.getByPlaceholder('Mot de passe').fill(fixturePassword(role));
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL(/\/app(?:[/?#]|$)/, { timeout: 30000 });
}
const surfaces = [
  ['aujourdhui', 'Architecture du chantier'], ['decisions', 'Étude diaspora'],
  ['travaux', 'Contrôle diaspora'], ['planning', 'Échéances et visites renseignées'],
  ['budget', 'Un mandat ou un constat technique ne vaut pas autorisation de paiement.'],
  ['preuves', 'Point 1 · Constat défavorable'],
];
const cleanEnv = Object.fromEntries(Object.entries(process.env)
  .filter(([name]) => !name.startsWith('DAO_') && !name.includes('SECRET') && !name.includes('PASSWORD')));
let browser;
try {
  browser = await chromium.launch({ env: cleanEnv });
  for (const [device, settings] of [['desktop', devices['Desktop Chrome']], ['mobile', devices['Pixel 5']]]) {
    phase = device + ' login';
    const context = await browser.newContext({ ...settings, baseURL, locale: 'fr-FR', timezoneId: 'Africa/Tunis' });
    try {
      const page = await context.newPage();
      await login(page, 'client');
      for (const [tab, expected] of surfaces) {
        phase = device + ' ' + tab;
        await page.goto('/app/projects/' + project + '?tab=' + tab);
        const panel = page.getByRole('region', { name: 'Suivi technique' });
        await expect(panel).toBeVisible({ timeout: 20000 });
        await expect(panel.getByText(expected, { exact: false }).first()).toBeVisible({ timeout: 20000 });
      }
      phase = device + ' source';
      await page.getByRole('region', { name: 'Suivi technique' }).getByRole('link', { name: 'Voir la source →' }).first().click();
      await expect(page).toHaveURL(/tab=equipe#engineering-mission-/);
      await expect(page.locator('#engineering-mission-' + mission)).toBeVisible({ timeout: 20000 });
      phase = device + ' outsider';
      const other = await context.browser().newContext({ ...settings, baseURL, locale: 'fr-FR' });
      try {
        const denied = await other.newPage();
        await login(denied, 'outsider');
        await denied.goto('/app/projects/' + project + '?tab=aujourdhui');
        await expect(denied.getByText('Chantier indisponible', { exact: true })).toBeVisible({ timeout: 20000 });
        await expect(denied.getByRole('region', { name: 'Suivi technique' })).toHaveCount(0);
      } finally { await other.close(); }
      console.log('T21_BROWSER ' + device + ' surfaces=6/6 source=PASS outsider=PASS');
    } finally { await context.close(); }
  }
} catch {
  // Avoid Playwright error details that could contain login input or session data.
  console.error('T21_BROWSER_FAILED phase=' + phase);
  process.exitCode = 1;
} finally { if (browser) await browser.close(); }
