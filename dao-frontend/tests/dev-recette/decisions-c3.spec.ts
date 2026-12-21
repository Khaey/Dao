import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";
import { FIXTURES, resolveOwnedFixture } from "./transaction-fixtures";
import type { Page } from "@playwright/test";

// #619 C3 — Recette DEV de la boîte « Décisions » (lecture seule : aucune écriture, aucun clic d'action).
// Chantier de recette attribué du Client A ; rôles : Client A (propriétaire), Artisan A (titulaire éventuel).

async function openDecisions(page: Page, projectId: string) {
  await page.goto(`/app/projects/${projectId}?tab=decisions`);
  await waitForContent(page);
  await expect(page.getByText("à traiter par vous").first()).toBeVisible();
  await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0, { timeout: 20_000 });
}

test("Décisions : le Client voit sa boîte, les tuiles et un tableau cohérent", async ({ as, snap }) => {
  const client = await as("clientA");
  const projectId = await resolveOwnedFixture(client, FIXTURES.awarded);
  await openDecisions(client, projectId);
  // Le simple annonceur de navigation de Next porte aussi role="alert" : ne compter que les vraies alertes.
  await expect(client.locator('[role="alert"]:not(#__next-route-announcer__)')).toHaveCount(0);
  const panel = client.getByTestId("tracked-decisions");
  await expect(panel).toBeVisible();
  for (const [label, empty] of [
    ["À traiter", "Aucune décision n’attend votre réponse pour l’instant."],
    ["En attente", "Aucune réponse attendue de l’autre partie."],
    ["Toutes", "Aucune décision en cours."],
  ] as const) {
    const button = panel.getByRole("button", { name: new RegExp("^" + label + " ") });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    if (await panel.getByRole("button", { name: label + " 0", exact: true }).count()) {
      await expect(panel.getByRole("status")).toHaveText(empty);
      await expect(panel.getByRole("cell")).toHaveCount(0);
    }
  }
  if (await panel.getByRole("cell").count()) {
    await expect(panel.getByRole("link").or(panel.getByRole("cell").getByRole("button")).or(panel.getByText("En attente", { exact: true })).first()).toBeVisible();
  }
  await expectNoHorizontalOverflow(client);
  await snap(client, "decisions-client");
});

test("Décisions : l'Artisan A n'accède qu'à ce qui le concerne, sans erreur", async ({ as, snap }) => {
  const client = await as("clientA");
  const projectId = await resolveOwnedFixture(client, FIXTURES.awarded);
  const artisan = await as("artisanA");
  const response = await artisan.goto(`/app/projects/${projectId}?tab=decisions`);
  await artisan.waitForLoadState("networkidle");
  expect(response?.status() ?? 200).toBeLessThan(500);
  // Artisan A n'est pas partie à ce chantier : l'application le renvoie hors de la fiche et n'affiche jamais la boîte
  // (ni les métrés du Client). Si l'accès lui était un jour ouvert, la carte Métrés devrait rester à 0 / 0.
  await expect(artisan.getByTestId("tracked-decisions")).toHaveCount(0);
  await expectNoHorizontalOverflow(artisan);
  await snap(artisan, "decisions-artisan");
});
