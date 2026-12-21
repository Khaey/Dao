import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";

// #619 E1/E2/E4 — Recette DEV en lecture seule : écran « Ouvrages et quantités », sélection groupée
// (barre d'actions), aperçu d'import tableur (jamais envoyé), accès refusé à un Artisan, API groupée protégée.
const PROJECT = "0f9fd432-a6c2-4fa4-a54a-3b92af3f4fb6";

test("Ouvrages et quantités : tableau, filtres et sélection groupée", async ({ as, snap }) => {
  const page = await as("clientA");
  await page.goto(`/app/projects/${PROJECT}/ouvrages`);
  await waitForContent(page);
  await expect(page.getByRole("heading", { name: "Ouvrages et quantités" })).toBeVisible();
  const boxes = page.getByRole("checkbox", { name: /^Sélectionner / });
  expect(await boxes.count(), "ouvrages affichés").toBeGreaterThan(0);
  await page.getByRole("textbox", { name: "Rechercher un ouvrage" }).fill("zzzz-introuvable");
  await expect(boxes).toHaveCount(0);
  await page.getByRole("textbox", { name: "Rechercher un ouvrage" }).fill("");
  await expect(boxes.first()).toBeVisible();
  await boxes.first().check();
  await expect(page.getByRole("region", { name: "Actions sur la sélection" })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await snap(page, "ouvrages-selection");
  await boxes.first().uncheck();
  await page.getByRole("tab", { name: /Métrés/ }).click();
  await waitForContent(page);
  await expectNoHorizontalOverflow(page);
  await snap(page, "ouvrages-onglet-metres");
});

test("Import tableur : aperçu ligne par ligne, rien n'est envoyé", async ({ as, snap }) => {
  const page = await as("clientA");
  await page.goto(`/app/projects/${PROJECT}/ouvrages`);
  await waitForContent(page);
  const select = page.getByLabel(/^Importer d/);
  if (!(await select.count())) test.skip(true, "lot non modifiable");
  const options = await select.locator("option").allTextContents();
  expect(options.length).toBeGreaterThan(1);
  await select.selectOption({ index: 1 });
  const box = page.getByTestId("works-import");
  await expect(box).toBeVisible();
  await box.locator("textarea").fill("Ouvrage inconnu RECETTE\tm2");
  await expect(box).toContainText(/introuvable|inconnu|refus|invalide/i);
  await expectNoHorizontalOverflow(page);
  await snap(page, "import-apercu");
});

test("Ouvrages : refus Artisan et API groupée protégée", async ({ as, snap, request }) => {
  const anon = await request.post("/api/projects/work-items", { data: { action: "add_many", items: [] } });
  expect([401, 403]).toContain(anon.status());
  const page = await as("artisanA");
  await page.goto(`/app/projects/${PROJECT}/ouvrages`);
  await expect(page.getByText(/Accès réservé|réservé/).first()).toBeVisible();
  await snap(page, "ouvrages-refus-artisan");
});

test("Ajout par le besoin : recherche unifiée et lot proposé, rien n'est envoyé", async ({ as, snap }) => {
  const page = await as("clientA");
  await page.goto(`/app/projects/${PROJECT}/ouvrages`);
  await waitForContent(page);
  const open = page.getByRole("button", { name: /Ajouter par le besoin/ });
  if (!(await open.count())) test.skip(true, "chantier non modifiable");
  await open.click();
  const box = page.getByTestId("need-search");
  await expect(box).toBeVisible();
  await box.getByRole("textbox", { name: "Chercher un besoin" }).fill("carrelage");
  const results = box.getByRole("checkbox");
  await expect(results.first()).toBeVisible({ timeout: 15000 });
  await results.first().check();
  await expect(page.getByTestId("need-plan")).toContainText(/lot « /);
  await expectNoHorizontalOverflow(page);
  await snap(page, "ajout-par-le-besoin");
  await results.first().uncheck();
});

test("Modèle de local : aperçu pièces × ouvrages, rien n'est envoyé", async ({ as, snap }) => {
  const page = await as("clientA");
  await page.goto(`/app/projects/${PROJECT}/ouvrages`);
  await waitForContent(page);
  const select = page.getByLabel("Appliquer un modèle de local dans un lot");
  if (!(await select.count())) test.skip(true, "aucun lot modifiable avec sous-lots");
  await select.selectOption({ index: 1 });
  const box = page.getByTestId("room-model");
  await expect(box).toBeVisible();
  await box.getByRole("textbox", { name: "Nouvelles pièces" }).fill("Pièce RECETTE A\nPièce RECETTE B");
  await expect(page.getByTestId("room-model-preview")).toContainText(/2 pièce\(s\)|Aucun sous-lot/);
  await expectNoHorizontalOverflow(page);
  await snap(page, "modele-de-local");
});
