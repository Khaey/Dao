import { FIXTURES, resolveOwnedFixture } from "./transaction-fixtures";
import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";

// #1014 — lecture seule : le Client voit qui contrôle ses travaux, l'Artisan garde ses écrans ; aucune invitation envoyée.
test("Client : Équipe, choix du contrôle et invitation d'un architecte", async ({ as, snap }) => {
  const page = await as("clientA");
  const projectId = await resolveOwnedFixture(page, FIXTURES.awarded);
  const fees = page.waitForResponse(r => r.url().includes("/rpc/engineering_fees_v1") && r.request().method() === "POST");
  await page.goto(`/app/projects/${projectId}?tab=team`);
  await waitForContent(page);
  const control = page.getByRole("region", { name: "Contrôle des travaux" });
  await expect(control.getByText("Qui contrôle les travaux ?")).toBeVisible({ timeout: 20_000 });
  await expect(control.getByRole("radio", { name: /Moi-même/ })).toBeChecked();
  // Tant que l'Admin n'a choisi personne pour D.A.O., le Client ne voit que deux choix ; ensuite, trois.
  expect([2, 3]).toContain(await control.getByRole("radio").count());
  expect((await fees).ok()).toBe(true);
  await snap(page, "architecte-1014-equipe");
  await control.getByRole("radio", { name: /Mon architecte ou bureau d’études/ }).check();
  await expect(control.getByRole("button", { name: "Envoyer l’invitation" })).toBeVisible();
  // La case et la question du haut sont un seul choix.
  await expect(control.getByRole("checkbox", { name: "Contrôle des travaux" })).toBeChecked();
  const prices = control.getByRole("checkbox", { name: /Il peut voir les prix/ });
  await expect(prices).toHaveCount(0);
  await control.getByRole("checkbox", { name: /Avis sur les offres reçues/ }).check();
  await expect(prices).not.toBeChecked();
  await expectNoHorizontalOverflow(page);
  await snap(page, "architecte-1014-invitation");
});

test("Client et Artisan : le contrôle des travaux se lit sur la vraie base", async ({ as, snap }) => {
  const client = await as("clientA"), artisan = await as("artisanA");
  const projectId = await resolveOwnedFixture(client, FIXTURES.awarded);
  for (const [page, name] of [[client, "client"], [artisan, "artisan"]] as const) {
    const answer = page.waitForResponse(r => r.url().includes("/api/projects/technical-controls"));
    await page.goto(`/app/native-execution/${projectId}`);
    await waitForContent(page);
    expect((await answer).ok()).toBe(true);
    await expectNoHorizontalOverflow(page);
    await snap(page, `architecte-1014-travaux-${name}`);
  }
});

test("Client : sans architecte, la comparaison des offres reste la même", async ({ as, snap }) => {
  const page = await as("clientA");
  const projectId = await resolveOwnedFixture(page, FIXTURES.awarded);
  await page.goto(`/app/projects/${projectId}?tab=works`);
  await waitForContent(page);
  const href = await page.locator('a[href^="/app/publications/"]').first().getAttribute("href");
  const opinions = page.waitForResponse(r => r.url().includes("/rpc/offer_opinions_v1") && r.request().method() === "POST");
  await page.goto(href!);
  await waitForContent(page);
  const answer = await opinions;
  expect(answer.ok()).toBe(true);
  expect(await answer.json()).toEqual([]);
  await expect(page.getByText(/Votre architecte/)).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
  await snap(page, "architecte-1014-offres-client");
});
