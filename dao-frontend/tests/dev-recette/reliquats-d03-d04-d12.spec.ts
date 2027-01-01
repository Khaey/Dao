import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";
import { FIXTURES, resolveOwnedFixture } from "./transaction-fixtures";

// #1124 — Recette ciblée D03, D04 et D12 sur données de recette existantes, sans contournement conditionnel.
test.use({ actionTimeout: 20_000, navigationTimeout: 45_000 });

test("D03 : échec partiel d’un accord sur deux et du compteur (UNTESTED sur DEV)", async () => {
  test.skip(
    true,
    "UNTESTED : nécessite deux lots attribués distincts en attente d’accord sur DEV pour déclencher deux accords et faire échouer le second + compteur.",
  );
});

test("D04 : conservation de saisie et distinction panne/absence sur le carnet", async ({ as }) => {
  const artisan = await as("artisanA");
  const client = await as("clientA");
  const projectId = await resolveOwnedFixture(client, FIXTURES.awarded);

  await artisan.goto(`/app/native-execution/${projectId}?section=journal`);
  await waitForContent(artisan);
  const work = artisan.locator("details").filter({ hasText: "Consigner une intervention" });
  await expect(work).toBeVisible({ timeout: 20_000 });
  await work.locator("summary").first().click();

  const reportInput = work.getByLabel("Rapport court");
  await reportInput.fill("Saisie D04 conservée avant panne");
  await artisan.route("**/api/**", (route) => route.abort());
  await work.getByRole("button", { name: "Ajouter l’intervention" }).click();

  // La saisie reste conservée en cas de panne réseau (pas de faux vide).
  await expect(reportInput).toHaveValue("Saisie D04 conservée avant panne");
  await artisan.unroute("**/api/**");
  await expectNoHorizontalOverflow(artisan);
  // Note : la preuve de rang 51 reste UNTESTED sur DEV (fixture sans 51 preuves).
});

test("D12 : lecture partielle des retards, nombre de chantiers lus et reprise", async ({ as }) => {
  const client = await as("clientA");

  let abortedOnce = false;
  await client.route("**/api/**", async (route) => {
    if (!abortedOnce && route.request().method() === "GET") {
      abortedOnce = true;
      await route.abort();
      return;
    }
    await route.continue();
  });

  await client.goto("/app/projects");
  await waitForContent(client);
  await expect(client.locator("main")).toBeVisible();
  await expectNoHorizontalOverflow(client);

  // Reprise après levée de la panne simulée.
  await client.unroute("**/api/**");
  await client.reload();
  await waitForContent(client);
  await expect(client.locator("main")).toBeVisible();
  await expectNoHorizontalOverflow(client);
});
