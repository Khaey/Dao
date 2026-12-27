import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";

// #915 — Recette DEV : le Client crée un chantier en un seul écran, la position remplit le lieu.
// Chaque passage ajoute un brouillon marqué RECETTE, jamais envoyé ni publié. À lancer à la main uniquement.
test("Création : quels travaux, ma position, et le chantier existe", async ({ as, snap }) => {
  const page = await as("clientA");
  const name = `RECETTE ${test.info().project.name} ${new Date().toISOString().slice(0, 16)} : refaire la salle de bain`;
  await page.goto("/app/projects/new");
  await waitForContent(page);
  await page.getByTestId("entry-marketplace").click();
  await page.getByLabel("Quels travaux voulez-vous faire ?").fill(name);
  // Accord donné au moment de l'appui, comme sur un téléphone.
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ latitude: 35.869, longitude: 10.565 });
  await page.getByRole("button", { name: "Utiliser ma position" }).click();
  await expect(page.getByTestId("chosen-place")).toContainText("Akouda, Sousse", { timeout: 20_000 });
  await expectNoHorizontalOverflow(page);
  await snap(page, "creation-un-ecran");

  await page.getByRole("button", { name: "Créer mon chantier" }).click();
  await expect(page).toHaveURL(/\/app\/projects\/[0-9a-f-]{36}/, { timeout: 30_000 });
  await waitForContent(page);
  await expect(page.getByRole("heading", { name }).first()).toBeVisible();
  await expect(page.getByText(/Sousse/).first()).toBeVisible();
  await snap(page, "creation-chantier");
});

test("Création : une ville écrite suffit, et rien n'est créé sans les deux réponses", async ({ as }) => {
  const page = await as("clientA");
  await page.goto("/app/projects/new");
  await waitForContent(page);
  await page.getByTestId("entry-marketplace").click();
  await page.getByRole("button", { name: "Créer mon chantier" }).click();
  await expect(page.getByText("Indiquez où est le chantier.")).toBeVisible();
  await page.getByRole("combobox", { name: "Où est le chantier ?" }).fill("akouda");
  await page.getByRole("option", { name: "Akouda, Sousse" }).click();
  await expect(page.getByTestId("chosen-place")).toContainText("Akouda, Sousse");
  await expect(page).toHaveURL(/\/app\/projects\/new$/);
});
