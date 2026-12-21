import { FIXTURES, resolveOwnedFixture } from "./transaction-fixtures";
import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";

// #619 C5/C6/C7 — recette DEV en lecture seule du Budget consolidé, des causes de retard (Planning)
// et de l'incidence prix des modifications de périmètre. Aucune écriture sur le DEV partagé.

test("Budget : synthèse consolidée du Client propriétaire", async ({ as, snap }) => {
  const client = await as("clientA");
  const projectId = await resolveOwnedFixture(client, FIXTURES.awarded);
  await client.goto(`/app/projects/${projectId}?tab=budget`);
  await waitForContent(client);
  const budget = client.getByTestId("project-budget");
  await expect(budget).toBeVisible();
  await expect(budget.getByText("Chargement…", { exact: true })).toHaveCount(0, { timeout: 20_000 });
  await expect(budget.getByText("Budget indisponible")).toHaveCount(0);
  await expect(budget.getByText("Attribué révisé").first()).toBeVisible();
  await expect(budget.getByTestId("budget-situations")).toContainText("quantités seulement, aucun montant");
  // Lot Budget : les cartes « Budget du projet » et « Total des lots » ne sont plus répétées ; l'en-tête les porte une fois.
  await expect(client.getByText("Total des lots", { exact: true })).toHaveCount(0);
  await expect(client.getByText("Budget du projet", { exact: true })).toHaveCount(0);
  await expect(client.getByText("Budget projet", { exact: true })).toHaveCount(1);
  await snap(client, "budget-consolide");
  await expectNoHorizontalOverflow(client);
});

test("Planning : bloc des retards et causes", async ({ as, snap }) => {
  const client = await as("clientA");
  const projectId = await resolveOwnedFixture(client, FIXTURES.awarded);
  await client.goto(`/app/projects/${projectId}?tab=planning`);
  await waitForContent(client);
  // Pastilles et diagramme (lecture du plan natif) : attendre la fin du chargement, sans erreur.
  await expect(client.getByText("Chargement du planning…")).toHaveCount(0, { timeout: 30_000 });
  await expect(client.getByTestId("planning-tiles").getByText("…", { exact: true })).toHaveCount(0);
  await expect(client.getByRole("heading", { name: "Planning des lots attribués" })).toBeVisible();
  await expect(client.getByText("Le planning est momentanément indisponible.")).toHaveCount(0);
  await snap(client, "planning-diagramme");
  await client.locator("summary").filter({ hasText: "Retards et leurs causes" }).click();
  const delays = client.getByTestId("schedule-delays");
  await expect(delays).toBeVisible();
  await expect(delays.getByText("Chargement…", { exact: true })).toHaveCount(0, { timeout: 20_000 });
  await expect(delays.getByRole("alert")).toHaveCount(0);
  await snap(client, "planning-retards");
  await expectNoHorizontalOverflow(client);
});

test("Périmètre : incidence prix informative, sans effet contractuel", async ({ as, snap }) => {
  const client = await as("clientA");
  const projectId = await resolveOwnedFixture(client, FIXTURES.awarded);
  await client.goto(`/app/native-execution/${projectId}?section=perimetre`);
  await waitForContent(client);
  const section = client.getByTestId("scope-changes");
  await section.waitFor();
  await expect(section.getByText("Chargement…", { exact: true })).toHaveCount(0, { timeout: 20_000 });
  await expect(section.getByTestId("scope-no-price")).toContainText("elle ne change ni le prix attribué, ni le contrat");
  await snap(client, "perimetre-incidence-prix");
  await expectNoHorizontalOverflow(client);
});

test("Rapport de situation hebdomadaire : budget et reports de la semaine", async ({ as, snap }) => {
  const client = await as("clientA");
  const projectId = await resolveOwnedFixture(client, FIXTURES.awarded);
  await client.goto(`/app/projects/${projectId}/rapport`);
  await waitForContent(client);
  const report = client.getByTestId("weekly-report");
  await expect(report).toBeVisible();
  await expect(report.getByTestId("report-budget")).toBeVisible({ timeout: 20_000 });
  await expect(report.getByTestId("report-delays")).toBeVisible();
  await expect(report.getByRole("button", { name: /PDF/ })).toBeVisible();
  await snap(client, "rapport-situation");
  await expectNoHorizontalOverflow(client);
});

test("Lien de rapport invalide : message neutre, sans compte", async ({ page }) => {
  await page.goto(`/rapport/${"0".repeat(64)}`);
  await expect(page.getByTestId("shared-report-missing")).toContainText("invalide, expiré ou révoqué");
  await expect(page.locator("main")).not.toContainText(/TND/);
});
