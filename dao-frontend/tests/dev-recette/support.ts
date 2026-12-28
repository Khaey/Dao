import fs from "node:fs";
import path from "node:path";
import { test as base, expect, type Page } from "@playwright/test";
import { hasSession, outputRoot, ROLES, statePath, type Role } from "./roles";

/**
 * Le dépôt est public : ses rapports se téléchargent. Les listes de l'équipe arrivent donc à l'écran sans adresse
 * e-mail ni téléphone, captures d'échec comprises ; seuls les comptes de recette gardent leur adresse, utile aux scénarios.
 */
export function hideContacts(text: string, kept = Object.values(ROLES).map(role => process.env[`DAO_RECETTE_${role.key}_EMAIL`]?.trim().toLowerCase())) {
  return text
    .replace(/[\w.%+-]+@[\w-]+(?:\.[\w-]+)+/g, address => kept.includes(address.toLowerCase()) ? address : "adresse-masquee@example.invalid")
    .replace(/\+\d{8,15}\b/g, "+21600000000");
}

type RecetteFixtures = {
  /** Ouvre une page connectée sous le rôle demandé (contexte isolé). */
  as: (role: Role) => Promise<Page>;
  /** Capture pleine page, jointe au rapport et copiée dans captures/. */
  snap: (page: Page, name: string) => Promise<void>;
};

export const test = base.extend<RecetteFixtures>({
  as: async ({ browser }, use, testInfo) => {
    const contexts: Awaited<ReturnType<typeof browser.newContext>>[] = [];
    const u = testInfo.project.use;
    await use(async (role: Role) => {
      // COPILOT 5 #605: attester les comptes de test réellement utilisés,
      // sans publier leur adresse ni leurs sessions Playwright.
      if (!testInfo.annotations.some(note => note.type === "dao.role" && note.description === role)) {
        testInfo.annotations.push({ type: "dao.role", description: role });
      }
      if (!hasSession(role)) {
        throw new Error(
          `${ROLES[role].label} indisponible : secret DAO_RECETTE_${ROLES[role].key}_EMAIL manquant ou connexion échouée (voir l'étape de connexion)`,
        );
      }
      const context = await browser.newContext({
        baseURL: u.baseURL,
        viewport: u.viewport,
        userAgent: u.userAgent,
        deviceScaleFactor: u.deviceScaleFactor,
        isMobile: u.isMobile,
        hasTouch: u.hasTouch,
        locale: u.locale,
        timezoneId: u.timezoneId,
        storageState: statePath(role),
      });
      contexts.push(context);
      if (role === "admin" || role === "gestionnaire") {
        await context.route(/\/api\/dao\/(backoffice|visits)(\?|$)/, async route => {
          if (route.request().method() !== "GET") return route.continue();
          const response = await route.fetch().catch(() => null);
          // Page fermée ou serveur muet : le scénario voit la même panne que sans ce filtre.
          if (!response) return route.abort().catch(() => undefined);
          return route.fulfill({ response, body: hideContacts(await response.text()) }).catch(() => undefined);
        });
      }
      return context.newPage();
    });
    for (const context of contexts) await context.close();
  },
  snap: async ({}, use, testInfo) => {
    await use(async (page: Page, name: string) => {
      // Le smoke automatique conserve JSON/HTML et screenshots seulement en cas d\u2019échec.
      // Les campagnes manuelles gardent les captures explicites existantes.
      if (process.env.DAO_RECETTE_AUTO === "1") return;
      const safe = name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "");
      const dir = path.join(outputRoot(), "rapport", "captures");
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `${testInfo.project.name}-${safe}.png`);
      // Pas de capture d'un écran encore en chargement (squelettes aria-busy).
      await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0);
      // Les images (photo du bandeau, miniatures) doivent être chargées : une capture sans elles ne prouve rien.
      await page.waitForFunction(() => Array.from(document.images).every(img => img.complete), undefined, { timeout: 15_000 }).catch(() => undefined);
      await page.screenshot({ path: file, fullPage: true });
      await testInfo.attach(name, { path: file, contentType: "image/png" });
    });
  },
});

export { expect };

/** Attend que l'écran soit chargé : titre visible et plus de zone aria-busy. */
export async function waitForContent(page: Page) {
  await expect(page.locator("main h1").first()).toBeVisible();
  await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0);
}

/** Vérifie qu'aucun débordement horizontal n'apparaît (contrôle mobile). */
export async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "débordement horizontal en px").toBeLessThanOrEqual(1);
}

/** #619 : le « Dossier » est une section repliée de la Synthèse ; l'ouvrir avant de lire son contenu. */
export async function openDossier(page: Page) {
  const dossier = page.getByTestId("project-dossier");
  await expect(dossier).toBeVisible({ timeout: 20_000 });
  if ((await dossier.getAttribute("open")) === null) await dossier.locator("summary").first().click();
  await expect(dossier).toHaveAttribute("open", "");
}
