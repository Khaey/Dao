import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";
import { FIXTURES, resolveOwnedFixture } from "./transaction-fixtures";

// #619 — Recette DEV de l'entrée « Preuves » selon la maquette (lecture seule : aucun clic d'écriture).
test("Preuves : quatre compteurs, filtres, grille et suivi ; le carnet reste accessible", async ({ as, snap }) => {
  const client = await as("clientA");
  const projectId = await resolveOwnedFixture(client, FIXTURES.awarded);
  await client.goto(`/app/projects/${projectId}?tab=proofs`);
  await waitForContent(client);
  await expect(client.getByTestId("proof-tiles")).toBeVisible();
  await expect(client.getByTestId("proof-tile-value")).toHaveCount(4);
  const gallery = client.getByTestId("proof-gallery");
  await expect(gallery.getByRole("button", { name: /^Tous/ })).toBeVisible();
  await expect(gallery.getByRole("button", { name: /^Justificatif joint/ })).toBeVisible();
  await expect(gallery.getByRole("button", { name: /^Déclaré/ })).toBeVisible();
  await expect(client.getByRole("heading", { name: "Contrôles, réserves et situations" })).toBeVisible();
  // Fonctions historiques conservées, repliées : carnet, historique d'exécution et documents.
  const journal = client.getByTestId("proof-journal");
  await journal.locator("summary").click();
  await expect(journal.getByText("Historique d’exécution")).toBeVisible();
  await expectNoHorizontalOverflow(client);
  await snap(client, "preuves-client");
});
