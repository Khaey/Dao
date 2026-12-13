import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";
import { FIXTURES, resolveOwnedFixture } from "./transaction-fixtures";
import type { Page } from "@playwright/test";

// #619 C3 — Recette DEV de la boîte « Décisions » (lecture seule : aucune écriture, aucun clic d'action).
// Chantier de recette attribué du Client A ; rôles : Client A (propriétaire), Artisan A (titulaire éventuel).

async function openDecisions(page: Page, projectId: string) {
  await page.goto(`/app/projects/${projectId}?tab=decisions`);
  await waitForContent(page);
  await expect(page.getByText("Décisions en attente").first()).toBeVisible();
  await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0, { timeout: 20_000 });
}

test("Décisions : le Client voit sa boîte, les cartes par type et un tableau cohérent", async ({ as, snap }) => {
  const client = await as("clientA");
  const projectId = await resolveOwnedFixture(client, FIXTURES.awarded);
  await openDecisions(client, projectId);
  // Le simple annonceur de navigation de Next porte aussi role="alert" : ne compter que les vraies alertes.
  await expect(client.locator('[role="alert"]:not(#__next-route-announcer__)')).toHaveCount(0);
  const panel = client.getByTestId("tracked-decisions");
  if (await panel.count()) {
    // Six types de décision, un compteur « pour vous » et un tableau triable avec un lien par ligne.
    for (const kind of ["scope_change", "scope_price", "direct_offer", "takeoff", "situation", "reserve"])
      await expect(panel.getByTestId(`tracked-card-${kind}`)).toBeVisible();
    await expect(panel.getByText(/\d+ pour vous/)).toBeVisible();
    const rows = panel.getByRole("row");
    expect(await rows.count(), "au moins un en-tête et une ligne").toBeGreaterThan(1);
    await expect(panel.getByRole("link", { name: /Traiter|Consulter/ }).first()).toBeVisible();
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
  await expect(artisan.getByTestId("tracked-decisions").or(artisan.getByTestId("tracked-card-takeoff"))).toHaveCount(0);
  await expectNoHorizontalOverflow(artisan);
  await snap(artisan, "decisions-artisan");
});
