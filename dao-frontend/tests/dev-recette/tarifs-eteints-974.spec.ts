import type { Page } from "@playwright/test";
import { FIXTURES, resolveOwnedFixture } from "./transaction-fixtures";
import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";

// #974 — Abonnements et commission livrés éteints : sans réglage de D.A.O., paiements et offres gardent les mêmes écrans.
// Lecture seule. Si l'Admin a activé les abonnements ou fixé une commission, la recette le signale au lieu de changer le réglage.
async function openPayments(page: Page, projectId: string) {
  await page.goto(`/app/native-execution/${projectId}?section=versements`);
  await waitForContent(page);
  const section = page.getByTestId("lot-payments");
  await section.waitFor();
  await expect(section.getByText("Chargement des versements…")).toHaveCount(0, { timeout: 20_000 });
}

test("Tarifs éteints : aucun changement pour le Client et l'Artisan", async ({ as, snap }) => {
  const client = await as("clientA"), artisan = await as("artisanA"), admin = await as("admin");
  const projectId = await resolveOwnedFixture(client, FIXTURES.awarded);

  await admin.goto("/app/dao/subscriptions");
  await waitForContent(admin);
  await expect(admin.getByText("Abonnements désactivés", { exact: true })).toBeVisible();
  await admin.goto(`/app/dao/projects/${projectId}`);
  await waitForContent(admin);
  await expect(admin.getByTestId("commission-setting")).toContainText("Sans commission", { timeout: 20_000 });

  for (const [page, name] of [[client, "client"], [artisan, "artisan"]] as const) {
    const answer = name === "client" ? page.waitForResponse(r => r.url().includes("/api/projects/commission")) : null;
    await openPayments(page, projectId);
    if (answer) expect((await answer).status()).toBe(200);
    await expect(page.locator("main")).not.toContainText("Commission D.A.O.");
    await expectNoHorizontalOverflow(page);
    await snap(page, `tarifs-974-${name}-versements`);
    await page.goto("/app/abonnement");
    await waitForContent(page);
    await expect(page.locator("main")).toContainText("D.A.O. est gratuit pour vous");
    await expectNoHorizontalOverflow(page);
    await snap(page, `tarifs-974-${name}-abonnement`);
  }
});
