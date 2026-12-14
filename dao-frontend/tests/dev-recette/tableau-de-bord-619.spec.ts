import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";

// Recette en lecture seule (CLAUDE 2, #619) : tableau de bord global d'un Client.
// Le contenu dépend des données DEV : avec des lots attribués, la synthèse agrégée (bandeau, 4 compteurs,
// avancement par chantier, retards) s'affiche ; sans, l'écran historique « À faire maintenant » reste intact.
test("Client A : tableau de bord, synthèse agrégée ou écran historique, sans débordement", async ({ as, snap }, testInfo) => {
  const page = await as("clientA");
  await page.goto("/app");
  await waitForContent(page);
  await expect(page.getByRole("heading", { name: /^Bonjour/ })).toBeVisible();
  // L'écran historique reste présent dans les deux cas (colonne latérale ou pleine largeur).
  await expect(page.getByRole("heading", { name: "À faire maintenant" })).toBeVisible({ timeout: 20_000 });
  const counters = page.getByTestId("dashboard-counters");
  if (await counters.count()) {
    await expect(page.getByRole("heading", { name: /^Tableau de bord/ })).toBeVisible();
    await expect(counters.locator("> div")).toHaveCount(4);
    await expect(page.getByRole("img", { name: /^Avancement global \d+ %$/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Avancement par chantier" })).toBeVisible();
    await expect(page.getByTestId("dashboard-delays")).toBeVisible();
    // Aucun retard inventé : jamais « NaN » ni « undefined » dans la synthèse.
    await expect(page.locator("main")).not.toContainText(/NaN|undefined/);
    testInfo.annotations.push({ type: "dao.dashboard", description: "synthèse agrégée affichée" });
  } else {
    testInfo.annotations.push({ type: "dao.dashboard", description: "aucun lot attribué : écran historique" });
  }
  await expectNoHorizontalOverflow(page);
  await snap(page, "tableau-de-bord");
});
