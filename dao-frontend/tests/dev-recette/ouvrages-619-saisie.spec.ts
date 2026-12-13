import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";
import { hasSession } from "./roles";
import { FIXTURES, resolveOwnedFixture, syntheticLabel } from "./transaction-fixtures";

// #619 E3 / E7 — Recette DEV sur le chantier de recette « RECETTE 09/12 — Métrés validés par le Gestionnaire »
// (en préparation, Client A). Écrit uniquement des données fictives nommées « RECETTE jj/mm — … (test, ne pas traiter) » ;
// l'historique est append-only, aucune suppression, aucun prix. Aucun ouvrage éligible = test ignoré, jamais PASS.

test("E7 : un sous-lot se crée depuis l'écran Ouvrages et quantités", async ({ as, snap }, info) => {
  test.skip(!hasSession("clientA"), "Compte Client A non configuré");
  const page = await as("clientA");
  const projectId = await resolveOwnedFixture(page, FIXTURES.preparation);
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
  test.skip(!hasSession("clientA"), "Compte Client A non configuré");
  const page = await as("clientA");
  const projectId = await resolveOwnedFixture(page, FIXTURES.preparation);
  await page.goto(`/app/projects/${projectId}/ouvrages`);
  await waitForContent(page);
  const rows = page.getByRole("button", { name: /^Ouvrir / });
  const count = await rows.count();
  let entry = page.getByText("Saisir une quantité");
  let found = false;
  for (let i = 0; i < count && !found; i++) {
    await rows.nth(i).click();
    found = (await entry.count()) > 0;
    if (!found) await page.keyboard.press("Escape");
  }
  test.skip(!found, "Aucun ouvrage du référentiel sans métré sur ce chantier : E3 non testable (UNTESTED)");
  await page.getByLabel("Quantité", { exact: true }).fill("2,5");
  await page.getByLabel(/^Référence/).fill("Plan fictif de recette");
  await page.getByRole("button", { name: "Enregistrer la quantité" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Quantité enregistrée" })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await snap(page, "e3-quantite-saisie");
});
