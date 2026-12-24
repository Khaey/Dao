import type { Page } from "@playwright/test";
import { expect, test } from "./support";
import { hasSession, type Role } from "./roles";

// Captures de référence pour la refonte visuelle « Identité du deck » (plan du 12/12/2026).
// LECTURE SEULE : on ouvre des pages et on les capture, sans aucun clic d'action ni écriture.
// Lancée à la main (workflow_dispatch, specs = tests/dev-recette/visuel-deck.spec.ts) avant la
// première PR visuelle puis après chacune, pour comparer les mêmes écrans avant/après.
// Fixtures DEV existantes, partagées avec parcours-chantier.spec.ts.
const AWARDED = "a5aed924-00b0-4a5c-b976-314bea21a514";
const PARTIAL = "96888ef1-fa4e-4f66-bfb3-8a8154699eae";

// Chantier synthétique approuvé, jamais publié, et professionnel de test : aucune donnée réelle capturée.
const TO_PUBLISH = "5eed0301-0000-4000-8000-0000000000a1";
const TEST_PRO = "397284a2-505b-41cb-8f10-7856426365e2";

type Screen = { name: string; path: string };

const PUBLIC: Screen[] = [
  { name: "public-accueil", path: "/" },
  { name: "public-simulateur", path: "/simulateur" },
  { name: "public-connexion", path: "/auth/login" },
  { name: "public-inscription", path: "/auth/register" },
];

const CONNECTED: Partial<Record<Role, Screen[]>> = {
  clientA: [
    { name: "client-tableau-de-bord", path: "/app" },
    { name: "client-mes-chantiers", path: "/app/projects" },
    { name: "client-fiche-attribuee", path: `/app/projects/${AWARDED}` },
    { name: "client-fiche-lots", path: `/app/projects/${PARTIAL}?tab=lots` },
    { name: "client-suivi-natif", path: `/app/native-execution/${AWARDED}` },
    { name: "client-bilan-reception", path: `/app/native-execution/${AWARDED}/reception` },
    { name: "client-contrats", path: "/app/contracts" },
    { name: "client-messages", path: "/app/messages" },
    { name: "client-professionnels", path: "/app/professionals" },
  ],
  artisanA: [
    { name: "artisan-tableau-de-bord", path: "/app/artisan" },
    { name: "artisan-offres", path: "/app/artisan/offers" },
    { name: "artisan-profil", path: "/app/artisan/profile" },
  ],
  // Client B est le Gestionnaire affecté au chantier attribué (cf. parcours-chantier.spec.ts).
  clientB: [
    { name: "gestionnaire-affecte-dossier", path: `/app/dao/projects/${AWARDED}` },
    { name: "gestionnaire-affecte-metres", path: `/app/projects/${AWARDED}/metres` },
  ],
  // Compte staff `dao_reviewer` facultatif : capturé seulement si son secret existe.
  gestionnaire: [
    { name: "gestionnaire-tableau-de-bord", path: "/app" },
    { name: "gestionnaire-chantiers", path: "/app/dao/projects" },
    { name: "gestionnaire-dossier", path: `/app/dao/projects/${AWARDED}` },
  ],
  admin: [
    { name: "admin-chantiers", path: "/app/dao/projects" },
    { name: "admin-dossier-attribue", path: `/app/dao/projects/${AWARDED}` },
    { name: "admin-preparer-publication", path: `/app/dao/publications/new?project_id=${TO_PUBLISH}` },
    { name: "admin-dossier-professionnel", path: `/app/dao/professionals/${TEST_PRO}/dossier` },
    { name: "admin-utilisateurs", path: "/app/dao/users" },
    { name: "admin-referentiel", path: "/app/dao/referential" },
    { name: "admin-simulateur", path: "/app/dao/simulator" },
    { name: "admin-reglages", path: "/app/dao/settings" },
  ],
};

/** Attend la fin du chargement sans exiger de structure particulière (titre, main…). */
async function settle(page: Page) {
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await expect(page.locator("body")).not.toBeEmpty();
}

function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error: Error) => errors.push(error.message));
  return errors;
}

for (const screen of PUBLIC) {
  test(`Visuel : ${screen.name}`, async ({ page, snap }) => {
    const errors = trackErrors(page);
    const response = await page.goto(screen.path);
    expect(response?.status(), screen.path).toBeLessThan(400);
    await settle(page);
    await snap(page, screen.name);
    expect(errors, "erreurs JavaScript").toEqual([]);
  });
}

for (const [role, screens] of Object.entries(CONNECTED) as [Role, Screen[]][]) {
  for (const screen of screens) {
    test(`Visuel : ${screen.name}`, async ({ as, snap }) => {
      test.skip(role === "gestionnaire" && !hasSession(role), "Compte Gestionnaire de recette non configuré (UNTESTED)");
      const page = await as(role);
      const errors = trackErrors(page);
      const response = await page.goto(screen.path);
      expect(response?.status(), screen.path).toBeLessThan(400);
      await expect(page).not.toHaveURL(/\/auth\/login/);
      await settle(page);
      await snap(page, screen.name);
      expect(errors, "erreurs JavaScript").toEqual([]);
    });
  }
}
