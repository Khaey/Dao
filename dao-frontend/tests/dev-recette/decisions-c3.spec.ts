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
  await expect(client.getByRole("alert")).toHaveCount(0);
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
  await waitForContent(artisan);
  expect(response?.status() ?? 200).toBeLessThan(500);
  // L'Artisan ne voit jamais les métrés du Client : si la boîte est affichée, la carte Métrés reste à 0 / 0.
  const panel = artisan.getByTestId("tracked-decisions");
  if (await panel.count()) await expect(panel.getByTestId("tracked-card-takeoff")).toContainText(/0\s*\/\s*0/);
  await expectNoHorizontalOverflow(artisan);
  await snap(artisan, "decisions-artisan");
});
