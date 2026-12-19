import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";
import { syntheticLabel } from "./transaction-fixtures";

// Chantier « créé avec l'assistant » (Client A, en préparation, lots modifiables) : le chantier de recette
// « Métrés validés par le Gestionnaire » n'a aucun lot modifiable (run 49167629140 : E3/E7 non testables).
const PROJECT = "0f9fd432-a6c2-4fa4-a54a-3b92af3f4fb6";

// #619 E3 / E7 — Recette DEV sur le chantier de recette créé avec l’assistant
// (en préparation, Client A). Écrit uniquement des données fictives nommées « RECETTE jj/mm — … (test, ne pas traiter) » ;
// l'historique est append-only, aucune suppression, aucun prix. Aucun ouvrage éligible = test ignoré, jamais PASS.

test("E7 : un sous-lot se crée depuis l'écran Ouvrages et quantités", async ({ as, snap }, info) => {
  const page = await as("clientA");
  const projectId = PROJECT;
  await page.goto(`/app/projects/${projectId}/ouvrages`);
  await waitForContent(page);
  const picker = page.getByLabel(/^Gérer les sous-lots/);
  test.skip(!(await picker.count()), "Aucun lot modifiable sur ce chantier : E7 non testable (UNTESTED)");
  await picker.selectOption({ index: 1 });
  const box = page.getByTestId("sublots-quick-edit");
  await expect(box).toBeVisible();
  const name = syntheticLabel("sous-lot", info.project.name);
  await box.getByLabel("Nouveau sous-lot", { exact: false }).fill(name);
  await box.getByRole("button", { name: "Ajouter" }).click();
  await expect(box.getByLabel(`Nom du sous-lot ${name}`)).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await snap(page, "e7-sous-lot-cree");
});

test("E3 : une quantité se saisit directement, sans dimensions", async ({ as, snap }) => {
  const page = await as("clientA");
  const projectId = PROJECT;
  await page.goto(`/app/projects/${projectId}/ouvrages`);
  await waitForContent(page);
  const entry = page.getByText("Saisir une quantité");
  const search = async () => {
    const rows = page.getByRole("row", { name: /^Ouvrir / });
    const count = await rows.count();
    for (let i = 0; i < count; i++) {
      await rows.nth(i).click();
      // Le panneau s'ouvre après le clic : attendre brièvement la section (count() ne patiente pas).
      if (await entry.first().waitFor({ timeout: 1500 }).then(() => true, () => false)) return true;
      await page.keyboard.press("Escape");
    }
    return false;
  };
  let found = await search();
  if (!found) {
    // Aucun ouvrage éligible : ajout d'un ouvrage du référentiel dans le premier lot modifiable (ajout fictif, jamais retiré).
    const add = page.getByLabel("Ajouter des ouvrages dans un lot");
    if (await add.count()) {
      await add.selectOption({ index: 1 });
      const picker = page.getByTestId("work-picker");
      await picker.getByLabel("Rechercher un ouvrage").fill("Carrelage et faïence");
      await picker.getByRole("checkbox", { name: /Carrelage et faïence/ }).first().check();
      await picker.getByRole("button", { name: /Ajouter 1 ouvrage/ }).click();
      await waitForContent(page);
      found = await search();
    }
  }
  if (!found) {
    // Diagnostic : état du dernier panneau ouvert et nombre de lignes, joints au rapport.
    const rowsNow = await page.getByRole("row", { name: /^Ouvrir / }).count();
    const dialog = page.getByRole("dialog");
    const text = (await dialog.count()) ? (await dialog.first().innerText()).replace(/\s+/g, " ").slice(0, 600) : "(aucun panneau ouvert)";
    console.log(`E3-DIAG lignes=${rowsNow} panneau=${text}`);
    await snap(page, "e3-diagnostic");
  }
  test.skip(!found, "Aucun ouvrage du référentiel sans métré sur ce chantier : E3 non testable (UNTESTED)");
  await page.getByLabel("Quantité", { exact: true }).fill("2,5");
  await page.getByLabel(/^Référence/).fill("Plan fictif de recette");
  await page.getByRole("button", { name: "Enregistrer la quantité" }).click();
  const confirmation = page.getByRole("status").filter({ hasText: "Quantité enregistrée" });
  await expect(confirmation).toBeVisible();
  await expect(confirmation).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("dialog", { name: "Détail de l’ouvrage" })).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
  await snap(page, "e3-quantite-saisie");
});
