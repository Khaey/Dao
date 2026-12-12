import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";
import { ROLES, type Role } from "./roles";

// Recette de base, en lecture seule : aucune écriture sur le DEV partagé.
// Les fils ajoutent leurs scénarios dans des fichiers *.spec.ts de ce dossier.

for (const role of Object.keys(ROLES) as Role[]) {
  test(`${ROLES[role].label} : tableau de bord`, async ({ as, snap }) => {
    const page = await as(role);
    await page.goto("/app");
    await expect(page).toHaveURL(/\/app(?:[/?#]|$)/);
    await waitForContent(page);
    await snap(page, `${role}-tableau-de-bord`);
    await expectNoHorizontalOverflow(page);
  });
}

test("Admin : Utilisateurs & rôles accessible", async ({ as, snap }) => {
  const page = await as("admin");
  await page.goto("/app/dao/users");
  await expect(page.getByLabel("Rechercher utilisateurs & rôles")).toBeVisible();
  await expect(page.getByText("Administration réservée")).toHaveCount(0);
  await snap(page, "admin-utilisateurs-roles");
});

// Client B a le seul rôle client depuis le 15/11/2026, comme Artisan A
// n'a pas le rôle DAO staff : tous deux sont refusés à l'entrée du back-office.
// « Administration réservée » est le refus d'un staff sans droit dao_admin,
// et ne s'applique donc pas à Client B. Preuve DEV #605 : run 48445924509.
for (const role of ["clientB", "artisanA"] as const) {
  test(`${ROLES[role].label} : administration refusée`, async ({ as, snap }) => {
    const page = await as(role);
    const deniedResponse = page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.pathname === "/api/dao/backoffice" &&
        url.searchParams.get("view") === "users";
    });
    await page.goto("/app/dao/users");
    // Ce n'est pas seulement une erreur de libellé : le serveur doit refuser
    // effectivement l'accès aux données (RLS / backoffice_read).
    expect((await deniedResponse).status()).toBe(403);
    await expect(
      page.getByRole("alert").filter({ hasText: "Accès réservé au back-office" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Inviter un membre staff" })).toHaveCount(0);
    await expect(page.getByRole("dialog", { name: "Dossier du compte" })).toHaveCount(0);
    await snap(page, `${role}-administration-refusee`);
  });
}

test("Anonyme : API protégées en 401 et page chantier vers la connexion", async ({ page, request }) => {
  for (const url of ["/api/contracts/agreements", "/api/projects/execution"]) {
    const response = await request.get(url);
    expect(response.status(), url).toBe(401);
  }
  await page.goto("/app");
  await expect(page).toHaveURL(/\/auth\/login/);
});
