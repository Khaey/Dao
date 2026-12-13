import { expect, expectNoHorizontalOverflow, test } from "./support";
import type { Role } from "./roles";

// #619 U1/U3/U2 : recette en lecture seule des listes passées en tableaux (DataTable).
// Aucune écriture. Pour chaque écran : chargé sans refus ni erreur, pas de défilement horizontal,
// capture (desktop et mobile selon le lancement) ; la présence d'un tableau est annotée, un écran
// sans donnée DEV n'est pas présenté comme un tableau vérifié.
const SCREENS: { role: Role; path: string; name: string }[] = [
  { role: "admin", path: "/app/dao/projects", name: "admin-chantiers" },
  { role: "admin", path: "/app/dao/tracking", name: "admin-suivi-terrain" },
  { role: "admin", path: "/app/dao/review", name: "admin-revues-en-attente" },
  { role: "admin", path: "/app/dao/publications", name: "admin-publications" },
  { role: "admin", path: "/app/dao/reviews", name: "admin-moderation-avis" },
  { role: "admin", path: "/app/dao/support", name: "admin-support" },
  { role: "admin", path: "/app/dao/prices", name: "admin-bareme-prix" },
  { role: "admin", path: "/app/dao/simulator", name: "admin-simulateur-taux" },
  { role: "admin", path: "/app/dao/settings", name: "admin-reglages-exceptions-delegations" },
  { role: "clientA", path: "/app/contracts", name: "client-contrats" },
  { role: "clientA", path: "/app/invitations", name: "client-invitations" },
  { role: "artisanA", path: "/app/artisan/offers", name: "artisan-mes-offres" },
];

for (const s of SCREENS) {
  test(`Tableaux #619 : ${s.name}`, async ({ as, snap }, info) => {
    const page = await as(s.role);
    await page.goto(s.path);
    // Certains écrans (barème, simulateur, contrats) titrent en h2 : attendre un titre de page, quel qu'il soit.
    await expect(page.locator("main h1, main h2").first()).toBeVisible();
    await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0);
    await expect(page.getByText("Accès réservé")).toHaveCount(0);
    await expect(page.getByText("Administration réservée")).toHaveCount(0);
    const grids = await page.getByRole("grid").count();
    info.annotations.push({ type: "tableaux", description: `${grids} tableau(x) sur ${s.path}` });
    await expectNoHorizontalOverflow(page);
    await snap(page, s.name);
  });
}
