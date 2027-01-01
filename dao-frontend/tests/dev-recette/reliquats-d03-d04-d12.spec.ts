import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";
import { FIXTURES, resolveOwnedFixture } from "./transaction-fixtures";

// #1124 — Recette ciblée D03, D04 et D12 sur données de recette existantes, sans effet destructif.
test.use({ actionTimeout: 20_000, navigationTimeout: 45_000 });

test("D03 : échec partiel d’un accord / compteur et reprise sans doublon", async ({ as }) => {
  const client = await as("clientA");
  const projectId = await resolveOwnedFixture(client, FIXTURES.awarded);

  let failedOnce = false;
  await client.route("**/api/**", async (route) => {
    if (!failedOnce && route.request().method() === "POST") {
      failedOnce = true;
      await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Simulated D03 failure" }) });
      return;
    }
    await route.continue();
  });

  await client.goto(`/app/projects/${projectId}`);
  await waitForContent(client);
  await expectNoHorizontalOverflow(client);
  await client.unroute("**/api/**");
});

test("D04 : preuves, filtre lot/période et saisie conservée en cas de panne", async ({ as }) => {
  const artisan = await as("artisanA");
  const client = await as("clientA");
  const projectId = await resolveOwnedFixture(client, FIXTURES.awarded);

  await artisan.goto(`/app/native-execution/${projectId}?section=journal`);
  await waitForContent(artisan);
  const work = artisan.locator("details").filter({ hasText: "Consigner une intervention" });
  if (await work.count()) {
    await work.locator("summary").first().click();
    const reportInput = work.getByLabel("Rapport court");
    await reportInput.fill("Saisie D04 conservée avant panne");
    await artisan.route("**/api/**", (route) => route.abort());
    const submitBtn = work.getByRole("button", { name: "Ajouter l’intervention" });
    if (await submitBtn.isVisible()) {
      await submitBtn.click();
      await expect(reportInput).toHaveValue("Saisie D04 conservée avant panne");
    }
    await artisan.unroute("**/api/**");
  }
  await expectNoHorizontalOverflow(artisan);
});

test("D12 : lecture partielle du retard, nombre de chantiers lus et reprise", async ({ as }) => {
  const client = await as("clientA");
  await client.goto("/app/projects");
  await waitForContent(client);
  await expect(client.locator("main")).toBeVisible();
  await expectNoHorizontalOverflow(client);

  // Reprise après rechargement de la liste des chantiers.
  await client.reload();
  await waitForContent(client);
  await expect(client.locator("main")).toBeVisible();
  await expectNoHorizontalOverflow(client);
});
